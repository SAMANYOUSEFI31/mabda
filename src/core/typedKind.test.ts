import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSplit, hasParagraphs, hasSeveralLines, readLabel, splitGroups, thoughtLabel, truthLabel } from './typedKind.ts';
import { parseThoughtBatch } from './thoughtBatch.ts';
import { parseKnowledgeBatch } from './knowledgeBatch.ts';

test('نوع با نوشتن: «فرض: …» و هم‌خانواده‌ها، با دونقطهٔ صفحهٔ اول صفحه‌کلید گوشی', () => {
  assert.deepEqual(thoughtLabel('فرض: مشتری‌ها جوانند')?.label, { family: 'thought', kind: 'assumption' });
  assert.equal(thoughtLabel('فرض: مشتری‌ها جوانند')?.rest, 'مشتری‌ها جوانند');
  assert.equal(thoughtLabel('سوال:قیمت چقدر؟')?.label.kind, 'question');
  assert.equal(thoughtLabel('پرسش : کی؟')?.label.kind, 'question');
  assert.equal(thoughtLabel('تصمیم باز: کانال فروش')?.label.kind, 'open_decision');
  assert.equal(thoughtLabel('تصمیم‌باز: کانال فروش')?.label.kind, 'open_decision', 'ZWNJ between the words');
  assert.equal(truthLabel('خط قرمز: هرگز تخفیف بالای ۲۰٪')?.label.kind, 'Constraint');
  assert.equal(truthLabel('تصمیم: کانال اصلی اینستاگرام است')?.label.kind, 'Decision');
  assert.equal(truthLabel('واقعیت: جلسه دوشنبه‌هاست')?.label.kind, 'Fact');
  assert.equal(readLabel('- فرض: با بولت')?.rest, 'با بولت');
  assert.equal(readLabel('۱. سؤال: با شماره؟')?.label.kind, 'question');
});

test('نشانهٔ قدیمی قلاب هنوز خوانده می‌شود', () => {
  assert.equal(thoughtLabel('[فرض] مشتری‌ها جوانند')?.label.kind, 'assumption');
  assert.equal(truthLabel('[قید] هرگز')?.label.kind, 'Constraint');
  assert.equal(truthLabel('[Decision] go')?.label.kind, 'Decision');
});

test('هیچ چیز دیگری برچسب نیست: دونقطهٔ پایان جمله، واژه در میانه، برچسب بی‌متن، واژهٔ شبیه', () => {
  assert.equal(readLabel('تخفیف فقط با این دو شرط مجاز است:'), null);
  assert.equal(readLabel('به نظرم فرض: اینکه'), null);
  assert.equal(readLabel('فرض:'), null, 'a label with nothing after it is just a word');
  assert.equal(readLabel('فرضیه: آزمون'), null);
  assert.equal(readLabel('ایده‌ها: سه تا'), null);
  assert.equal(readLabel('ساعت ۱۰:۳۰ جلسه'), null);
  assert.equal(thoughtLabel('تصمیم: X'), null, 'a truth label is not a thought kind');
  assert.equal(truthLabel('فرض: X'), null);
});

test('چطور جدا شود: یک · هر خط · هر بند (خط خالی)', () => {
  const t = 'قیمت را کم کنیم\nچون رقیب ارزان‌تر است\n\nارسال رایگان شود؟';
  assert.equal(splitGroups(t, 'one').length, 1);
  assert.equal(splitGroups(t, 'line').length, 3);
  const p = splitGroups(t, 'paragraph');
  assert.equal(p.length, 2);
  assert.deepEqual(p[0].rest.map((r) => r.text), ['چون رقیب ارزان‌تر است']);
  assert.ok(hasSeveralLines(t));
  assert.ok(hasParagraphs(t));
  assert.ok(!hasParagraphs('الف\nب'));
  assert.ok(!hasSeveralLines('یک خط'));
});

test('پیش‌فرض جدا کردن فقط از نشانهٔ صریح: فهرست یا برچسب ← هر خط؛ متن چندخطی ← یک', () => {
  assert.equal(defaultSplit('- الف\n- ب\n- ج'), 'line');
  assert.equal(defaultSplit('فرض: الف\nسؤال: ب؟'), 'line');
  assert.equal(defaultSplit('۱. الف\n۲. ب'), 'line');
  assert.equal(defaultSplit('امروز فکر کردم\nکه شاید قیمت بالاست'), 'one');
  assert.equal(defaultSplit('- الف\nادامهٔ بی‌بولت'), 'one');
  assert.equal(defaultSplit('تک خط'), 'one');
  assert.equal(defaultSplit('- الف\n  ادامهٔ تورفته\n- ب'), 'line', 'an indented continuation does not break a list');
});

test('چند فکر: برچسب نوشتاری نوع هر مورد را می‌دهد و از متن برداشته می‌شود؛ هر بند یک فکر چندخطی', () => {
  const r = parseThoughtBatch('فرض: مشتری‌ها جوانند\nولی کم‌درآمدند\n\nسؤال: قیمت چقدر\nبرای سه ماه\n\nساده', 'idea', 'paragraph');
  assert.deepEqual(r.map((x) => [x.kind, x.how, x.text]), [
    ['assumption', 'marker', 'مشتری‌ها جوانند\nولی کم‌درآمدند'],
    ['question', 'marker', 'قیمت چقدر\nبرای سه ماه'],
    ['idea', 'default', 'ساده'],
  ]);
});

test('چند دانش: «تصمیم: …» مثل [تصمیم]؛ هر بند یک دانش', () => {
  const r = parseKnowledgeBatch('تصمیم: کانال اصلی اینستاگرام است\nو تلگرام فقط پشتیبانی\n\nخط قرمز: هرگز پیش‌پرداخت نمی‌گیریم', 'paragraph');
  assert.deepEqual(r.map((x) => [x.type, x.how, x.content]), [['Decision', 'label', 'کانال اصلی اینستاگرام است\nو تلگرام فقط پشتیبانی'], ['Constraint', 'label', 'هرگز پیش‌پرداخت نمی‌گیریم']]);
});

test('دکمهٔ نوع برچسبِ نوشته‌شده را هم‌گام می‌کند؛ کادر خالی یا بی‌برچسب دست نمی‌خورد', async () => {
  const { relabel } = await import('./typedKind.ts');
  assert.equal(relabel('فرض: مشتری‌ها جوانند', 'سؤال'), 'سؤال: مشتری‌ها جوانند');
  assert.equal(relabel('- [فرض] الف', 'ایده'), '- ایده: الف', 'the old bracket becomes the taught colon; the bullet stays');
  assert.equal(relabel('۱. تصمیم باز:ب', 'فرض'), '۱. فرض: ب');
  assert.equal(relabel('تصمیم: خرید نقدی', null), 'خرید نقدی', 'a kind with no word: the label (never saved) goes');
  assert.equal(relabel('', 'ایده'), '', 'an empty box stays empty');
  assert.equal(relabel('قیمت چقدر باشد؟', 'سؤال'), 'قیمت چقدر باشد؟', 'no label typed: nothing is written in');
  assert.equal(relabel('فقط با این دو شرط: الف', 'ایده'), 'فقط با این دو شرط: الف');
  assert.equal(relabel('فرض:', 'ایده'), 'فرض:', 'a label with nothing after it is not a label yet');
  assert.equal(relabel('فرض: الف\nب', 'ایده'), 'ایده: الف\nب');
});
