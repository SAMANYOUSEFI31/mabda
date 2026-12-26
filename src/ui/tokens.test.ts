/**
 * The design-token contract (docs/current/design/system/tokens.md):
 *  1. the generated CSS / Tailwind theme / resolved JSON match the DTCG source exactly (no hand edits, no drift);
 *  2. light and dark define the same roles;
 *  3. components alias only semantic tokens (never the raw palette);
 *  4. every text / control role meets WCAG 2.2 AA and an APCA floor, in both modes, on every surface it sits on;
 *  5. the generated reference.md (the numbers the docs quote) matches the source too (test 1).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAll, loadSources, flatten, modeMap, resolveFull, OUT_DIR } from '../../scripts/tokens/build.mjs';
import { over, wcagRatio, apcaLc } from '../../scripts/tokens/color.mjs';

type RGB = [number, number, number];
const src = loadSources();

test('generated token files match the DTCG source (run `bun run tokens`)', () => {
  const files = buildAll(src) as Record<string, string>;
  for (const [name, text] of Object.entries(files)) {
    assert.equal(readFileSync(join(OUT_DIR, name), 'utf8'), text, `src/ui/tokens/generated/${name} is stale — run \`bun run tokens\``);
  }
});

test('light and dark define exactly the same roles', () => {
  const l = [...flatten(src.light, 'semantic').keys()].sort();
  const d = [...flatten(src.dark, 'semantic').keys()].sort();
  assert.deepEqual(l, d);
});

test('component and shared tokens never alias the raw palette', () => {
  for (const [level, tree] of [['component', src.component], ['semantic', src.shared]] as const) {
    for (const t of flatten(tree, level).values() as Iterable<{ path: string[]; value: unknown }>) {
      if (typeof t.value === 'string') assert.ok(!t.value.startsWith('{color.'), `${t.path.join('.')} aliases a primitive (${t.value})`);
    }
  }
});

test('every token resolves in both modes', () => {
  for (const mode of ['light', 'dark']) {
    const map = modeMap(src, mode);
    for (const key of map.keys()) assert.doesNotThrow(() => resolveFull(map, key), `${mode}: ${key}`);
  }
});

/** resolve a stack of colour roles (top first) to one opaque colour */
function solid(map: Map<string, unknown>, ...roles: string[]): RGB {
  let base: RGB = [1, 1, 1];
  for (const role of [...roles].reverse()) {
    const r = resolveFull(map, role) as { rgb: RGB; alpha: number };
    base = over(r.rgb, r.alpha, base) as RGB;
  }
  return base;
}

