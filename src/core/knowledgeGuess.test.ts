import test from 'node:test';
import assert from 'node:assert/strict';
import { FALLBACK_TITLE, draftRenames, guessTitle, guessType, isAutoTitle, isLeftoverTitle, kindSign, previewLine, titleAfter } from './knowledgeGuess';

const asked = (t: string) => { const k = kindSign(t); return k && !k.sure ? k.type : null; };

test('words never SET the kind: a typed «تصمیم: …» is the only thing that does (2026-12-01, first principles)', () => {
  for (const t of ['بازگشت وجه ممنوع است', 'قرار شد قیمت از ماه بعد عوض شود', 'تصمیم گرفتیم به هیچ وجه تخفیف ندهیم', 'هرگز تخفیف بیش از ۲۰٪ نمی‌دهیم']) {
    assert.equal(guessType(t), 'Fact', t);
    assert.equal(kindSign(t)?.sure, false, t);
  }
});

test('red line: an explicit prohibition is ASKED, and the words are said back', () => {
  for (const t of ['بازگشت وجه ممنوع است', 'تخفیف بالای ۲۰ درصد مجاز نیست', 'اجازه نداریم اطلاعات مشتری را بفروشیم', 'تحت هیچ شرایطی پیام شبانه نمی‌فرستیم', 'به هیچ وجه بدون قرارداد شروع نمی‌کنیم']) assert.equal(asked(t), 'Constraint', t);
  assert.deepEqual(kindSign('بازگشت وجه ممنوع است'), { type: 'Constraint', word: 'ممنوع است', sure: false });
});

test('a negative verb or a past «هرگز» is not even asked about: everyday facts use them (precision rule, 2026-11-30)', () => {
  for (const t of ['تخفیف نداریم', 'فعلاً دفتر حضوری نداریم', 'خانه پارکینگ ندارد', 'هرگز به شیراز نرفته‌ام', 'نمی‌توانیم بیش از ده سفارش بپذیریم', 'واردات این قطعه ممنوع شده']) assert.equal(kindSign(t), null, t);
});

test('decision: «تصمیم گرفتیم / انتخاب کردیم / قرار شد …» is asked; «تصمیم ما» or a question is not', () => {
  for (const t of ['تصمیم گرفتیم اینستاگرام کانال اصلی باشد', 'انتخاب کردیم ارسال را با پست پیشتاز انجام بدهیم', 'قرار شد قیمت از ماه بعد عوض شود', 'تصمیم گرفتیم تخفیف ندهیم']) assert.equal(asked(t), 'Decision', t);
  for (const t of ['تصمیم ما دربارهٔ قیمت هنوز معلوم نیست', 'هنوز تصمیم نگرفته‌ایم', 'قرار شد کی بیاید؟']) assert.equal(kindSign(t), null, t);
});

test('a prohibition is asked before a decision; a plain sentence says nothing', () => {
  assert.equal(asked('تصمیم گرفتیم به هیچ وجه تخفیف ندهیم'), 'Constraint');
  for (const t of ['مخاطب اصلی ما فریلنسرهای طراح‌اند', 'قیمت اشتراک ماهانه پانصد هزار تومان است', '', '   ']) assert.equal(kindSign(t), null, t);
});

test('Arabic letters, ZWNJ and punctuation do not matter', () => {
  assert.equal(asked('اجازه نمي‌دهيم کسی وارد شود'), 'Constraint');
  assert.equal(asked('«ممنوع است»!'), 'Constraint');
  assert.equal(asked('تصمیم گرفتیم، کانال تلگرام باشد.'), 'Decision');
});

test('title: the first sentence, no list marker, no trailing punctuation, never cut mid-word, a mention loses its @«»', () => {
  assert.equal(guessTitle('مخاطب اصلی ما فریلنسرهای طراح‌اند. بیشترشان زیر سی سال دارند.'), 'مخاطب اصلی ما فریلنسرهای طراح‌اند');
  assert.equal(guessTitle('- قیمت پایه: پانصد هزار تومان\nخط دوم'), 'قیمت پایه: پانصد هزار تومان');
  assert.equal(guessTitle('## لحن برند\nمتن'), 'لحن برند');
  const long = guessTitle('این یک جملهٔ بسیار بلند است که هیچ نقطه‌ای ندارد و باید در مرز یک واژه بریده شود نه وسط آن');
  assert.ok(long.length <= 60 && !long.endsWith(' ') && 'این یک جملهٔ بسیار بلند است که هیچ نقطه‌ای ندارد و باید در مرز یک واژه بریده شود نه وسط آن'.startsWith(long.replace(/…$/, '')));
  assert.equal(guessTitle('بر پایهٔ @«قیمت پایه» عمل می‌کنیم'), 'بر پایهٔ قیمت پایه عمل می‌کنیم');
  assert.equal(guessTitle(''), FALLBACK_TITLE);
  assert.equal(guessTitle('   \n  '), FALLBACK_TITLE);
  assert.equal(guessTitle('فقط یک کلمه'), 'فقط یک کلمه');
});

