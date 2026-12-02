/**
 * What a new password must be (NIST SP 800-63B §5.1.1), shared by the form (instant answer) and the server (the rule).
 * - The same password from any keyboard (canonicalPassword): a phone types ۱۲۳, a laptop 123.
 * - Length is what makes a password strong: at least 8, up to 128, any characters (Persian too, spaces too). No «one capital, one
 *   symbol» rules: they make passwords harder to remember and not harder to guess.
 * - The most guessed passwords are refused, and so is the person's own phone number.
 */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** the same password from any keyboard: Persian and Arabic digits are digits, Arabic ي/ك are Persian ی/ک (Windows' Arabic layout) */
export const canonicalPassword = (pw: string) => pw.normalize('NFKC')
  .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  .replace(/ي/g, 'ی').replace(/ك/g, 'ک');

/** the passwords tried first by anyone guessing (the top of the public breach lists, plus the Persian-keyboard favourites) */
const COMMON = new Set([
  '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', '88888888', '12341234', '11223344', '123123123',
  'password', 'password1', 'passw0rd', 'qwertyui', 'qwerty123', 'iloveyou', 'abcd1234', 'abc12345', '1q2w3e4r', '1qaz2wsx',
  'asdfghjk', 'zxcvbnm1', 'aaaaaaaa', '09123456789', 'ایران۱۲۳', '۱۲۳۴۵۶۷۸', 'mabda123', 'mabdamabda',
]);

/** why this password cannot be used, or undefined */
export function passwordProblem(pw: string, phoneE164?: string): string | undefined {
  if ([...pw].length < PASSWORD_MIN) return `رمز دست‌کم ${new Intl.NumberFormat('fa-IR').format(PASSWORD_MIN)} نویسه باشد.`;
  if ([...pw].length > PASSWORD_MAX) return 'این رمز بیش از اندازه بلند است.';
  const latin = canonicalPassword(pw).toLowerCase();
  if (COMMON.has(pw.toLowerCase()) || COMMON.has(latin) || /^(.)\1+$/.test(latin)) return 'این رمز را همه حدس می‌زنند. یکی دیگر بساز.';
  const digits = latin.replace(/\D/g, '');
  if (phoneE164 && digits.length >= 8 && digits.length >= latin.length - 1 && (phoneE164.endsWith(digits) || phoneE164.replace('+98', '0').endsWith(digits))) return 'شمارهٔ موبایلت رمز خوبی نیست.';
  return undefined;
}
