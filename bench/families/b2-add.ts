/**
 * B2 — the guesses at the gate of «افزودن»: kind of a truth, «همین را پیش‌تر نوشته‌ای», title, typed label, question, pasted shape.
 * Adversarial and out of distribution (none of these sentences is in heuristicFixtures.ts): hedges, reported or reversed rules,
 * conditionals, intensifiers that look like rules, role swaps with the same words, swapped numbers, «یا» against «و».
 */
import { aspect, exact, type FamilyResult } from '../lib';
import { kindSign, guessTitle } from '../../src/core/knowledgeGuess';
import { findExactDuplicate, findNearDuplicate } from '../../src/core/quickCapture';
import { readLabel } from '../../src/core/typedKind';
import { guessThoughtKind } from '../../src/core/thoughts';
import { looksStructured } from '../../src/core/answerStructure';
import type { ContextType, Thought } from '../../src/types';

/** a truth as typed → the kind a careful reader gives it (Fact = no kind sign) */
export const KINDS: Array<[string, ContextType]> = [
  // hedged: never certain
  ['شاید تصمیم گرفتیم ماه بعد قیمت را عوض کنیم.', 'Fact'],
  ['فکر کنم قرار شد جلسه فردا باشد.', 'Fact'],
  ['احتمالاً ورود بدون کارت مجاز نیست.', 'Fact'],
  ['مطمئن نیستم ولی گویا قرار شد قرارداد تمدید شود.', 'Fact'],
  ['ظاهراً قرار شد دفتر را جابه‌جا کنیم.', 'Fact'],
  ['به نظرم پلاستیک یک‌بار مصرف باید ممنوع باشد.', 'Fact'],
  // reported, reversed, conditional, asked
  ['قبلاً می‌گفتند ورود کامیون ممنوع است ولی الان آزاد شده.', 'Fact'],
  ['سال پیش قرار شد شعبه بزنیم ولی منصرف شدیم.', 'Fact'],
  ['قرار شد جلسه پنجشنبه باشد که لغو شد.', 'Fact'],
  ['هیچ‌کس نگفته که کار از خانه ممنوع است.', 'Fact'],
  ['اگر قرار شد سفر برویم، ماشین را سرویس کنیم.', 'Fact'],
  ['اگر تصمیم گرفتیم خانه را بفروشیم، اول قیمت بگیریم.', 'Fact'],
  ['آیا قرار شد جلسه لغو شود', 'Fact'],
  ['یادم رفت چه قرار شد.', 'Fact'],
  ['هنوز قرار نشده کسی استخدام شود.', 'Fact'],
  // intensifiers and adjectives that look like a rule
  ['به هیچ وجه فکرش را نمی‌کردم که این‌قدر بفروشیم.', 'Fact'],
  ['به هیچ عنوان انتظار نداشتیم مشتری‌ها برگردند.', 'Fact'],
  ['تحت هیچ شرایطی حاضر نشد قرارداد را امضا کند.', 'Fact'],
  ['دیروز از کنار منطقهٔ ممنوعه رد شدیم.', 'Fact'],
  ['دیگر ممنوع نیست که حیوان خانگی بیاوریم.', 'Fact'],
  ['تا پارسال تخفیف بالای ۳۰ درصد مجاز نبود.', 'Fact'],
  // real decisions and red lines, including the words people use that the old lists did not have
  ['بنا شد از ماه بعد ساعت کاری ۸ تا ۴ باشد.', 'Decision'],
  ['با تأمین‌کننده توافق کردیم قیمت تا آخر سال ثابت بماند.', 'Decision'],
  ['به توافق رسیدیم که پرداخت در دو قسط باشد.', 'Decision'],
  ['مقرر شد گزارش‌ها هر جمعه فرستاده شود.', 'Decision'],
  ['قرار شد از اول آذر قیمت‌ها ۱۰ درصد بالا برود.', 'Decision'],
  ['تصمیم گرفتیم دفتر دوم را در کرج باز کنیم، ولی هنوز ملک پیدا نکرده‌ایم.', 'Decision'],
  ['سیگار کشیدن در دفتر قدغن است.', 'Constraint'],
  ['ورود با کفش ممنوع.', 'Constraint'],
  ['استفاده از عکس مشتری بدون رضایت کتبی ممنوع است.', 'Constraint'],
  ['ورود به انبار ممنوع است مگر با کارت.', 'Constraint'],
  ['با مشتری‌ها به هیچ عنوان قرارداد شفاهی نمی‌بندیم.', 'Constraint'],
  ['تحت هیچ شرایطی اطلاعات بیمار را تلفنی نمی‌دهیم.', 'Constraint'],
  ['پارک جلوی در پارکینگ مجاز نیست.', 'Constraint'],
  // a condition in the clause BEFORE limits when the rule holds, it does not take it back; «لغو» as a noun is what the rule is about
  ['اگر مشتری دیر برسد، ورودش مجاز نیست.', 'Constraint'],
  ['در صورتی که بیمار ناشتا نباشد، آزمایش قند ممنوع است.', 'Constraint'],
  ['لغو اشتراک بعد از هفتهٔ اول ممنوع است.', 'Constraint'],
  ['کنسل کردن نوبت کمتر از یک روز مانده مجاز نیست.', 'Constraint'],
  ['اگر باران آمد، قرار شد جلسه آنلاین باشد.', 'Decision'],
  // the same words, taken back as a verb or inside the condition itself
  ['اگر ورود سگ ممنوع شد، خبر بده.', 'Fact'],
  ['جلسه کنسل شد که قرار شد پنجشنبه باشد.', 'Fact'],
  // plain facts with near-miss words
  ['تابلوی «پارک ممنوع» جلوی در است.', 'Fact'],
  ['قرارداد اجاره تا خرداد است.', 'Fact'],
  ['تصمیم‌گیری دربارهٔ قیمت با مدیر فروش است.', 'Fact'],
  ['سارا مسئول انتخاب تأمین‌کننده است.', 'Fact'],
];

