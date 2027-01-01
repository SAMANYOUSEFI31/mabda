import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { Icon, ICON_NAMES, GO, GOES, type IconName } from './Icon.tsx';

// motion.md «آیکن و نشان»: the icons that move a part carry exactly one marked part, drawn like lucide's own, and nothing else moves
const html = (name: IconName, draw = false) => renderToStaticMarkup(createElement(Icon, { name, draw }));

test('destinations and checks have one stroke to write in, with pathLength 1', () => {
  for (const name of ['Package', 'Check', 'CircleCheck'] as IconName[]) {
    const out = html(name);
    assert.equal(out.match(/class="mb-ink"/g)?.length, 1, `${name}: one ink stroke`);
    assert.match(out, /pathLength="1"/, `${name}: pathLength`);
    assert.match(out, /class="lucide lucide-/, `${name}: still a lucide icon`);
  }
});

test('draw is opt-in: an icon is still unless asked', () => {
  assert.doesNotMatch(html('Check'), /data-draw/);
  assert.match(html('Check', true), /data-draw="true"/);
});

test('«حقیقت» turns a page instead: one leaf, hidden until it turns', () => {
  const out = html('BookOpen');
  assert.equal(out.match(/class="mb-turn"/g)?.length, 1);
  assert.doesNotMatch(out, /mb-ink/);
});

test('«فکر» raises its two dots, the small one first; the bubble itself stays, as the house, the book and the sheet do', () => {
  const out = html('Thought');
  assert.equal(out.match(/class="mb-rise(?: is-first)?"/g)?.length, 2);
  assert.match(out, /r="\.9"[^>]*class="mb-rise is-first"|class="mb-rise is-first"[^>]*r="\.9"/);
  assert.doesNotMatch(out, /mb-ink/);
});

test('«یادداشت» folds its corner over; the sheet itself stays', () => {
  const out = html('StickyNote');
  assert.equal(out.match(/class="mb-fold"/g)?.length, 1);
  // turned over its crease (across the 45° line), not slid along it
  assert.match(readFileSync('src/ui/components.css', 'utf8'), /@keyframes mb-fold\{from\{scale:1 calc\(1 - 2 \* var\(--motion-amp\)\)\}\}/);
  assert.doesNotMatch(out, /mb-ink/);
});

test('every destination moves one thing of its own when it becomes the current place', () => {
  const icons = [...readFileSync('src/components/shell/destinations.ts', 'utf8').match(/PLACES = \{([^}]*)\}/)![1].matchAll(/'(\w+)'/g)].map((m) => m[1] as IconName);
  assert.equal(icons.length, 5);
  for (const n of icons) assert.equal(new Set(html(n).match(/mb-(?:ink|door|rise|turn|fold)\b/g)).size, 1, n);
});

test('«خانه» swings its door', () => {
  assert.equal(html('House').match(/class="mb-door"/g)?.length, 1);
});

// motion.md «پاسخ به نشانگر»: pointing never moves a BUTTON's icon (its answer is the hover layer and the press, the same for every
// button); at the end of a row, card or link the «go» mark leans its own way; a disclosure ▾ never leans; menu rows never move.
const css = readFileSync('src/ui/components.css', 'utf8');
const block = css.slice(css.indexOf('/* POINTING ANSWER'), css.indexOf('/* direction-aware icons'));
const rules = block.slice(block.indexOf('@media (hover:hover)'));
const selectors = [...rules.matchAll(/^\s*([^{}\n][^{}]*)\{/gm)].map((m) => m[1]).filter((x) => !x.startsWith('@'));
// split a selector list at its top-level commas only (the role list inside :is(...) has commas of its own)
const topLevel = (sel: string) => { const out: string[] = []; let depth = 0, from = 0; [...sel].forEach((c, i) => { if (c === '(') depth++; else if (c === ')') depth--; else if (c === ',' && depth === 0) { out.push(sel.slice(from, i)); from = i + 1; } }); out.push(sel.slice(from)); return out; };
const parts = selectors.flatMap(topLevel).map((x) => x.trim());

test('no part of a drawing is marked to move on pointing any more', () => {
  for (const n of ICON_NAMES) assert.doesNotMatch(html(n), /mb-ip/, n);
  assert.doesNotMatch(css, /\.mb-ip\b/);
});

test('a button\'s icon never moves on pointing: no rule reaches .mb-btn or .mb-iconbtn', () => {
  assert.ok(parts.length >= 4);
  for (const part of parts) {
    assert.match(part, /^:is\(a,\.mb-li__row,\.mb-card--interactive,button:not\(\.mb-btn,\.mb-iconbtn\)\)/, `rows, cards and links only: ${part.slice(0, 80)}`);
    assert.match(part, /:not\(\[role\^=menuitem\],\[role=option\]\)/, `menu rows excluded: ${part.slice(0, 80)}`);
    assert.match(part, /:not\([^)]*\[aria-expanded\],\[aria-haspopup\]\)/, `a disclosure never leans: ${part.slice(0, 80)}`);
    assert.match(part, /\[data-go=(left|right)\]/, `only the left / right go mark leans: ${part.slice(0, 80)}`);
  }
  // nothing else on pointing translates or turns an icon anywhere in the stylesheet
  const plain = css.replace(/\/\*[^]*?\*\//g, '');
  const moving = [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /:hover/.test(m[1]) && /\.mb-icon(?![a-z-])|\bsvg\b/.test(m[1]) && /translate|rotate/.test(m[2])).map((m) => m[1].trim().slice(0, 80));
  assert.deepEqual(moving, []);
});

test('the go marks are the arrows and chevrons that point the way, and a ▾ that turns over when open', () => {
  for (const n of ICON_NAMES) assert.equal(/mb-icon--go/.test(html(n)), GOES.has(n), n);
  assert.deepEqual([...GOES].sort(), ['ArrowLeft', 'ArrowRight', 'ChevronDown', 'ChevronLeft', 'ChevronRight']);
  assert.match(css, /\[aria-expanded=true\] > \.mb-btn__content \[data-go=down\]/);
});

test('the CSS speaks of motion KINDS, never of icon names: an icon meets its motion only in Icon.tsx GO', () => {
  assert.doesNotMatch(css, /\.lucide-/, 'no lucide icon name in the CSS');
  const kinds = new Set(Object.values(GO));
  for (const m of css.matchAll(/\[data-go=([a-z-]+)\]/g)) assert.ok(kinds.has(m[1] as never), `unknown kind ${m[1]}`);
  for (const k of kinds) assert.ok(css.includes(`[data-go=${k}]`), `kind ${k} has no answer`);
});
