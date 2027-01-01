/**
 * A record and its history have one writer (decisions §۱۳۹): an item's row in `server/db/objectRow.ts`, a thought's row and events in
 * `server/db/thoughtRow.ts`. Written elsewhere, a change can forget its history without a word, which is how it kept happening. The
 * places that may write past them are named with their reason; a new one is a decision, not a habit.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const OWNER: Record<string, string> = { context_objects: 'server/db/objectRow.ts', thoughts: 'server/db/thoughtRow.ts', thought_events: 'server/db/thoughtRow.ts', context_changes: 'server/db/repo/changes.ts' };
const ALLOWED: Record<string, { tables: string[]; why: string }> = {
  'server/db/migrations.ts': { tables: ['context_objects', 'thoughts', 'context_changes'], why: 'changes the shape of old data, on columns of its own time' },
  'server/db/assumptionMove.ts': { tables: ['thoughts', 'thought_events'], why: 'part of a migration: it carries an old history over, with its own days and names' },
  'server/db/deadEffect.ts': { tables: ['context_objects', 'context_changes'], why: 'part of a migration: it puts right what an older removal left behind, and says so on the item' },
  'server/db/removal.ts': { tables: ['thought_events', 'context_changes'], why: 'a permanent delete takes the erased words and ids out of what was already written' },
  'server/db/purgeCopies.ts': { tables: ['context_changes'], why: 'the same, for the copies she ticked' },
};
/** a write whose table is named only while it runs reaches these tables unseen, so each place that has one is named too */
const ANY_TABLE: Record<string, string> = {
  'server/db/sql/dump.ts': 'a whole restore puts back rows that were already written, history and all; a line about it would be a second history',
  'server/db/workspaceBackup.ts': 'the same for one space: its rows and their history come back together, under new ids',
  'server/db/removal.ts': 'the undo of a section removal, typed to notes and files only',
};

const files = (fs.readdirSync(path.join(root, 'server'), { recursive: true }) as string[]).map((f) => `server/${f.replaceAll('\\', '/')}`).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
const WRITE = String.raw`\b(?:UPDATE(?:\s+OR\s+\w+)?|(?:INSERT(?:\s+OR\s+\w+)?|REPLACE)\s+INTO)\s+["\x60]?`;
const writes = (src: string): string[] => [...src.matchAll(new RegExp(`${WRITE}(\\w+)`, 'gi'))].map((m) => m[1].toLowerCase()).filter((t) => t in OWNER);
const writesAnyTable = (src: string): boolean => new RegExp(`${WRITE}\\$\\{`, 'i').test(src);
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');

test('an item, a thought and their history are written in one place each', () => {
  const found = files.flatMap((f) => [...new Set(writes(read(f)))].filter((t) => OWNER[t] !== f && !ALLOWED[f]?.tables.includes(t)).map((t) => `${f}: ${t} (use ${OWNER[t]})`));
  assert.deepEqual(found, []);
});

test('a write whose table is named only while it runs is known by its file', () => {
  assert.deepEqual(files.filter((f) => writesAnyTable(read(f))).sort(), Object.keys(ANY_TABLE).sort());
  assert.match(read('server/db/removal.ts'), /const back = \(table: 'notes' \| 'files',/);
});

test('the named exceptions are all still needed, and the test sees a write', () => {
  const stale = Object.entries(ALLOWED).flatMap(([f, a]) => { const w = writes(read(f)); return a.tables.filter((t) => !w.includes(t)).map((t) => `${f}: ${t}`); });
  assert.deepEqual(stale, []);
  for (const [t, f] of Object.entries(OWNER)) assert.ok(writes(read(f)).includes(t), `${f} writes ${t}`);
  for (const q of ['UPDATE thoughts SET', 'update "thoughts" set', 'INSERT OR IGNORE INTO thoughts', 'REPLACE INTO `thoughts`']) assert.deepEqual(writes(q), ['thoughts'], q);
});
