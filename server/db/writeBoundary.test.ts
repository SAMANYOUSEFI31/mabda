/**
 * One act, one write (docs/decisions §۱۳۵): an answer that is an error means nothing was stored, whatever step it stopped at.
 *
 * The check cuts every act below on purpose, once at every statement from its first write on: between two writes, and while the answer
 * is being put together after everything is written. Each cut must answer with an error AND leave every table exactly as it was. Nothing here knows how a route is built: a new step in the middle is cut too.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { createApp } from '../app.ts';
import type { AiService } from '../ai/service.ts';
import { openDatabase } from './database.ts';
import { archiveDeliverable, deleteDeliverable, removeNode, undoCreate } from './removal.ts';
import { Repo } from './repo.ts';
import { ACCOUNT_WIPE_WORDS, createDataRouter } from './routes.ts';
import { exportWorkspace } from './workspaceBackup.ts';
import type { SqlDatabase } from './sql/types.ts';
import { WRITE, dump, faulty } from './faultyDb.ts';
import { KINDS_VERSION } from '../../src/core/kinds.ts';
import { ACT_HEADER } from '../../src/core/requestOutcome.ts';
import { KIND_NAMES, WHOLE_NAMES, SpaceView } from '../../src/core/spaceView.ts';
import { WORKSTREAM_SPECS } from '../../src/core/specs.ts';
import { nodeTemplateOf } from '../../src/core/templates.ts';
import type { WorkspaceState } from '../../src/types/state.ts';
import { CHANGED_HEADER, LogView, READS_ROWS, withRows, type Changed } from '../../src/core/changeLogView.ts';
import { BOUNDARY, writeBoundary, type Boundary } from './writeBoundary.ts';

const usage = { stages: [], totals: { inputTokens: 10, cachedTokens: 0, outputTokens: 5, thinkingTokens: 0, costUsd: 0.001 } };
/** the frozen AI, answering at once: only what the routes do AFTER the answer is looked at here */
const ai = {
  extract: async () => ({ objects: [1, 2].map((i) => ({ type: 'Fact', title: `یافتهٔ ${i}`, content: `متن ${i}`, nodeId: 'business' })), usage, truncated: false, summary: 'خلاصه' }),
  judgeContradictions: async (_u: string, list: Array<{ key: string }>) => ({ results: Object.fromEntries(list.map((p) => [p.key, { conflict: true, reason: 'x' }])), usage }),
  judgeAmbiguity: async (_u: string, list: Array<{ id: string }>) => ({ judgments: Object.fromEntries(list.map((o) => [o.id, { ambiguous: true, reason: 'x' }])), usage }),
  coach: async () => ({ reply: 'x', proposals: [], usage }),
  threadTurn: async () => ({ blocks: [1, 2].map((i) => ({ id: `b${i}`, kind: 'paragraph', markdown: 'm', proposal: { type: 'Fact', title: `پیشنهاد ${i}`, content: 'c', nodeId: 'business' } })), markdown: 'm', usage }),
  threadSummary: async () => ({ summary: 's', usage }),
} as unknown as AiService;

async function boot() {
  const db = openDatabase(':memory:');
  const fault = faulty(db);
  const { app, repo } = createApp(db, { service: ai });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown, more: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method, headers: { ...more, 'x-mabda-kinds': String(KINDS_VERSION), ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
    return { status: r.status, json: await r.json() as any };
  };
  await call('POST', '/bootstrap', {});
  return { db, fault, repo, call, close: () => { server.close(); db.close(); } };
}
/**
 * Postgres answers over a link, so there the long tail of reads that puts the answer together is cut at every fourth one, and an act
 * of hundreds of statements (a backup brought back, everything erased) at wider and wider steps. SQLite cuts every statement of every act.
 */
const stepOf = (t: { db: SqlDatabase }, readsInRow: number, k: number) => (t.db.dialect === 'postgres' ? Math.max(readsInRow > 2 ? 4 : 1, k > 40 ? Math.ceil(k / 4) : 1) : 1);
type Env = Awaited<ReturnType<typeof boot>>;
const W = '/workspaces/ws_studio';
const S = { userId: 'local', workspaceId: 'ws_studio' };
type Req = [method: string, path: string, body?: unknown];

let n = 0;
const item = (t: Env, extra: Record<string, unknown> = {}) => t.repo.createObject(S, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: `مورد ${++n}`, content: `متن مورد ${n}`, nodeId: 'business', ...extra } as never);
const drafted = (t: Env) => { const o = item(t); return t.repo.updateObject(S, o.id, { content: 'متن تازه', asDraft: true }).object; };
const thought = (t: Env, kind?: string) => { const note = t.repo.createNote(S, 'business', `[فکر] چرا نه ${++n}`); const th = t.repo.listThoughts(S).find((x) => x.sourceNoteId === note.id)!; return kind ? t.repo.reclassifyThought(S, th.id, kind as never) : th; };
const output = (t: Env, used: string[] = []) => { const id = `del_${++n}`; t.repo.saveDeliverable(S, { id, workspaceId: 'ws_studio', specId: 'custom', deliverableId: 'x', title: `خروجی ${n}`, content: 'متن خروجی', usedContext: used.map((u) => ({ id: u, version: 1 })), createdAt: new Date().toISOString() } as never); return t.repo.getDeliverable(S, id)!; };

