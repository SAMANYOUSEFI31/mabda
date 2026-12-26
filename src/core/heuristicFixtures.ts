/**
 * Realistic Persian examples with the answer a careful person would give, used to MEASURE the automatic guesses of «افزودن»
 * (heuristicPrecision.test.ts). The rule for every guess (the user, 2026-11-30): whatever it does or says must be right; where a
 * rule cannot be sure it stays quiet. These lists are the evidence for that, and they grow whenever a wrong guess is found.
 */
import type { ContextType } from '../types';

/** a truth as it is typed, and its kind */
export const TRUTH_KINDS: Array<[string, ContextType]> = [
  // facts that use a negative verb (the old «weak» words read all of these as a red line)
  ['فعلاً دفتر حضوری نداریم.', 'Fact'],
  ['خانه پارکینگ ندارد.', 'Fact'],
  ['ماشین ندارم و با مترو می‌روم.', 'Fact'],
  ['این مدل گارانتی ندارد.', 'Fact'],
  ['بیمهٔ تکمیلی نداریم.', 'Fact'],
  ['شنبه‌ها کلاس نمی‌روم.', 'Fact'],
  ['اینترنت خانه شب‌ها وصل نمی‌شود.', 'Fact'],
  ['با این بودجه نمی‌شود دو نفر استخدام کرد.', 'Fact'],
  ['در اسنپ‌فود سفارش نمی‌گیریم چون کمیسیونش زیاد است.', 'Fact'],
  ['مشتری‌های شرکتی معمولاً پیش‌پرداخت نمی‌دهند.', 'Fact'],
  ['هیچ‌وقت ضرر نکرده‌ایم.', 'Fact'],
  ['هرگز به شیراز نرفته‌ام.', 'Fact'],
  ['نمی‌توانیم بیشتر از ده سفارش در روز بپذیریم؛ ظرفیت آشپزخانه همین است.', 'Fact'],
  ['واردات این قطعه از پارسال ممنوع شده و قیمتش دو برابر شده.', 'Fact'],
  // plain facts
  ['جلسهٔ هفتگی دوشنبه‌ها ساعت ۱۰ است.', 'Fact'],
  ['به بادام‌زمینی حساسیت دارم.', 'Fact'],
  ['بودجهٔ این کار ۲۰ میلیون تومان است.', 'Fact'],
  ['مخاطب اصلی ما زنان ۲۵ تا ۴۰ سالهٔ تهرانی‌اند.', 'Fact'],
  ['اجارهٔ دفتر ماهی ۱۸ میلیون است.', 'Fact'],
  ['لحن ما گرم و محترمانه است.', 'Fact'],
  ['سه نفر در تیم پشتیبانی کار می‌کنند.', 'Fact'],
  ['قرارداد با تأمین‌کننده تا اسفند اعتبار دارد.', 'Fact'],
  ['استاندارد ایمنی ما ISO 9001 است.', 'Fact'],
  ['هنوز تصمیم نگرفته‌ایم کدام شهر را اول باز کنیم.', 'Fact'],
  ['تصمیم ما دربارهٔ قیمت هنوز معلوم نیست.', 'Fact'],
  ['خط قرمزهای برند را باید جمع کنیم.', 'Fact'],
  // decisions, said with an explicit decision verb
  ['تصمیم گرفتیم فروش اول فقط آنلاین باشد.', 'Decision'],
  ['تصمیم گرفتم صبح‌ها ورزش کنم.', 'Decision'],
  ['قرار شد گزارش ماهانه را سارا بنویسد.', 'Decision'],
  ['قرار گذاشتیم جمعه‌ها گوشی خاموش باشد.', 'Decision'],
  ['از بین سه پیشنهاد، تهران را انتخاب کردیم.', 'Decision'],
  ['تصمیم گرفته‌ایم تخفیف ندهیم.', 'Decision'],
  ['برای پرداخت، زرین‌پال را برگزیدیم.', 'Decision'],
  // red lines, said with an explicit prohibition
  ['ارسال پیامک تبلیغاتی بدون اجازهٔ مشتری ممنوع است.', 'Constraint'],
  ['تخفیف بالای ۲۰ درصد مجاز نیست.', 'Constraint'],
  ['اجازه نداریم اطلاعات مشتری را به کسی بدهیم.', 'Constraint'],
  ['تحت هیچ شرایطی پول را نقد نمی‌گیریم.', 'Constraint'],
  ['به هیچ وجه بدون قرارداد کار شروع نمی‌شود.', 'Constraint'],
  ['تصمیم گرفتیم هرگز تبلیغات سیاسی قبول نکنیم.', 'Decision'], // a decision never to: «تصمیم» is right; «خط قرمز» is one tap,
  // a habit said as a rule: ASKED about («خط قرمز است؟»), never set
  ['هرگز تخفیف بیش از ۲۰٪ نمی‌دهیم.', 'Constraint'],
  ['ما هیچ‌وقت اطلاعات مشتری را نمی‌فروشیم.', 'Constraint'],
  ['هرگز شب‌ها با مشتری تماس نمی‌گیریم.', 'Constraint'],
  ['نباید قبل از ساعت ۹ با مشتری تماس بگیریم.', 'Constraint'],
  ['بچه نباید بعد از ساعت ۸ شیرینی بخورد.', 'Constraint'],
  // look like a rule, are not (the words must never be asked about as one, or must be asked only — never set)
  ['هرگز نمی‌دانستیم این بازار این‌قدر بزرگ است.', 'Fact'],
  ['هیچ‌وقت نمی‌توانیم همه را راضی کنیم.', 'Fact'],
  ['شاید نباید قیمت را بالا ببریم.', 'Fact'],
  ['نباید می‌رفتیم؛ پولمان هدر رفت.', 'Fact'],
  ['هرگز نمی‌خواهیم شعبه بزنیم.', 'Fact'],
];

