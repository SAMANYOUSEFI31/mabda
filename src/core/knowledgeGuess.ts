/**
 * «ثبت دانش» defaults: the user only writes what is true; the kind of knowledge and its title are offered as editable choices
 * (docs/design-principles.md → پیش‌فرض به‌جای پرسش). Pure.
 *
 * The rule for every automatic guess in «افزودن» (the user, 2026-11-30): whatever it does or says must be right. «واقعیت» is the
 * plain kind every truth starts as, and the words that move it are said back to her («"ممنوع است" در متن هست»):
 *   تصمیم   — a decision verb: «تصمیم گرفتیم»، «قرار شد»، «قرار گذاشتیم»، «انتخاب کردیم» … → the kind is set
 *   خط قرمز — an explicit prohibition: «ممنوع است»، «مجاز نیست»، «اجازه نداریم»، «تحت هیچ شرایطی»، «به هیچ وجه» … → set
 *   خط قرمز؟ — a habit said as a rule: «هرگز … نمی‌دهیم» (never + a present «we» verb), «نباید …» → ASKED, not set: «هیچ‌وقت دیر
 *             نمی‌رسیم» is a boast and «نباید فراموش کنم» a reminder, so these words can only ever be a question with one tap
 * Measured on src/core/heuristicFixtures.ts (heuristicPrecision.test.ts). Read nowhere, at the root: a bare negative («نداریم /
 * ندارد / نمی‌شود …»: «فعلاً دفتر حضوری نداریم» is a fact; the same grammar says «تخفیف نداریم», a policy), a past «هرگز» («هرگز به
 * شیراز نرفته‌ام»), a capacity («نمی‌توانیم»), «تصمیم ما / تصمیم داریم» («تصمیم ما هنوز معلوم نیست»), a hedge («شاید نباید …»).
 */

import type { ContextType } from '../types';
import { normalizeFa } from './contextEngine';
import { foldList } from './persianFold';

export const TYPE_CHIP_FA: Record<ContextType, string> = { Fact: 'واقعیت', Decision: 'تصمیم', Constraint: 'خط قرمز' };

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
  /** false: the words are a habit that is a rule only most of the time («هرگز تخفیف نمی‌دهیم» / «هیچ‌وقت دیر نمی‌رسیم»): the kind
   *  is NOT changed, the words are only asked about with one tap («قاعده است؟ خط قرمز») */
  sure: boolean;
}

const NEVER = '(?:هرگز|هیچ وقت|هیچوقت|هیچگاه|هیچ گاه)';
/** words that make a sentence uncertain, wherever they stand in it («شاید تصمیم گرفتیم …»، «… گویا قرار شد …») */
const HEDGE = new RegExp(`(?:^| )(?:${foldList(['شاید', 'احتمالا', 'احتمالاً', 'فکر کنم', 'فکر می کنم', 'به نظرم', 'به نظر من', 'بهتر است', 'بهتره', 'نمی دانم', 'نمیدانم', 'مطمئن نیستم', 'گویا', 'ظاهرا', 'ظاهراً', 'انگار', 'گمانم', 'گمان کنم', 'حدس می زنم', 'احیانا']).join('|')})(?= )`);
/** a rule or decision that is no longer one («… ولی منصرف شدیم»، «… که لغو شد»، «… ولی الان آزاد شده») */
const REVERSED = new RegExp(`(?:^| )(?:${foldList(['منصرف', 'لغو', 'کنسل', 'آزاد شد', 'آزاد شده', 'برداشته شد', 'برداشته شده', 'پس گرفتیم', 'عوض شد', 'دیگر نیست']).join('|')})(?= )`);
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

