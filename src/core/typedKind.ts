/**
 * «نوع را با نوشتن بگو»: the kind of a thought or a truth can be said by its first word, the way people already label a line in a
 * note or a chat: «فرض: …»، «سؤال: …»، «ایده: …»، «تصمیم باز: …»؛ «واقعیت: …»، «تصمیم: …»، «خط قرمز: …». The colon is on the first
 * symbols page of every Persian phone keyboard (Gboard, iOS); a bracket «[فرض]» is two pages deep and mirrors in RTL, so it is still
 * read (pasted text, old habit) but never taught. Only a fixed word at the very START of the item, followed by «:», is a label: a
 * colon at the END of a sentence («فقط با این دو شرط:») is never read as anything. The label is a command, not content: it is
 * removed from the text that is saved. Pure.
 *
 * Also the one rule for «چند مورد از یک متن»: the return key always writes a new line (what the key says, on every device); how a
 * text of several lines becomes items is a visible choice, never a hidden mode: یک مورد · هر خط یک مورد · هر بند (جدا با خط خالی)
 * یک مورد. A blank line is the separator a phone keyboard can type with no extra button.
 */

import type { ContextType } from '../types';
import type { ThinkingKind } from './thinkingMarkers';
import { groupLines } from './batchLines';
import type { LineGroup } from './batchLines';
import { KIND_WORD } from './kinds';

export type TypedKind = { family: 'thought'; kind: ThinkingKind } | { family: 'truth'; kind: ContextType };
export interface ReadLabel { label: TypedKind; /** the word as she wrote it, for «نوع از «فرض:» خوانده شد» */ word: string; /** the item without its label */ rest: string }

const INVIS = '\\u200c\\u200d\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff';
const SP = `[\\s${INVIS}]`;
// longest first: «تصمیم باز» before «تصمیم»
const WORDS: Array<[string, TypedKind]> = [
  [`تصمیم${SP}*باز`, { family: 'thought', kind: 'open_decision' }],
  ['ایده', { family: 'thought', kind: 'idea' }],
  ['سؤال|سوال|پرسش', { family: 'thought', kind: 'question' }],
  ['فرض', { family: 'thought', kind: 'assumption' }],
  [`خط${SP}*قرمز|قید`, { family: 'truth', kind: 'Constraint' }],
  ['تصمیم', { family: 'truth', kind: 'Decision' }],
  ['واقعیت', { family: 'truth', kind: 'Fact' }],
  ['مشاهده', { family: 'truth', kind: 'Observation' }],
  ['اصل', { family: 'truth', kind: 'Principle' }],
];
// a list bullet or number may come first («- فرض: …», «۱. سؤال: …»)
const LEAD = `^${SP}*(?:(?:[-*•–—]|[\\d۰-۹٠-٩]+[.)])${SP}+)?`;
const COLON = new RegExp(`${LEAD}(${WORDS.map(([w]) => `(?:${w})`).join('|')})${SP}*[:：]${SP}*`);
const BRACKET = new RegExp(`${LEAD}\\[${SP}*(${WORDS.map(([w]) => `(?:${w})`).join('|')}|idea|question|assumption|open${SP}*decision|fact|decision|constraint|observation|principle)${SP}*\\]${SP}*[:：\\-–—]?${SP}*`, 'i');
const LATIN: Record<string, TypedKind> = {
  idea: { family: 'thought', kind: 'idea' }, question: { family: 'thought', kind: 'question' }, assumption: { family: 'thought', kind: 'assumption' },
  opendecision: { family: 'thought', kind: 'open_decision' }, fact: { family: 'truth', kind: 'Fact' }, decision: { family: 'truth', kind: 'Decision' }, constraint: { family: 'truth', kind: 'Constraint' },
  observation: { family: 'truth', kind: 'Observation' }, principle: { family: 'truth', kind: 'Principle' },
};

const BY_WORD: Record<string, TypedKind> = {
  ...LATIN, 'تصمیمباز': { family: 'thought', kind: 'open_decision' }, 'ایده': LATIN.idea, 'سؤال': LATIN.question, 'سوال': LATIN.question, 'پرسش': LATIN.question,
  'فرض': LATIN.assumption, 'خطقرمز': LATIN.constraint, 'قید': LATIN.constraint, 'تصمیم': LATIN.decision, 'واقعیت': LATIN.fact, 'مشاهده': LATIN.observation, 'اصل': LATIN.principle,
};
const kindOfWord = (word: string): TypedKind | null => BY_WORD[word.replace(new RegExp(SP, 'g'), '').toLowerCase()] ?? null;

