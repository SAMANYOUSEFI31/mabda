/**
 * Pure state helpers for «وارد کردن متن» (ImportAnswerDialog.tsx):
 * - normalizes raw «paragraph» blocks into an explicit editable kind so the selector never disagrees with the save button;
 * - merges multiple blocks into ONE item while preserving a shared kind (not forcing «فکر» when everything is an output or fact);
 * - treats outputs (asset) as first-class actionable items in batch apply, and treats duplicate/ignored items as settled for «تمام».
 */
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
  return { id: `m_${Date.now()}`, kind: sharedKind, title, markdown: whole, method, path: [], kindGuessed };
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