const SURFACES = ['surface.page', 'surface.raised', 'surface.sunken', 'surface.overlay'];
const INTENTS = ['brand', 'danger', 'warning', 'success', 'info'];
interface Pair { fg: string[]; bg: string[]; wcag: number; apca: number; why: string }
const pairs: Pair[] = [];
for (const s of SURFACES) {
  pairs.push({ fg: ['text.default'], bg: [s], wcag: 7, apca: 75, why: 'body text' });
  pairs.push({ fg: ['text.subtle'], bg: [s], wcag: 4.5, apca: 60, why: 'secondary text' });
  pairs.push({ fg: ['text.subtlest'], bg: [s], wcag: 4.5, apca: 45, why: 'hints, placeholders (14px+)' });
  pairs.push({ fg: ['text.default'], bg: ['bg.selected', s], wcag: 4.5, apca: 70, why: 'selected row' });
  pairs.push({ fg: ['border.input'], bg: [s], wcag: 3, apca: 0, why: 'field boundary (WCAG 1.4.11)' });
  pairs.push({ fg: ['border.focus'], bg: [s], wcag: 3, apca: 0, why: 'focus indicator (WCAG 2.4.13)' });
  pairs.push({ fg: ['icon.subtle'], bg: [s], wcag: 3, apca: 0, why: 'meaningful icon' });
}
for (const i of INTENTS) {
  for (const s of ['surface.page', 'surface.raised']) {
    pairs.push({ fg: [`text.${i}`], bg: [s], wcag: 4.5, apca: 55, why: `${i} text` });
    pairs.push({ fg: [`text.${i}`], bg: [`bg.${i}-subtle`, s], wcag: 4.5, apca: 55, why: `${i} badge / alert` });
    pairs.push({ fg: ['text.default'], bg: [`bg.${i}-subtle`, s], wcag: 7, apca: 70, why: `text inside a ${i} alert` });
    pairs.push({ fg: [`icon.${i}`], bg: [s], wcag: 3, apca: 0, why: `${i} icon` });
  }
  for (const state of ['', '-hover', '-pressed']) pairs.push({ fg: [`text.on-${i}`], bg: [`bg.${i}-bold${state}`], wcag: 4.5, apca: 60, why: `label on a bold ${i} fill` });
}
for (const state of ['', '-hover', '-pressed']) pairs.push({ fg: ['text.on-neutral'], bg: [`bg.neutral-bold${state}`], wcag: 4.5, apca: 60, why: 'label on a bold neutral fill (toast, checked box)' });
for (const n of [1, 2, 3, 4, 5]) pairs.push({ fg: [`chart.categorical-${n}`], bg: ['surface.raised'], wcag: 3, apca: 0, why: 'chart series' });
// the nuqta is the one cue of a knowledge state (shape first, colour reinforces): every one must be seen on every surface
for (const n of ['truth', 'pending', 'stale', 'conflict', 'brand']) pairs.push({ fg: [`nuqta.${n}`], bg: ['surface.page', 'surface.raised', 'surface.sunken'], wcag: 3, apca: 0, why: `nuqta ${n}` });
pairs.push({ fg: ['text.default'], bg: ['bg.neutral-subtle', 'surface.page'], wcag: 7, apca: 70, why: 'text inside a proposal (neutral block)' });
// a space's own colour (color.md «رنگ فضا»): the letter in its tile is text; the selection while in it carries the label and icon
for (const n of [1, 2, 3, 4, 5, 6]) {
  pairs.push({ fg: [`swatch.${n}-ink`], bg: [`swatch.${n}-tile`], wcag: 4.5, apca: 60, why: `space ${n} tile letter` });
  // the colour menu's swatch is a graphic that must be seen on the menu (WCAG 1.4.11)
  pairs.push({ fg: [`swatch.${n}-chip`], bg: ['surface.overlay'], wcag: 3, apca: 0, why: `space ${n} swatch in the colour menu` });
  for (const s of ['surface.sunken', 'surface.page', 'surface.overlay', 'surface.bar']) pairs.push({ fg: ['text.default'], bg: [`swatch.${n}-selected`, s], wcag: 7, apca: 70, why: `selected place in space ${n}` });
  pairs.push({ fg: ['icon.default'], bg: [`swatch.${n}-selected`, 'surface.sunken'], wcag: 4.5, apca: 0, why: `selected place icon in space ${n}` });
  // the same six as a quiet wash for a group of cards on the canvas (its «برچسب‌ها»), text on it as on any card
  for (const t of ['text.default', 'text.subtle']) pairs.push({ fg: [t], bg: [`swatch.${n}-wash`], wcag: t === 'text.default' ? 7 : 4.5, apca: t === 'text.default' ? 75 : 60, why: `${t} on canvas group ${n}` });
}
for (const e of ['edge-dependency', 'edge-lineage', 'edge-supersedes']) pairs.push({ fg: [`mabda.${e}`], bg: ['surface.sunken'], wcag: 3, apca: 0, why: 'canvas line' });

for (const mode of ['light', 'dark']) {
  test(`contrast floors hold in ${mode} mode (WCAG 2.2 AA + APCA)`, () => {
    const map = modeMap(src, mode);
    const fails: string[] = [];
    for (const p of pairs) {
      const bg = solid(map, ...p.bg);
      const fg = solid(map, ...p.fg, ...p.bg);
      const w = wcagRatio(fg, bg) as number;
      const a = apcaLc(fg, bg) as number;
      if (w < p.wcag || a < p.apca) fails.push(`${p.fg.join('+')} on ${p.bg.join(' over ')}: ${w.toFixed(2)}:1 (min ${p.wcag}), Lc ${a.toFixed(0)} (min ${p.apca}) — ${p.why}`);
    }
    assert.deepEqual(fails, []);
  });
}

// identity.md «نقطه»: knowledge state is told by the nuqta's SHAPE (hollow, half, solid, split, double, struck, dashed). Below 12px at 1x
// half / split and hollow / struck / dashed run together, so no nuqta size may go under it
test('every nuqta size is large enough to tell its seven shapes apart (≥ 12px)', () => {
  const css = readFileSync(join(OUT_DIR, 'tokens.css'), 'utf8');
  const sizes = [...css.matchAll(/--nuqta-size-(\w+):\s*(\d+(?:\.\d+)?)px/g)];
  assert.ok(sizes.length >= 3, 'nuqta sizes not found');
  for (const [, name, px] of sizes) assert.ok(Number(px) >= 12, `--nuqta-size-${name} is ${px}px; under 12 the state shapes cannot be told apart`);
});

