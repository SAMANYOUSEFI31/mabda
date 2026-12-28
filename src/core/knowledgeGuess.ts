/**
 * «ثبت دانش» defaults: the user only writes what is true; the kind of knowledge and its title are offered as editable choices
 * (docs/current/design/design-principles.md → پیش‌فرض به‌جای پرسش). Pure.
 *
 * The rule for every automatic guess in «افزودن» (the user, 2026-11-30): whatever it does or says must be right. From first principles
 * there are two kinds of signal, and only one of them may ACT:
 *   ۱) a typed label at the start («تصمیم: …»، «خط قرمز: …»، typedKind.ts): a convention she chose to write, read by its shape alone,
 *      the same in any language. It is the ONLY thing that sets the kind.
 *   ۲) words inside a free sentence («قرار شد»، «ممنوع است»، «هرگز … نمی‌دهیم»): what a sentence MEANS is an open world (a condition,
 *      a report, a hedge, a decision taken back: no list of exceptions is ever complete), so words never change the kind. They are
 *      only ASKED about, with the words said back («"قرار شد" دارد؛ تصمیم است؟» + one tap). The question claims nothing but that the
 *      words are there, which is always true. (Before 2026-12-01 a decision verb or a prohibition SET the kind, and every wrong
 *      sentence found needed one more exception; that is the trap this removes.)
 * The lists below (hedge, reversed, reported, conditional) now only keep a question from being asked where it would be odd; a gap in
 * them costs one needless question, never a wrong kind. Measured in bench B2 and src/core/heuristicFixtures.ts.
 */
import { foldLines, sayTables } from './markdownPlain';
import type { ContextType } from '../types';
import { normalizeFa } from './contextEngine';
import { foldList } from './persianFold';
import { rowCells } from './tableRow';
import { FENCE_LINE, TABLE_LINE } from './lineShape';
export { KIND_WORD as TYPE_CHIP_FA } from './kinds'; // the chip word of a kind: the one table (src/core/kinds.ts)

const PROHIBITION = foldList(['ممنوع است', 'ممنوع اند', 'ممنوع هستند', 'ممنوعه است', 'ممنوعه اند', 'ممنوع می باشد', 'مجاز نیست', 'مجاز نیستند', 'مجاز نیستیم', 'مجاز نمی باشد', 'اجازه نداریم', 'اجازه نمی دهیم', 'اجازه نمیدهیم', 'قدغن است', 'قدغن اند', 'غدغن است']);
const DECISION = foldList(['تصمیم گرفتیم', 'تصمیم گرفته ایم', 'تصمیم گرفتم', 'تصمیم گرفته ام', 'تصمیم این است', 'انتخاب کردیم', 'انتخاب کرده ایم', 'برگزیدیم', 'قرار شد', 'قرار گذاشتیم', 'قرار بر این شد', 'ترجیح دادیم', 'بنا شد', 'بنا گذاشتیم', 'توافق کردیم', 'توافق کرده ایم', 'به توافق رسیدیم', 'مقرر شد', 'تصویب کردیم']);
/** «به هیچ وجه / عنوان»، «تحت هیچ شرایطی» are also how Persian says «not at all» («به هیچ وجه فکرش را نمی‌کردم»): a rule only with a
 *  present rule verb in the same sentence (`RULE_VERB`) */
const INTENSIFIER = foldList(['تحت هیچ شرایطی', 'به هیچ وجه', 'به هیچ عنوان']);
/** a present (or subjunctive) negative of «we» — not a past stem in «د/ت» («نمی‌کردیم»، «نداشتیم»), not a capacity, knowledge, wish or
 *  having («نمی‌توانیم»، «وقت نداریم») — or «نمی‌شود»، «نباید»، «ممنوع»: the verbs a rule is said with. «بند / خند / فرست» are present
 *  stems that end in «د / ت» («قرارداد شفاهی نمی‌بندیم»، «پیام شبانه نمی‌فرستیم») */
const WE_NOT = '(?:نمی ?|ن)(?!توان|دان|خواه|دار)\\S*?(?:[^دت ]|بند|خند|فرست)یم';
const RULE_VERB = new RegExp(`(?:^| )(?:${WE_NOT}|نمی ?شود|نباید|ممنوع|مجاز نیست)(?= )`);

/** a whole-word match (the text is padded with spaces and its punctuation is spaces): «استاندارد» must not read as «ندارد». The
 *  position is returned so what comes BEFORE the words can be read */
