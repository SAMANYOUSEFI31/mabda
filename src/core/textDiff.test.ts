import test from 'node:test';
import assert from 'node:assert/strict';
import { timed } from './timing.testkit';
import { diffWords, isSame, mergeable, sidesOf, tellApart, titleSimilarity, tokenize } from './textDiff';

const join = (segs: ReturnType<typeof diffWords>, kind: string) => segs.filter((s) => s.kind === kind).map((s) => s.text);

test('tokenize keeps Persian words (with half-space) whole, splits punctuation and whitespace', () => {
  assert.deepEqual(tokenize('می‌خواهیم، بفروشیم.'), ['می‌خواهیم', '،', ' ', 'بفروشیم', '.']);
  assert.deepEqual(tokenize('قیمت 5M تومان'), ['قیمت', ' ', '5M', ' ', 'تومان']);
});

test('a changed word is shown as removed + added; the rest stays', () => {
  const d = diffWords('قیمت پایه ماهانه پنج میلیون تومان است', 'قیمت پایه ماهانه هفت میلیون تومان است');
  assert.deepEqual(join(d, 'del'), ['پنج']);
  assert.deepEqual(join(d, 'add'), ['هفت']);
  assert.equal(sidesOf(d).before.map((s) => s.text).join(''), 'قیمت پایه ماهانه پنج میلیون تومان است');
  assert.equal(sidesOf(d).after.map((s) => s.text).join(''), 'قیمت پایه ماهانه هفت میلیون تومان است');
});

test('inserted and deleted words, mixed RTL/LTR text, identical text', () => {
  const ins = diffWords('مخاطب ما طراحان هستند', 'مخاطب اصلی ما طراحان فریلنسر هستند');
  assert.deepEqual(join(ins, 'add').map((x) => x.trim()), ['اصلی', 'فریلنسر']);
  assert.deepEqual(join(ins, 'del'), []);
  const mixed = diffWords('از Notion و Slack استفاده می‌کنیم', 'از Linear و Slack استفاده می‌کنیم');
  assert.deepEqual([join(mixed, 'del'), join(mixed, 'add')], [['Notion'], ['Linear']]);
  assert.equal(isSame(diffWords('الف ب', 'الف ب')), true);
  assert.equal(isSame(diffWords('', '')), true);
  assert.deepEqual(diffWords('', 'تازه'), [{ kind: 'add', text: 'تازه' }]);
  assert.deepEqual(diffWords('قدیمی', ''), [{ kind: 'del', text: 'قدیمی' }]);
});

test('reassembling either side always gives back the original text (fuzz)', () => {
  const words = ['الف', 'ب', 'پ', 'قیمت', 'می‌شود', '،', '.', ' ', 'X1', 'تومان'];
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const text = () => Array.from({ length: Math.floor(rnd() * 25) }, () => words[Math.floor(rnd() * words.length)]).join(' ');
  for (let i = 0; i < 200; i++) {
    const a = text(), b = text();
    const sides = sidesOf(diffWords(a, b));
    assert.equal(sides.before.map((s) => s.text).join(''), a);
    assert.equal(sides.after.map((s) => s.text).join(''), b);
  }
});

test('very long texts do not hang (fall back to one replaced block)', () => {
  const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join(' ');
  const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join(' ');
  const { ms, value: d } = timed(() => diffWords(a, b), 2000);
  assert.ok(ms < 2000, `took ${ms}ms`);
  assert.deepEqual(d.map((s) => s.kind), ['del', 'add']);
});

test('titleSimilarity: close titles score high, unrelated ones low', () => {
  assert.ok(titleSimilarity('قیمت پایه محصول', 'قیمت پایه ماهانهٔ محصول') > 0.5);
  assert.ok(titleSimilarity('قیمت پایه', 'لحن برند') < 0.2);
  assert.equal(titleSimilarity('', 'x'), 0);
});

import { diffStats, diffSummary } from './textDiff';
import { versionTexts } from './versionHistory';
import type { ContextChange } from '../types';

test('diffStats / diffSummary: words removed and added, in plain Persian', () => {
  const s = diffWords('قیمت ماهانه ۳۰۰ هزار تومان است', 'قیمت ماهانه ۴۵۰ هزار تومان برای چهار بسته است');
  assert.deepEqual(diffStats(s), { removed: 1, added: 4 });
  assert.equal(diffSummary(s), '1 کلمه حذف، 4 کلمه اضافه');
  assert.equal(diffSummary(diffWords('الف ب', 'الف ب')), 'متن تغییری نکرده');
  assert.equal(diffSummary(diffWords('الف ب', 'الف')), '1 کلمه حذف');
  assert.equal(diffSummary(diffWords('الف ب', 'الف ب.')), 'فقط نشانه‌گذاری یا فاصله عوض شد');
  assert.equal(diffSummary(diffWords('a', 'b c'), (n) => `«${n}»`), '«1» کلمه حذف، «2» کلمه اضافه');
});