const section = (t: Env) => t.repo.createNode(S, { label: `بخش ${++n}` } as never).id;
const plain = (t: Env) => t.repo.createNote(S, 'business', `ساده ${++n}`, { asNote: true });
const metric = (t: Env) => t.repo.createMetric(S, { name: `سنجه ${++n}`, unit: 'عدد', direction: 'up' } as never);
const number = (t: Env) => t.repo.addMeasurement(S, { metricId: metric(t).id, value: ++n, source: 'manual' } as never);
const rewritten = (t: Env) => { const d = output(t); return t.repo.saveDeliverable(S, { ...d, content: 'متن دوم' }); };
const chat = (i: number) => ({ id: `chat_${i}`, workspaceId: S.workspaceId, title: 'گفتگو', messages: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
const ownSpec = (i: number) => ({ ...WORKSTREAM_SPECS[0], id: `spec_${i}` });
const ownTemplate = (t: Env) => t.repo.saveTemplate(S, 'node', `قالب ${++n}`, nodeTemplateOf(section(t), t.repo.listNodes(S), t.repo.listObjects(S)));
const selection = { nodeIds: [], facets: [], statuses: [], includeAssumptions: false };
const saved = (t: Env) => t.repo.saveSavedPack(S, { name: `درخواست ${++n}`, instruction: 'کوتاه', selection } as never);
const file = (t: Env) => t.repo.createFile(S, { name: `f${++n}.txt`, mime: 'text/plain', sizeBytes: 9, rawText: 'متن فایل برای آزمون', tokens: 5, nodeId: 'business' } as never);

/** the act, prepared just before it is cut: what it needs, and the one request */
const ACTS: Record<string, (t: Env) => Req> = {
  'A01 تأیید پیش‌نویس': (t) => { const o = drafted(t); return ['POST', `${W}/objects/${o.id}/draft/approve`, { expectedUpdatedAt: o.updatedAt }]; },
  'A02 نوشتن مستقیم روی موردی که پیش‌نویس دارد': (t) => ['PATCH', `${W}/objects/${drafted(t).id}`, { content: 'متن مستقیم', nodeId: 'business' }],
  'A02 نگه داشتن پیش‌نویس با تغییر جا': (t) => ['PATCH', `${W}/objects/${item(t).id}`, { content: 'متن تازه', asDraft: true, facets: ['قیمت'] }],
  'A03 «هنوز درست است»': (t) => ['POST', `${W}/objects/${item(t, { status: 'Needs Review' }).id}/review-accept`, {}],
  'A13 واگرد «به مبنا»': (t) => { const th = thought(t); const o = t.repo.createObject(S, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'از فکر', content: th.text, nodeId: 'business', source: { kind: 'note', thoughtId: th.id } } as never, undefined, { byHand: true }); return ['POST', `${W}/objects/${o.id}/undo-create`, {}]; },
  'A14 حذف خروجی': (t) => { const d = output(t); t.repo.saveDeliverable(S, { ...d, content: 'متن دوم' }); return ['DELETE', `${W}/deliverables/${d.id}`]; },
  'A29 ذخیرهٔ خروجی': () => ['PUT', `${W}/deliverables/del_new`, { id: 'del_new', workspaceId: 'ws_studio', specId: 'custom', deliverableId: 'x', title: 'تازه', content: 'متن', usedContext: [], createdAt: new Date().toISOString() }],
  'افزودن مورد': () => ['POST', `${W}/objects`, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'تازه', content: 'متن', nodeId: 'business' }],
  'رد پیش‌نویس': (t) => { const o = drafted(t); return ['DELETE', `${W}/objects/${o.id}/draft`, { expectedUpdatedAt: o.updatedAt }]; },
  'جایگزین کردن': (t) => ['POST', `${W}/objects/${item(t).id}/supersede`, { type: 'Fact', provenance: 'User Input', title: 'جانشین', content: 'متن', nodeId: 'business' }],
  'پیشنهاد به جای مورد': (t) => { const a = item(t); return ['POST', `${W}/objects/${item(t, { status: 'Proposed' }).id}/replace`, { replacesId: a.id }]; },
  'چند کار با یک زدن': (t) => { const o = item(t); return ['POST', `${W}/together`, { acts: [{ method: 'POST', path: '/objects', body: { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'یکی از دو', content: 'متن', nodeId: 'business' } }, { method: 'PATCH', path: `/objects/${o.id}`, body: { content: 'متن دیگر' } }] }]; },
  'وابستگی‌ها': (t) => { const a = item(t), b = item(t); return ['PUT', `${W}/objects/${a.id}/dependencies`, { dependsOn: [b.id] }]; },
  'نتیجهٔ تصمیم با مشاهده': (t) => ['POST', `${W}/objects/${item(t, { type: 'Decision' }).id}/outcome`, { text: 'خوب شد', asObservation: true }],
  'برگرداندن از بایگانی': (t) => { const o = item(t); t.repo.updateObject(S, o.id, { status: 'Archived' }); return ['POST', `${W}/objects/${o.id}/restore`, {}]; },
  'حذف برای همیشه': (t) => { const o = item(t); t.repo.updateObject(S, o.id, { status: 'Archived' }); output(t, [o.id]); return ['DELETE', `${W}/objects/${o.id}/permanent`, { confirm: true, seen: undefined }]; },
  'تناقض: این بماند': (t) => { const a = item(t), b = item(t); return ['POST', `${W}/contradictions/resolve`, { aId: a.id, bId: b.id, action: 'keep', keepId: a.id }]; },
  'تناقض: بخش‌ها جدا': (t) => { const a = item(t), b = item(t); const node = t.repo.createNode(S, { label: `بخش ${++n}` } as never); return ['POST', `${W}/contradictions/resolve`, { aId: a.id, bId: b.id, action: 'separate', moveId: b.id, nodeId: node.id }]; },
  'تناقض با فرض: این بماند': (t) => { const a = item(t); const th = thought(t, 'assumption'); t.repo.setAssumptionWork(S, th.id, { working: true }); return ['POST', `${W}/contradictions/resolve`, { aId: a.id, bId: th.id, action: 'keep', keepId: th.id }]; },
  'بوم: کشیدن کارت بازبینی': (t) => { const o = item(t, { status: 'Needs Review' }); const node = t.repo.createNode(S, { label: `بخش ${++n}` } as never); return ['POST', `${W}/canvas/decisions/move`, { objectId: o.id, lane: 'confirmed', nodeId: node.id }]; },
  'بوم: یادداشت آزاد': () => ['POST', `${W}/canvas/free/notes`, { content: 'یک خط', x: 10, y: 20 }],
  'بوم: چیدن دوباره': (t) => { for (let i = 0; i < 3; i++) t.repo.createNote(S, 'business', `یادداشت ${++n}`, { asNote: true }); return ['POST', `${W}/canvas/free/reset`, {}]; },
  'یادداشت با فکر': () => ['POST', `${W}/notes`, { nodeId: 'business', content: '[فکر] یک\n[فکر] دو' }],
  'ویرایش یادداشت': (t) => ['PATCH', `${W}/notes/${t.repo.createNote(S, 'business', `[فکر] سه ${++n}`).id}`, { content: '[فکر] چهار\n[فکر] پنج' }],
  'حذف یادداشت با فکرهایش': (t) => ['DELETE', `${W}/notes/${t.repo.createNote(S, 'business', `[فکر] شش ${++n}\n[فکر] هفت`).id}?thoughts=remove`],
  'به مبنا': (t) => ['POST', `${W}/thoughts/${thought(t).id}/promote`, { type: 'Fact' }],
  'بازنویسی فکر': (t) => ['POST', `${W}/thoughts/${thought(t).id}/revise`, { text: 'متن دیگر' }],
  'یادداشت شدن فکر': (t) => ['POST', `${W}/thoughts/${thought(t).id}/keep-as-note`, {}],
  'فکر شدن یادداشت': (t) => ['POST', `${W}/notes/${t.repo.createNote(S, 'business', `ساده ${++n}`, { asNote: true }).id}/to-thought`, {}],
  'بازبینی فرض': (t) => { const th = thought(t, 'assumption'); t.repo.setAssumptionWork(S, th.id, { working: true }); return ['POST', `${W}/thoughts/${th.id}/review`, { verdict: 'right' }]; },
  'ساختن بخش': () => ['POST', `${W}/nodes`, { label: `بخش ${++n}` }],
  'بخش از چند مورد': (t) => ['POST', `${W}/nodes/from-items`, { label: `گروه ${++n}`, objects: [item(t).id, item(t).id], notes: [], thoughts: [thought(t).id] }],
  'حذف بخش': (t) => { const node = t.repo.createNode(S, { label: `بخش ${++n}` } as never); item(t, { nodeId: node.id }); item(t, { nodeId: node.id }); return ['DELETE', `${W}/nodes/${node.id}?mode=archive`]; },
  'آوردن قالب آماده': (t) => ['POST', `${W}/start-templates/${readyTemplate}/apply`, { withSamples: true }],
  'سنجه': (t) => ['POST', `${W}/metrics`, { name: `سنجه ${++n}`, unit: 'عدد', direction: 'up', objectId: item(t).id }],
  'عدد تازه': (t) => { const m = t.repo.createMetric(S, { name: `سنجه ${++n}`, unit: 'عدد', direction: 'up' } as never); return ['POST', `${W}/measurements`, { metricId: m.id, value: 4 }]; },
  'سند وارد شده': () => ['POST', `${W}/memory/document`, { name: `سند ${++n}`, text: 'بند یک\n\nبند دو', chunks: [{ text: 'بند یک' }, { text: 'بند دو' }] }],
  'استخراج از یادداشت (پس از جواب مدل)': (t) => ['POST', `${W}/notes/${t.repo.createNote(S, 'business', `متن ${++n}`, { asNote: true }).id}/extract`, {}],
  'پیشنهاد از خروجی (پس از جواب مدل)': (t) => ['POST', `${W}/deliverables/${output(t).id}/extract`, {}],
  'حافظهٔ دیگر (پس از جواب مدل)': () => ['POST', `${W}/memory/import`, { text: 'چیزی', sourceLabel: 'Claude' }],
  'گفتگوی متمرکز (پس از جواب مدل)': () => ['POST', `${W}/threads/business/turn`, { message: 'سلام' }],
  'پایان گفتگو (پس از جواب مدل)': () => ['POST', `${W}/threads/business/finish`, { transcript: [{ role: 'user', content: 'x' }] }],
  'مربی (پس از جواب مدل)': () => ['POST', `${W}/coach`, { text: 'x' }],
  'ابهام (پس از جواب مدل)': (t) => ['POST', `${W}/gap/judge`, { objectIds: [item(t).id, item(t).id] }],
  'برچسب چند مورد با هم': (t) => ['POST', `${W}/objects/arrange`, { items: [item(t), item(t), item(t)].map((o) => ({ id: o.id, facets: ['گروه'], expectedUpdatedAt: o.updatedAt })) }],
  'واگرد حذف بخش': (t) => { const node = t.repo.createNode(S, { label: `بخش ${++n}` } as never); item(t, { nodeId: node.id }); item(t, { nodeId: node.id }); const r = removeNode(t.repo, S, node.id, { mode: 'archive' }); return ['POST', `${W}/removals/${r.removal!.id}/undo`, {}]; },
  'فکر از چند فکر': (t) => ['POST', `${W}/thoughts/derive`, { parentIds: [thought(t).id, thought(t).id], nodeId: 'business', kind: 'idea', text: 'ادامه' }],
  'خرد کردن فکر': (t) => ['POST', `${W}/thoughts/${thought(t).id}/split`, { children: [{ text: 'تکهٔ یک', kind: 'idea' }, { text: 'تکهٔ دو', kind: 'question' }] }],
  'کنار گذاشتن فکر': (t) => ['POST', `${W}/thoughts/${thought(t).id}/set-aside`, {}],
  'بخش‌بندی یادداشت': (t) => ['POST', `${W}/notes/${t.repo.createNote(S, 'business', `## بخش الف ${++n}\nمتن\n## بخش ب ${n}\nمتن`, { asNote: true }).id}/split`, {}],
  'برگرداندن یادداشت': (t) => { const note = t.repo.createNote(S, 'business', `[فکر] رفته ${++n}`); t.repo.deleteNote(S, note.id); return ['POST', `${W}/notes/restore`, { note }]; },
  'استثنا': (t) => { const node = t.repo.createNode(S, { label: `بخش ${++n}`, parentId: 'business' } as never); const a = item(t, { type: 'Constraint' }), b = item(t, { type: 'Decision', nodeId: node.id }); return ['POST', `${W}/objects/${b.id}/overrides`, { targetId: a.id, reason: 'اینجا نه' }]; },
  'بوم: وصل کردن': (t) => ['POST', `${W}/canvas/connect`, { fromId: item(t).id, toId: item(t).id, type: 'supersedes', confirmed: true }],
  'بوم: یادداشت به مبنا': (t) => ['POST', `${W}/canvas/free/notes/${t.repo.createNote(S, 'business', `روی بوم ${++n}`, { asNote: true }).id}/to-knowledge`, { type: 'Fact' }],
  'عددها از CSV': (t) => { const m = t.repo.createMetric(S, { name: `سنجه ${++n}`, unit: 'عدد', direction: 'up' } as never); return ['POST', `${W}/measurements/batch`, { entries: [{ metricId: m.id, value: 1 }, { metricId: m.id, value: 2 }] }]; },
  // one of each route that the acts above do not reach (the row test below reads the routes and asks for every one)
  'نام بخش': (t) => ['PATCH', `${W}/nodes/${section(t)}`, { label: `نام تازه ${++n}` }],
  'جابه‌جا کردن بخش': (t) => ['POST', `${W}/nodes/${section(t)}/move`, { parentId: section(t), index: 0 }],
  'بستن واگرد بخش': (t) => ['DELETE', `${W}/removals/${removeNode(t.repo, S, section(t), { mode: 'archive' }).removal!.id}`],
  'بایگانی خروجی': (t) => ['POST', `${W}/deliverables/${output(t).id}/archive`, {}],
  'برگرداندن خروجی': (t) => { const d = output(t); archiveDeliverable(t.repo, S, d.id); return ['POST', `${W}/deliverables/${d.id}/restore`, {}]; },
  'مرور هفته': () => ['POST', `${W}/weekly-review/done`, {}],
  'بوم: ستون‌ها از نو': (t) => { t.repo.setRank(S, item(t).id, 5, 'confirmed'); return ['POST', `${W}/canvas/decisions/reset`, {}]; },
  'بوم: جای یادداشت': (t) => ['PUT', `${W}/canvas/free/items/${plain(t).id}`, { x: 3, y: 4 }],
  'بوم: برداشتن یادداشت': (t) => { const n = plain(t); t.repo.saveCanvasItem(S, 'free', `note:${n.id}`, { x: 1, y: 2 }); return ['DELETE', `${W}/canvas/free/items/${n.id}`]; },
  'بوم: گذاشتن کارت': (t) => ['PUT', `${W}/canvas/free/objects/${item(t).id}`, { x: 3, y: 4 }],
  'بوم: برداشتن کارت': (t) => { const o = item(t); t.repo.saveCanvasItem(S, 'free', `obj:${o.id}`, { x: 1, y: 2 }); return ['DELETE', `${W}/canvas/free/objects/${o.id}`]; },
  'برداشتن استثنا': (t) => { const node = t.repo.createNode(S, { label: `بخش ${++n}`, parentId: 'business' } as never); const a = item(t, { type: 'Constraint' }), b = item(t, { type: 'Decision', nodeId: node.id }); t.repo.setOverride(S, b.id, a.id, { reason: 'اینجا نه' } as never); return ['POST', `${W}/objects/${b.id}/overrides/remove`, { targetId: a.id }]; },
  'بردن یادداشت به بخش دیگر': (t) => ['POST', `${W}/notes/${t.repo.createNote(S, 'business', `[فکر] جابه‌جا ${++n}`).id}/move-node`, { nodeId: section(t) }],
  'نوع فکر': (t) => ['POST', `${W}/thoughts/${thought(t).id}/reclassify`, { kind: 'question' }],
  'فکر شدن بخش': (t) => ['POST', `${W}/thoughts/${thought(t, 'question').id}/resolve`, { nodeId: section(t) }],
  'واگرد فکر شدن یادداشت': (t) => { const was = plain(t); return ['POST', `${W}/notes/${was.id}/to-thought/undo`, { note: was, thoughtId: t.repo.noteToThought(S, was.id).thought.id }]; },
  'باز کردن فکر': (t) => { const th = thought(t); t.repo.setAsideThought(S, th.id); return ['POST', `${W}/thoughts/${th.id}/reopen`, {}]; },
  'تکیه‌گاه تصمیم باز': (t) => ['PUT', `${W}/thoughts/${thought(t, 'open_decision').id}/dependencies`, { dependsOn: [item(t).id] }],
  'یادداشت تصمیم باز': (t) => { const p = thought(t); const d = t.repo.deriveThought(S, { parentIds: [p.id], nodeId: 'business', kind: 'open_decision', text: `کدام؟ ${++n}` }).thought; return ['POST', `${W}/thoughts/${d.id}/decision-note`, {}]; },
  'روی فرض کار می‌کنم': (t) => ['POST', `${W}/thoughts/${thought(t, 'assumption').id}/working`, { working: true, reviewBy: '2027-01-10' }],
  'نشست فکر': (t) => ['PUT', `${W}/thoughts/${thought(t).id}/session`, { session: { sources: [{ kind: 'object', id: item(t).id, version: 1 }], draft: 'تا این‌جا' }, seen: null }],
  'فکر دربارهٔ چه': (t) => ['POST', `${W}/thoughts/${thought(t).id}/about`, { targets: [{ kind: 'object', id: item(t).id }] }],
  'ویرایش سنجه': (t) => ['PUT', `${W}/metrics/${metric(t).id}`, { unit: 'نفر' }],
  'بایگانی سنجه': (t) => ['POST', `${W}/metrics/${metric(t).id}/archive`, {}],
  'برگرداندن سنجه': (t) => { const m = metric(t); t.repo.archiveMetric(S, m.id); return ['POST', `${W}/metrics/${m.id}/restore`, {}]; },
  'عددها از متن': (t) => { const m = metric(t); return ['POST', `${W}/measurements/csv`, { text: `${m.name},5,2026-12-01\n${m.name},6,2026-12-02` }]; },
  'تأیید عدد': (t) => { const m = number(t); t.db.prepare("UPDATE measurements SET status = 'Proposed' WHERE id = ?").run(m.id); return ['POST', `${W}/measurements/${m.id}/confirm`, {}]; },
  'حذف عدد': (t) => ['DELETE', `${W}/measurements/${number(t).id}`],
  'برگرداندن عدد': (t) => { const m = number(t); t.repo.removeMeasurement(S, m.id); return ['POST', `${W}/measurements/restore`, { measurement: m }]; },
  'پاک کردن نسخه‌های قبلی': (t) => ['DELETE', `${W}/versions/output/${rewritten(t).id}`],
  'برگرداندن نسخه‌های قبلی': (t) => { const d = rewritten(t); return ['POST', `${W}/versions/output/${d.id}`, { versions: t.repo.clearTextVersions(S, 'output', d.id) }]; },
  'دفتر هزینه': () => ['POST', `${W}/ledger`, { id: `led_${++n}`, workspaceId: S.workspaceId, timestamp: new Date().toISOString(), action: 'آزمون', mode: 'chat', inputTokens: 1, cachedTokens: 0, outputTokens: 1, thinkingTokens: 0, costUsd: 0 }],
  'گفتگو': () => ['PUT', `${W}/sessions/chat_${++n}`, chat(n)],
  'حذف گفتگو': (t) => ['DELETE', `${W}/sessions/${t.repo.saveSession(S, chat(++n) as never).id}`],
  'جریان کار خودم': () => ['PUT', `${W}/specs/spec_${++n}`, ownSpec(n)],
  'تناقض (پس از جواب مدل)': (t) => { const a = item(t), b = item(t); t.repo.setDependencies(S, a.id, [b.id]); return ['POST', `${W}/contradictions/judge`, {}]; },
  'حذف قالب خودم': (t) => ['DELETE', `/templates/${ownTemplate(t)}`],
  'برگرداندن قالب خودم': (t) => { const id = ownTemplate(t), template = t.repo.listTemplates('local').find((x) => x.id === id)!; t.repo.deleteTemplate('local', template.id); return ['POST', `${W}/templates/restore`, { template }]; },
  'ساختن قالب از بخش': (t) => ['POST', `${W}/templates`, { kind: 'node', sourceId: section(t), name: `قالب ${++n}` }],
  'آوردن قالب خودم': (t) => ['POST', `${W}/templates/${ownTemplate(t)}/apply`, {}],
  'درخواست ذخیره‌شده': () => ['POST', `${W}/saved-packs`, { name: `درخواست ${++n}`, instruction: 'کوتاه', selection }],
  'ویرایش درخواست ذخیره‌شده': (t) => ['PUT', `${W}/saved-packs/${saved(t).id}`, { name: `نام ${++n}`, instruction: 'بلند', selection }],
  'حذف درخواست ذخیره‌شده': (t) => ['DELETE', `${W}/saved-packs/${saved(t).id}`],
  'برگرداندن درخواست ذخیره‌شده': (t) => { const pack = saved(t); t.repo.deleteSavedPack(S, pack.id); return ['POST', `${W}/saved-packs/restore`, { pack }]; },
  'کپی درخواست ذخیره‌شده': (t) => { item(t); return ['POST', `${W}/saved-packs/${saved(t).id}/copy`, {}]; },
  'بسته': () => ['POST', `${W}/packs`, {}],
  'درخواست برای AI': (t) => { item(t); return ['POST', `${W}/ai-requests`, { kind: 'question', request: `چه کنم؟ ${++n}`, record: true }]; },
  'خواندن فایل (پس از جواب مدل)': (t) => ['POST', `${W}/files/${file(t).id}/process`, {}],
  'جابه‌جا کردن فایل': (t) => ['POST', `${W}/files/${file(t).id}/move`, { nodeId: section(t) }],
  'حذف فایل': (t) => ['DELETE', `${W}/files/${file(t).id}`],
  'حذف نمونه‌ها': (t) => { item(t, { provenance: 'Sample', isSample: true }); return ['POST', `${W}/samples/delete`, {}]; },
  'فرستادن فایل': () => { const f = new FormData(); f.append('nodeId', 'business'); f.append('file', new Blob(['متن فایل برای آزمون']), 'a.txt'); return ['POST', `${W}/files`, f]; },
  'بازگرداندن پشتیبان یک فضا': (t) => ['POST', '/backup/restore', { backup: exportWorkspace(t.repo, S, new Date()) }],
  'فضای تازه': () => ['PUT', '/workspaces/ws_cut', { id: 'ws_cut', name: 'فضای تازه', slug: 'cut', type: 'project', createdAt: new Date().toISOString(), startTemplate: readyTemplate }],
  'بایگانی فضا': () => ['POST', `${W}/archive`, { archive: true }],
  'حذف فضا': (t) => ['DELETE', W, { confirmName: t.repo.getWorkspace('local', 'ws_studio')!.name }],
  'پاک کردن همه‌چیز': () => ['POST', '/account/delete-all', { confirm: ACCOUNT_WIPE_WORDS }],
};
/** what these answer is worked out and shown, and nothing is stored: there is no write to cut, and the page stays as it was */
const LOOKS: Record<string, (t: Env) => Req> = {
  'پیش‌نمایش سند': () => ['POST', `${W}/memory/document/preview`, { text: 'بند یک\n\nبند دو' }],
  'پیش‌نمایش درخواست': (t) => { item(t); return ['POST', `${W}/saved-packs/preview`, { instruction: 'کوتاه', selection }]; },
  'خواندن جواب AI': () => ['POST', `${W}/imports/parse`, { text: '## تصمیم\nمتن جواب' }],
};
/** changing routes on no one space: what they do reaches the page by its own reading of the space, not by rows */
const ON_NO_SPACE = ['POST /account/delete-all', 'POST /backup/restore', 'POST /bootstrap', 'POST /demo/life/reset', 'POST /demo/reset', 'POST /usage', 'DELETE /templates/:id'];
const { ALL_START_TEMPLATES } = await import('../../src/core/spaceTemplates.ts');
const { BLANK_START } = await import('../../src/core/specs.ts');
const readyTemplate = ALL_START_TEMPLATES.find((x) => x.id !== BLANK_START.id)!.id;

test('cut at any step, an act that answers with an error has stored nothing', async (tc) => {
  const t = await boot();
  const quiet = console.error; console.error = () => undefined; // each cut is reported to the owner's log, as a real fault would be
  try {
    for (const [name, prepare] of Object.entries(ACTS)) {
      if (name === 'خواندن فایل (پس از جواب مدل)') continue; // it says on the file itself that it failed, on purpose (server/files/files.test.ts)
      await tc.test(name, async () => {
        const req = prepare(t);
        if (req[1].endsWith('/permanent')) (req[2] as Record<string, unknown>).seen = (await t.call('GET', req[1].replace('/permanent', '/purge-impact'))).json.impact.seen;
        const before = dump(t.db);
        const left: string[] = [];
        let k = 1;
        for (let readsInRow = 0; !left.length; k += stepOf(t, readsInRow, k)) {
          t.fault.cut(k);
          const r = await t.call(...req);
          const fired = t.fault.off();
          if (!fired || r.status < 400) { assert.equal(r.status, 200, `the uncut act works: ${JSON.stringify(r.json).slice(0, 300)}`); break; }
          readsInRow = WRITE.test(fired) ? 0 : readsInRow + 1;
          const now = dump(t.db);
          const changed = Object.keys(before).filter((x) => JSON.stringify(before[x]) !== JSON.stringify(now[x]));
          if (changed.length) left.push(`cut at statement ${k} («${fired}»): answered ${r.status} but changed ${changed.join(', ')}`);
        }
        assert.deepEqual(left, []);
        assert.ok(k > 1, 'the act writes something, so there was something to cut');
      });
    }
  } finally { console.error = quiet; t.close(); }
});

test('every act says what it did to the change log: the log before with what it says is the log after (§۱۴۰)', async (tc) => {
  const t = await boot();
  const read = () => t.repo.listChanges(S);
  try {
    for (const [name, prepare] of Object.entries(ACTS)) {
      await tc.test(name, async () => {
        const req = prepare(t);
        if (req[1].endsWith('/permanent')) (req[2] as Record<string, unknown>).seen = (await t.call('GET', req[1].replace('/permanent', '/purge-impact'))).json.impact.seen;
        const before = read();
        const r = await t.call(...req);
        assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200));
        const wid = /^\/workspaces\/([^/?]+)/.exec(req[1])?.[1];
        assert.equal(r.json.changed?.workspaceId, wid, 'the space of the address, and none for an act on no one space');
        if (wid !== S.workspaceId) return;
        const { log } = r.json.changed as Changed;
        if (log === 'reread') return assert.ok(REREADS.includes(name), 'the whole log is sent again: only where older rows are changed or taken away');
        assert.deepEqual(withRows(before, log), t.repo.getWorkspace('local', S.workspaceId) ? read() : before);
      });
    }
  } finally { t.close(); }
});
/** these answers name the rows that are the act's own (what it made, the versions its «واگرد» needs), not a list of the space */
const OWN: Record<string, string[]> = { 'سند وارد شده': ['notes', 'thoughts', 'nodes'], 'برچسب چند مورد با هم': ['objects'], 'خواندن فایل (پس از جواب مدل)': ['workspace'] };
/** what the page holds after an act, with no reading of its own: the space it had, and what the answer says (the same code as the page's) */
test('every route that can change a space: the page after its answer is the page a fresh full reading gives, in the same order (§۱۵۵)', async (tc) => {
  const t = await boot();
  const state = async (): Promise<WorkspaceState> => (await t.call('GET', `${W}/state`)).json;
  /** everything but the log, which has its own test above, what is computed from the lists, the number of the reading, and a mark no page reads */
  const page = ({ changes: _c, seq: _s, stale: _computed, weeklyReviewAt: _unread, ...rest }: WorkspaceState & { weeklyReviewAt?: unknown }) => rest;
  const reached = new Set<string>();
  const { router } = createDataRouter({ repo: t.repo, ai });
  const routes = (router as unknown as { stack: Array<{ route?: { path: string; stack: Array<{ method: string }> } }> }).stack.filter((l) => l.route).map((l) => ({ method: l.route!.stack.at(-1)!.method.toUpperCase(), path: l.route!.path })).filter((r) => r.method !== 'GET');
  /** the first route that takes this address, as Express picks it */
  const routeOf = ([method, address]: Req) => { const at = address.split('?')[0].split('/'); const hit = routes.find((x) => x.method === method && x.path.split('/').length === at.length && x.path.split('/').every((p, i) => p.startsWith(':') || p === at[i])); return hit && `${hit.method} ${hit.path}`; };
  const kept = Object.keys({ ...LOOKS, ...ACTS });
  try {
    // the looks first: some of the last acts take the space away
    for (const name of kept) {
      await tc.test(name, async () => {
        const req = ({ ...LOOKS, ...ACTS })[name](t);
        reached.add(routeOf(req)!);
        if (req[1].endsWith('/permanent')) (req[2] as Record<string, unknown>).seen = (await t.call('GET', req[1].replace('/permanent', '/purge-impact'))).json.impact.seen;
        const view = new SpaceView();
        if (!t.repo.getWorkspace('local', S.workspaceId)) return void assert.equal((await t.call(req[0], req[1], req[2])).status, 200); // the act before took the space away
        const was = await state();
        const before = view.read(was, was.seq);
        const r = await t.call(req[0], req[1], req[2], { [CHANGED_HEADER]: READS_ROWS });
        assert.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200));
        const space = (r.json.changed as Changed | undefined)?.space;
        if (!space) return assert.ok(['بازگرداندن پشتیبان یک فضا', 'حذف قالب خودم', 'فضای تازه', 'حذف فضا', 'پاک کردن همه‌چیز'].includes(name), 'only an act on no space, on another one, or that takes the space away');
        view.add(space);
        if (space.workspaceId !== S.workspaceId) return;
        const after = view.withAct(before, space)!, fresh = new SpaceView().read(await state());
        assert.deepEqual(page(after), page(fresh));
        assert.deepEqual(page(view.read(was, was.seq)), page(after), 'an older reading that comes late gets the act back');
        if (LOOKS[name]) assert.deepEqual(page(after), page(before), 'nothing was stored');
        // no list of the space beside the rows: it would be read and sent for nothing, and a handler could put it over something newer
        const said = r.json as Record<string, unknown>, now = { ...fresh, ...fresh.canvas } as unknown as Record<string, unknown[]>;
        assert.deepEqual([...KIND_NAMES, ...WHOLE_NAMES, 'canvas', 'stale', 'changes', 'state'].filter((k) => said[k] !== undefined && !OWN[name]?.includes(k)), [], 'the lists of an answer go under `state` in its route, for pages opened before §۱۵۵');
        for (const k of OWN[name] ?? []) if (k !== 'workspace' && Array.isArray(said[k])) for (const row of said[k] as Array<{ id: string }>) assert.deepEqual(row, (now[k] as Array<{ id: string }>).find((x) => x.id === row.id), `the answer's own «${k}»`);
        // and the one row it answers with is the row as it is stored
        for (const [one, k] of [['object', 'objects'], ['note', 'notes'], ['thought', 'thoughts'], ['node', 'nodes'], ['metric', 'metrics'], ['measurement', 'measurements'], ['deliverable', 'deliverables'], ['session', 'sessions'], ['spec', 'specs'], ['file', 'files']] as const) {
          const row = said[one] as { id: string } | undefined, held = row && (now[k] as Array<{ id: string }>).find((x) => x.id === row.id);
          if (held) assert.deepEqual(row, held, `the answer's own «${one}»`);
        }
      });
    }
    await tc.test('no route is left out', () => {
      const missing = routes.map((r) => `${r.method} ${r.path}`).filter((r) => !reached.has(r) && !ON_NO_SPACE.includes(r));
      assert.deepEqual(missing, [], 'a new changing route needs a line in ACTS (or in LOOKS when it stores nothing)');
    });
  } finally { t.close(); }
});
test('a page opened before §۱۴۰ still gets the whole log where it always did; a page that reads `changed` is not sent it twice', async () => {
  const t = await boot();
  try {
    const arrange = () => { const o = item(t); return { items: [{ id: o.id, facets: ['گروه'], expectedUpdatedAt: o.updatedAt }] }; };
    const old = await t.call('POST', `${W}/objects/arrange`, arrange());
    assert.deepEqual(old.json.changes, t.repo.listChanges(S));
    const now = await t.call('POST', `${W}/objects/arrange`, arrange(), { [CHANGED_HEADER]: '1' });
    assert.equal(now.json.changes, undefined);
    assert.equal(now.json.changed.log.length, 1);
  } finally { t.close(); }
});
test('a page opened before §۱۵۵ gets its lists as it always did and is told no rows; a new page is told them', async () => {
  const t = await boot();
  try {
    const add = (header: Record<string, string>) => t.call('POST', `${W}/objects`, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: `مورد ${++n}`, content: 'متن', nodeId: 'business' }, header);
    const [none, one, two] = [await add({}), await add({ [CHANGED_HEADER]: '1' }), await add({ [CHANGED_HEADER]: READS_ROWS })];
    for (const r of [none, one]) { assert.ok(r.json.relationships && r.json.object && r.json.thoughts, 'what it reads is there'); assert.equal(r.json.changed.space, undefined); }
    assert.deepEqual(two.json.changed.space.kinds.objects.rows.map((o: { id: string }) => o.id), [two.json.object.id]);
  } finally { t.close(); }
});