const hit = (text: string, words: string[]): { word: string; at: number } | undefined => {
  let best: { word: string; at: number } | undefined;
  for (const w of words) { const at = text.indexOf(` ${w} `); if (at >= 0 && (!best || at < best.at)) best = { word: w, at }; }
  return best;
};

export interface KindSign {
  type: ContextType;
  /** the words it was read from, as they are said back to her */
  word: string;
  /** always false for words in a sentence: the kind is NOT changed, the words are only asked about with one tap. (Kept as a field so
   *  a caller can never treat a sign as a setting by mistake; only a typed label sets the kind.) */
  sure: boolean;
}

const NEVER = '(?:هرگز|هیچ وقت|هیچوقت|هیچگاه|هیچ گاه)';
/** words that make a sentence uncertain, wherever they stand in it («شاید تصمیم گرفتیم …»، «… گویا قرار شد …») */
const HEDGE = new RegExp(`(?:^| )(?:${foldList(['شاید', 'احتمالا', 'احتمالاً', 'فکر کنم', 'فکر می کنم', 'به نظرم', 'به نظر من', 'بهتر است', 'بهتره', 'نمی دانم', 'نمیدانم', 'مطمئن نیستم', 'گویا', 'ظاهرا', 'ظاهراً', 'انگار', 'گمانم', 'گمان کنم', 'حدس می زنم', 'احیانا']).join('|')})(?= )`);
/** a rule or decision that is no longer one («… ولی منصرف شدیم»، «… که لغو شد»، «… ولی الان آزاد شده») */
// the VERB forms only: «لغو» / «کنسل» as a noun is what a rule is often about («لغو اشتراک بعد از هفتهٔ اول ممنوع است»)
const REVERSED = new RegExp(`(?:^| )(?:${foldList(['منصرف', 'لغو شد', 'لغو شده', 'لغو کردیم', 'کنسل شد', 'کنسل شده', 'کنسل کردیم', 'آزاد شد', 'آزاد شده', 'برداشته شد', 'برداشته شده', 'پس گرفتیم', 'عوض شد', 'دیگر نیست']).join('|')})(?= )`);
/** before the words: someone's report («می‌گفتند … ممنوع است»، «هیچ‌کس نگفته که …»), a condition («اگر قرار شد …»), a question
 *  («آیا قرار شد …»), or a «what» that only refers to it («یادم رفت چه قرار شد») */
const BEFORE = new RegExp(`(?:^| )(?:${foldList(['گفتند', 'می گفتند', 'می گفت', 'گفته اند', 'گفته بودند', 'می گویند', 'نگفته', 'نگفت', 'نگفتند', 'شنیدم', 'شنیده ام', 'اگر', 'چنانچه', 'در صورتی که', 'درصورتیکه', 'آیا', 'چه', 'چی', 'آنچه', 'هرچه', 'هر چه', 'چیزی که']).join('|')})(?= )`);
/**
 * «هرگز … نمی‌Xیم»: never + a PRESENT negative in «we» (the voice of a policy). A past stem («نمی‌دانستیم»، «نمی‌رفتیم»: a stem
 * that ends in «د» or «ت» before «یم») is a story, not a rule; «توانستن / دانستن / خواستن» are a capacity, a knowledge, a wish.
 */
const NEVER_WE = new RegExp(`${NEVER} (?:\\S+ ){0,6}?(نمی ?(?!توان|دان|خواه)\\S*?(?:[^دت ]|بند|خند|فرست)یم)(?= )`);
/** «نباید …» a norm (not «نباید می‌رفتیم», a regret about the past) */
const MUST_NOT = /(?:^| )(نباید|نبایستی)(?= (?!می )\S)/;

/** where a «،» stood: a clause boundary (a letter no word has, so the word lists never match across it) */
const CLAUSE = '¦';
/** the words said back as Persian writes them: the lists are folded (a half-space is a space), so «تصمیم گرفته ایم» → «تصمیم گرفته‌ایم»,
 *  «نمی دهیم» → «نمی‌دهیم» */
const writtenBack = (w: string): string => w.replace(/(^| )(ن?می) /g, '$1$2\u200c').replace(/ه (ایم|اند|ام)(?= |$)/g, 'ه\u200c$1');