/** the label at the start of the FIRST line of an item, if there is one (and something after it) */
export function readLabel(item: string): ReadLabel | null {
  const text = item.replace(/\r/g, '');
  const m = COLON.exec(text) ?? BRACKET.exec(text);
  if (!m) return null;
  const label = kindOfWord(m[1]);
  const rest = text.slice(m[0].length).trim();
  if (!label || !rest) return null;
  return { label, word: m[1].replace(new RegExp(`${SP}+`, 'g'), ' ').trim(), rest };
}

/** the thought kind said by a label (a truth label in a thought box is not a thought kind) */
export const thoughtLabel = (item: string): ReadLabel & { label: { family: 'thought'; kind: ThinkingKind } } | null => {
  const r = readLabel(item);
  return r && r.label.family === 'thought' ? (r as ReadLabel & { label: { family: 'thought'; kind: ThinkingKind } }) : null;
};
export const truthLabel = (item: string): ReadLabel & { label: { family: 'truth'; kind: ContextType } } | null => {
  const r = readLabel(item);
  return r && r.label.family === 'truth' ? (r as ReadLabel & { label: { family: 'truth'; kind: ContextType } }) : null;
};

export type SplitMode = 'one' | 'line' | 'paragraph';

const nonEmpty = (text: string) => text.replace(/\r/g, '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
/** the choice «چطور جدا شود؟» matters only for a text of two or more lines */
export const hasSeveralLines = (text: string) => nonEmpty(text).length > 1;
/** there is a blank line between written lines: «هر بند» would give more than one item */
export const hasParagraphs = (text: string) => splitGroups(text, 'paragraph').length > 1;

const BULLETED = /^[\s‌‏‎]*(?:[-*•–—]|[\d۰-۹٠-٩]+[.)])\s+/;
/**
 * The default split, from EXPLICIT signs only (no guessing): when every line is a list item (a bullet or a number) or starts with a
 * kind label, it already is a list → «هر خط»; otherwise the text is one thing written over several lines → «یک». Things and Todoist
 * ask the same question on a paste of several lines («Add N tasks?»); here it is a visible control with the answer already set.
 */
export function defaultSplit(text: string): SplitMode {
  const lines = nonEmpty(text).filter((l) => !/^(?: {2,}|\t)\S/.test(l));
  if (lines.length < 2) return 'one';
  return lines.every((l) => BULLETED.test(l) || readLabel(l)) ? 'line' : 'one';
}

/** the items of a text under a split mode (same shape as `groupLines`: first line + the lines that continue it) */
export function splitGroups(text: string, mode: SplitMode): LineGroup[] {
  const src = text.replace(/\r/g, '');
  if (mode === 'line') return groupLines(src);
  const all = src.split('\n');
  const blocks: number[][] = [];
  let cur: number[] = [];
  all.forEach((raw, i) => {
    if (!raw.trim()) { if (cur.length) blocks.push(cur); cur = []; return; }
    if (raw.trim().startsWith('#') && mode === 'paragraph') { if (cur.length) blocks.push(cur); cur = []; return; }
    cur.push(i);
  });
  if (cur.length) blocks.push(cur);
  const groups = (mode === 'one' ? [blocks.flat()] : blocks).filter((b) => b.length);
  return groups.map((b) => ({
    id: b[0],
    first: all[b[0]].trim().replace(BULLETED, '').trim(),
    rest: b.slice(1).map((index) => ({ index, text: all[index].trim() })),
  })).filter((g) => g.first);
}

/** the word that says each kind by typing (the first of its spellings); a truth kind with no word has none */
export const THOUGHT_WORD: Record<ThinkingKind, string> = { idea: 'ایده', question: 'سؤال', assumption: 'فرض', open_decision: 'تصمیم باز' };
export const TRUTH_WORD: Partial<Record<ContextType, string>> = KIND_WORD;

/**
 * She wrote «فرض: …» and then tapped another kind: the label she typed follows her tap («سؤال: …»), so the box never says one kind
 * while the control says another. Only a label SHE typed is touched: a text with no label comes back as it is (nothing is ever
 * written into an empty or unlabelled box), and a kind with no word (`null`) takes the label away, since it is a command that is
 * not saved anyway. A bullet or number before the label stays. Pure.
 */
export function relabel(text: string, word: string | null): string {
  const src = text.replace(/\r/g, '');
  if (!readLabel(src)) return text;
  const m = COLON.exec(src) ?? BRACKET.exec(src);
  if (!m) return text;
  const lead = new RegExp(LEAD).exec(src)?.[0] ?? '';
  return `${lead}${word ? `${word}: ` : ''}${src.slice(m[0].length)}`;
}
