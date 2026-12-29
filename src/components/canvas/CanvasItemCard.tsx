/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ACTS } from '../../core/itemActions';
import type { SceneItem } from '../../core/canvasScene';
import { promotionTypesForThought } from '../../core/thoughts';
import type { Lod } from '../../core/canvasLod';
import { midLayout, MID_MARKS_FROM, readableScale, TITLE_LEADING } from '../../core/canvasLod';
import { Badge, Button, Icon, IconButton, StatusBadge, TypeBadge, formatNumber, Caution, thinkingIcon, thinkingLabel } from '../../ui';

/** «رنگ بر اساس برچسب»: a group is told by a quiet wash from the six space colours (color.md «رنگ فضا»), never by a status colour
 *  (info / success / warning would say «proposed», «saved», «stale») nor by the neutral tint that already says «pending» or «sample».
 *  «خاکی» (6) is left out: its wash is too near that neutral. The facet's name is written on every tinted card, so the colour is
 *  never the only cue. In SPACE_COLOR_ORDER, the order that keeps neighbours apart for colour-blind eyes too */
export const FACET_TINT = ['border-border-default bg-swatch-1-wash', 'border-border-default bg-swatch-5-wash', 'border-border-default bg-swatch-4-wash', 'border-border-default bg-swatch-2-wash', 'border-border-default bg-swatch-3-wash'];

/** the small marks of a card: review is a labelled chip, the rest are icon-only with a name (never colour alone) */
function Marks({ item }: { item: SceneItem }) {
  const small = 'inline-flex items-center justify-center rounded-pill border border-border-default bg-surface-raised text-icon-subtle min-w-space-6 min-h-space-6';
  return (
    <>
      {item.review && <Caution>بازبینی</Caution>}
      {item.expired && <span className={small} title="اعتبارش گذشته" role="img" aria-label="اعتبارش گذشته"><Icon name="CalendarX" size="xs" /></span>}
      {item.global && <span className={small} title="برای کل درخت" role="img" aria-label="دامنهٔ کل"><Icon name="Layers" size="xs" /></span>}
    </>
  );
}

/** what a free card is called: the thought's own kind (سؤال، فرض، …؛ «فکر» without one), or «یادداشت» (§۹۳) */
export const noteName = (item: SceneItem): string => (item.thought ? thinkingLabel(item.thought.kind) : 'یادداشت');
/** the same with what a note holds: «یادداشت، ۲ فکر» */
export const noteTag = (item: SceneItem): string => (item.thoughtsOnly ? `${formatNumber(item.thoughtCount ?? 0)} فکر` : item.thoughtCount ? `یادداشت، ${formatNumber(item.thoughtCount)} فکر` : noteName(item));
const noteIcon = (item: SceneItem) => (item.thought ? thinkingIcon(item.thought.kind) : 'StickyNote' as const);
/** «به مبنا» is offered where it can be done: any note, and a thought that may become truth (an assumption only by its review, §۵۸) */
export const canGoToTruth = (item: SceneItem): boolean => (item.thought ? !!item.thought.id && promotionTypesForThought(item.thought.kind).length > 0 : !!item.noteId && !item.asks);

const aria = (item: SceneItem) => {
  if (item.kind === 'object') return `${item.label}${item.review ? '، قدیمی' : ''}${item.expired ? '، اعتبارش گذشته' : ''}${item.global ? '، دامنهٔ کل' : ''}`;
  if (item.kind === 'node') return `بخش ${item.label}، ${formatNumber(item.count ?? 0)} مورد`;
  if (item.kind === 'assets') return `${formatNumber(item.count ?? 0)} خروجی`;
  if (item.kind === 'note') return `${noteTag(item)}: ${item.label}`;
  return `خروجی ${item.label}${item.review ? '، قدیمی' : ''}`;
};

interface CardProps {
  item: SceneItem;
  lod: Lod;
  /** the zoom: in «mid» the title is drawn large enough to read on screen (§۵۰) */
  k?: number;
  selected: boolean;
  /** next to the selection (a neighbour through a line) */
  neighbour: boolean;
  dimmed: boolean;
  dragging?: boolean;
  tint?: string;
  draggable: boolean;
  onSelect: (id: string, additive: boolean) => void;
  onOpen: (item: SceneItem) => void;
  onContext: (item: SceneItem, x: number, y: number) => void;
  onPointerDown?: (e: React.PointerEvent, item: SceneItem) => void;
  onLink?: (e: React.PointerEvent, item: SceneItem) => void;
  onToggleNode?: (nodeId: string) => void;
  onFocus: (item: SceneItem) => void;
  onKey: (e: React.KeyboardEvent, item: SceneItem) => void;
  onActions?: (item: SceneItem) => void;
  /** a mouse resting on the card previews its links (null when it leaves) */
  onPeek?: (id: string | null) => void;
}