test('the same request sent again after a lost answer says the same rows, and the page shows them once; a change made elsewhere meanwhile stays to be read (§۱۳۵, §۱۴۰)', async () => {
  const t = await boot();
  try {
    const view = new LogView();
    const whole = () => view.read(view.asking(S.workspaceId), t.repo.listChanges(S));
    whole();
    const mine = item(t), hers = item(t);
    whole();
    // another tab or phone changes one item; this page is not told
    await t.call('PATCH', `${W}/objects/${hers.id}`, { content: 'از گوشی' });
    const press = () => t.call('PATCH', `${W}/objects/${mine.id}`, { content: 'از این‌جا' }, { [ACT_HEADER]: 'act_same_press', [CHANGED_HEADER]: '1' });
    const first = await press(), again = await press();
    assert.deepEqual(again.json.changed, first.json.changed);
    const had = view.now.length;
    for (const r of [first, again]) view.add(S.workspaceId, r.json.changed.log);
    assert.equal(view.now.length, had + 1, 'once, not twice');
    assert.ok(!view.now.some((c) => c.objectId === hers.id && c.kind === 'edited'), 'the answer claims nothing about the other change');
    assert.deepEqual(whole(), t.repo.listChanges(S), 'the next reading has both, in the order they happened');
  } finally { t.close(); }
});
const REREADS = ['حذف برای همیشه', 'A13 واگرد «به مبنا»'];

