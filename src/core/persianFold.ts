/** Persian (۰-۹) and Arabic-Indic (٠-٩) digits as Latin ones: the one reader of digits. One character for one character. */
export const latinDigits = (s: string): string => s
  .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

/** the letters an Arabic keyboard writes for ی and ک, as Persian ones */
export const persianKeys = (s: string): string => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک');

/**
 * One Persian character fold shared by every matcher (title/slot matching, mentions, contradictions, retrieval, search).
 * Goal: the same word typed in any common keyboard/encoding variant compares equal. Check: persianFold.test.ts.
 * Folds: Arabic ي/ى/ك → ی/ی/ک, ۀ/ة → ه, harakat + hamza-above + tatweel out, ZWNJ/RLM/LRM → space,
 * Persian/Arabic-Indic digits → Latin, lower-case. Whitespace is NOT collapsed here (callers that need it do it themselves).
 * The seated hamza and madda are two spellings of one word in everyday Persian (Academy and older orthography, pasted Arabic text):
 * أ/إ/آ → ا («تأمین / تامین»، «فرآیند / فرایند»)، ؤ → و («مؤلفه / مولفه»)، ئ → ی («پائیز / پاییز»). The bare hamza «ء» stays: it
 * is a letter of its own («جزء» is not «جز»). One character for one character: offsets in a folded text stay the original's.
 * Any word list compared with folded text is folded the same way (`foldList`), or «آن» would never meet «ان».
 */
export function persianFold(s: string): string {
  return latinDigits(persianKeys(s))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .replace(/[ىئ]/g, 'ی').replace(/[ۀة]/g, 'ه')
    .replace(/[أإآ]/g, 'ا').replace(/ؤ/g, 'و')
    .toLowerCase();
}

/** a word list as the folded text writes it (stop words, rule words) */
export const foldList = (words: readonly string[]): string[] => words.map((w) => persianFold(w));

/**
 * Does a text only repeat its title? (an item whose title was made from its own text). Then the item is said once: its text,
 * not the same words twice in a row (user, 2026-11-28: no repeated signal). Folded, spaces collapsed, end punctuation ignored.
 */
export function restatesTitle(title: string, text: string): boolean {
  const k = (s: string) => persianFold(s).replace(/\s+/g, ' ').replace(/[\s.!?؟،,؛;:…«»"'()]+$/u, '').trim();
  return k(title) !== '' && k(title) === k(text);
}

/**
 * Does a text open with its title: every word of the title, in order, at the start of the text (the title is its first sentence, its
 * first words, or those cut with «…»)? Then a heading above the text says nothing the text does not. Same folding as restatesTitle.
 */
export function opensWithTitle(title: string, text: string): boolean {
  const k = (s: string) => s.replace(/[\s.!?؟،,؛;:…«»"'()]+/gu, ' ').trim();
  // compared before the half-space is folded to a space: «قیمت» is not the start of «قیمت‌گذاری»
  const words = (s: string) => k(s).split(' ').map((w) => persianFold(w).trim()).filter(Boolean);
  const t = words(title); const x = words(text);
  return t.length > 0 && t.every((w, i) => x[i] === w);
}

/**
 * One rule for every search box over a list (TruthList, the section pickers): what she typed is found when EVERY word of it is in
 * the row's text, the row's text being what the row shows, its section's whole path included. So the name of a parent section finds
 * everything under it (the group heads show the whole path, so the search reads it too), and «برند لحن» finds «لحن» under «برند».
 * A query typed without its spaces («برندلحن») still finds it. Both sides folded the same way.
 */
export function findsAll(text: string, query: string): boolean {
  const k = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();
  const hay = k(text), q = k(query);
  if (!q) return true;
  if (q.split(' ').every((w) => hay.includes(w))) return true;
  const flat = (x: string) => x.replace(/[\s›/]/g, '');
  return flat(hay).includes(flat(q));
}
