import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * decisions §۱۰۷: what she can do with a row is there at rest. Hover may change how a thing looks (a surface, an ink); it never brings
 * something out of nothing. A tooltip explains and is opened by code, for focus too, so it needs no exception here.
 */
const files = (dir: string, ext: RegExp): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'generated' ? [] : files(join(dir, e.name), ext)) : ext.test(e.name) ? [join(dir, e.name)] : []);

const revealsInCss = (css: string): string[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(^|[;\s])(opacity\s*:|visibility\s*:|display\s*:|content-visibility\s*:|pointer-events\s*:\s*auto)/.test(body)).map(([, sel]) => sel.trim());
const revealsInCode = (code: string): string[] =>
  [...code.matchAll(/(?:group-|peer-)?hover:(?:opacity-|visible|block|flex|inline|grid)[\w-]*/g)].map((m) => m[0]);

test('the scan sees a hover-only control', () => {
  assert.equal(revealsInCss('li:hover .pick, li:focus-within .pick { opacity: 1; }').length, 1);
  assert.equal(revealsInCss('@media (hover:hover){.a:hover{background:red}}').length, 0);
  assert.equal(revealsInCode('class="opacity-0 group-hover:opacity-100"').length, 1);
});

test('nothing appears only when a pointer is over it', () => {
  const found = [
    ...files('src', /\.css$/).flatMap((f) => revealsInCss(readFileSync(f, 'utf8')).map((x) => `${f}: ${x}`)),
    ...files('src', /\.tsx$/).flatMap((f) => revealsInCode(readFileSync(f, 'utf8')).map((x) => `${f}: ${x}`)),
  ];
  assert.deepEqual(found, []);
});