test('the change log is written in one file only, so no act can change it without saying so (§۱۴۰)', () => {
  const root = new URL('../', import.meta.url);
  const bare = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .filter((f) => readFileSync(new URL(f, root), 'utf8').split('\n').some((l) => /(INSERT( OR \w+)? INTO|UPDATE|DELETE FROM) context_changes\b/.test(l) && !l.includes('rewriteChanges(')));
  // the other two run before the server answers anyone: they build the table, and move old rows
  assert.deepEqual(bare.sort(), ['db/assumptionMove.ts', 'db/deadEffect.ts', 'db/migrations.ts', 'db/repo/changes.ts']);
});

test('every changing route is behind the boundary, and the ones that wait for something outside are these', () => {
  const db = openDatabase(':memory:');
  try {
    const { router } = createDataRouter({ repo: new Repo(db), ai });
    type Layer = { route?: { path: string; stack: Array<{ method: string; handle: { [BOUNDARY]?: Boundary } }> } };
    const kinds = (router as unknown as { stack: Layer[] }).stack.filter((l) => l.route).map((l) => {
      const last = l.route!.stack.at(-1)!;
      return { name: `${last.method.toUpperCase()} ${l.route!.path}`, method: last.method, kind: last.handle[BOUNDARY] };
    }).filter((r) => r.method !== 'get');
    assert.ok(kinds.length > 80, 'the routes were read');
    assert.deepEqual(kinds.filter((r) => !r.kind).map((r) => r.name), [], 'a changing route outside the boundary: pass its handler through `wrap`');
    // these cannot be one transaction from end to end (a file is read, a model answers). Adding one here is a decision: what it stores
    // after the wait goes in one `repo.transaction` with the answer, and it gets a row in ACTS above
    assert.deepEqual(kinds.filter((r) => r.kind === 'waits-outside').map((r) => r.name).sort(), WAITS_OUTSIDE);
  } finally { db.close(); }
});