const ch = (id: string, p: Partial<ContextChange>): ContextChange => ({ id, workspaceId: 'w', objectId: 'o1', fromVersion: 0, toVersion: 1, kind: 'edited', actor: 'user', at: '2026-01-01T00:00:00Z', ...p } as ContextChange);
test('versionTexts: every version of one object rebuilt from its Change records', () => {
  const v = versionTexts([
    ch('c3', { fromVersion: 2, toVersion: 3, at: '2026-01-03T00:00:00Z', before: { content: 'دو' }, after: { content: 'سه' } }),
    ch('c1', { kind: 'created', fromVersion: 0, toVersion: 1, at: '2026-01-01T00:00:00Z', after: { title: 'عنوان', content: 'یک' } }),
    ch('c2', { fromVersion: 1, toVersion: 2, at: '2026-01-02T00:00:00Z', before: { content: 'یک' }, after: { content: 'دو', title: 'عنوان تازه' } }),
    ch('m', { kind: 'status_changed', fromVersion: 3, toVersion: 3, at: '2026-01-04T00:00:00Z', before: { status: 'Proposed' }, after: { status: 'Confirmed' } }),
  ]);
  assert.deepEqual(v.map((x) => [x.version, x.title, x.content]), [[1, 'عنوان', 'یک'], [2, 'عنوان تازه', 'دو'], [3, 'عنوان تازه', 'سه']]);
  assert.deepEqual(versionTexts([]), []);
  // only an edit is known (no creation record): its before and after are still two comparable versions
  assert.deepEqual(versionTexts([ch('x', { fromVersion: 4, toVersion: 5, before: { content: 'الف' }, after: { content: 'ب' } })]).map((x) => [x.version, x.content]), [[4, 'الف'], [5, 'ب']]);
});

test('versionTexts: a creation record without text — the first version\'s text comes from the first edit\'s before', () => {
  const v = versionTexts([
    ch('c1', { kind: 'created', fromVersion: 0, toVersion: 1, at: '2026-01-01T00:00:00Z', after: { type: 'Fact', title: 'عنوان', status: 'Confirmed' } }),
    ch('c2', { fromVersion: 1, toVersion: 2, at: '2026-01-02T00:00:00Z', before: { content: 'یک' }, after: { content: 'دو' } }),
  ]);
  assert.deepEqual(v.map((x) => [x.version, x.title, x.content]), [[1, 'عنوان', 'یک'], [2, 'عنوان', 'دو']]);
});

test('versionTexts: an edit that does not carry the text (only the type) keeps the first version\'s text — learnt from a later edit', () => {
  const v = versionTexts([
    ch('c1', { kind: 'created', fromVersion: 0, toVersion: 1, at: '2026-01-01T00:00:00Z', after: { type: 'Fact', title: 'عنوان', status: 'Confirmed' } }),
    ch('c2', { fromVersion: 1, toVersion: 2, at: '2026-01-02T00:00:00Z', before: { type: 'Fact' }, after: { type: 'Decision' } }),
    ch('c3', { fromVersion: 2, toVersion: 3, at: '2026-01-03T00:00:00Z', before: { content: 'یک' }, after: { content: 'دو' } }),
  ]);
  assert.deepEqual(v.map((x) => [x.version, x.content]), [[1, 'یک'], [2, 'یک'], [3, 'دو']]);
});

test('mergeable: a small edit reads as one tracked change, a rewrite or no change does not', () => {
  assert.equal(mergeable(diffWords('معادل سه ماه هزینهٔ ثابت را نقد نگه می‌دارم', 'معادل شش ماه هزینهٔ ثابت را نقد نگه می‌دارم')), true);
  assert.equal(mergeable(diffWords('سفر نوروز به اصفهان می‌رویم', 'امسال تعطیلات را در خانه می‌مانیم و کار می‌کنیم')), false);
  assert.equal(mergeable(diffWords('یک متن', 'یک متن')), false);
});

test('tellApart: an earlier text is named by its own words where it differs, or by what it lacks (§۱۱۷)', () => {
  assert.deepEqual(tellApart('جلسهٔ شنبه\nارسال رایگان را فعلاً نگه می‌داریم.', 'جلسهٔ شنبه\nارسال رایگان از ۸۰۰ هزار تومان.'), { words: 'ارسال رایگان را فعلاً نگه می‌داریم.', missing: false });
  assert.deepEqual(tellApart('جلسهٔ شنبه', 'جلسهٔ شنبه\nقیمت ثابت ماند.'), { words: 'قیمت ثابت ماند.', missing: true });
  assert.deepEqual(tellApart('سه روز', 'دو روز'), { words: 'سه روز', missing: false });
  assert.equal(tellApart('یک، دو', 'یک دو'), null);
  const long = tellApart(`الف ${'کلمه '.repeat(40)}`, 'ب')!; assert.ok(long.words.length <= 61 && long.words.endsWith('…'));
});
