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

export const TYPE_CHIP_FA: Record<ContextType, string> = { Fact: 'واقعیت', Decision: 'تصمیم', Constraint: 'خط قرمز' };

const PROHIBITION = ['ممنوع است', 'ممنوع اند', 'ممنوع می باشد', 'ممنوعه', 'مجاز نیست', 'مجاز نیستند', 'مجاز نیستیم', 'مجاز نمی باشد', 'اجازه نداریم', 'اجازه نمی دهیم', 'اجازه نمیدهیم', 'تحت هیچ شرایطی', 'به هیچ وجه', 'به هیچ عنوان'];
const DECISION = ['تصمیم گرفتیم', 'تصمیم گرفته ایم', 'تصمیم گرفتم', 'تصمیم گرفته ام', 'تصمیم این است', 'انتخاب کردیم', 'انتخاب کرده ایم', 'برگزیدیم', 'قرار شد', 'قرار گذاشتیم', 'ترجیح دادیم'];

/** a whole-word match (the text is padded with spaces and its punctuation is spaces): «استاندارد» must not read as «ندارد» */
const hit = (text: string, words: string[]) => words.find((w) => text.includes(` ${w} `));

export interface KindSign {
  type: ContextType;
  /** the words it was read from, as they are said back to her */
  word: string;
  /** false: the words are a habit that is a rule only most of the time («هرگز تخفیف نمی‌دهیم» / «هیچ‌وقت دیر نمی‌رسیم»): the kind
   *  is NOT changed, the words are only asked about with one tap («قاعده است؟ خط قرمز») */
  sure: boolean;
}

const NEVER = '(?:هرگز|هیچ وقت|هیچوقت|هیچگاه|هیچ گاه)';
const HEDGE = /(?:^| )(?:شاید|احتمالا|احتمالاً|فکر کنم|به نظرم|بهتر است|بهتره|نمی دانم|نمیدانم)(?= )/;
/**
 * «هرگز … نمی‌Xیم»: never + a PRESENT negative in «we» (the voice of a policy). A past stem («نمی‌دانستیم»، «نمی‌رفتیم»: a stem
 * that ends in «د» or «ت» before «یم») is a story, not a rule; «توانستن / دانستن / خواستن» are a capacity, a knowledge, a wish.
 */
const NEVER_WE = new RegExp(`${NEVER} (?:\\S+ ){0,6}?(نمی ?(?!توان|دان|خواه)\\S*[^دت ]یم)(?= )`);
/** «نباید …» a norm (not «نباید می‌رفتیم», a regret about the past) */
const MUST_NOT = /(?:^| )(نباید|نبایستی)(?= (?!می )\S)/;

/** the kind the WORDS of the text say, with the words; null = no sign (a question never says a kind) */
export function kindSign(text: string): KindSign | null {
  if (/[؟?]\s*$/.test(text.trim())) return null;
  const t = ` ${normalizeFa(text).replace(/[،؛.!؟?:()«»"'\-–—]/g, ' ').replace(/\s+/g, ' ')} `;
  // a prohibition wins over a decision: «تصمیم گرفتیم به هیچ وجه … نکنیم» is a red line
  const no = hit(t, PROHIBITION);
  if (no) return { type: 'Constraint', word: no, sure: true };
  const yes = hit(t, DECISION);
  if (yes) return { type: 'Decision', word: yes, sure: true };
  if (HEDGE.test(t)) return null;
  const never = NEVER_WE.exec(t);
  if (never) return { type: 'Constraint', word: `${never[0].split(' ')[0]} … ${never[1].replace(/^نمی /, 'نمی\u200c')}`, sure: false };
  const must = MUST_NOT.exec(t);
  if (must) return { type: 'Constraint', word: must[1], sure: false };
  return null;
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