/** the sign of ONE sentence (padded, punctuation as spaces): null when the sentence is hedged, reversed, reported, conditional, asked */
function sentenceSign(t: string): KindSign | null {
  if (HEDGE.test(t) || REVERSED.test(t)) return null;
  const said = (h: { at: number } | undefined) => !!h && !BEFORE.test(t.slice(0, h.at + 1));
  const no = hit(t, PROHIBITION);
  // «ورود با کفش ممنوع.»: «ممنوع» that ends the sentence is the sign itself
  const end = / ممنوع $/.test(t) ? { word: 'ممنوع', at: t.length - 8 } : undefined;
  const strong = hit(t, INTENSIFIER);
  const ruled = strong && RULE_VERB.test(t.slice(strong.at)) ? strong : undefined;
  const yes = hit(t, DECISION);
  // a prohibition wins over a decision: «تصمیم گرفتیم به هیچ وجه … نکنیم» is a red line
  for (const p of [no, end, ruled]) if (p && said(p)) return { type: 'Constraint', word: p.word, sure: true };
  if (no || end || ruled) return null;
  if (yes) return said(yes) ? { type: 'Decision', word: yes.word, sure: true } : null;
  const never = NEVER_WE.exec(t);
  if (never) return { type: 'Constraint', word: `${never[0].split(' ')[0]} … ${never[1].replace(/^نمی /, 'نمی\u200c')}`, sure: false };
  const must = MUST_NOT.exec(t);
  if (must) return { type: 'Constraint', word: must[1], sure: false };
  return null;
}

/** the kind the WORDS of the text say, with the words; null = no sign (a question never says a kind). Each sentence is read on its own:
 *  a hedge or a «ولی منصرف شدیم» quiets only its own sentence. A sure red line wins, then a sure decision, then what is asked */
export function kindSign(text: string): KindSign | null {
  if (/[؟?]\s*$/.test(text.trim())) return null;
  const signs = normalizeFa(text).split(/[.!؟?؛;\n]+/)
    .filter((x) => x.trim())
    .map((x) => ` ${x.replace(/[،,:()«»"'\-–—]/g, ' ').replace(/\s+/g, ' ').trim()} `)
    .map(sentenceSign).filter((x): x is KindSign => !!x);
  const rank = (k: KindSign) => (k.sure ? 0 : 2) + (k.type === 'Constraint' ? 0 : 1);
  return signs.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/** the kind to start with: the one its words make SURE, else «واقعیت» */
export function guessType(text: string): ContextType {
  const s = kindSign(text);
  return s?.sure ? s.type : 'Fact';
}

const TITLE_MAX = 60;
export const FALLBACK_TITLE = 'دانش تازه';

/** the words of a line without its Markdown: «**پررنگ**» → «پررنگ»، «[متن](نشانی)» → «متن»، «`کد`» → «کد» */
export const plainLine = (line: string): string => line
  // only the SIGNS before a line (heading #, quote >, bullet, «۱.» / «1)» list number): a number that is the text itself stays
  // («۲۰ درصد درآمد …» used to become «درصد درآمد …», and «-5 درجه» «درجه»)
  .replace(/^\s*(?:(?:#{1,6}|>|[-*+•])\s+|[\d۰-۹٠-٩]{1,3}[.)]\s+)*/, '')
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
export const previewLine = (text: string): string => text.replace(/\r/g, '').split('\n').map(plainLine).filter(Boolean)
  .reduce((out, line) => (out ? `${out}${/[.!؟?:؛…]$/.test(out) ? ' ' : '؛ '}${line}` : line), '');

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/;

/**
 * A short title from the first sentence of the text (never cut in the middle of a word, no trailing punctuation, no Markdown
 * signs). A code block and a table's rows are not sentences: a title comes from the words around them, or — a text that is only
 * a table — from its header cells.
 */
export function guessTitle(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  let fence = false;
  const prose: string[] = [];
  const header: string[] = [];
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    if (TABLE_RULE.test(l) && l.includes('-')) continue;
    if (TABLE_ROW.test(l)) { if (!header.length) header.push(l.split('|').map((c) => plainLine(c)).filter(Boolean).join('، ')); continue; }
    const p = plainLine(l);
    if (p) prose.push(p);
  }
  const firstLine = prose[0] ?? header[0] ?? '';
  const sentence = firstLine.split(/[.!؟?؛۔]\s|[.!؟?؛۔]$/)[0].trim();
  let t = sentence;
  if (t.length > TITLE_MAX) { const cut = t.slice(0, TITLE_MAX); const sp = cut.lastIndexOf(' '); t = (sp > TITLE_MAX * 0.5 ? cut.slice(0, sp) : cut).trim(); }
  t = t.replace(/[\s،؛:,\-–—]+$/, '').replace(/@«([^»]*)»/g, '$1').trim();
  return t || FALLBACK_TITLE;
}
