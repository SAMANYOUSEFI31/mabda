/**
 * What nobody uses is not kept (iconography.md «یک آیکن، یک معنا»): an icon no part draws, or a style no part wears, looks alive to the
 * next person who changes the design, and gets kept for nothing. Before removing one, see in git why its last use went: it may have come
 * loose by mistake.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ICON_NAMES } from './Icon.tsx';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'index.html'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const code = files.filter((f) => /\.(tsx?|html|json)$/.test(f) && !/\.test\.tsx?$/.test(f));
const read = (list: string[]): string => list.map((f) => readFileSync(f, 'utf8')).join('\n');

test('every icon is drawn somewhere', () => {
  const drawn = read(code.filter((f) => f !== 'src/ui/Icon.tsx'));
  assert.deepEqual(ICON_NAMES.filter((name) => !new RegExp(`['"]${name}['"]`).test(drawn)), []);
});

test('every class a stylesheet names is worn somewhere', () => {
  const worn = read(code);
  const css = ['src/index.css', 'src/ui/components.css'].map((f) => readFileSync(f, 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}').replace(/url\([^)]*\)/g, '')).join('\n');
  const classes = [...new Set([...css.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]))];
  // a class made from a value («is-${tone}») is worn when its stem is written that way
  const stems = [...worn.matchAll(/([a-z][\w-]*-)\$\{/g)].map((m) => m[1]);
  assert.ok(classes.length > 200, 'the stylesheets were read');
  assert.deepEqual(classes.filter((c) => !new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(worn) && !stems.some((s) => c.startsWith(s))), []);
});
