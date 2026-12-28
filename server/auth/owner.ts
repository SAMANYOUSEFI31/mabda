/**
 * The owner's tools (invite mode): people and their links, error reports, a copy of the whole database.
 * Only the owner reaches these; to anyone else they do not exist (404, not 403: nothing to discover).
 */
import { tehranDay } from '../../src/core/tehranDate.ts';
import fs from 'node:fs';
import express from 'express';
import type { Request } from 'express';
import type { SqlLike } from '../db/sql/types.ts';
import type { Accounts } from './accounts.ts';
import { AuthError } from './accounts.ts';
import { requireOwner } from './http.ts';
import type { AuthMode } from './http.ts';
import type { ErrorLog } from '../diagnostics.ts';
import type { ActivityLog } from '../activity.ts';
import type { SpeedLog } from '../speed.ts';
import type { BuildInfo } from '../buildInfo.ts';
import { computeKpis, eventsCsv } from '../../src/core/activity.ts';
import { LOCAL_USER } from './http.ts';
import { freshCopy } from '../backup.ts';
import { countCutNotes } from '../cutNotes.ts';
import { maskPhone } from '../../src/core/phone.ts';

const originOf = (req: Request, publicOrigin?: string) => publicOrigin?.replace(/\/+$/, '') ?? `${req.get('x-forwarded-proto') ?? req.protocol}://${req.get('x-forwarded-host') ?? req.get('host')}`;
/** the personal link: the code is in the #fragment, which browsers never send to a server, so it is not in any request log */
export const inviteLink = (origin: string, code: string) => `${origin}/#join=${code}`;