test('an async handler cannot be passed to the one-write boundary', () => {
  const db = openDatabase(':memory:');
  try { assert.throws(() => writeBoundary(new Repo(db)).wrap(async (_q, res) => { res.json({}); }), /wrapAsync/); } finally { db.close(); }
});

test('the acts are whole for a caller outside a route too (a seed, a script)', () => {
  const db = openDatabase(':memory:');
  const fault = faulty(db);
  const repo = new Repo(db);
  repo.saveWorkspace(S.userId, { id: S.workspaceId, name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const nodeId = repo.listNodes(S)[0].id;
  const make = (extra = {}) => repo.createObject(S, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: `م ${++n}`, content: 'متن', nodeId, ...extra } as never);
  const acts: Record<string, () => () => unknown> = {
    approveDraft: () => { const o = repo.updateObject(S, make().id, { content: 'تازه', asDraft: true }).object; return () => repo.approveDraft(S, o.id); },
    'direct edit over a draft': () => { const o = repo.updateObject(S, make().id, { content: 'تازه', asDraft: true }).object; return () => repo.updateObject(S, o.id, { content: 'مستقیم' }); },
    acceptReview: () => { const o = make({ status: 'Needs Review' }); return () => repo.acceptReview(S, o.id); },
    undoCreate: () => { const o = make(); return () => undoCreate(repo, S, o.id); },
    deleteDeliverable: () => { repo.saveDeliverable(S, { id: `d${++n}`, workspaceId: S.workspaceId, specId: 'custom', deliverableId: 'x', title: 'خ', content: 'متن', usedContext: [], createdAt: '2026-12-28T00:00:00Z' } as never); const id = `d${n}`; return () => deleteDeliverable(repo, S, id); },
  };
  try {
    for (const [name, prepare] of Object.entries(acts)) {
      const act = prepare();
      const before = dump(db);
      let cuts = 0;
      for (let k = 1; ; k++) {
        fault.cut(k);
        let threw = false;
        try { act(); } catch { threw = true; }
        if (!fault.off()) break;
        if (threw) { cuts++; assert.deepEqual(dump(db), before, `${name}: cut at ${k}`); }
      }
      assert.ok(cuts > 0, name);
    }
  } finally { db.close(); }
});

test('a refused edit leaves the waiting draft alone (A02)', async () => {
  const t = await boot();
  try {
    const o = drafted(t);
    const r = await t.call('PATCH', `${W}/objects/${o.id}`, { content: 'متن مستقیم', nodeId: 'there-is-no-such-section' });
    assert.ok(r.status >= 400 && r.status < 500, String(r.status));
    assert.deepEqual(t.repo.getObject(S, o.id)!.draft, o.draft);
  } finally { t.close(); }
});

test('a decision on a draft says which draft: an older one is refused, and so is one that does not say (A04)', async () => {
  const t = await boot();
  try {
    const first = drafted(t);
    const second = t.repo.updateObject(S, first.id, { content: 'پیش‌نویس زبانهٔ دیگر', asDraft: true, expectedUpdatedAt: first.updatedAt } as never).object;
    for (const [method, path] of [['POST', `${W}/objects/${first.id}/draft/approve`], ['DELETE', `${W}/objects/${first.id}/draft`]]) {
      assert.equal((await t.call(method, path, {})).status, 400);
      assert.equal((await t.call(method, path, { expectedUpdatedAt: first.updatedAt })).status, 409);
    }
    assert.deepEqual(t.repo.getObject(S, first.id)!.draft, second.draft);
    assert.equal((await t.call('POST', `${W}/objects/${first.id}/draft/approve`, { expectedUpdatedAt: second.updatedAt })).status, 200);
    assert.equal(t.repo.getObject(S, first.id)!.content, 'پیش‌نویس زبانهٔ دیگر');
  } finally { t.close(); }
});

test('cleaning after a permanent delete comes after the commit, and its failure is not the delete’s (A16)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mabda-erase-'));
  const db = openDatabase(process.env.MABDA_TEST_DATABASE_URL ? ':memory:' : join(dir, 'm.sqlite'));
  const { app, repo } = createApp(db, { service: ai });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() as any }; };
  const erase = async () => {
    const o = repo.createObject(S, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'پاک‌شدنی', content: SECRET, nodeId: 'business' } as never);
    repo.updateObject(S, o.id, { status: 'Archived' });
    const seen = (await (await fetch(`${base}${W}/objects/${o.id}/purge-impact`)).json() as any).impact.seen;
    const r = await call('DELETE', `${W}/objects/${o.id}/permanent`, { confirm: true, seen });
    return { ...r, gone: !repo.getObjectAny(S, o.id) };
  };
  const quiet = console.error; console.error = () => undefined;
  try {
    await call('POST', '/bootstrap', {});
    if (db.dialect === 'sqlite') {
      assert.equal((await erase()).status, 200);
      const words = Buffer.from(SECRET);
      for (const f of ['m.sqlite', 'm.sqlite-wal']) assert.ok(!readFileSync(join(dir, f)).includes(words), `the words are still in ${f}`);
      // someone is reading the old pages (a backup being copied): cleaning has to wait
      const reader = new Database(join(dir, 'm.sqlite'));
      reader.exec('BEGIN'); reader.prepare('SELECT COUNT(*) FROM context_objects').get();
      const r = await erase();
      reader.close();
      assert.equal(r.status, 200); assert.ok(r.gone);
    } else {
      const query = (db as unknown as { query: (s: string, p?: unknown[]) => unknown }).query.bind(db);
      const ran: string[] = [];
      let refuse = false;
      (db as unknown as { query: unknown }).query = (sql: string, p?: unknown[]) => { if (/^VACUUM/.test(sql)) { ran.push(sql); if (refuse) throw new Error('canceling statement due to lock timeout'); } return query(sql, p); };
      assert.equal((await erase()).status, 200);
      assert.ok(ran.some((s) => s.includes('"context_objects"')), 'the table was rewritten');
      refuse = true;
      const r = await erase();
      assert.equal(r.status, 200); assert.ok(r.gone);
    }
    // the owner hears of it, the person was told the truth: it is deleted
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM client_errors WHERE name = 'EraseDelayed'").get() as { n: number }).n, 1);
  } finally { console.error = quiet; server.closeAllConnections(); server.close(); db.close(); rmSync(dir, { recursive: true, force: true }); }
});
const SECRET = 'جملهٔ یکتای پاک‌شدنی ۷۷۱۲';
const WAITS_OUTSIDE = [
  'POST /bootstrap',
  'POST /demo/life/reset',
  'POST /workspaces/:wid/coach',
  'POST /workspaces/:wid/contradictions/judge',
  'POST /workspaces/:wid/deliverables/:id/extract',
  'POST /workspaces/:wid/files',
  'POST /workspaces/:wid/files/:id/process',
  'POST /workspaces/:wid/gap/judge',
  'POST /workspaces/:wid/imports/parse',
  'POST /workspaces/:wid/memory/document/preview',
  'POST /workspaces/:wid/memory/import',
  'POST /workspaces/:wid/notes/:id/extract',
  'POST /workspaces/:wid/threads/:nodeId/finish',
  'POST /workspaces/:wid/threads/:nodeId/turn',
];