test('title: no Markdown signs — bold, a link, code, a table or a code block never reach it', () => {
  assert.equal(guessTitle('**قیمت پایه** پانصد هزار تومان است.'), 'قیمت پایه پانصد هزار تومان است');
  assert.equal(guessTitle('[سایت ما](https://example.com) فقط فارسی است'), 'سایت ما فقط فارسی است');
  assert.equal(guessTitle('`MABDA` نام پروژه است'), 'MABDA نام پروژه است');
  assert.equal(guessTitle('> نقل از مشتری: خیلی راضی‌ام'), 'نقل از مشتری: خیلی راضی‌ام');
  assert.equal(guessTitle('```\nnpm run x\n```\nدستور ساخت'), 'دستور ساخت');
  assert.equal(guessTitle('| کار | مسئول |\n|---|---|\n| طراحی | سارا |'), 'کار، مسئول');
  assert.equal(guessTitle('| کار | مسئول |\n|---|---|\n| طراحی | سارا |\n\nتقسیم کار تیم'), 'تقسیم کار تیم');
});

test('a marker counts only as a whole word: «استاندارد» is not «ندارد», «برقرار شد» is not «قرار شد» (algorithm review #1)', () => {
  assert.equal(kindSign('این بسته استاندارد است'), null);
  assert.equal(kindSign('ارتباط با مشتری برقرار شد'), null);
  assert.equal(asked('قرار شد جمعه‌ها تعطیل باشیم'), 'Decision');
  assert.equal(asked('استفاده از تلفن ممنوعه است'), 'Constraint');
});

test('a habit said as a rule is asked about with its words, never set; a past, a capacity, a wish or a hedge is not even asked', () => {
  assert.deepEqual(kindSign('هرگز تخفیف بیش از ۲۰٪ نمی‌دهیم'), { type: 'Constraint', word: 'هرگز … نمی\u200cدهیم', sure: false });
  assert.equal(kindSign('نباید قبل از ۹ تماس بگیریم')?.sure, false);
  for (const t of ['هرگز نمی‌دانستیم', 'هیچ‌وقت نمی‌توانیم همه را راضی کنیم', 'هرگز نمی‌خواهیم شعبه بزنیم', 'هرگز به شیراز نرفته‌ام', 'شاید نباید قیمت را بالا ببریم', 'نباید می‌رفتیم']) assert.equal(kindSign(t), null, t);
});

test('previewLine: a heading and its list on one line without the list signs', () => {
  assert.equal(previewLine('سلامت\n- هر روز ۸ لیوان آب بنوش.\n- **پنی‌سیلین** نه.'), 'سلامت؛ هر روز ۸ لیوان آب بنوش. پنی‌سیلین نه.');
  assert.equal(previewLine('یک فکر ساده'), 'یک فکر ساده');
  assert.equal(previewLine('اول\n\n\nدوم'), 'اول؛ دوم');
});

test('a number that IS the text is kept in the title; only list and heading signs go', () => {
  assert.equal(guessTitle('۲۰ درصد درآمد ماهانه را پس‌انداز کن.'), '۲۰ درصد درآمد ماهانه را پس‌انداز کن');
  assert.equal(guessTitle('30 دقیقه پیاده‌روی'), '30 دقیقه پیاده‌روی');
  assert.equal(guessTitle('3.5 کیلو قهوه در ماه'), '3.5 کیلو قهوه در ماه');
  assert.equal(guessTitle('-5 درجه یعنی یخبندان'), '-5 درجه یعنی یخبندان');
  assert.equal(guessTitle('1. اول این'), 'اول این');
  assert.equal(guessTitle('- مورد'), 'مورد');
  assert.equal(guessTitle('## تیتر'), 'تیتر');
});

