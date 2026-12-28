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
  'server/db/removal.ts': { tables: ['thought_events', 'context_changes'], why: 'a permanent delete takes the erased words and ids out of what was already written' },
  'server/db/purgeCopies.ts': { tables: ['context_changes'], why: 'the same, for the copies she ticked' },
};

const files = (fs.readdirSync(path.join(root, 'server'), { recursive: true }) as string[]).map((f) => `server/${f.replaceAll('\\', '/')}`).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
const writes = (src: string): string[] => [...src.matchAll(/\b(?:UPDATE|INSERT(?:\s+OR\s+\w+)?\s+INTO)\s+(\w+)/g)].map((m) => m[1]).filter((t) => t in OWNER);

test('an item, a thought and their history are written in one place each', () => {
  const found = files.flatMap((f) => [...new Set(writes(fs.readFileSync(path.join(root, f), 'utf8')))].filter((t) => OWNER[t] !== f && !ALLOWED[f]?.tables.includes(t)).map((t) => `${f}: ${t} (use ${OWNER[t]})`));
  assert.deepEqual(found, []);
});

test('the named exceptions are all still needed, and the test sees a write', () => {
  const stale = Object.entries(ALLOWED).flatMap(([f, a]) => { const w = writes(fs.readFileSync(path.join(root, f), 'utf8')); return a.tables.filter((t) => !w.includes(t)).map((t) => `${f}: ${t}`); });
  assert.deepEqual(stale, []);
  for (const [t, f] of Object.entries(OWNER)) assert.ok(writes(fs.readFileSync(path.join(root, f), 'utf8')).includes(t), `${f} writes ${t}`);
});
