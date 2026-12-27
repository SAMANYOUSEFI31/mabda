/**
 * «کاهش حرکت» is ONE rule, not a list (motion.md «پیاده‌سازی»): the device's setting turns the motion tokens (--motion-amp,
 * --distance-*, --scale-*) to zero and every duration to `fast`. A component that moves by a token needs no condition of its own,
 * so a new component is right by construction. A condition of its own is allowed only for STRUCTURAL movement that no token can
 * shorten, and it says so beside it. Before this rule there were 17 per-component conditions, written twice (once for a setting
 * that was never built), already drifting apart.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const CSS = ['src/ui/components.css', 'src/index.css'].map((f) => ({ f, text: readFileSync(f, 'utf8') }));
const TOKEN = /var\(--(?:motion-amp|distance-\w+|scale-\w+)\)/;
// signs of work keep moving with «کاهش حرکت» (motion.md: «چرخه می‌چرخد، چون تنها نشانهٔ در حال کار است»)
const WORK_SIGNS = new Set(['mb-spin', 'mb-indeterminate']);

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(tsx?|css)$/.test(name) && !name.endsWith('.test.ts')) yield p;
  }
}

test('no code reads a «data-motion» setting: nothing writes it, so every rule keyed to it was dead and drifted', () => {
  const hits = [...files('src')].filter((f) => /data-motion|dataset\.motion/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(hits, []);
});

test('every keyframe that moves takes its amount from a motion token (so «کاهش حرکت» stills it with no rule of its own)', () => {
  const bad: string[] = [];
  for (const { f, text } of CSS) {
    for (const m of text.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
      const [, name, body] = m;
      if (WORK_SIGNS.has(name)) continue;
      const moves = /(?:^|[;{\s])(?:translate|scale|rotate|transform|stroke-dashoffset)\s*:/.test(body);
      if (!moves || TOKEN.test(body)) continue;
      // structural: a sheet travels its own height (100%); the reduced-motion block swaps it for a fade
      if (/translate:\s*0\s+100%/.test(body)) continue;
      // structural: column names carried by the page's own scroll, so on the screen they stand still, like a sticky head (§۱۲۵). Only while
      // every use of it runs on a view timeline, never on a clock
      if (name === 'mb-table-head' && [...text.matchAll(/[^{}]*\{[^{}]*animation:mb-table-head[^{}]*\}/g)].every((r) => /animation-timeline:--mb-table/.test(r[0]))) continue;
      bad.push(`${f}: @keyframes ${name}`);
    }
  }
  assert.deepEqual(bad, [], 'a moving keyframe with a raw amount: multiply it by var(--motion-amp) or use a --distance/--scale token');
});

test('a phone sheet (travel = its own height) becomes a fade with «کاهش حرکت»', () => {
  const css = CSS[0].text;
  const block = css.slice(css.lastIndexOf('@media (prefers-reduced-motion:reduce){\n'));
  assert.match(block, /\.mb-dialog\{animation-name:mb-fade\}/);
});

test('a reduced-motion condition of its own is only for structural movement, and says so beside it', () => {
  const bad: string[] = [];
  for (const { f, text } of CSS) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (/prefers-reduced-motion\s*:\s*no-preference/.test(line)) bad.push(`${f}:${i + 1} no-preference: scale the amount by --motion-amp instead`);
      if (!/prefers-reduced-motion\s*:\s*reduce/.test(line)) return;
      const near = lines.slice(Math.max(0, i - 6), i + 1).join('\n');
      if (!/structural/i.test(near)) bad.push(`${f}:${i + 1} ${line.trim().slice(0, 90)}`);
    });
  }
  assert.deepEqual(bad, []);
});
