/**
 * Pure state helpers for «وارد کردن متن» (ImportAnswerDialog.tsx):
 * - normalizes raw «paragraph» blocks into an explicit editable kind so the selector never disagrees with the save button;
 * - merges multiple blocks into ONE item while preserving a shared kind (not forcing «فکر» when everything is an output or fact);
 * - treats outputs (asset) as first-class actionable items in batch apply, and treats duplicate/ignored items as settled for «تمام».
 */
import { nowMs } from './clock';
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

/** turns untyped «paragraph» blocks into a thought with no kind (§۸۴), so «چیست؟» matches what saving does and claims no kind she never gave */
export function normalizeParsedBlocks<T extends ParsedBlock>(blocks: T[]): T[] {
  return blocks.map((b) => (b.kind === 'paragraph' ? { ...b, kind: 'thought' as ParsedKind } : b));
}

/** merges all current blocks into ONE block, keeping the shared kind when every block agrees */
export function mergeImportBlocks(blocks: readonly ParsedBlock[], rawText: string, method: ParsedBlock['method']): ParsedBlock {
  const whole = rawText.replace(PACK_MARKER_RE, '').replace(new RegExp(THOUGHTS_MARKER_RE.source, 'g'), '').trim();
  const kinds = [...new Set(blocks.map((b) => (b.kind === 'paragraph' ? 'thought' : b.kind)))];
  const sharedKind: ParsedKind = kinds.length === 1 ? kinds[0] : 'thought';
  const kindGuessed = kinds.length === 1 ? blocks.every((b) => Boolean(b.kindGuessed)) : true;
  const title = blocks[0]?.title?.trim() || rawImportTitle(whole);
  return { id: `m_${nowMs()}`, kind: sharedKind, title, markdown: whole, method, path: [], kindGuessed };
}

/** what a note keeps: the text as it came, every line of it; a title that was a heading outside the text stands over it */
export const noteText = (b: Pick<ParsedBlock, 'title' | 'markdown'>): string => (b.title && !b.markdown.split('\n').some((l) => clipTitle(plainLine(l)) === b.title || plainLine(l).includes(b.title)) ? `${b.title}\n\n${b.markdown}` : b.markdown);

/** «نگه داشتن کل متن»: the whole text, uncut, as one note; she only says where it goes (decisions §۱۱۰) */
export const wholeAsNote = (rawText: string): ParsedBlock => ({ ...mergeImportBlocks([], rawText, 'raw'), kind: 'note', kindGuessed: false });

/**
 * What the review opens with (decisions §۹۸). The answer to a request of hers IS the output she asked for (§۷۸): when it came back
 * without Mabda's own headings, it is one output, whole, in the order it was written. Cutting it by its shape made a pile of
 * thoughts out of one text and lost its tie to the request. The parts stay at hand (`parts`) for an answer she does want cut.
 * Not so for a pasted text that answers no request, nor for a request made from her thoughts: that answer continues them.
 */
export function openingBlocks(blocks: readonly ParsedBlock[], o: { method: string; bound: boolean; fromThoughts: boolean; text: string }): { blocks: ParsedBlock[]; parts: ParsedBlock[] | null; /** nothing was cut: it is one output, as written */ whole: boolean } {
  const norm = normalizeParsedBlocks([...blocks]);
  if (!o.bound || o.fromThoughts || o.method === 'headings' || !norm.length) return { blocks: norm, parts: null, whole: false };
  const whole = mergeImportBlocks(blocks, o.text, blocks[0].method);
  return { blocks: [{ ...whole, kind: 'asset', kindGuessed: false }], parts: norm.length > 1 ? norm : null, whole: true };
}

/** «بر اساس …»: how the text was cut, said only when it was. One output kept whole, or a text that stayed one piece, was cut by nothing */
export function cutBy<M extends string>(method: M, o: { whole: boolean; count: number }): M | null {
  return o.whole || (o.count <= 1 && method !== 'headings' && method !== 'raw') ? null : method;
}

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

/** merges undone block `sourceId` into undone block `targetId`, preserving a distinct title as a subheading */
export function mergeBlockInto<T extends ParsedBlock & { done?: string }>(blocks: readonly T[], sourceId: string, targetId: string): T[] {
  if (sourceId === targetId) return [...blocks];
  const srcIdx = blocks.findIndex((b) => b.id === sourceId && !b.done);
  const tgtIdx = blocks.findIndex((b) => b.id === targetId && !b.done);
  if (srcIdx < 0 || tgtIdx < 0) return [...blocks];
  const src = blocks[srcIdx];
  const tgt = blocks[tgtIdx];
  const srcBody = src.markdown.trim();
  const titleNorm = src.title.trim();
  const addHeading = Boolean(titleNorm) && titleNorm !== tgt.title.trim() && !srcBody.startsWith('#') && !srcBody.includes(titleNorm);
  const appended = addHeading ? `### ${titleNorm}\n\n${srcBody}` : srcBody;
  const merged = { ...tgt, markdown: `${tgt.markdown.trim()}\n\n${appended}` };
  return blocks.flatMap((b, i) => (i === tgtIdx ? [merged] : i === srcIdx ? [] : [b]));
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

/** whether nothing actionable or awaiting selection remains in the review list */
export function isImportComplete(
  blocks: ReadonlyArray<ParsedBlock & { done?: string }>,
  maps: ReadonlyMap<string, BlockMapping>,
  choices: Readonly<Record<string, ImportChoiceLike | undefined>>,
  opts: ActionableOpts,
): boolean {
  if (blocks.length === 0) return false;
  return blocks.every((b) => {
    if (b.done) return true;
    const c = choices[b.id];
    if (b.kind !== 'asset' && c?.action === 'update' && c.pick && !c.targetId) return false;
    return !isBlockActionable(b, maps.get(b.id), c, opts);
  });
}