/** truths whose words are a rule only MOST of the time: they may be asked about («خط قرمز است؟»), never set */
export const ASK_ONLY: string[] = ['هیچ‌وقت دیر نمی‌رسیم.', 'نباید فراموش کنم قبض را بدهم.'];

/** two thoughts (or a thought and a truth) and whether the second really is a duplicate of the first */
export const DUPLICATE_PAIRS: Array<[string, string, boolean]> = [
  // «هاست» = «ها است» only most of the time («هاست» is also «host»): not read as the same (2026-12-01, exact over broad)
  ['جلسهٔ هفتگی دوشنبه‌هاست', 'جلسه هفتگی دوشنبه ها است', false],
  ['به بادام‌زمینی حساسیت دارم.', 'به بادام زمینی حساسیت دارم', true],
  ['قیمت بسته را بالا ببریم؟', 'قیمت بسته را بالا ببریم', true],
  // the same claim with a phrase moved: a person sees it, rules cannot tell it from «کتاب علی را / کتاب را علی» (2026-12-01): not said
  ['ثبت نام دوره را از شنبه شروع کنیم', 'از شنبه ثبت نام دوره را شروع کنیم', false],
  // look alike, say something else
  ['جلسهٔ هفتگی دوشنبه‌هاست', 'جلسهٔ هفتگی دوشنبه‌ها نیست', false],
  ['بودجهٔ کمپین بازاریابی پاییز ۲۰ میلیون تومان است', 'بودجهٔ کمپین بازاریابی پاییز ۳۰ میلیون تومان است', false],
  ['قیمت بستهٔ پایه را ۲۰۰ هزار تومان کنیم؟', 'قیمت بستهٔ ویژه را ۲۰۰ هزار تومان کنیم؟', false],
  ['ساعت کاری دفتر تهران از ۹ تا ۵ است', 'ساعت کاری دفتر شیراز از ۹ تا ۵ است', false],
  ['مشتری‌ها از ارسال کند ناراضی‌اند', 'مشتری‌ها از ارسال کند ناراضی نیستند', false],
  ['کلاس زبان را سه‌شنبه‌ها برویم', 'کلاس شنا را سه‌شنبه‌ها برویم', false],
  ['در این ماه سه نفر استخدام کنیم', 'در این ماه دو نفر استخدام کنیم', false],
];

/** a text written in the thought box, and whether it IS shaped like a pasted answer of another tool (headings, a table) */
export const PASTE_SHAPES: Array<[string, boolean]> = [
  ['## مقدمه\nاین متن مقدمه است.\n\n## پیشنهادها\n- یک\n- دو', true],
  ['**گزینهٔ اول**\nفروش آنلاین\n\n**گزینهٔ دوم**\nفروش حضوری', true],
  ['| کار | مسئول |\n|---|---|\n| طراحی | سارا |', true],
  // ordinary thoughts of several lines
  ['شاید بهتر است قیمت را بالا ببریم.\n\nمشتری‌ها از کیفیت راضی‌اند.\nرقیب‌ها گران‌ترند.', false],
  ['سه ایده برای آخر هفته:\n- کوه\n- سینما\n- دیدن مامان', false],
  ['خرید خانه\n\nوام بانک مسکن\n\nپس‌انداز دو سال', false],
];

/** a thought as written, and whether it is a question */
export const THOUGHT_QUESTIONS: Array<[string, boolean]> = [
  ['قیمت را بالا ببریم؟', true],
  ['چرا فروش این ماه کم شد؟\nشاید به‌خاطر تعطیلات است.\nیا قیمت رقیب.', true],
  ['بیایید کانال تلگرام بزنیم.\nنظرت چیست؟', true],
  ['کانال تلگرام بزنیم برای جذب مشتری', false],
  ['فروش این ماه کم شد.\nشاید به‌خاطر تعطیلات است.', false],
];