// LOCKED (owner decision 2026-12-02, «تصمیم‌های باقی‌مانده» ۴): kindSign only ASKS (sure: false) and cites its word, so it stays — but
// its word lists are a list of cases in an open domain (algorithm gate 10). No word or exception is added or removed without a new
// decision and a bench run on adversarial Persian fixtures. This test fails on any change to the 44 lines of knowledgeGuess.ts from `PROHIBITION` on.
test('kindSign word lists are locked', async () => {
  const { readFileSync } = await import('node:fs');
  const { createHash } = await import('node:crypto');
  const source = readFileSync(new URL('./knowledgeGuess.ts', import.meta.url), 'utf8');
  // from the first list on, wherever it stands: an import above it is not a change of the lists
  const lines = source.slice(source.indexOf('const PROHIBITION')).split('\n').slice(0, 44).join('\n') + '\n';
  assert.equal(createHash('sha256').update(lines).digest('hex').slice(0, 16), 'afa933fad80d3cd5', 'the kindSign lists changed: this needs the owner\'s decision and a bench run');
  assert.equal(kindSign('ورود با کفش ممنوع است.')?.sure, false, 'it asks, never decides');
});

test('§۱۰۱ the text\'s own title follows the text; one she wrote stays; nothing is guessed about which it is', () => {
  const was = 'قیمت هر جلسه ۸۰۰ هزار تومان است.', now = 'قیمت هر جلسه ۹۰۰ هزار تومان است.';
  assert.equal(titleAfter(guessTitle(was), was, now), 'قیمت هر جلسه ۹۰۰ هزار تومان است');
  assert.equal(titleAfter('قیمت جلسه', was, now), 'قیمت جلسه');
  assert.equal(titleAfter(guessTitle(was), was, '  '), guessTitle(was), 'an emptied text names nothing');
  assert.equal(isAutoTitle(FALLBACK_TITLE, ''), false);
  // left from an earlier text only when the log holds that text
  const o = { title: guessTitle(was), content: now };
  assert.equal(isLeftoverTitle(o, [{ before: { content: was } }]), true);
  assert.equal(isLeftoverTitle(o, [{ before: { title: 'x' } }, {}]), false);
  assert.equal(isLeftoverTitle({ title: 'قیمت جلسه', content: now }, [{ before: { content: was } }]), false);
  // two titles that are both the texts' own say nothing the texts do not
  assert.equal(draftRenames({ title: guessTitle(was), content: was, draft: { title: guessTitle(now), content: now } }), false);
  assert.equal(draftRenames({ title: 'قیمت جلسه', content: was, draft: { title: 'نرخ جلسه', content: now } }), true);
});

test('§۱۱۲ a cut title says it was cut, and an item saved with the older cut still has «the text\'s own title»', () => {
  const pay = 'به همکارهایی که تازه آمده‌اند پیش از سه ماه مساعده نمی‌دهیم';
  const long = `${pay} و این را روز اول می‌گوییم`;
  assert.match(guessTitle(long), /\S…$/, 'its verb, and its «نه», may be in what was cut');
  assert.ok(guessTitle(long).length <= 60);
  assert.equal(guessTitle(pay), pay, 'a sentence that fits is whole');
  const before = long.slice(0, 60).replace(/\s+\S*$/, '');
  assert.ok(isAutoTitle(before, long), 'the title the same text gave before');
  assert.equal(titleAfter(before, long, 'متن تازه است'), 'متن تازه است');
  // one word before a full stop is not a sentence
  assert.equal(guessTitle('Dr. Karimi appointment moved to Tuesday'), 'Dr. Karimi appointment moved to Tuesday');
  assert.equal(guessTitle('سلام. فردا جلسه داریم. دیر نکن.'), 'سلام. فردا جلسه داریم');
  assert.equal(guessTitle('آخ آخ!! یادم رفت'), 'آخ آخ');
  assert.equal(guessTitle('- [ ] خرید شیر'), 'خرید شیر');
});

test('§۱۱۲ a question inside the text says no kind, and «هیچ‌وقت» is said back whole', () => {
  assert.equal(kindSign('قرار شد پنجشنبه باشد یا جمعه؟ یادم نیست'), null);
  assert.equal(kindSign('قرار شد پنجشنبه باشد. ساعتش کی بود؟ می‌پرسم.')?.type, 'Decision');
  assert.equal(kindSign('هیچ‌وقت بدون بیمه سفر نمی‌رویم')?.word, 'هیچ‌وقت … نمی‌رویم');
  assert.equal(kindSign('هرگز نسیه نمی‌دهیم')?.word, 'هرگز … نمی‌دهیم');
});
