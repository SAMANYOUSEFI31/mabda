/**
 * How a Persian sentence says a deed is done or refused, read by its grammar alone (decisions §۹۲, docs/current/engineering/engines.md).
 *
 * The form of a red line asks «چه کاری هرگز نباید بشود؟». One question decides whether another sentence breaks the answer: take the
 * refusal out of the red line; is what is left the other sentence, word for word? Persian refuses a deed in few places, all in the
 * verb or beside it, so the list is grammar, not vocabulary:
 *   · «نمی‌دهیم»، «نداریم»، «نیست»          the refusal is on the verb
 *   · «نباید … بدهیم»، «باید … ندهیم»        on the modal, or on the verb after it
 *   · «(هرگز) … ندهیم»                        an order to oneself
 * «هرگز» and its kin add nothing to a red line: its KIND already says «never». «هرگز X نمی‌کنیم» entails «X نمی‌کنیم», so leaving the
 * word out loses no part of the claim. That is why it is dropped only from a red line that refuses, never from the other sentence. A
 * word missing from that list costs a missed warning, never a wrong one (the lists removed in §۷۳ were the opposite).
 *
 * Every other word stays, in its place: «بدون مجوز»، «شب‌ها»، «به همه»، «هیچ …ی» are the rule itself. When two verbs could carry the
 * refusal, when a past form tells a story, or when a red line is written with no refusal at all («همیشه رضایت می‌گیریم»، «فروش قسطی»:
 * a duty, or the forbidden thing itself?), the sentence is not read. Pure.
 */
import { foldList } from './persianFold';

/** «never» as one adverb, folded */
const NEVER_ADVERBS = foldList(['هرگز', 'هیچ وقت', 'هیچوقت', 'هیچ گاه', 'هیچگاه']);
/** «by no means»: phrases that say the refusal has no exception, folded */
const NEVER_PHRASES = foldList(['تحت هیچ شرایطی', 'به هیچ وجه', 'به هیچ عنوان']);
const EMPHASIS = [...NEVER_ADVERBS, ...NEVER_PHRASES, ...foldList(['اصلاً', 'ابداً'])].map((p) => p.split(' ')).sort((a, b) => b.length - a.length);

const COPULA = new Set(foldList(['است', 'هست']));
const HAVE = /^دار(م|یم|ی|ید|د|ند)$/;
const NEG_HAVE = /^ندار(م|یم|ی|ید|د|ند)$/;
const MODAL = new Set(['باید', 'نباید']);
const isVerbSign = (w: string) => w === 'می' || w === 'نمی' || HAVE.test(w) || NEG_HAVE.test(w) || COPULA.has(w) || w === 'نیست';

export interface Deed {
  /** the sentence in its order with the verb said positively: «said» and «refused» meet only when every other word is the same, in the
   *  same place. More than one where a spelling hides the stem («بیاوریم» ← «می‌آوریم») */
  keys: string[];
  neg: boolean;
  /** the verb itself says who (first or second person: «-م»، «-یم»، «-ی»; «دارید»). «-ید» after «می» may be a third person («می‌گوید») */
  personal: boolean;
}

const personal = (verb: string) => /(م|یم|ی)$/.test(verb) || verb === 'دارید';
const firstPerson = (verb: string) => /\S(م|یم)$/.test(verb);
/** every Persian past stem ends in «د» or «ت»; these present stems do too. A stem missing here costs a missed warning only */
const pastForm = (verb: string) => /[دت](م|یم)$/.test(verb) && !/(بند|خند|پسند|فرست|پرست|ایست)(م|یم)$/.test(verb);

/** one spelling for a verb: «نمیدهیم» → «نمی دهیم» (the half-space a phone leaves out; only where a sentence's verb stands, at its
 *  end), «برنمی دارم» → «بر نمی دارم» (a verb with its prefix) */
