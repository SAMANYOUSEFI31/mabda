/**
 * A phone number as people type, paste or autofill it, turned into one canonical form (E.164, `+989121234567`).
 *
 * Goal: the same person always lands on the same account, whatever their keyboard or where the number came from.
 * - Persian (۰-۹) and Arabic-Indic (٠-٩) digits: a Persian keyboard types them.
 * - Spaces, dashes, dots, brackets, the invisible direction marks a copied RTL text carries.
 * - `09…`, `9…`, `+98 9…`, `0098 9…`, `98 9…` (contacts and browser autofill give `+98…`; people say `0912…`).
 * - A number from another country in full international form (`+1…`, `0049…`): relatives abroad.
 * A fixed «09» prefix in the field was weighed and rejected: autofill (`autocomplete=tel`) and paste bring the whole number, so a
 * fixed prefix would double it (`09 09121234567`), and it shuts out numbers from abroad; this function is needed either way.
 */

const DIGITS: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export type PhoneResult = { ok: true; e164: string; iran: boolean } | { ok: false; reason: 'empty' | 'not_mobile' | 'invalid' };

export function normalizePhone(input: string): PhoneResult {
  const latin = input.replace(/[۰-۹٠-٩]/g, (d) => DIGITS[d] ?? d);
  // keep digits and one leading +; everything else a person or a page puts between digits goes
  const trimmed = latin.replace(/[\s‎‏‪-‮⁦-⁩ ().\-–—_/]/g, '');
  if (!trimmed) return { ok: false, reason: 'empty' };
  if (!/^\+?\d+$/.test(trimmed)) return { ok: false, reason: 'invalid' };
  let digits = trimmed.replace(/^\+/, '');
  const international = trimmed.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Iran: 98 9xx xxx xxxx, 09xx xxx xxxx, 9xx xxx xxxx
  let national: string | undefined;
  if (international) { if (digits.startsWith('98')) national = digits.slice(2).replace(/^0/, ''); }
  else if (/^0?9\d{9}$/.test(digits)) national = digits.replace(/^0/, '');
  else if (/^989\d{9}$/.test(digits)) national = digits.slice(2);
  else if (/^0[1-8]\d{5,}$/.test(digits)) return { ok: false, reason: 'not_mobile' }; // a landline (021…)

  if (national !== undefined) {
    if (/^9\d{9}$/.test(national)) return { ok: true, e164: `+98${national}`, iran: true };
    return { ok: false, reason: national.length >= 6 && !national.startsWith('9') ? 'not_mobile' : 'invalid' };
  }
  // elsewhere: E.164 allows up to 15 digits, a country code never starts with 0
  if (international && /^[1-9]\d{7,14}$/.test(digits)) return { ok: true, e164: `+${digits}`, iran: false };
  return { ok: false, reason: 'invalid' };
}

/** how the number is shown back to its owner: `0912 345 6789` for Iran, the international form otherwise (always LTR) */
export function displayPhone(e164: string): string {
  const m = /^\+98(9\d{2})(\d{3})(\d{4})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
}

/** what someone else (the owner) sees: enough to tell people apart, not enough to call them (`0912•••6789`) */
export function maskPhone(e164: string): string {
  const m = /^\+98(9\d{2})\d{3}(\d{4})$/.exec(e164);
  return m ? `0${m[1]}•••${m[2]}` : `${e164.slice(0, 4)}•••${e164.slice(-4)}`;
}

export const PHONE_MESSAGES: Record<Exclude<PhoneResult, { ok: true }>['reason'], string> = {
  empty: 'شمارهٔ موبایلت را بنویس.',
  not_mobile: 'این شمارهٔ موبایل نیست.',
  invalid: 'این شماره درست نیست.',
};

/**
 * Can an SMS code prove this number? Only with SMS on, and only for an Iranian mobile: server/auth/sms.ts sends nowhere else
 * (an international SMS costs many times more and is the usual target of «SMS pumping»). Everywhere else the number is taken as
 * typed, exactly as when SMS is off. ONE rule for the server and both forms, so a form never hides a code the server asks for.
 */
export const smsReaches = (sms: boolean, e164: string): boolean => sms && /^\+989\d{9}$/.test(e164);

/**
 * Does adding this number to an account need a code? Only a number new to the account, and only where SMS reaches. A number the
 * account already has (even one typed before SMS was switched on) is not proven again to change the password: the code proves
 * that a number belongs to the person, and a new password does not change whose number it is. (A forgotten password still goes
 * through a code, «فراموشی رمز», which proves the number then.)
 */
export const numberNeedsCode = (o: { sms: boolean; e164: string; current?: string | null }): boolean => smsReaches(o.sms, o.e164) && o.e164 !== (o.current ?? undefined);