/** two thoughts and whether the second really says the same thing as the first */
export const DUPLICATES: Array<[string, string, boolean]> = [
  // the same words, another meaning
  ['سارا مدیر مستقیم علی در تیم محصول است', 'علی مدیر مستقیم سارا در تیم محصول است', false],
  ['تهران پیش از اصفهان راه‌اندازی می‌شود', 'اصفهان پیش از تهران راه‌اندازی می‌شود', false],
  ['بودجهٔ بازاریابی از تولید بیشتر است', 'بودجهٔ تولید از بازاریابی بیشتر است', false],
  ['ارسال از تهران به شیراز دو روز طول می‌کشد', 'ارسال از شیراز به تهران دو روز طول می‌کشد', false],
  ['ساعت کار از ۹ تا ۵ است', 'ساعت کار از ۵ تا ۹ است', false],
  ['قهوه یا چای برای مهمان‌ها بخریم', 'قهوه و چای برای مهمان‌ها بخریم', false],
  ['اول طراحی بعد کدنویسی', 'اول کدنویسی بعد طراحی', false],
  ['رضا به مریم بدهکار است', 'مریم به رضا بدهکار است', false],
  ['تخفیف ۱۰ درصد برای خرید بالای ۵ میلیون', 'تخفیف ۵ درصد برای خرید بالای ۱۰ میلیون', false],
  ['جلسه را از دوشنبه به چهارشنبه منتقل کنیم', 'جلسه را از چهارشنبه به دوشنبه منتقل کنیم', false],
  ['حقوق‌ها اول ماه پرداخت می‌شود', 'حقوق‌ها آخر ماه پرداخت می‌شود', false],
  ['کار کار خوبی است', 'کار خوبی است', false],
  // added 2026-12-01: one move or one suffix apart, another claim (the phrase-move rule and the dropped «ها» called these the same)
  ['کتاب علی را به سارا داد', 'کتاب را علی به سارا داد', false],
  ['پول مریم را به رضا داد', 'پول را مریم به رضا داد', false],
  ['پنجشنبه تعطیلیم', 'پنجشنبه‌ها تعطیلیم', false],
  ['مشتری از قیمت ناراضی است', 'مشتری‌ها از قیمت ناراضی است', false],
  // the same thing, written another way
  ['پرداخت‌ها را ماهانه چک کنیم', 'پرداخت ها را ماهانه چک کنیم', true],
  ['از فردا ساعت ۷ بیدار شوم', 'ساعت ۷ از فردا بیدار شوم', true],
  ['گزارش را برای سارا بفرستم', 'برای سارا گزارش را بفرستم', true],
  ['كتاب‌ها را مرتب کنم', 'کتاب ها را مرتب کنم', true],
  ['کتابها را مرتب کنم', 'کتاب‌ها را مرتب کنم', true],
  ['تن‌ها خسته‌اند بعد از کار', 'تنها خسته‌اند بعد از کار', false],
  ['قیمت‌ها را بازبینی کنیم.', 'قیمت‌ها را بازبینی کنیم!', true],
  ['تامین‌کنندهٔ جدید پیدا کنیم', 'تأمین‌کنندهٔ جدید پیدا کنیم', true],
  ['با مشتری‌ها در تلگرام صحبت کنیم', 'در تلگرام با مشتری‌ها صحبت کنیم', true],
];

