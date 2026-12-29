import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the page hears (a key, «افزودن», the phone's back) is answered from what is on the screen NOW. An effect with no
 * dependencies puts its listener up again after every render, but only once the page has an idle moment: until then the last screen's
 * answers are given. There, useLayoutEffect (same moment as the screen), or one listener that reads a ref set while rendering.
 * This sees that one form of the fault. An effect that lists its dependencies says what it depends on, and is for the reader to judge.
 */
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(dir, e.name)] : []);

/** the lines of the effects that listen and have no dependency list */
function lateListeners(source: string): number[] {
  const code = source.replace(/(^|\s)\/\/[^\n]*/g, (m, lead: string) => lead + ' '.repeat(m.length - lead.length));
  return [...code.matchAll(/\buseEffect\(/g)].flatMap((m) => {
    const start = m.index + m[0].length;
    let i = start, depth = 1, quote = '';
    for (; depth && i < code.length; i++) {
      const c = code[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
      else if (/['"`]/.test(c)) quote = c;
      else if (/[({[]/.test(c)) depth++;
      else if (/[)}\]]/.test(c)) depth--;
    }
    const body = code.slice(start, i - 1);
    return body.includes('addEventListener') && !/,\s*\[[^\]]*\]\s*,?\s*$/.test(body) ? [code.slice(0, m.index).split('\n').length] : [];
  });
}

test('the scan sees a listener that is put up again late, and only that', () => {
  const on = "{ const f = (e) => { if (e.key === ')') go(tab); }; // it's here\n window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }";
  assert.deepEqual(lateListeners(`\nuseEffect(() => ${on});`), [2]);
  assert.deepEqual(lateListeners(`useEffect(() => ${on}, []);`), []);
  assert.deepEqual(lateListeners(`useEffect(() => ${on}, [open, go]);`), []);
  assert.deepEqual(lateListeners(`useLayoutEffect(() => ${on});`), []);
});

test('no listener is left with the answers of the last screen', () => {
  assert.deepEqual(files('src').flatMap((f) => lateListeners(readFileSync(f, 'utf8')).map((l) => `${f}:${l}`)), []);
});