test('a route that waits outside stores through `store`, so its act is remembered with it', () => {
  // these need no key: the same request again leaves the same thing (the first run, a sample built again), or stores nothing of hers
  const NO_KEY = ['/bootstrap', '/demo/life/reset', '/workspaces/:wid/imports/parse', '/workspaces/:wid/memory/document/preview'];
  const dir = new URL('./routes/', import.meta.url);
  const bare: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) for (const part of readFileSync(new URL(f, dir), 'utf8').split(/\n(?= {2}on\()/)) {
    const path = /^ {2}on\('\w+ ([^']+)'.*wrapAsync\(async/.exec(part)?.[1];
    if (path && !/\bstore\(|, store\)/.test(part)) bare.push(path);
    if (path) assert.ok(!part.includes('repo.transaction('), `${path}: a transaction beside \`store\` does not remember the act`);
  }
  assert.deepEqual(bare.sort(), NO_KEY);
});

test('a group is weighed once: labelling many items does not weigh the whole space for each', () => {
  const db = openDatabase(':memory:');
  const repo = new Repo(db);
  repo.saveWorkspace(S.userId, { id: S.workspaceId, name: 'آزمون', createdAt: '2026-12-28T00:00:00Z' } as never);
  const nodeId = repo.listNodes(S)[0].id;
  const ids = Array.from({ length: 12 }, (_, i) => repo.createObject(S, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: `م ${i}`, content: 'متن', nodeId } as never).id);
  let whole = 0;
  const list = repo.listObjects.bind(repo);
  repo.listObjects = ((...a: Parameters<typeof list>) => { whole++; return list(...a); }) as typeof repo.listObjects;
  const cost = (k: number) => { whole = 0; repo.withImpact(S, () => { for (const id of ids.slice(0, k)) repo.updateObject(S, id, { facets: [`ب${whole}${k}`] }); return null; }); return whole; };
  try { const one = cost(1), all = cost(12); assert.ok(one > 0); assert.ok(all - one <= 11, `one item reads the space ${one} times, twelve ${all}`); } finally { db.close(); }
});