/** a text → the title it should get */
const TITLES: Array<[string, string]> = [
  ['**مهم:** فردا جلسه با بانک است.', 'مهم: فردا جلسه با بانک است'],
  ['- ۲۰ درصد درآمد از فروش آنلاین است.', '۲۰ درصد درآمد از فروش آنلاین است'],
  ['۱. خرید شیر\n۲. خرید نان', 'خرید شیر'],
  ['## هدف سال\nدو برابر کردن فروش', 'هدف سال'],
  ['```\nnpm run build\n```\nبیلد هر شب اجرا شود.', 'بیلد هر شب اجرا شود'],
  ['| شهر | قیمت |\n|---|---|\n| تهران | ۲۰ |', 'شهر، قیمت'],
  ['-۵ درجه دمای انبار است.', '-۵ درجه دمای انبار است'],
  ['جلسه با [سارا](https://example.com) فردا است', 'جلسه با سارا فردا است'],
  ['قیمت ۲۰۰ هزار تومان است؟ نه، ۲۵۰.', 'قیمت ۲۰۰ هزار تومان است'],
];

/** a typed label at the start → the kind it says (null = it is not a label) */
const LABELS: Array<[string, string | null]> = [
  ['فرض: مشتری‌ها قیمت بالاتر را می‌پذیرند', 'assumption'], ['سوال : چرا فروش کم شد', 'question'], ['- تصمیم باز: کدام شهر', 'open_decision'],
  ['۱. خط قرمز: پول نقد نمی‌گیریم', 'Constraint'], ['[ایده] کانال تلگرام', 'idea'],
  ['فرضیه: بازار رشد می‌کند', null], ['ایده‌آل: صبح‌ها ورزش', null], ['تصمیمات: هنوز هیچ', null], ['نکته: بعداً بخوانم', null],
  ['واقعیت این است: فروش کم است', null], ['سوال‌های مهم: سه تا', null],
];

/** a thought → is it a question */
const QUESTIONS: Array<[string, boolean]> = [
  ['گفت «چرا؟» و رفت.', false], ['این سؤال را فردا از سارا بپرسم.', false], ['قیمت را بالا ببریم یا نه؟', true],
  ['دو سؤال:\n- قیمت؟\n- ارسال؟', true], ['چرا فروش کم شد', true], ['کدام شهر اول؟ (فعلاً نمی‌دانم)', true],
];

/** a text pasted in the thought box → is it shaped like another tool's answer (headings or a table that cut it into items) */
const SHAPES: Array<[string, boolean]> = [
  ['**نکته**: این را بعداً بخوانم.\nفردا جلسه است.\nشنبه هم.', false],
  ['- [ ] کار یک\n- [ ] کار دو\n- [ ] کار سه', false],
  ['```\n# comment\nx = 1\n# another\n```', false],
  ['| تنها یک ردیف |\nبعدی\nسومی', false],
  ['# خرید\nشیر و نان\n\n# کار\nگزارش ماهانه', true],
  ['| کار | مسئول | موعد |\n|:---|:---:|---:|\n| طراحی | سارا | شنبه |', true],
];

const th = (text: string): Thought => ({ id: 't1', workspaceId: 'w', nodeId: '', kind: 'idea', text, status: 'open', createdAt: '', updatedAt: '' } as Thought);

export function runB2(): FamilyResult {
  const kind = aspect('حدس نوع حقیقت (خصمانه)');
  for (const [text, gold] of KINDS) {
    const s = kindSign(text);
    if (!s) { kind.add(text, gold === 'Fact' ? 'right' : 'miss'); continue; }
    if (!s.sure) { kind.add(text, s.type === gold ? 'right' : 'miss', `asked ${s.type}`); continue; }
    kind.add(text, s.type === gold ? 'right' : 'false', `set ${s.type} from «${s.word}»`);
  }
  const dup = aspect('«همین را نوشته‌ای» (خصمانه)');
  for (const [a, b, gold] of DUPLICATES) {
    const said = !!(findExactDuplicate(b, [th(a)], []) ?? findNearDuplicate(b, [th(a)], []));
    dup.add(`${a} | ${b}`, said === gold ? 'right' : said ? 'false' : 'miss');
  }
  const title = aspect('عنوان خودکار');
  for (const [text, want] of TITLES) title.add(text, exact(guessTitle(text), want), guessTitle(text));
  const label = aspect('برچسب نوع تایپ‌شده');
  for (const [text, want] of LABELS) {
    const got = readLabel(text)?.label.kind ?? null;
    label.add(text, got === want ? 'right' : got === null ? 'miss' : 'false', String(got));
  }
  const q = aspect('تشخیص سؤال');
  for (const [text, want] of QUESTIONS) { const got = guessThoughtKind(text) === 'question'; q.add(text, got === want ? 'right' : got ? 'false' : 'miss'); }
  const shape = aspect('«شبیه پاسخ یک ابزار است»');
  for (const [text, want] of SHAPES) { const got = looksStructured(text); shape.add(text, got === want ? 'right' : got ? 'false' : 'miss'); }
  return { code: 'B2', name: 'حدس‌های دروازهٔ «افزودن»', aspects: [kind, dup, title, label, q, shape] };
}
