/**
 * Welcome notice shown once before first use in beta (invite mode) and its version.
 * `ownerNotice.test.ts` verifies that changing the notice increments `OWNER_NOTICE_VERSION`.
 */
export const OWNER_ACCESS_POINTS: readonly string[] = [
  'به نسخهٔ آزمایشی مبدأ خوش آمدی.',
  'فضاها و نوشته‌هایت در حساب اختصاصی خودت نگهداری می‌شوند و فقط با ورود خودت در دسترس‌اند.',
  'در دورهٔ آزمایشی ممکن است امکانات و بخش‌ها پیوسته بهتر شوند؛ هر زمان خواستی می‌توانی از منوی «حساب و داده‌ها» نسخهٔ پشتیبان کامل بگیری.',
];
export const OWNER_ACCESS_NOTICE = OWNER_ACCESS_POINTS.join(' ');
export const OWNER_NOTICE_VERSION = 6;