export function createOwnerRouter(deps: { db: SqlLike; mode: AuthMode; accounts: Accounts; errors: ErrorLog; activity: ActivityLog; speed: SpeedLog; build?: BuildInfo; backupDir?: string; publicOrigin?: string }): express.Router {
  const { accounts, errors } = deps;
  const r = express.Router();
  r.use(requireOwner);
  const inviteOnly = () => { if (deps.mode.mode !== 'invite') throw new AuthError('invalid', 'دعوت فقط در نسخهٔ آنلاین (با MABDA_OWNER_CODE) معنا دارد.'); };
  const fail = (res: express.Response, e: unknown) => {
    if (e instanceof AuthError) return void res.status(e.code === 'not_found' ? 404 : 400).json({ error: { code: e.code, message: e.message } });
    throw e;
  };

  type TesterGroup = 'tester' | 'internal' | 'assisted';
  const GROUPS_USER = '__owner__';
  const GROUPS_KEY = 'tester_groups';
  const readGroups = (): Record<string, 'internal' | 'assisted'> => {
    try {
      const row = deps.db.prepare('SELECT value FROM kv WHERE user_id = ? AND key = ?').get(GROUPS_USER, GROUPS_KEY) as { value: string } | undefined;
      const raw = row ? (JSON.parse(row.value) as Record<string, unknown>) : {};
      const out: Record<string, 'internal' | 'assisted'> = {};
      for (const [k, v] of Object.entries(raw)) if (v === 'internal' || v === 'assisted') out[k] = v;
      return out;
    } catch { return {}; }
  };
  const writeGroups = (groups: Record<string, 'internal' | 'assisted'>) => {
    deps.db.prepare('INSERT OR REPLACE INTO kv (user_id, key, value) VALUES (?, ?, ?)').run(GROUPS_USER, GROUPS_KEY, JSON.stringify(groups));
  };

  // the owner tells people apart by name and a masked number (src/core/phone.ts): enough to help someone back in, not to call them
  r.get('/people', (_req, res) => {
    const groups = readGroups();
    const people = deps.mode.mode === 'invite'
      ? accounts.list().filter((a) => a.role === 'tester').map(({ phone, ...a }) => ({ ...a, group: (groups[a.id] ?? 'tester') as TesterGroup, ...(phone ? { phone: maskPhone(phone) } : {}) }))
      : [];
    res.json({ mode: deps.mode.mode, people });
  });
  r.post('/people', (req, res) => {
    try {
      inviteOnly();
      const { account, code } = accounts.invite(String(req.body?.name ?? ''));
      res.json({ person: account, link: inviteLink(originOf(req, deps.publicOrigin), code) });
    } catch (e) { fail(res, e); }
  });
  r.post('/people/:id/link', (req, res) => {
    try { inviteOnly(); res.json({ link: inviteLink(originOf(req, deps.publicOrigin), accounts.rotate(req.params.id)) }); } catch (e) { fail(res, e); }
  });
  r.post('/people/:id/disabled', (req, res) => {
    try { inviteOnly(); res.json({ person: accounts.setDisabled(req.params.id, req.body?.disabled !== false) }); } catch (e) { fail(res, e); }
  });
  r.post('/people/:id/group', (req, res) => {
    try {
      inviteOnly();
      const a = accounts.get(req.params.id);
      if (!a || a.role !== 'tester') throw new AuthError('not_found', 'این نفر پیدا نشد.');
      const g = req.body?.group;
      if (g !== 'tester' && g !== 'internal' && g !== 'assisted') throw new AuthError('invalid', 'نقش نامعتبر است.');
      const groups = readGroups();
      if (g === 'tester') delete groups[a.id]; else groups[a.id] = g;
      writeGroups(groups);
      res.json({ ok: true, id: a.id, group: g });
    } catch (e) { fail(res, e); }
  });

  r.get('/errors', (_req, res) => { res.json({ errors: errors.list(200) }); });

  /** the build that runs and what it was slow at (server/speed.ts): route templates and times, never a person, an id or a text */
  r.get('/live', (_req, res) => { res.json({ build: deps.build ?? {}, speed: deps.speed.report() }); });

  // the user-test record (docs/current/operations/test-data.md): the measures, computed from the raw events each time, and the raw events themselves
  const persons = () => {
    if (deps.mode.mode !== 'invite') return [{ id: LOCAL_USER, name: 'این دستگاه', role: 'local' }];
    const groups = readGroups();
    return accounts.list().map((a) => ({ id: a.id, name: a.role === 'owner' ? 'صاحب' : a.name, role: a.role === 'owner' ? 'owner' : (groups[a.id] ?? 'tester') }));
  };
  r.get('/activity/kpis', (_req, res) => { res.json(computeKpis(deps.activity.list(), persons(), { clientErrors: deps.activity.clientErrorsByUser() })); });
  // the live feed (§۵۴ ۱۶): newest first, filtered, and only what is newer than `after` when the page polls
  r.get('/activity/recent', (req, res) => {
    const q = req.query as Record<string, string | undefined>;
    const after = q.after && !Number.isNaN(Date.parse(q.after)) ? new Date(q.after).toISOString() : undefined;
    const kind = q.kind === 'action' || q.kind === 'ui' ? q.kind : undefined;
    res.json({ ...deps.activity.recent({ limit: Number(q.limit) || 100, userId: q.person || undefined, kind, after }), people: persons() });
  });
  // the end of a round: the record is removed for good (the page asks first and offers the download); before = ISO date, or all
  r.post('/activity/purge', (req, res) => {
    const before = typeof req.body?.before === 'string' && !Number.isNaN(Date.parse(req.body.before)) ? new Date(req.body.before).toISOString() : undefined;
    res.json(deps.activity.purge(before));
  });
  r.get('/activity/export', (req, res) => {
    const events = deps.activity.list();
    const day = tehranDay();
    if (req.query.format === 'csv') {
      res.setHeader('Content-Disposition', `attachment; filename="mabda-activity-${day}.csv"`);
      return void res.type('text/csv; charset=utf-8').send(eventsCsv(events, persons()));
    }
    res.setHeader('Content-Disposition', `attachment; filename="mabda-activity-${day}.json"`);
    res.json({ format: 'mabda-activity', version: 1, exportedAt: new Date().toISOString(), people: persons(), events, errors: errors.list(2000), kpis: computeKpis(events, persons(), { clientErrors: deps.activity.clientErrorsByUser() }) });
  });

  /** how many notes the old canvas editor cut (§۹۶): two numbers, never a text, a name or an id */
  r.get('/cut-notes', (_req, res) => { res.json(countCutNotes(deps.db)); });

  /** the whole database as one file (every person's data): the owner's off-host copy */
  r.get('/backup', async (_req, res, next) => {
    try {
      if (!deps.backupDir) return void res.status(404).json({ error: { code: 'not_found', message: 'پایگاه‌داده در حافظه است؛ پشتیبانی برای دانلود نیست.' } });
      const file = await freshCopy(deps.db, deps.backupDir);
      res.download(file, `mabda-${tehranDay()}${file.endsWith(".jsonl.gz") ? ".jsonl.gz" : ".sqlite"}`, () => fs.rmSync(file, { force: true }));
    } catch (e) { next(e); }
  });
  return r;
}
