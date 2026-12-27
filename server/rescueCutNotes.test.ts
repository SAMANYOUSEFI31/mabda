/** The rescue on a realistic copy (decisions §۹۶): the real daily backups of a live database with several people, then a run. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SqliteDatabase } from './db/sql/sqlite.ts';
import { PostgresDatabase } from './db/sql/postgres.ts';
import { writeDump } from './db/sql/dump.ts';
import type { SqlDatabase } from './db/sql/types.ts';
import { migrate } from './db/migrations.ts';
import { Repo } from './db/repo.ts';
import { deleteWorkspace, purgeImpact, purgeObject, wipeUser } from './db/removal.ts';
import { dailyBackup, listBackups } from './backup.ts';
import { cardExtractThen } from './cutNotes.ts';
import { cutProof, rescueAtStart, rescueCutNotes, RESCUE_UNTIL } from './rescueCutNotes.ts';

const prose = (tag: string, n = 160) => Array.from({ length: n }, (_, i) => `${tag}${i}${i % 12 === 11 ? '\n' : ''}`).join(' ');
const NOW = new Date('2026-12-26T08:00:00Z');
const PG = process.env.MABDA_TEST_DATABASE_URL?.trim();
const ENGINES: Array<[string, (() => SqlDatabase) | undefined]> = [
  ['SQLite backups', () => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-live-')), 'live.sqlite'); const db = SqliteDatabase.open(f); migrate(db); return db; }],
  ['Postgres dumps', PG ? () => { const db = new PostgresDatabase(PG, { schema: `r_${crypto.randomBytes(5).toString('hex')}` }); migrate(db); return db; } : undefined],
];
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mabda-rescue-'));
const hashes = (dir: string) => Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')]));
const earlier = (db: SqlDatabase) => Object.fromEntries((db.prepare('SELECT note_id, content, backup_day, proof FROM note_earlier_texts').all() as Array<{ note_id: string; content: string; backup_day: string; proof: string }>).map((r) => [r.note_id, r]));

function person(db: SqlDatabase, userId: string, id: string) {
  const repo = new Repo(db); const s = { userId, workspaceId: id };
  repo.saveWorkspace(userId, { id, name: id, createdAt: '2026-12-01T00:00:00Z' } as never);
  const node = repo.createNode(s, { label: 'بخش' }).id;
  return { repo, s, node, note: (t: string) => repo.createNote(s, node, t).id, cut: (nid: string, typed = '') => repo.updateNote(s, nid, cardExtractThen(repo.getNote(s, nid)!.content) + typed) };
}

for (const [name, make] of ENGINES) {
  test(`rescue from ${name}: only what is proven, beside the note, never into it`, { skip: make ? false : 'set MABDA_TEST_DATABASE_URL' }, async () => {
    const db = make!(), dir = tmp();
    const a = person(db, 'a', 'wa'), gone = person(db, 'b', 'wb'), left = person(db, 'c', 'wc'), blind = person(db, 'd', 'wd');
    const t = { whole: prose('ک'), typed: prose('ت'), short: 'خرید:\n- نان\n- شیر', shortened: prose('ش'), deleted: prose('ح'), same: prose('س'), secret: `${prose('ر')}\nشمارهٔ کارت من ۶۰۳۷۹۹۱۱۲۲۳۳۴۴۵۵ است` };
    const id = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, a.note(v)])) as Record<keyof typeof t, string>;
    const goneNote = gone.note(prose('ف')), leftNote = left.note(prose('خ')), blindNote = blind.note(prose('ن'));
    const card = a.repo.createObject(a.s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'کارت بانکی', content: 'شمارهٔ کارت من ۶۰۳۷۹۹۱۱۲۲۳۳۴۴۵۵ است', nodeId: a.node } as never);
    await dailyBackup(db, dir, new Date('2026-12-20T08:00:00Z'));
    a.repo.updateNote(a.s, id.whole, `${t.whole}\nخط تازه`); // the newest text before the cut is the one to bring
    await dailyBackup(db, dir, new Date('2026-12-21T08:00:00Z'));

    a.cut(id.whole); a.cut(id.typed, ' و این را بعد نوشتم'); a.cut(id.short); a.cut(id.deleted); a.cut(id.secret);
    a.repo.updateNote(a.s, id.shortened, t.shortened.slice(0, 200)); // on purpose
    gone.cut(goneNote); left.cut(leftNote); blind.cut(blindNote);
    await dailyBackup(db, dir, new Date('2026-12-22T08:00:00Z')); // a copy from after the cut proves nothing
    a.repo.deleteNote(a.s, id.deleted);
    deleteWorkspace(gone.repo, 'b', 'wb'); wipeUser(left.repo, 'c');
    a.repo.db.prepare("UPDATE context_objects SET status = 'Archived' WHERE id = ?").run(card.id);
    purgeObject(a.repo, a.s, card.id);
    // an item made and erased between two backups: its words are nowhere to compare with
    const brief = blind.repo.createObject(blind.s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'راز کوتاه', content: 'چیزی که فقط یک ساعت بود', nodeId: blind.node } as never);
    db.prepare("UPDATE context_objects SET status = 'Archived' WHERE id = ?").run(brief.id); purgeObject(blind.repo, blind.s, brief.id);
    fs.writeFileSync(path.join(dir, `mabda-2026-12-19${db.backupExt}`), 'broken');

    const said = () => JSON.stringify(a.repo.listNotes(a.s).map(({ earlierTexts: _counted, ...n }) => n));
    const notes = said(), files = hashes(dir);
    const counts = await rescueCutNotes(db, dir, NOW);
    assert.deepEqual(counts, { backups: 3, unreadable: 1, notes: 7, whole: 1, edge: 1, lines: 1, erased: 2 });
    const got = earlier(db);
    assert.deepEqual(Object.keys(got).sort(), [id.whole, id.typed, id.short].sort(), 'not the deleted note, the deleted space or account, the one shortened on purpose, the untouched one, or erased words');
    assert.deepEqual([got[id.whole].content, got[id.whole].backup_day, got[id.whole].proof], [`${t.whole}\nخط تازه`, '2026-12-21', 'whole']);
    assert.deepEqual([got[id.typed].content, got[id.typed].proof], [t.typed, 'edge'], 'typed on after the cut');
    assert.deepEqual([got[id.short].content, got[id.short].proof], [t.short, 'lines']);
    assert.equal(said(), notes, 'no note changed');
    assert.deepEqual(hashes(dir), files, 'the backups are the same files, byte for byte, and nothing was put beside them');

    const again = await rescueCutNotes(db, dir, NOW);
    assert.equal(again.whole + again.edge + again.lines, 0);
    assert.deepEqual(earlier(db), got, 'a second run changes nothing');

    // it goes with the note, comes back with its «واگرد», and goes with the space
    const kept = a.repo.earlierTextOf(a.s, id.whole)!, note = a.repo.getNote(a.s, id.whole)!;
    a.repo.deleteNote(a.s, id.whole);
    assert.equal(earlier(db)[id.whole], undefined);
    a.repo.restoreNote(a.s, { ...note, earlier: kept });
    assert.deepEqual(a.repo.earlierTextOf(a.s, id.whole), kept);
    // an item erased AFTER the rescue: the earlier text that says it is named with its note, and goes with that note's tick
    const late = a.repo.createObject(a.s, { type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: 'خط تازه', content: t.whole.split('\n').at(-2)!.trim(), nodeId: a.node } as never);
    db.prepare("UPDATE context_objects SET status = 'Archived' WHERE id = ?").run(late.id);
    const found = purgeImpact(a.repo, a.s, late.id).copies.notes.map((n) => n.id);
    assert.ok(found.includes(id.whole), 'named before she confirms');
    purgeObject(a.repo, a.s, late.id, { notes: found });
    const line = t.whole.split('\n').at(-2)!, rest = earlier(db)[id.whole] as { content: string };
    assert.equal(rest.content, t.whole.split('\n').filter((l) => l !== line).join('\n'), 'the line that said it is gone, and only that line');
    deleteWorkspace(a.repo, 'a', 'wa');
    assert.deepEqual(earlier(db), {});
    (db as { close?: () => void }).close?.();
  });
}

test('the end date holds, and a dump of a SQLite database reads the same', async () => {
  const db = ENGINES[0][1]!(), dir = tmp(); const p = person(db, 'a', 'wa'); const n = p.note(prose('ک'));
  await writeDump(db, path.join(dir, 'mabda-2026-12-20.jsonl.gz')); p.cut(n);
  assert.equal((await rescueCutNotes(db, dir, new Date(`${RESCUE_UNTIL}T00:00:00Z`))).backups, 0);
  assert.deepEqual(earlier(db), {});
  assert.equal((await rescueCutNotes(db, dir, NOW)).whole, 1);
});

test('the log has numbers only, and a fault does not stop the server', async () => {
  const db = ENGINES[0][1]!(), dir = tmp(); const p = person(db, 'a', 'wa'); const n = p.note(prose('محرمانه'));
  await dailyBackup(db, dir, new Date()); p.cut(n);
  const lines: string[] = []; const log = console.log, error = console.error;
  console.log = console.error = (...a: unknown[]) => { lines.push(a.join(' ')); };
  try { await rescueAtStart(db, dir); db.exec('DROP TABLE note_earlier_texts'); await rescueAtStart(db, dir); } finally { console.log = log; console.error = error; }
  assert.equal(lines.length, 2);
  assert.ok(lines.every((l) => l.startsWith('[rescue] ') && !/محرمانه|wa\b/.test(l) && !l.includes(n)), lines.join('\n'));
  assert.equal(listBackups(dir).length, 1);
});

test('no proof, no claim', () => {
  const was = prose('ک');
  assert.equal(cutProof(was, was), undefined);
  assert.equal(cutProof(was, `${was} و بیشتر`), undefined, 'grown, not cut');
  assert.equal(cutProof(was, was.slice(0, 399)), undefined, 'ends near there, without the mark');
  assert.equal(cutProof(was, `${was.slice(0, 100)}…`), undefined, 'her own «…» elsewhere');
  assert.equal(cutProof('یک سطر **مهم**', 'یک سطر مهم'), undefined, 'one line: nothing but a mark went');
  assert.equal(cutProof('الف\nب', 'الف ج'), undefined);
});