function spelled(words: readonly string[]): string[] {
  const out = words.flatMap((w) => { const m = /^(بر|در|وا|باز|فرو|فرا)(ن?می)$/.exec(w); return m ? [m[1], m[2]] : [w]; });
  if (out.some(isVerbSign)) return out;
  const m = /^(بر|در|وا|باز|فرو|فرا)?(ن?می)(\S+[مید])$/.exec(out[out.length - 1] ?? '');
  return m ? [...out.slice(0, -1), ...(m[1] ? [m[1]] : []), m[2], m[3]] : out;
}

/** the words without «هرگز» and its kin, or null when one of them may be something else: «هیچ وقتِ آزاد نداریم» has no time */
function withoutNever(words: readonly string[]): { words: string[]; dropped: boolean } | null {
  const out: string[] = [];
  let dropped = false;
  for (let i = 0; i < words.length;) {
    const p = EMPHASIS.find((e) => e.every((w, k) => words[i + k] === w));
    if (!p) { out.push(words[i++]); continue; }
    if (p[1] === 'وقت' && words.some((w) => NEG_HAVE.test(w))) return null;
    dropped = true; i += p.length;
  }
  return { words: out, dropped };
}

const keyOf = (words: readonly string[], at: number, len: number, verb: string) => [...words.slice(0, at), `<${verb}>`, ...words.slice(at + len)].join(' ');

interface Found { verb: string; neg: boolean; at: number; len: number; who: string }
/** exactly one present-tense verb that can be said or refused: «(ن)می X» or «(ن)دار-» */
function indicative(words: readonly string[]): Deed | null {
  let found: Found | undefined;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let f: Found | undefined;
    if ((w === 'می' || w === 'نمی') && words[i + 1]) f = { verb: `می ${words[i + 1]}`, neg: w === 'نمی', at: i, len: 2, who: words[i + 1] };
    else if (NEG_HAVE.test(w)) f = { verb: w.slice(1), neg: true, at: i, len: 1, who: w.slice(1) };
    else if (HAVE.test(w)) f = { verb: w, neg: false, at: i, len: 1, who: w };
    if (!f) continue;
    if (found) return null; // two verbs: which one is refused is not known
    found = f; i += f.len - 1;
  }
  if (!found || words.length === found.len) return null;
  return { keys: [keyOf(words, found.at, found.len, found.verb)], neg: found.neg, personal: personal(found.who) };
}

/** «X است» and «X نیست», when the sentence has no other verb. The copula is third person: only the same title meets */
function copular(words: readonly string[]): Deed | null {
  const at = words.findIndex((w) => COPULA.has(w) || w === 'نیست');
  if (at < 0 || words.length === 1 || words.some((w, i) => i !== at && (COPULA.has(w) || w === 'نیست'))) return null;
  return { keys: [keyOf(words, at, 1, 'است')], neg: words[at] === 'نیست', personal: false };
}

/** the stems a one-letter prefix («ب»، «ن») may stand on: «بدهیم» → «دهیم»; before an alef Persian writes a «ی» («بیاوریم»، «بیندازیم») */
const stems = (rest: string): string[] => (rest.startsWith('ی') ? [rest, rest[1] === 'ا' ? rest.slice(1) : `ا${rest.slice(1)}`] : [rest]);

/** a deed that is asked for, not reported: «نباید … بدهیم»، «باید … بدهیم»، «… ندهیم»، and in a decision «… بدهیم». Its verb closes the
 *  sentence. `plan`: the item states what is to be done (a decision, a principle), so a bare «تخفیف بدهیم» is its deed */
