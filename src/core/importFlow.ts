/** Pure helpers of the review of several items (SplitReviewDialog.tsx): a row's title, cutting a row by hand, and which rows can be saved. */
import type { ParsedBlock, ParsedKind } from './answerParser';
import { isContextKind, isThoughtKind } from './answerParser';
import type { BlockMapping, MapAction } from './answerMapping';
import { PACK_MARKER_RE } from './contextPack';
import { THOUGHTS_MARKER_RE } from './answerFormat';

export interface ImportChoiceLike {
  action: MapAction;
  targetId?: string;
  pick?: boolean;
}

const plainLine = (s: string) => s.replace(/^[#>*\-+•\s`]+/, '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
const clipTitle = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** derives a readable short title from pasted raw text instead of a generic placeholder */
export function rawImportTitle(text: string): string {
  const clean = text.replace(PACK_MARKER_RE, '').replace(new RegExp(THOUGHTS_MARKER_RE.source, 'g'), '');
  const first = clean.split('\n').map(plainLine).find(Boolean) ?? '';
  return first ? clipTitle(first) : 'متن چسبانده‌شده';
}

/** what a note keeps: the text as it came, every line of it; a title that was a heading outside the text stands over it */
export const noteText = (b: Pick<ParsedBlock, 'title' | 'markdown'>): string => (b.title && !b.markdown.split('\n').some((l) => clipTitle(plainLine(l)) === b.title || plainLine(l).includes(b.title)) ? `${b.title}\n\n${b.markdown}` : b.markdown);

/** where an output from this answer goes, and what it will rest on: with no item behind the request there is nothing to tie it to */
export const outputLands = (basis: number): string => (basis > 0
  ? 'در تب «خروجی‌ها» ذخیره می‌شود و به موردهای این بسته وصل می‌ماند.'
  : 'در تب «خروجی‌ها» ذخیره می‌شود؛ موردی از مبنا پشتش نیست.');

const piece = (b: ParsedBlock, i: number, markdown: string, title?: string): ParsedBlock => ({ ...b, id: `${b.id}.${i}`, title: title ?? rawImportTitle(markdown), markdown });

/** «هر خط جدا»: plain lines, one item each, all of the kind the item has. Only her press does it: a line break in prose says nothing by itself */
export function splitLines(b: ParsedBlock): ParsedBlock[] | null {
  if (b.atom || b.kind === 'asset') return null;
  const lines = b.markdown.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length > 1 ? lines.map((l, i) => piece(b, i + 1, l)) : null;
}

/** «جدا کردن از اینجا»: two items cut at the cursor; nothing of the text is lost. No cut at either end */
export function cutAt(b: ParsedBlock, pos: number): ParsedBlock[] | null {
  const [head, tail] = [b.markdown.slice(0, pos).trim(), b.markdown.slice(pos).trim()];
  return head && tail ? [piece(b, 1, head, head.includes(b.title) ? b.title : undefined), piece(b, 2, tail)] : null;
}

export interface ActionableOpts {
  hasSaveThought: boolean;
  hasSaveNote?: boolean;
  hasUpdateDraft: boolean;
}

/** whether this block will be saved by «ثبت N مورد» (includes outputs, excludes done/duplicate/ignore) */
export function isBlockActionable(
  block: ParsedBlock & { done?: string },
  mapping: BlockMapping | undefined,
  choice: ImportChoiceLike | undefined,
  opts: ActionableOpts,
): boolean {
  if (block.done) return false;
  if (block.kind === 'asset') return true;
  if (!mapping || !choice) return false;
  if (block.kind === 'note') return !!opts.hasSaveNote && choice.action === 'new';
  if (isThoughtKind(block.kind)) return opts.hasSaveThought && choice.action === 'new';
  if (isContextKind(block.kind)) {
    if (choice.action === 'new') return true;
    if (choice.action === 'update') return opts.hasUpdateDraft && Boolean(choice.pick ? choice.targetId : mapping.targetId);
  }
  return false;
}
