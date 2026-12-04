/**
 * Is a text read out of a file really its text? A PDF can only be read as well as its fonts allow: a font with no map from its
 * shapes to letters (old Persian fonts, «Zar» / «Nazanin» from before Unicode; some scanners' hidden text) gives letters that are
 * not the ones on the page, and a writer that stores the letters in the wrong order gives words read backwards. Shown as they are,
 * either would be a lie with Mabda's name on it (the precision principle: speak only when right). So the text is checked against
 * signs that cannot appear in real writing, and refused with a reason when they do. Each sign is measured on its own, never a
 * guess about the meaning.
 */

/** the most frequent Persian words whose letters backwards are NOT a word themselves (so a backwards text is told apart) */
const FORWARD = ['است', 'این', 'که', 'از', 'به', 'با', 'برای', 'می', 'های', 'آن', 'شود', 'کند', 'باید', 'شده', 'نمی', 'خود', 'کرد', 'بود', 'دارد', 'کنید'];
const BACKWARD = new Set(FORWARD.map((w) => [...w].reverse().join('')));
const FWD = new Set(FORWARD);

export type Broken = null | 'reversed' | 'unmapped' | 'scattered';

export function brokenText(raw: string): Broken {
  // presentation forms are letters in a shape: judged as the letters
  const text = raw.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]/g, (c) => c.normalize('NFKC'));
  const ink = text.replace(/\s+/g, '');
  if (!ink) return null;
  // letters with no meaning: the private use area, the replacement character, or Latin-1 accents standing in for Persian letters
  const unmapped = (ink.match(/[\uE000-\uF8FF\uFFFD\u0080-\u009F]/g)?.length ?? 0);
  const letters = ink.match(/\p{L}/gu)?.length ?? 0;
  const accents = ink.match(/[\u00C0-\u00FF\u0100-\u017F]/g)?.length ?? 0;
  if (unmapped / ink.length > 0.02 || (ink.length >= 40 && unmapped >= 3) || (letters >= 40 && accents / letters > 0.3)) return 'unmapped';
  if (ink.length >= 60) {
    const junkRuns = (ink.match(/([%'()^&*+<>!@~`\\])\1{3,}/g) ?? []).reduce((n, s) => n + s.length, 0);
    if (junkRuns / ink.length > 0.1) return 'unmapped';
    let chaosChars = 0;
    for (const tok of text.split(/\s+/)) {
      if (tok.length < 8 || /^https?:\/\//i.test(tok)) continue;
      const weird = new Set(tok.match(/[%'()[\]{}*+<>!@~`\\^#$&?=;:,]/g) ?? []);
      const switches = (tok.match(/[A-Za-z0-9][^A-Za-z0-9]|[^A-Za-z0-9][A-Za-z0-9]/g) ?? []).length;
      if (weird.size >= 3 && switches >= 6) chaosChars += tok.length;
    }
    if (chaosChars / ink.length > 0.3) return 'unmapped';
  }
  const words = text.split(/[\s\u200C.,\u060C\u061B:!?\u061F()\u00AB\u00BB"'\[\]{}|*#>-]+/).filter(Boolean);
  let fwd = 0, back = 0;
  for (const w of words) { if (FWD.has(w)) fwd++; else if (BACKWARD.has(w)) back++; }
  if (fwd + back >= 6 && back > fwd) return 'reversed';
  // letters standing alone where words should be: a word is never one Persian letter, except «و»
  const persian = words.filter((w) => /[\u0600-\u06FF]/.test(w));
  const single = persian.filter((w) => [...w].length === 1 && w !== 'و' && !/[\u06F0-\u06F9\u0660-\u0669]/.test(w)).length;
  if (persian.length >= 30 && single / persian.length > 0.25) return 'scattered';
  return null;
}

/** what the person is told when a PDF's text cannot be trusted (with the way out that works) */
export const BROKEN_PDF_MESSAGE = 'متن این PDF درست خوانده نمی‌شود: قلم‌هایش حرف واقعی ندارند یا حرف‌ها را وارونه نگه داشته‌اند. نسخهٔ Word (docx) یا متنی آن را بده.';