/**
 * ONE card anatomy for every layout: type icon · status chip · small marks on the first row, the title (two lines) under it,
 * and — close up — a short summary. Far away it keeps one line of its title; hundreds in view become counted clusters, so thousands stay readable and cheap.
 */
const clampLines = (lines: number): React.CSSProperties => ({ lineHeight: TITLE_LEADING, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden' });

/** far: one line of the title, the most a card still holds; two words of a name tell more than a blank shape (§۱۲۲) */
const FarTitle: React.FC<{ item: SceneItem; k: number; dimmed: boolean }> = ({ item, k, dimmed }) => (
  <span dir="rtl" className="flex h-full items-center px-inset-xs" style={{ zoom: readableScale(k) }}><span data-card-title="" className={`body-sm truncate ${dimmed ? 'text-text-subtle' : 'text-text-default'}`} style={{ lineHeight: TITLE_LEADING }}>{item.label}</span></span>
);

export const CanvasItemCard = React.memo(function CanvasItemCard(p: CardProps) {
  const { item, lod } = p;
  const mid = lod === 'mid';
  const marks = !mid || (p.k ?? 1) >= MID_MARKS_FROM;
  const m = mid ? midLayout(p.k ?? 1, item.h, marks) : null;
  // focus mode: a card that is not part of the selection gets a quieter BACKGROUND and BORDER — its text is never made transparent, so every title stays readable (contrast ≥ 3:1, measured in screens.mjs)
  const tone = p.dimmed ? 'border-border-subtle bg-surface-sunken' : item.pending && !p.selected ? 'border-border-default bg-bg-neutral-subtle' : p.selected ? 'border-border-selected bg-bg-selected' : p.neighbour ? 'border-border-bold bg-surface-raised' : p.tint ? p.tint : item.kind === 'node' ? 'border-border-bold bg-surface-raised' : item.sample ? 'border-border-default bg-bg-neutral-subtle' : 'border-border-default bg-surface-raised';
  const common = `canvas-card canvas-glide absolute top-space-0 start-space-0 overflow-hidden rounded-control border ${tone} ${p.dragging ? 'is-lifted' : ''} ${p.draggable ? '' : 'cursor-pointer'}`;
  const style = { transform: `translate(${item.x}px, ${item.y}px)`, inlineSize: item.w, blockSize: item.h };

  if (lod === 'far') {
    return (
      <div
        data-item-id={item.id} data-dimmed={p.dimmed || undefined} data-pending={item.pending || undefined} data-no-pan="" data-lod="far" role="button" tabIndex={0} title={item.label} aria-label={aria(item)} aria-pressed={p.selected}
        onClick={(e) => p.onSelect(item.id, e.shiftKey || e.metaKey || e.ctrlKey)} onFocus={() => p.onFocus(item)} onKeyDown={(e) => p.onKey(e, item)}
        className={`${common} ${item.kind === 'note' ? 'bg-bg-warning-subtle' : ''}`} style={style}
      ><FarTitle item={item} k={p.k ?? 1} dimmed={p.dimmed} /></div>
    );
  }
  const role = item.kind === 'object' ? 'group' : 'group';
  return (
    <div
      data-item-id={item.id} data-dimmed={p.dimmed || undefined} data-pending={item.pending || undefined} data-object-id={item.objectId} data-no-pan="" data-lod={lod} tabIndex={0} role={role} aria-label={aria(item)} aria-selected={p.selected}
      onPointerDown={(e) => p.onPointerDown?.(e, item)}
      onPointerEnter={p.onPeek ? (e) => { if (e.pointerType === 'mouse' && !e.buttons) p.onPeek!(item.id); } : undefined}
      onPointerLeave={p.onPeek ? () => p.onPeek!(null) : undefined}
      onClick={(e) => { if ((e.target as HTMLElement).closest('button')) return; p.onSelect(item.id, e.shiftKey || e.metaKey || e.ctrlKey); }}
      onDoubleClick={() => p.onOpen(item)}
      onContextMenu={(e) => { e.preventDefault(); /* a finger's hold is the board's own (lift, then the menu on release): the browser's long-press menu event would open it mid-drag */ if ((e.nativeEvent as PointerEvent).pointerType === 'touch') return; p.onContext(item, e.clientX, e.clientY); }}
      onFocus={() => p.onFocus(item)}
      onKeyDown={(e) => p.onKey(e, item)}
      className={`${common} p-inset-sm`}
      style={style}
    >
      {item.kind === 'object' && p.onLink && marks && <button type="button" aria-label={`وصل کردن: ${item.label}`} title="بکش روی کارت دیگر تا وصل شود" onPointerDown={(e) => p.onLink?.(e, item)} onClick={() => p.onActions?.(item)} className="absolute top-space-0 start-space-0 flex min-h-touch-comfortable min-w-touch-comfortable items-center justify-center rounded-control-sm text-icon-subtle"><Icon name="Link2" size="sm" /></button>}
      <div dir="rtl" className="flex h-full flex-col justify-start gap-stack-xs" style={m ? { zoom: m.s } : undefined}>
        {marks && item.kind === 'object' && (
          <span className="flex items-center justify-between gap-inline-xs">
            <span className="flex min-w-space-0 flex-wrap items-center gap-inline-xs" style={{ paddingInlineEnd: 0 }}>
              {item.type && <TypeBadge value={item.type} iconOnly />}
              {item.status && item.status !== 'Confirmed' && <StatusBadge value={item.status} />}
              <Marks item={item} />
              {p.tint && item.facet && <span className="caption text-text-subtle">{item.facet}</span>}
            </span>
            {item.sample && <Badge intent="neutral" icon={false}>نمونه</Badge>}
          </span>
        )}
        {marks && item.kind === 'node' && (
          <span className="flex items-center justify-between gap-inline-xs">
            <span className="flex items-center gap-inline-xs"><Icon name="FolderTree" size="sm" className="text-icon-subtle" /><Badge intent="neutral" icon={false}>{formatNumber(item.count ?? 0)} مورد</Badge></span>
            {(item.count ?? 0) > 0 && item.nodeId && p.onToggleNode && (
              <button type="button" aria-expanded={!!item.expanded} aria-label={`${item.expanded ? 'جمع کردن' : 'باز کردن'} موردهای ${item.label}`} onClick={() => p.onToggleNode?.(item.nodeId!)} className="flex min-h-touch-comfortable min-w-touch-comfortable items-center justify-center rounded-control-sm text-icon-default">{item.expanded ? '−' : '+'}</button>
            )}
          </span>
        )}
        {marks && (item.kind === 'asset' || item.kind === 'assets') && (
          <span className="flex items-center gap-inline-xs"><Icon name="Package" size="sm" className="text-icon-subtle" /><Badge intent="neutral" icon={false}>{item.kind === 'assets' ? `${formatNumber(item.count ?? 0)} خروجی` : 'خروجی'}</Badge>{item.review && <Caution>قدیمی</Caution>}</span>
        )}
        {marks && item.kind === 'note' && <span className="flex items-center gap-inline-xs"><Icon name={noteIcon(item)} size="sm" className="text-icon-subtle" /><Badge intent="neutral" icon={false}>{noteTag(item)}</Badge></span>}
        <span data-card-title="" className={`body-sm ${mid ? '' : 'line-clamp-2'} ${p.dimmed ? 'text-text-subtle' : 'text-text-default'} ${item.kind === 'node' ? 'label' : ''}`} style={m ? clampLines(m.lines) : undefined}>{item.label}</span>
        {lod === 'near' && item.summary && item.kind !== 'node' && <span className="body-sm line-clamp-1 text-text-subtle">{item.summary}</span>}
      </div>
    </div>
  );
});

interface NoteProps { item: SceneItem; selected: boolean; dimmed: boolean; lod: Lod; k?: number; editing?: { text: string; saving?: boolean }; draggable: boolean; dragging?: boolean;
  onSelect: (id: string, additive: boolean) => void; onPointerDown: (e: React.PointerEvent, item: SceneItem) => void; onFocus: (item: SceneItem) => void; onKey: (e: React.KeyboardEvent, item: SceneItem) => void;
  onEdit: (item: SceneItem) => void; onContext?: (item: SceneItem, x: number, y: number) => void; onEditText: (text: string) => void; onSave: () => void; onCancel: () => void; onConvert: (item: SceneItem) => void; onDelete: (item: SceneItem) => void }

/** a free note: it is never knowledge, and says so — «به حقیقت» makes CONFIRMED truth (her own act, decisions §۶۴; with «واگرد») */
export const CanvasNoteCard = React.memo(function CanvasNoteCard(p: NoteProps) {
  const { item } = p;
  const style = { transform: `translate(${item.x}px, ${item.y}px)`, inlineSize: item.w, blockSize: item.h };
  const base = `canvas-card canvas-glide absolute top-space-0 start-space-0 overflow-hidden rounded-control border ${p.dragging ? 'is-lifted is-note' : ''} ${p.dimmed ? 'border-border-subtle bg-surface-sunken' : `${p.selected ? 'border-border-selected' : 'border-border-default'} bg-bg-warning-subtle`}`;
  const nm = p.lod === 'mid' ? midLayout(p.k ?? 1, item.h, (p.k ?? 1) >= MID_MARKS_FROM || p.selected) : null;
  if (p.lod === 'far') return <div data-item-id={item.id} data-no-pan="" data-lod="far" role="button" tabIndex={0} title={item.label} aria-label={`${noteTag(item)} روی بوم: ${item.label}`} onClick={(e) => p.onSelect(item.id, e.shiftKey)} onFocus={() => p.onFocus(item)} onKeyDown={(e) => p.onKey(e, item)} className={base} style={style}><FarTitle item={item} k={p.k ?? 1} dimmed={p.dimmed} /></div>;
  return (
    <div data-item-id={item.id} data-dimmed={p.dimmed || undefined} data-no-pan="" data-lod={p.lod} tabIndex={0} role="group" aria-label={`${noteTag(item)} روی بوم: ${item.label}. با کلیدهای جهت‌دار جابه‌جا می‌شود.`}
      onPointerDown={(e) => p.onPointerDown(e, item)} onClick={(e) => { if ((e.target as HTMLElement).closest('button, textarea')) return; p.onSelect(item.id, e.shiftKey); }}
      onContextMenu={p.onContext && !p.editing ? (e) => { e.preventDefault(); if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') p.onContext!(item, e.clientX, e.clientY); } : undefined}
      onFocus={() => p.onFocus(item)} onKeyDown={(e) => p.onKey(e, item)} className={`${base} p-inset-sm`} style={style}>
      <div dir="rtl" className="flex h-full flex-col gap-stack-xs" style={nm && !p.editing ? { zoom: nm.s } : undefined}>
        {p.editing ? (
          <>
            <textarea aria-label={`متن ${noteName(item)}`} value={p.editing.text} readOnly={p.editing.saving} onChange={(e) => p.onEditText(e.target.value)} className="body min-h-space-0 flex-1 resize-none rounded-control-sm border border-border-input bg-surface-raised p-inset-xs text-text-default" />
            <span className="flex gap-inline-xs"><Button size="sm" variant="secondary" loading={p.editing.saving} disabled={!p.editing.text.trim()} onClick={p.onSave}>ذخیره</Button><Button size="sm" variant="ghost" onClick={p.onCancel}>انصراف</Button></span>
          </>
        ) : (
          <>
            {(p.lod !== 'mid' || (p.k ?? 1) >= MID_MARKS_FROM || p.selected) && <span className="flex items-center justify-between gap-inline-xs">
              <span className="flex items-center gap-inline-xs"><Icon name={noteIcon(item)} size="sm" className="text-icon-subtle" />{p.selected ? <span className="mb-sr">{noteTag(item)}</span> : <span className="label-sm text-text-subtle">{noteTag(item)}</span>}</span>
              {p.selected && (
                <span className="flex items-center">
                  <IconButton icon="Pencil" label={`${ACTS.edit.label} ${noteName(item)}`} size="sm" onClick={() => p.onEdit(item)} />
                  {/* «به حقیقت» is the note's way into the loop and its book-with-arrow is Mabda's own sign, not one a person knows: it keeps its
                      words (buttons.md «آیکن تنها»); edit and delete are the universal pencil and bin. The card's name steps aside for it */}
                  {canGoToTruth(item) && <Button size="sm" variant="ghost" iconStart="BookUp" onClick={() => p.onConvert(item)}>{ACTS.toBasis.label}</Button>}
                  {item.noteId && <IconButton icon="Trash2" label={`${ACTS.delete.label} ${noteName(item)}`} size="sm" onClick={() => p.onDelete(item)} />}
                </span>
              )}
            </span>}
            <p data-card-title="" className={`body-sm ${p.lod === 'mid' ? '' : 'line-clamp-3'} whitespace-pre-wrap ${p.dimmed ? 'text-text-subtle' : 'text-text-default'}`} style={nm ? clampLines(nm.lines) : undefined}>{p.lod === 'near' ? (item.summary ?? item.label) : item.label}</p>
          </>
        )}
      </div>
    </div>
  );
});
