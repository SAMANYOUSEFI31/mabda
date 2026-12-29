/**
 * User-facing helpers for writing and explicitly promoting Thoughts. Note markers remain the lightweight input syntax;
 * persistence, identity and promotion are handled by the Thought repository.
 */

import type { ContextType } from '../types';
import { THINKING_FA, isQuestionLine, markerOf } from './thinkingMarkers';
import type { ThinkingKind } from './thinkingMarkers';
import { KIND_ORDER } from './kinds';
import { TABLE_LINE } from './lineShape';

export const THOUGHT_KINDS: ThinkingKind[] = ['idea', 'question', 'assumption', 'open_decision'];
export { THINKING_FA };

export function promotionTypesForThought(kind: ThinkingKind | null): ContextType[] {
  // an assumption reaches «حقیقت» one way only: its review «درست بود» (docs/decisions §۵۸), never a plain proposal
  if (kind === 'assumption') return [];
  if (kind === 'open_decision') return ['Decision'];
  return [...KIND_ORDER];
}

/**
 * idea by default; a text whose first or last line IS a question (ends with «؟») is a question: «چرا فروش کم شد؟» followed by two
 * lines of guesses is still the question it opens with (it was read as an idea when only the last line counted). The chip says
 * why («با «؟» …») and she can change it.
 */
export function guessThoughtKind(text: string): ThinkingKind | null {
  const lines = text.trim().split('\n').filter((l) => l.trim());
  // only «؟» is read (a closed, provable sign); anything else has NO kind until she gives it one: calling every line an «ایده»
  // claimed what she never said («مشتری گفت قیمت بالاست» is not an idea; decisions §۸۴, ق۲)
  return lines.length && (isQuestionLine(lines[0]) || isQuestionLine(lines[lines.length - 1])) ? 'question' : null;
}

/** the note text to save: the marker of the chosen kind on the first line, the rest of the lines as typed */
export function composeThought(text: string, kind: ThinkingKind | null): string {
  const lines = text.replace(/\r/g, '').split('\n').map((l, i) => (i === 0 ? l : l.trim()));
  const first = lines.findIndex((l) => l.trim());
  if (first < 0) return '';
  // a blank line INSIDE the thought is kept (one, however many were typed): it is what ends a list before a table or a new
  // paragraph, and without it a pasted table was read as part of the list above it. Blank lines at the end go
  const kept = lines.slice(first).filter((l, i, a) => i === 0 || l.trim() || (a[i - 1].trim() !== '' && a.slice(i + 1).some((x) => x.trim())));
  const withTableGap: string[] = [];
  kept.forEach((l, idx) => {
    if (idx > 0 && TABLE_LINE.test(l) && withTableGap[withTableGap.length - 1]?.trim() !== '' && !TABLE_LINE.test(withTableGap[withTableGap.length - 1] ?? '')) withTableGap.push('');
    withTableGap.push(l);
  });
  const body = withTableGap.map((l, i) => (i === 0 ? `${markerOf(kind)} ${l.replace(/^\s*\[[^\]]*\]\s*/, '').trim()}` : l.trim()));
  // one thought over several lines: every line but the last ends with a hard break, so the note keeps them together (a blank line
  // is written as a lone `\`, which parseThinking reads back as an empty line of the same thought)
  return body.map((l, i) => (i < body.length - 1 ? `${l.replace(/\\\s*$/, '')}\\` : l)).join('\n');
}

/** a name for the section made from a thought: the first sentence, short */
export function sectionNameFromThought(text: string): string {
  const first = text.replace(/\s+/g, ' ').trim().split(/[.!؟?،:؛]/)[0].trim();
  const words = first.split(' ').slice(0, 6).join(' ');
  return words.slice(0, 48);
}
