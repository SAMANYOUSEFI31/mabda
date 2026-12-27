/**
 * Parser for the answer of an OUTSIDE AI (pasted back into Mabda). The Context pack asks for level-2 headings
 * («## Decision: …», «## Asset: …»); this is the deterministic first pass. When it finds none, the server falls
 * back to the cheap decision layer (see AiService.parseExternal) — the shape of both results is the same.
 */

import type { ContextType } from '../types';

/** the block kind of each kind of «مبنا» (kinds.ts) */
export type ContextBlockKind = 'decision' | 'fact' | 'observation' | 'constraint' | 'principle';
/** knowledge (the five kinds of «مبنا»), an output (asset), or a THOUGHT (question / idea / assumption / open decision: hers, never
 *  truth, docs/decisions §۵۸); a paragraph is text outside every heading */
/** `thought`: a thought with no kind (free writing, decisions §۸۴); `note`: text only kept (§۱۱۰), said by her, never read from the text; `paragraph`: prose not yet given a kind at all */
export type ParsedKind = ContextBlockKind | 'asset' | 'thought' | 'question' | 'idea' | 'assumption' | 'open_decision' | 'note' | 'paragraph';

export interface ParsedBlock {
  id: string;
  kind: ParsedKind;
  /** short title (heading text, or the first line when the heading had none) */
  title: string;
  /** Markdown body (without the heading) */
  markdown: string;
  method: 'headings' | 'structure' | 'ai' | 'raw';
  /** «structure» only: the headings of the answer above this item (outermost first); they can name a section of hers */
  path?: string[];
  /** its kind was not written in the answer: a default she is told about and changes */
  kindGuessed?: boolean;
  /** one row of a table she split: its «ستون: مقدار» lines are one thing, not a list to split again */
  atom?: boolean;
}

const KINDS: Record<string, ParsedKind> = {
  decision: 'decision', fact: 'fact', observation: 'observation', constraint: 'constraint', principle: 'principle', asset: 'asset', question: 'question', idea: 'idea', assumption: 'assumption', 'open decision': 'open_decision',
  'تصمیم': 'decision', 'واقعیت': 'fact', 'مشاهده': 'observation', 'اصل': 'principle', 'محدودیت': 'constraint', 'خط قرمز': 'constraint', 'قید': 'constraint', 'دارایی': 'asset', 'خروجی': 'asset', 'سؤال': 'question', 'سوال': 'question',
  'ایده': 'idea', 'فرض': 'assumption', 'تصمیم باز': 'open_decision',
};

// the longer names first («تصمیم باز» before «تصمیم», «Open decision» before «Decision»)
const HEADING = /^##(?!#)\s*(Open[\s_-]*decision|Decision|Fact|Observation|Constraint|Principle|Asset|Question|Idea|Assumption|تصمیم[\s\u200c]*باز|تصمیم|واقعیت|مشاهده|اصل|محدودیت|خط[\s\u200c]*قرمز|قید|دارایی|خروجی|سؤال|سوال|ایده|فرض)\s*(?:[:：\-—–]\s*(.*))?$/i;
const kindOf = (name: string): ParsedKind => KINDS[name.toLowerCase().replace(/[\s\u200c_-]+/g, ' ').trim()];

const plain = (s: string) => s.replace(/^[#>*\-\s`]+/, '').replace(/[*_`]/g, '').trim();
const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** an answer that is one big code fence is unwrapped (some chat UIs do that) */
export function unwrapFence(text: string): string {
  const m = text.trim().match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/);
  return m ? m[1] : text;
}

/** null when the text has no recognised heading at all (caller falls back to the AI parser) */
export function parseByHeadings(input: string): ParsedBlock[] | null {
  const lines = unwrapFence(input).replace(/\r\n?/g, '\n').split('\n');
  type Draft = { kind: ParsedKind; title: string; body: string[] };
  const drafts: Draft[] = [];
  let cur: Draft | null = null;
  const pre: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = inFence ? null : line.match(HEADING);
    if (m) {
      cur = { kind: kindOf(m[1]), title: (m[2] ?? '').trim(), body: [] };
      drafts.push(cur);
    } else if (cur) cur.body.push(line);
    else pre.push(line);
  }
  if (!drafts.length) return null;
  const out: ParsedBlock[] = [];
  // the pack marker is bookkeeping, not part of the answer
  const preText = pre.join('\n').replace(/<!--\s*mabda-(?:pack|thoughts):[A-Za-z0-9_,\s-]+-->/g, '').trim();
  if (preText) out.push({ id: 'p0', kind: 'paragraph', title: clip(plain(preText.split('\n')[0])), markdown: preText, method: 'headings' });
  drafts.forEach((d, i) => {
    const body = d.body.join('\n').trim();
    if (!body && !d.title) return;
    const title = d.title || clip(plain(body.split('\n').find((l) => l.trim()) ?? ''));
    out.push({ id: `b${i + 1}`, kind: d.kind, title, markdown: body || d.title, method: 'headings' });
  });
  return out;
}

/** Context proposals live in the Context tree; the rest are assets / questions / plain text */
const CONTEXT_TYPE: Record<ContextBlockKind, ContextType> = { decision: 'Decision', fact: 'Fact', observation: 'Observation', constraint: 'Constraint', principle: 'Principle' };
export const isContextKind = (k: ParsedKind): k is ContextBlockKind => Object.prototype.hasOwnProperty.call(CONTEXT_TYPE, k);
/** what goes to «فکر» (hers, no approval): a paragraph only if she picks it, as an idea */
export const isThoughtKind = (k: ParsedKind): k is 'thought' | 'question' | 'idea' | 'assumption' | 'open_decision' => k === 'thought' || k === 'question' || k === 'idea' || k === 'assumption' || k === 'open_decision';
/** the stored kind of a thought block: «فکر» alone is a thought with no kind */
export const thoughtKindOf = (k: 'thought' | 'question' | 'idea' | 'assumption' | 'open_decision'): 'question' | 'idea' | 'assumption' | 'open_decision' | null => (k === 'thought' ? null : k);
export const contextTypeOf = (k: ContextBlockKind): ContextType => CONTEXT_TYPE[k];
