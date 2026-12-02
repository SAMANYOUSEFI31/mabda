/**
 * The owner-access notice a tester accepts before first use (informed consent, a principle) and its version. The server stores
 * the version a person accepted (`accounts.consent_version`); a new version asks everyone again, so a changed promise is never
 * covered by an old «فهمیدم». `ownerNotice.test.ts` fails when the text changes and the version does not.
 */
/** the notice in its parts: the first says what this is, each other one is a separate thing she agrees to (shown as a list) */
export const OWNER_ACCESS_POINTS: readonly string[] = [
  'این نسخهٔ آزمایشی مبدأ است.',
  'صاحب مبدأ برای پشتیبان‌گیری و رفع مشکل به نوشته‌هایت دسترسی دارد، از جمله یادداشت‌های شخصی. اگر چیزی را نمی‌خواهی دیده شود، فعلاً در مبدأ نگذارش.',
  'برای بهتر شدن مبدأ، کارهایت ثبت می‌شود: کدام صفحه را باز کردی، چه چیزی افزودی یا تأیید کردی و چه وقت. متن نوشته‌هایت ثبت نمی‌شود.',
  'برای دیدن جاهایی که گیر می‌کنی، سرویس Clarity (از Microsoft) شکل صفحه و کلیک‌هایت را ضبط می‌کند. متنی که می‌نویسی در این ضبط پنهان است و به‌جای نامت فقط یک کد بی‌نام ثبت می‌شود.',
];
export const OWNER_ACCESS_NOTICE = OWNER_ACCESS_POINTS.join(' ');
export const OWNER_NOTICE_VERSION = 5;
