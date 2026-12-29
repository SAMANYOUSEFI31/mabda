import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { heardTime, nowMs } from './clock';
import { staleOf } from './impactEngine';
import type { ContextObject, GeneratedDeliverable } from '../types';

const real = Date.now;
/** the device's clock says `device` while the server's says `server` */
const withClocks = (device: string, server: string | null, fn: () => void) => {
  Date.now = () => Date.parse(device);
  try { heardTime(server); fn(); } finally { Date.now = real; heardTime(new Date(real()).toUTCString()); }
};
const until = { id: 'o1', workspaceId: 'w', type: 'Fact', status: 'Confirmed', title: 'قیمت دلار', content: 'صد', version: 1, validUntil: '2026-12-28', nodeId: 'n', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', provenance: 'User Input' } as unknown as ContextObject;
const output = { id: 'd1', workspaceId: 'w', title: 'متن', content: 'x', createdAt: '2026-12-02T00:00:00Z', usedContext: [{ id: 'o1', version: 1 }] } as unknown as GeneratedDeliverable;
const stale = (now?: string) => staleOf({ objects: [until], deliverables: [output], thoughts: [], relationships: [], changes: [], metrics: [], measurements: [], nodes: [] }, now).map((s) => s.reasons[0].kind);

test('the server’s clock rules: a phone days behind or ahead says the same as the server, on both sides of midnight in Tehran (§۱۵۵)', () => {
  // the 28th ends in Tehran at 20:30 UTC
  for (const server of ['Mon, 28 Dec 2026 20:29:00 GMT', 'Mon, 28 Dec 2026 20:31:00 GMT']) for (const phone of ['2026-12-20T09:00:00Z', '2027-02-01T09:00:00Z', '2026-12-28T20:30:00Z']) {
    withClocks(phone, server, () => assert.deepEqual(stale(), stale(new Date(server).toISOString()), `${phone} / ${server}`));
  }
  withClocks('2026-12-20T09:00:00Z', 'Mon, 28 Dec 2026 20:31:00 GMT', () => assert.deepEqual(stale(), ['expired']));
  withClocks('2027-02-01T09:00:00Z', 'Mon, 28 Dec 2026 20:29:00 GMT', () => assert.deepEqual(stale(), []));
});
test('an answer without a readable time changes nothing', () => {
  withClocks('2026-12-20T09:00:00Z', 'Mon, 28 Dec 2026 20:31:00 GMT', () => { const was = nowMs(); heardTime(null); heardTime('x'); assert.equal(nowMs(), was); });
});
test('the rules and the page ask the time in one place; the device’s own clock only measures how long something took (§۱۵۵)', () => {
  const MEASURES = ['src/core/clock.ts', 'src/core/requestOutcome.ts', 'src/components/shell/Shortcuts.tsx'];
  const asks = ['src/core', 'src/app', 'src/components'].flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f}`))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !MEASURES.includes(f))
    .flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/\bDate\.now\(\)|\bnew Date\(\)/.test(l) && !l.includes('hiddenAt') ? [`${f}:${i + 1}`] : [])));
  assert.deepEqual(asks, [], 'use nowMs() or nowDate() of src/core/clock.ts');
});
test('every date and hour that is shown says it is Tehran’s, so no device puts its own day in its place', () => {
  const own = ['src', 'server'].flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f}`))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .flatMap((f) => { const code = readFileSync(f, 'utf8'); return [...code.matchAll(/DateTimeFormat\([^)]*\)|\.toLocale(?:Date|Time)String\([^)]*\)|\.get(?:Hours|Date|Day|Month|FullYear|Minutes)\(\)/g)].filter((m) => !/timeZone/.test(m[0])).map((m) => `${f}: ${m[0].slice(0, 60)}`); });
  assert.deepEqual(own, [], 'use tehranDate.ts or ui/format.ts');
});