/** the sign of ONE sentence (padded, punctuation as spaces): null when the sentence is hedged, reversed, reported, conditional, asked */
function sentenceSign(t: string): KindSign | null {
  if (HEDGE.test(t) || REVERSED.test(t)) return null;
  // what comes before the words, in the SAME clause: a condition limits WHEN a rule holds, it does not take it back. «اگر مشتری دیر
  // برسد، ورودش مجاز نیست» is a red line (the «اگر» is in the clause before the «،»); «اگر قرار شد سفر برویم» is not a decision
  const said = (h: { at: number } | undefined) => {
    if (!h) return false;
    const cut = t.lastIndexOf(` ${CLAUSE} `, h.at);
    return !BEFORE.test(t.slice(cut >= 0 ? cut + 2 : 0, h.at + 1));
  };
  const no = hit(t, PROHIBITION);
  // «ورود با کفش ممنوع.»: «ممنوع» that ends the sentence is the sign itself
  const end = / ممنوع $/.test(t) ? { word: 'ممنوع', at: t.length - 8 } : undefined;
  const strong = hit(t, INTENSIFIER);
  const ruled = strong && RULE_VERB.test(t.slice(strong.at)) ? strong : undefined;
  const yes = hit(t, DECISION);
  // a prohibition wins over a decision: «تصمیم گرفتیم به هیچ وجه … نکنیم» is a red line
  for (const p of [no, end, ruled]) if (p && said(p)) return { type: 'Constraint', word: p.word, sure: false };
  if (no || end || ruled) return null;
  if (yes) return said(yes) ? { type: 'Decision', word: yes.word, sure: false } : null;
  const never = NEVER_WE.exec(t);
  if (never) return { type: 'Constraint', word: `${never[0].trim().replace(/^هیچ (?=وقت|گاه)/, 'هیچ\u200c').split(' ')[0]} … ${never[1].replace(/^نمی /, 'نمی\u200c')}`, sure: false };
  const must = MUST_NOT.exec(t);
  if (must) return { type: 'Constraint', word: must[1], sure: false };
  return null;
}

/** the kind the WORDS of the text say, with the words; null = no sign (a question never says a kind). Each sentence is read on its own:
 *  a hedge or a «ولی منصرف شدیم» quiets only its own sentence. A sure red line wins, then a sure decision, then what is asked */
export function kindSign(text: string): KindSign | null {
  if (/[؟?]\s*$/.test(text.trim())) return null;
  // a sentence that ends in «؟» asks; only the others say something
  const signs = (normalizeFa(text).match(/[^.!؟?؛;\n]+[.!؟?؛;\n]*/g) ?? [])
    .filter((x) => x.trim() && !/[؟?]/.test(x)).map((x) => x.replace(/[.!؛;\n]+$/, ''))
    .map((x) => ` ${x.replace(/[،,]/g, ` ${CLAUSE} `).replace(/[:()«»"'\-–—]/g, ' ').replace(/\s+/g, ' ').trim()} `)
    .map(sentenceSign).filter((x): x is KindSign => !!x)
    .map((k) => ({ ...k, word: writtenBack(k.word) }));
  const rank = (k: KindSign) => (k.sure ? 0 : 2) + (k.type === 'Constraint' ? 0 : 1);
  return signs.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** the kind to start with: «واقعیت», unless a sign were ever sure (none is: words only ask; a typed label is read in typedKind.ts) */
export function guessType(text: string): ContextType {
  const s = kindSign(text);
  return s?.sure ? s.type : 'Fact';
}

const TITLE_MAX = 60;
/** what a title that was cut ends with. A Persian sentence keeps its verb, and its «نه», for the end: «… پیش از سه» with no sign of a
 *  cut reads as a whole claim, sometimes the opposite one («… ماه مساعده نمی‌دهیم»; §۱۱۲) */
const CUT = '…';
export const FALLBACK_TITLE = 'مورد تازه';

/** the words of a line without its Markdown: «**پررنگ**» → «پررنگ»، «[متن](نشانی)» → «متن»، «`کد`» → «کد» */
export const plainLine = (line: string): string => line
  // only the SIGNS before a line (heading #, quote >, bullet, «۱.» / «1)» list number): a number that is the text itself stays
  // («۲۰ درصد درآمد …» used to become «درصد درآمد …», and «-5 درجه» «درجه»)
  .replace(/^\s*(?:(?:#{1,6}|>|[-*+•](?:\s+\[[ xX]\])?)\s+|[\d۰-۹٠-٩]{1,3}[.)]\s+)*/, '')
  .replace(/!\[([^\]\n]*)\]\([^)\s]*\)/g, '$1')
  .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, '$1')
  .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
  .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
  .replace(/`([^`\n]+)`/g, '$1')
  .replace(/\*\*|__|~~|`/g, '')
  .trim();