// Persian type floor (docs/archive/ux/research/headers-trees-persian-type.md ت۱، ت۲): dots and teeth fall above and below the baseline, so
// no text style may sit under 1.4 (six Iranian products measured: none sets a title under 1.4), and running text (body, caption)
// not under 1.6. Digits (numeric-*) and code carry no dots and are exempt. The tokens once drifted to 1.3 for display while
// typography.md said 1.44, with nothing to catch it
test('Persian line-height floor: text ≥ 1.4, running text ≥ 1.6, on every platform idiom', () => {
  type Tok = { $value?: { lineHeight?: number; fontSize?: { value: number } }; $extensions?: { 'mabda.idiom'?: Record<string, { lineHeight?: number; fontSize?: { value: number } }> } };
  const sem = JSON.parse(readFileSync(join(import.meta.dirname, 'tokens/semantic.json'), 'utf8')) as { type: Record<string, Tok> };
  const low: string[] = [];
  for (const [name, tok] of Object.entries(sem.type)) {
    if (name.startsWith('$') || /^(numeric|code)/.test(name)) continue;
    const floor = /^(body|caption)/.test(name) ? 1.6 : 1.4;
    for (const [idiom, v] of [['phone', tok.$value ?? {}], ...Object.entries(tok.$extensions?.['mabda.idiom'] ?? {})] as const) {
      const lh = v.lineHeight ?? tok.$value?.lineHeight;
      if (typeof lh === 'number' && lh < floor) low.push(`${name} (${idiom}) ${lh} < ${floor}`);
      const px = v.fontSize?.value ?? tok.$value?.fontSize?.value;
      if (typeof px === 'number' && px < 12) low.push(`${name} (${idiom}) ${px}px < 12`);
    }
  }
  assert.deepEqual(low, []);
});

// one type ramp: the app names a ROLE (title-2, headline, body, label …), never a size. The old size-named classes (body-md,
// label-md, heading-sm, title …) were aliases of the same values and let a screen pick by size instead of by meaning
test('type roles only: no retired size-named type class in the app', () => {
  const retired = /(?:^|[\s"'`])(?:[a-z-]+:)?(body-md|body-lg|label-md|heading-(?:xs|sm|md|lg|xl)|display-(?:sm|md|lg)|numeric-(?:md|lg|xl)|text-heading-(?:xs|sm|md|lg|xl))(?=[\s"'`]|$)/m;
  const sem = JSON.parse(readFileSync(join(import.meta.dirname, 'tokens/semantic.json'), 'utf8')) as { type: Record<string, unknown> };
  const roles = Object.keys(sem.type).filter((k) => !k.startsWith('$'));
  assert.deepEqual(roles, ['display', 'title-1', 'title-2', 'title-3', 'headline', 'body-reading', 'body', 'body-sm', 'caption', 'label-lg', 'label', 'label-sm', 'numeric', 'code']);
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) { if (f.name !== 'generated') walk(p); continue; }
      if (!/\.(tsx|css)$/.test(f.name)) continue;
      const m = readFileSync(p, 'utf8').match(retired);
      if (m) bad.push(`${p}: ${m[1]}`);
    }
  };
  walk(join(import.meta.dirname, '..'));
  assert.deepEqual(bad, []);
});

test('the page colour written outside the CSS (browser bar, install splash) is the token\'s, in light and dark', () => {
  // index.html and the manifest cannot read CSS variables, so they repeat --surface-page; this keeps the copies from drifting when the palette moves
  const css = readFileSync(join(OUT_DIR, 'tokens.css'), 'utf8');
  const pages = [...css.matchAll(/--surface-page:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1].toLowerCase());
  assert.equal(pages.length, 2, 'light and dark --surface-page');
  const [light, dark] = pages;
  const root = join(OUT_DIR, '..', '..', '..', '..');
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, new RegExp(`prefers-color-scheme: light\\)" content="${light}"`), 'index.html theme-color (light)');
  assert.match(html, new RegExp(`prefers-color-scheme: dark\\)" content="${dark}"`), 'index.html theme-color (dark)');
  const manifest = JSON.parse(readFileSync(join(root, 'public', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.theme_color, light, 'manifest theme_color');
  assert.equal(manifest.background_color, light, 'manifest background_color');
});