function subjunctive(words: readonly string[], plan: boolean): Deed | null {
  const modals = words.filter((w) => MODAL.has(w));
  if (modals.length > 1) return null;
  const modal = modals[0];
  const rest = words.filter((w) => !MODAL.has(w));
  const last = rest[rest.length - 1] ?? '';
  const had = /^(ن?)داشته$/.exec(rest[rest.length - 2] ?? '');
  const be = /^باش(م|یم|ی|ید|د|ند)$/.exec(last);
  if (be) {
    // «بدهی داشته باشیم» is the one form «داشتن» has here; any other «باشد» may be a guess («باید خانه باشد»)
    if (!had || rest.length < 3 || (modal === 'نباید') === !!had[1]) return null;
    return { keys: [keyOf(rest, rest.length - 2, 2, `دار${be[1]}`)], neg: true, personal: personal(`دار${be[1]}`) };
  }
  if (rest.length < 2 || last.length < 3) return null;
  const refused = last.startsWith('ن');
  if (refused && modal === 'نباید') return null; // «نباید ندهیم» asks for the deed
  const neg = refused || modal === 'نباید';
  const form = refused || last.startsWith('ب') ? last.slice(1) : last;
  if (firstPerson(form)) { if (pastForm(form)) return null; }
  // third person: «ب» marks the mood («بماند»); without it only «کند / شود» are sure («نباید داد» has the letters of a past verb)
  else if (!(/[دی]$/.test(form) && ((last.startsWith('ب') && modal) || /^(کن|شو)/.test(form)))) return null;
  // said positively it is a deed only where the text says so: «باید … بدهیم», or a plan. In the third person «باید برسد» is a guess
  if (!neg && !((modal || plan) && firstPerson(form))) return null;
  return { keys: stems(form).map((s) => keyOf(rest, rest.length - 1, 1, `می ${s}`)), neg, personal: personal(form) };
}

/** what one sentence (its folded words, in order, the copula kept) says is done or refused; null when the form does not settle it */
export function deedOf(sentence: readonly string[], { redLine = false, plan = false }: { redLine?: boolean; plan?: boolean } = {}): Deed | null {
  const bare = redLine ? withoutNever(sentence) : { words: [...sentence], dropped: false };
  if (!bare) return null;
  const words = spelled(bare.words);
  if (!words.some(isVerbSign)) { const d = subjunctive(words, plan); return bare.dropped && !d?.neg ? null : d; }
  if (words.some((w) => MODAL.has(w))) return null; // «نباید بگوییم تخفیف نمی‌دهیم»: two verbs
  const verbs = words.some((w) => w === 'می' || w === 'نمی' || HAVE.test(w) || NEG_HAVE.test(w));
  const d = verbs ? indicative(words) : copular(words);
  if (!d || (bare.dropped && !d.neg)) return null;
  // «هرگز وام نمی‌گرفتم» tells what was, not what must never be
  if (redLine && words.some((w, i) => (words[i - 1] === 'نمی' && pastForm(w)))) return null;
  return d;
}

/** «هرگز تخفیف نمی‌دهیم؛ به دانشجوها می‌دهیم»: the verb of a deed, to see whether the same item also says it */
export const verbOf = (key: string): string => /<[^>]+>/.exec(key)?.[0] ?? '';

/** a piece of text with no verb of its own («رمضان»، «… فقط در نمایشگاه») is not a sentence: it belongs to the one beside it. A list's
 *  row («- …») stands on its own. A verb this does not know costs a missed warning only */
export function isFragment(words: readonly string[], raw: string): boolean {
  if (!words.length || /^\s*([-*•–—]|\d+[.)])\s/.test(raw)) return false;
  return !spelled(words).some(isVerbSign) && !words.some((w) => MODAL.has(w)) && !/(یم|[دت]م)$/.test(words[words.length - 1]);
}
const LIMITS = new Set(foldList(['مگر', 'جز', 'بجز', 'به جز', 'غیر', 'الا', 'ولی', 'اما', 'فقط']));
/** may this piece limit the rule before it? It opens with a word of exception, or it is only a fragment */
export const limits = (words: readonly string[], raw: string): boolean => LIMITS.has(words[0]) || LIMITS.has(`${words[0]} ${words[1]}`) || isFragment(words, raw);