/**
 * A text of several lines on ONE line (a list row on «خانه»): each written line without its Markdown signs; a line that ends a
 * sentence is followed by a space, any other by «؛». HTML folds a newline into a space, so «سلامت\n- هر روز …» used to read
 * «سلامت - هر روز …», the list's dash in the middle of a sentence.
 */
export const previewLine = (text: string): string => foldLines(sayTables(text).split('\n').map(plainLine));

const TABLE_RULE = /^\s*\|?\s*:?-{3,}/;

/** the first sentence of a line without its end mark: at least two words, or the whole line */
function firstSentence(line: string): string {
  for (const m of line.matchAll(/[.!؟?؛۔]+(?=\s|$)/g)) {
    const s = line.slice(0, m.index).trim();
    if (/\S\s+\S/.test(s)) return s;
  }
  return line.replace(/[.!؟?؛۔\s]+$/, '').trim();
}

/**
 * A short title from the first sentence of the text (never cut in the middle of a word, no trailing punctuation, no Markdown
 * signs). A code block and a table's rows are not sentences: a title comes from the words around them, or — a text that is only
 * a table — from its header cells. A sentence longer than a title ends with «…»; one word before a full stop («Dr. Karimi …»، «سلام. …»)
 * is not a sentence yet, so the next one comes with it.
 */
export const guessTitle = (text: string): string => titleFrom(text, false);

/** how a table's head was cut until §۱۶۰ (a cell's own pipe cut it in two): only to know a title that was saved then */
const cutUntil160 = (row: string): string[] => row.split('|');

/** `old`: the title the same text gave before §۱۱۲ (no «…», one word was enough), which the items saved until then still have */
function titleFrom(text: string, old: boolean, cellsIn: (row: string) => string[] = rowCells): string {
  const lines = text.replace(/\r/g, '').split('\n');
  let fence = false;
  const prose: string[] = [];
  const header: string[] = [];
  for (const l of lines) {
    if (FENCE_LINE.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    if (TABLE_RULE.test(l) && l.includes('-')) continue;
    if (TABLE_LINE.test(l)) { if (!header.length) header.push(cellsIn(l).map((c) => plainLine(c)).filter(Boolean).join('، ')); continue; }
    const p = plainLine(l);
    if (p) prose.push(p);
  }
  const firstLine = prose[0] ?? header[0] ?? '';
  let t = old ? firstLine.split(/[.!؟?؛۔]\s|[.!؟?؛۔]$/)[0].trim() : firstSentence(firstLine);
  const max = old ? TITLE_MAX : TITLE_MAX - CUT.length;
  const long = t.length > TITLE_MAX;
  if (long) { const cut = t.slice(0, max); const sp = cut.lastIndexOf(' '); t = (sp > TITLE_MAX * 0.5 ? cut.slice(0, sp) : cut).trim(); }
  t = t.replace(/[\s،؛:,\-–—]+$/, '').replace(/@«([^»]*)»/g, '$1').trim();
  return t ? `${t}${long && !old ? CUT : ''}` : FALLBACK_TITLE;
}

/**
 * Is this title the text's own, or did she name the item herself? Nothing is stored about it: a title that is exactly what the text
 * gives is the text's (decisions §۱۰۱). Any other title is hers, and no change of the text touches it.
 */
export const isAutoTitle = (title: string, text: string): boolean => !!text.trim() && [guessTitle(text), titleFrom(text, false, cutUntil160), titleFrom(text, true, cutUntil160)].includes(title.trim());

/** the title after the text changed: the text's own title follows it, hers stays */
export const titleAfter = (title: string, before: string, after: string): string =>
  (after.trim() && isAutoTitle(title, before) ? guessTitle(after) : title);

/** a waiting draft whose title is worth its own before/after: when both titles are the texts' own, the text's before/after says it already */
export const draftRenames = (o: { title: string; content: string; draft?: { title?: string; content: string } }): boolean =>
  !!o.draft?.title && o.draft.title !== o.title && !(isAutoTitle(o.title, o.content) && isAutoTitle(o.draft.title, o.draft.content));

/** the title is what an EARLIER text of this item gave, left behind when the text was changed (the item's own log proves it) */
export const isLeftoverTitle = (o: { title: string; content: string }, changes: Array<{ before?: Record<string, unknown> }>): boolean =>
  !isAutoTitle(o.title, o.content) && changes.some((c) => typeof c.before?.content === 'string' && isAutoTitle(o.title, c.before.content));
