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

test('out / down / up arrows mark only the arrow', () => {
  assert.equal(html('ExternalLink').match(/mb-ip--out/g)?.length, 2);
  assert.equal(html('Download').match(/mb-ip--down/g)?.length, 2);
  assert.equal(html('Upload').match(/mb-ip--up/g)?.length, 2);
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

test('«درخواست برای ابزار دیگر» lifts its two flaps', () => {
  const out = html('PackageOpen');
  assert.match(out, /mb-ip--lift-a/); assert.match(out, /mb-ip--lift-b/);
});

test('«خانه» swings its door, «فکر» has four hidden rays', () => {
  assert.equal(html('House').match(/class="mb-door"/g)?.length, 1);
  assert.equal(html('Lightbulb').match(/class="mb-ray"/g)?.length, 4);
});

// motion.md «پاسخ آیکن به نشانگر»: the answer is set by the control's role, so siblings behave alike. In a button every icon answers
// (its own way if it says where the action goes, else the shared 1px rise); in a row only the «go» icon leans; in a menu row nothing.
// Every icon is in GOES or not, so a new icon cannot arrive unclassified; each GOES icon has its CSS and no other icon has one.
const css = readFileSync('src/ui/components.css', 'utf8');
const block = css.slice(css.indexOf('/* POINTING ANSWER'), css.indexOf('/* direction-aware icons'));
const rules = block.slice(block.indexOf('@media (hover:hover)'));

test('every icon is classified: it says where the action goes, or it rises with the others', () => {
  for (const n of ICON_NAMES) {
    const marked = /mb-ip/.test(html(n));
    const kind = GO[n];
    const ruled = !!kind && kind !== 'part' && rules.includes(`[data-go=${kind}]`);
    assert.equal(kind === 'part', marked, `${n}: kind «part» exactly when a part of its drawing is marked`);
    const go = /mb-icon--go/.test(html(n));
    assert.equal(go, GOES.has(n), `${n}: mb-icon--go matches GOES`);
    if (GOES.has(n)) assert.ok(marked || ruled, `${n} is in GOES but nothing moves it`);
    else assert.ok(!marked && !ruled, `${n} has its own movement but is not in GOES`);
  }
});

test('the answer is per role: buttons rise, menu rows and options never move, disclosures never lean', () => {
  const selectors = [...rules.matchAll(/^\s*([^{}\n][^{}]*)\{/gm)].map((m) => m[1]).filter((x) => !x.startsWith('@'));
  assert.ok(selectors.length > 10);
  for (const sel of selectors) for (const part of sel.split(/,(?![^(]*\))/)) {
    assert.match(part, /:not\(\[role\^=menuitem\],\[role=option\]\)/, `menu rows excluded: ${part.trim().slice(0, 80)}`);
  }
  const rise = selectors.find((x) => x.includes('.mb-icon:not(.mb-icon--go'));
  assert.ok(rise, 'one shared rise for button icons');
  assert.match(rise!, /^\s*:is\(\.mb-btn,\.mb-iconbtn\)/, 'the rise is for buttons only, not rows, nav or tabs');
  // a disclosure chevron never leans (it says «opens», not where): every lean rule excludes it; in a button it joins the rise
  for (const sel of selectors.filter((x) => x !== rise && /\[data-go=(?:left|right|up|down)\]/.test(x))) {
    for (const part of sel.split(/,(?![^(]*\))/)) assert.match(part, /:not\([^)]*\[aria-expanded\],\[aria-haspopup\]\)/, part.trim().slice(0, 80));
  }
  assert.match(rise!, /:is\(\[aria-expanded\],\[aria-haspopup\]\) :is\(\[data-go=down\]/, 'a disclosure chevron in a button rises');
});

test('«وارد کردن» and «خروج» lean in / out, «به حقیقت» rises: the arrow only', () => {
  assert.equal(html('FolderInput').match(/mb-ip--x/g)?.length, 2);
  assert.equal(html('LogOut').match(/mb-ip--x/g)?.length, 2);
  assert.equal(html('BookUp').match(/mb-ip--up/g)?.length, 2);
});

test('the CSS speaks of motion KINDS, never of icon names: an icon meets its motion only in Icon.tsx GO', () => {
  assert.doesNotMatch(css, /\.lucide-/, 'no lucide icon name in the CSS');
  const kinds = new Set(Object.values(GO));
  for (const m of css.matchAll(/\[data-go=([a-z-]+)\]/g)) assert.ok(kinds.has(m[1] as never), `unknown kind ${m[1]}`);
  for (const k of kinds) if (k !== 'part') assert.ok(rules.includes(`[data-go=${k}]`), `kind ${k} has no answer`);
});
