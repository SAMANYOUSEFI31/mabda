/**
 * Welcome notice shown once before first use in beta (invite mode) and its version.
 * `ownerNotice.test.ts` verifies that changing the notice increments `OWNER_NOTICE_VERSION`.
 */
export const OWNER_ACCESS_POINTS: readonly string[] = [
  'به نسخهٔ آزمایشی مبدأ خوش آمدی.',
  'در این دوره بخش‌ها و امکانات پیوسته بهتر می‌شوند و بازخوردت به پخته‌تر شدن محصول کمک می‌کند؛ هر زمان خواستی می‌توانی از منوی «حساب و داده‌ها» نسخهٔ پشتیبان بگیری.',
];
export const OWNER_ACCESS_NOTICE = OWNER_ACCESS_POINTS.join(' ');
export const OWNER_NOTICE_VERSION = 6;
