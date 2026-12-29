import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** a browser's history, as slow as a real one: a step back lands a moment after it is asked for */
const entries: unknown[] = [{ tab: 'home' }]; let at = 0;
const heard: string[] = []; const listeners: { fn: (e: Event) => void; capture: boolean }[] = [];
const history = {
  get state() { return entries[at]; },
  pushState: (s: unknown) => { entries.splice(at + 1); entries.push(structuredClone(s)); at++; },
  replaceState: (s: unknown) => { entries[at] = structuredClone(s); },
  back: () => { setTimeout(() => { if (at === 0) return; at--; let stop = false; for (const l of [...listeners.filter((x) => x.capture), ...listeners.filter((x) => !x.capture)]) if (!stop) l.fn({ stopImmediatePropagation: () => { stop = true; } } as Event); }, 20); },
};
Object.assign(globalThis, { window: { history, location: { pathname: '/', search: '' }, addEventListener: (_: string, fn: (e: Event) => void, capture = false) => listeners.push({ fn, capture }) } });
const { pageHistory } = await import('./pageHistory.ts');
listeners.push({ fn: () => heard.push(JSON.stringify(history.state)), capture: false });
const later = (ms = 80) => new Promise((r) => setTimeout(r, ms));

test('what is written while a step back is on its way waits for it, and lands on the entry it was meant for', async () => {
  pageHistory.write(() => pageHistory.push({ tab: 'context' })); pageHistory.write(() => pageHistory.push({ tab: 'context', mbOverlay: true }));
  pageHistory.write(pageHistory.backQuietly); // a window closes…
  pageHistory.write(() => pageHistory.replace({ tab: 'thinking' })); // …and a page is chosen in the same moment
  assert.deepEqual(entries[2], { tab: 'context', mbOverlay: true }, 'the entry being left was written on');
  await later(); assert.deepEqual([entries[1], at], [{ tab: 'thinking' }, 1]); assert.deepEqual(heard, [], 'a quiet step was heard');
});

test('two steps in a row are two steps; a step that is not quiet is heard by the page before the rest goes on', async () => {
  pageHistory.write(() => pageHistory.push({ tab: 'thinking', reading: true }));
  pageHistory.write(pageHistory.back); pageHistory.write(pageHistory.backQuietly); pageHistory.write(() => pageHistory.push({ tab: 'assets' }));
  await later(160); assert.deepEqual(heard, ['{"tab":"thinking"}']); assert.deepEqual(entries, [{ tab: 'home' }, { tab: 'assets' }]);
});

test('a step over the page (a dialog) leaves the page where it is: the browser brings no scroll back with it, and does again after', async () => {
  const w = history as unknown as { scrollRestoration: string }; w.scrollRestoration = 'auto';
  pageHistory.write(() => pageHistory.pushOver({ tab: 'assets', mbOverlay: true })); assert.equal(w.scrollRestoration, 'manual');
  pageHistory.write(pageHistory.backQuietly); await later(); assert.equal(w.scrollRestoration, 'auto'); assert.deepEqual(history.state, { tab: 'assets' });
});

test('a step that never lands does not hold the rest for good', async () => {
  at = 0; pageHistory.write(pageHistory.backQuietly); let done = false; pageHistory.write(() => { done = true; });
  await later(1700); assert.ok(done);
});

test('nothing else touches the browser history', () => {
  // the sign-out page takes no more steps; the invite code leaves the address before the page exists
  const own = new Set(['src/ui/pageHistory.ts', 'src/app/shell/SessionGate.tsx', 'src/services/session.ts']);
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => join('src', f)).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !own.has(f));
  assert.deepEqual(files.filter((f) => /\bhistory\s*\.\s*(pushState|replaceState|back|go|forward)\b/.test(readFileSync(f, 'utf8'))), []);
});