/** each field of what the page sends, once left out and once of another kind */
const spoilt = (body: Record<string, unknown>): Array<[string, Record<string, unknown>]> => Object.keys(body).flatMap((k) => {
  const { [k]: was, ...rest } = body;
  const wrong = [null, 7, 'x', [7], { x: 1 }].filter((v) => (Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v) !== (Array.isArray(was) ? 'list' : typeof was));
  return [[`بی ${k}`, rest], ...wrong.map((v): [string, Record<string, unknown>] => [`${k}: ${JSON.stringify(v)}`, { ...body, [k]: v }])];
});
test('a request that lost a field or carries another kind of thing is a refusal, never a fault, and a refusal stores nothing (§۱۵۶)', async () => {
  const quiet = console.error; console.error = () => undefined;
  const wrong: string[] = [];
  try {
    for (const [name, prepare] of Object.entries({ ...ACTS, ...LOOKS })) {
      const t = await boot();
      const [, , sample] = prepare(t);
      if (sample && !(sample instanceof FormData)) for (const i of spoilt(sample as Record<string, unknown>).keys()) {
        const [method, path, body] = prepare(t);
        const [what, sent] = spoilt(body as Record<string, unknown>)[i] ?? [];
        if (!sent) continue;
        const before = dump(t.db);
        const r = await t.call(method, path, sent);
        if (r.status >= 500) wrong.push(`${name} | ${what}: ${r.status}`);
        else if (r.status >= 400 && JSON.stringify(before) !== JSON.stringify(dump(t.db))) wrong.push(`${name} | ${what}: refused, but something was stored`);
        if (r.status < 400 && /^(DELETE \/workspaces\/ws_studio$|POST \/account)/.test(`${method} ${path}`)) break;
      }
      t.close();
    }
  } finally { console.error = quiet; }
  assert.deepEqual(wrong, []);
});
test('a request the table turns away is reported by its act and its field, never by what stood in it, also from inside a list (§۱۵۶)', async () => {
  const quiet = console.error; console.error = () => undefined;
  const t = await boot();
  try {
    const at = '/workspaces/ws_studio';
    const alone = await t.call('PATCH', `${at}/notes/n1`, { content: { secret: 'راز من' } });
    const listed = await t.call('POST', `${at}/together`, { acts: [{ method: 'POST', path: '/notes', body: { nodeId: 'x', content: ['راز من'] } }] });
    for (const r of [alone, listed]) { assert.equal(r.status, 400); assert.match(r.json.error.message, /ذخیره نشد.*کپی.*صفحه را تازه کن/); }
    assert.equal(listed.json.error.act, 0);
    assert.equal((await t.call('POST', `${at}/objects/arrange`, { items: [{ id: ['راز من'] }] })).status, 400);
    const said = t.db.prepare('SELECT * FROM client_errors').all() as Array<{ message: string }>;
    assert.deepEqual(said.map((r) => r.message).sort(), ['PATCH request of another shape: content', 'POST request of another shape: content', 'POST request of another shape: items_id']);
    assert.doesNotMatch(JSON.stringify(said), /راز/);
  } finally { console.error = quiet; t.close(); }
});
