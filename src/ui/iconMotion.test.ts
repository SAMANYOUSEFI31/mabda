import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { Icon, ICON_NAMES, type IconName } from './Icon.tsx';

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

// motion.md «قاعدهٔ پیش‌نمایش مقصد، دقیق»: an icon moves while its control is pointed at if and only if its drawing has a part that
// says where the action goes. Every icon is in exactly one of the two lists, so a new icon cannot arrive unclassified, and each
// moving icon has its CSS (a marked part, or a rule on its lucide class) while no still icon has one.
const MOVES: IconName[] = ['ExternalLink', 'Download', 'Upload', 'FolderInput', 'PackageOpen', 'Send', 'LogOut', 'BookUp',
  'RefreshCw', 'RotateCcw', 'Undo2', 'Redo2', 'ArrowLeft', 'ArrowRight', 'ChevronLeft', 'ChevronRight', 'ChevronUp', 'ChevronDown'];

test('every icon is classified: it moves on pointing, or it is still', () => {
  assert.deepEqual(MOVES.filter((n) => !ICON_NAMES.includes(n)), [], 'MOVES names a real icon');
  const css = readFileSync('src/ui/components.css', 'utf8');
  const hover = css.slice(css.indexOf('/* POINTING PREVIEW'), css.indexOf('/* direction-aware icons'));
  const classes = (n: IconName) => [...html(n).match(/class="([^"]*)"/)![1].matchAll(/lucide-([a-z0-9-]+)/g)].map((m) => m[1]);
  for (const n of ICON_NAMES) {
    const marked = /mb-ip/.test(html(n));
    const ruled = classes(n).some((k) => new RegExp(`\\.lucide-${k}(?![a-z0-9-])`).test(hover));
    if (MOVES.includes(n)) assert.ok(marked || ruled, `${n} is in MOVES but nothing moves it`);
    else assert.ok(!marked && !ruled, `${n} moves but is not in MOVES (motion.md lists it, or it stays still)`);
  }
});

test('«وارد کردن» and «خروج» lean in / out, «پیشنهاد به حقیقت» rises: the arrow only', () => {
  assert.equal(html('FolderInput').match(/mb-ip--x/g)?.length, 2);
  assert.equal(html('LogOut').match(/mb-ip--x/g)?.length, 2);
  assert.equal(html('BookUp').match(/mb-ip--up/g)?.length, 2);
});
