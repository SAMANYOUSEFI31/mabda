/**
 * Several pieces of knowledge from a pasted text, WITHOUT an AI: one item per line (or one line plus the indented lines under it —
 * the same rule as «چند فکر», src/core/batchLines.ts); always «Proposed», waiting in the thinking space for a yes. The type comes
 * from a typed label only («تصمیم: …» or the old [تصمیم]); words in the sentence are only ASKED about per row (`ask`, knowledgeGuess.ts),
 * never set. The user can change each item. Pure.
 */

import type { ContextType } from '../types';
import { splitGroups, truthLabel } from './typedKind';
import type { SplitMode } from './typedKind';
import { guessTitle, kindSign } from './knowledgeGuess';
import type { KindSign } from './knowledgeGuess';

export interface KnowledgeLine {
  /** the 0-based source line of the item's first line */
  id: number;
  title: string;
  content: string;
  type: ContextType;
  how: 'label' | 'rules';
  /** words of the sentence that may make it a decision or a red line: asked with one tap, never set */
  ask?: KindSign;
  /** source lines of the continuation lines (to «جدا کن» one of them) */
  rest: number[];
}

const LABELS: Array<[RegExp, ContextType]> = [[/^\[\s*(?:واقعیت|fact)\s*\]/i, 'Fact'], [/^\[\s*(?:تصمیم|decision)\s*\]/i, 'Decision'], [/^\[\s*(?:قید|خط\s*قرمز|constraint)\s*\]/i, 'Constraint'], [/^\[\s*(?:مشاهده|observation)\s*\]/i, 'Observation'], [/^\[\s*(?:اصل|principle)\s*\]/i, 'Principle']];

export function parseKnowledgeBatch(text: string, mode: SplitMode = 'line'): KnowledgeLine[] {
  const out: KnowledgeLine[] = [];
  for (const g of splitGroups(text, mode)) {
    let first = g.first;
    // «تصمیم: …» (typedKind.ts) or the old bracket «[تصمیم] …»
    const typed = truthLabel(first);
    const br = typed ? undefined : LABELS.find(([re]) => re.test(first));
    const lab: [RegExp, ContextType] | undefined = typed ? [/^/, typed.label.kind] : br;
    if (typed) first = typed.rest;
    else if (br) first = first.replace(br[0], '').replace(/^[\s:：\-–—]+/, '').trim();
    const lines = [first, ...g.rest.map((r) => r.text)].filter(Boolean);
    if (!lines.length) continue;
    const content = lines.join('\n');
    const ask = lab ? null : kindSign(content);
    out.push({ id: g.id, title: guessTitle(lines[0]), content, type: lab ? lab[1] : 'Fact', how: lab ? 'label' : 'rules', ...(ask ? { ask } : {}), rest: g.rest.map((r) => r.index) });
  }
  return out;
}
