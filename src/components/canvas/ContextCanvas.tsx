/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import { isActiveContext } from '../../core/contextStatus';
import { persianFold } from '../../core/persianFold';
import { createPortal } from 'react-dom';
import { labelOf } from '../../core/nodeTree';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, ContextRelationship, ContextType, GeneratedDeliverable, Note, TreeNode } from '../../types';
import { KIND_ORDER, kindWord } from '../../core/kinds';
import type { CanvasItem } from '../../types/state';
import { ACTS } from '../../core/itemActions';
import { noteState } from '../../core/noteRecord';
import { itemMenu, notHere } from '../shared/itemMenu';
import { ChangeSectionDialog } from '../shared/ChangeSectionDialog';
import { useNoteEdit } from '../thinking/useNoteEdit';
import { useThoughtMenu } from '../thinking/useThoughtMenu';
import type { ThoughtActs } from '../thinking/useThoughtMenu';
import { laneOf, moveEffect } from '../../core/canvasModel';
import { itemsMoveEffect } from '../../core/scopeMove';
import { saidText } from '../../core/said';
import type { Lane } from '../../core/canvasModel';
import { buildScene, cardEditText, LAYOUT_ABOUT, LAYOUT_FA, neighbourInDirection, NOTE_H, NOTE_W } from '../../core/canvasScene';
import { CARD_H as BOARD_CARD_H, CARD_W as BOARD_CARD_W } from '../../core/canvasModel';
import { bringTo, lineAndRest, movedTo, notesToBring, standing, takenOff } from '../../core/boardPlaces';
import { TruthList } from '../shared/TruthList';
import type { CanvasLayout, Scene, SceneItem } from '../../core/canvasScene';
import { canRedo, canUndo, createHistory, record, redo, undo } from '../../core/canvasHistory';
import type { CanvasAction, HistoryEntry } from '../../core/canvasHistory';
import { clusterItems, edgeBudget, firstX, isOnStage, lodOf, MID_MARKS_FROM, MIN_SCREEN_TEXT, nearestCard, OVERVIEW_FLOOR, readablePx } from '../../core/canvasLod';
import { fromJsonCanvas, toJsonCanvas } from '../../core/jsonCanvas';
import type { AnchorBox, MenuItem } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { pageHistory, Alert, Badge, Button, ContextMenu, Dialog, preventClickThrough, EmptyState, IconButton, Menu, Popover, RadioGroup, SegmentedControl, Select, Switch, TextField, Textarea, formatNumber, useToast, useMedia } from '../../ui';
import { requestAdd } from '../../core/addRequest';
import { CanvasEdges, chipSize, sceneRouter } from './CanvasEdges';
import type { RoutedEdge } from './CanvasEdges';
import { placeLabel, rectsMeet, routeBounds } from '../../core/edgeRouting';
import type { Rect } from '../../core/edgeRouting';
import { CanvasInspector } from './CanvasInspector';
import { CanvasItemCard, CanvasNoteCard, FACET_TINT } from './CanvasItemCard';
import { CanvasMinimap } from './CanvasMinimap';
import { OverviewFarList, RowRail, railInset } from './CanvasOverviewLayer';
import type { ZoomSteps } from './usePanZoom';
import { ConnectDialog } from './ConnectDialog';
import { connectOptions, connectionUndo } from '../../core/connectRules';
import type { ConnectOption } from '../../core/connectRules';
import { lineageText } from '../../core/lineage';
import { beside, clearOf, frameAt, freeFrames, outlineOf, partsOf, shiftFrame, tidyFree } from '../../core/canvasFrames';
import { usePanZoom } from './usePanZoom';
import { asksFirst } from '../../core/noteDraft';
import { promotionTypesForThought, sectionNameFromThought } from '../../core/thoughts';
import { needsAnswer } from '../../core/answering';
import { GUTTER, PAD } from '../../core/swimlane';
import { WaitingAside } from '../knowledge/WaitingAside';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { clearOnceSaved } from '../../core/saveFlow';

export interface MovePayload { objectId: string; lane: Lane; nodeId?: string; beforeId?: string; afterId?: string; reason?: string; confirmBackward?: boolean }
export interface CanvasProps {
  nodes: TreeNode[];
  objects: ContextObject[];
  /** the page's «فیلترها» on the truth map (decisions §۱۱۳): what it leaves, in words, and the way out */
  filter?: { keep: ReadonlySet<string>; words: string[]; pending: boolean; onClear: () => void };
  relationships: ContextRelationship[];
  deliverables: GeneratedDeliverable[];
  notes: Note[];
  /** the stored Thoughts (what the thinking space lists): the «تازه‌ها» tray and the overview counters read them */
  thoughts: NoteThinkingItem[];
  canvas: { decisions: CanvasItem[]; free: CanvasItem[] };
  reviewIds: Set<string>;
  /** why each «قدیمی» card is one, and the change log: the inspector shows the evidence beside «هنوز درست است» */
  reviewNeeds?: Map<string, import('../../core/decisionGraph').ReviewNeed>;
  changes?: import('../../types').ContextChange[];
  staleAssetIds: Set<string>;
  // each says whether it was stored: a message of success, a step for «واگرد» or a closing box comes only after `true` (§۱۳۵)
  onMove: (m: MovePayload) => Promise<boolean>;
  onConnect: (c: { fromId: string; toId: string; type: 'depends_on' | 'supersedes'; reason?: string; confirmed?: boolean }) => Promise<boolean>;
  /** «استثنای آن است»: the first card sets the second aside in its own section (and below) */
  onOverride?: (byId: string, targetId: string, reason?: string) => Promise<boolean>;
  /** a provenance link to a thought: go to it */
  onOpenNote?: (noteId: string, nodeId: string) => void;
  /** false: not stored; her text stays in the box */
  onCreateNote: (n: { content: string; x: number; y: number; nodeId?: string }) => Promise<boolean>;
  /** the cards of a canvas file: all of them or none */
  onCreateNotes: (list: Array<{ content: string; x: number; y: number }>) => Promise<boolean>;
  /** what a gesture does, and its «واگرد»: all of it or none (§۱۵۴) */
  onActions: (actions: CanvasAction[]) => Promise<boolean>;
  onUpdateNote: (id: string, content: string, base?: string) => Promise<boolean>;
  onDeleteNote: (id: string) => Promise<void>;
  onNoteToKnowledge: (id: string, type: ContextType) => Promise<void>;
  /** a card that is a thought goes by the thought's own way, the same as in «فکر»: then it closes there too (§۹۳) */
  onThoughtToKnowledge: (item: NoteThinkingItem, type: ContextType) => Promise<void>;
  onAutoLayout: () => Promise<void>;
  onAcceptReview: (id: string) => Promise<void>;
  onOpenObject: (o: ContextObject) => void;
  onOpenAssets: () => void;
  /** «مبنا» with no item in it (the truth map draws items, so with none there is no map) */
  empty?: React.ReactNode;
  onAddKnowledge: () => void;
  /** «نمای کلی حقیقت» shows approved relations; the thinking space uses its free canvas for open Thoughts and suggestions. */
  mode?: 'truth' | 'thinking';
  /** a new value turns «نشان بده چه در راه است» on (the thinking space asks «اگر همه را تأیید کنم؟») */
  previewNonce?: number;
  /** thinking canvas: go to the truth map with the suggestions shown */
  onPreviewTruth?: () => void;
  /** the suggestions are drawn or not (its own switch): the page's filter offers only what the map can show (§۱۲۵) */
  onPendingShown?: (on: boolean) => void;
  /** Ctrl/⌘K picked an item while the truth canvas is open: show it here (a new `n` = a new request) */
  revealObject?: { id: string; n: number };
  /** «دور یک مورد» looks beyond the section we are inside: everything in the workspace */
  lineageObjects?: ContextObject[];
  /** what the «⋯» of a thought, a note and an item of «مبنا» does: the same as in their own places (core/itemActions.ts, §۱۲۶) */
  thoughtActs: ThoughtActs;
  onThoughtOptions: (item: NoteThinkingItem) => void;
  noteActs: { onToThought: (noteId: string) => Promise<void>; onVersions: (noteId: string) => void };
  onArchiveObject: (id: string) => void;
  onThinkAbout: (o: ContextObject) => void;
  /** thinking canvas: «ساخت بخش از این موارد» — a new section, and the picked cards go into it (UX-STR-01); true when it was made */
  onSectionFromItems?: (input: { label: string; parentId?: string; notes: string[]; thoughts: string[]; objects: string[] }) => Promise<boolean>;
}

type Pending = { kind: 'accept'; payload: MovePayload; title: string } | { kind: 'backward'; payload: MovePayload; title: string } | null;
const PREF_KEY = 'mabda.canvas.prefs';
const TIPS_KEY = 'mabda.canvas.tips';
const TIPS = [
  'روی کارت بزن تا پیوندهایش روشن شوند. بقیه زیر «⋯».',
];
const TIPS_THINKING = [
  'فکرهای تازه در «هنوز روی بوم نیامده»‌اند؛ بکش و بگذار. دوبار کلیک: یادداشت.',
];
// the same tip for a finger: no double-click (a double tap zooms the page), the note comes from «⋯» like every other add on touch
const TIPS_THINKING_TOUCH = [
  'نگه دار و بکش تا جابه‌جا شود؛ نگه داشتن تنها، منو را باز می‌کند.',
];
const SHORTCUTS: Array<[string, string]> = [['F', 'تمام‌صفحه (ESC خروج)'], ['C', 'وصل کردن (مبدأ، بعد مقصد)'], ['L', 'دور کارت انتخاب‌شده (نمای کلی مبنا)'], ['I', 'باز و بسته کردن بازرس'], ['؟', 'این راهنما'], ['/  یا  Ctrl+K', 'جستجوی کارت'], ['Ctrl+Z / Ctrl+Shift+Z', 'واگرد / از نو'], ['پیکان‌ها', 'رفتن به کارت کناری (روی یک کارت) یا جابه‌جایی بوم'], ['Enter', 'انتخاب کارت'], ['+  /  −  /  0', 'بزرگ‌نمایی / کوچک‌نمایی / متناسب‌سازی'], ['Shift + کلیک', 'انتخاب چندتایی (در بوم فکر: «ساخت بخش از این موارد»)'], ['دابل‌کلیک روی فضای خالی', 'یادداشت آزاد تازه'], ['کلیک راست یا نگه‌داشتن (لمس: نگه دار و بکش = جابه‌جا)', 'منوی کارت']];

// three looks, one engine: the overview and «دور یک مورد» (the truth canvas), the free canvas (thinking). «تابلو» is gone: see docs/current/design/canvas-design.md
const MODE_LAYOUTS: Record<'truth' | 'thinking', CanvasLayout[]> = { truth: ['overview'], thinking: ['free'] };
const readPrefs = (): Partial<{ layouts: Partial<Record<'truth' | 'thinking', CanvasLayout>>; rowOrder: string[] }> => { try { return JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}'); } catch { return {}; } };
const readTips = (): number[] => { try { return JSON.parse(localStorage.getItem(TIPS_KEY) ?? '[]'); } catch { return []; } };

/** One scene engine serves the truth overview and the free thinking canvas. See docs/current/design/canvas-design.md for their distinct jobs. */
/** the last «اگر همه را تأیید کنم» request the map has honoured (it outlives a remount of the map) */
let previewUsed = 0;

export const ContextCanvas: React.FC<CanvasProps> = (p) => {
  const toast = useToast();
  const prefs = useMemo(readPrefs, []);
  const isMobile = useMedia('(max-width: 767px)');
  const isTouch = useMedia('(pointer: coarse)');
  const isDesktop = useMedia('(min-width: 1024px)');
  // a phone on its side is wide but short: its full screen needs the same one-row bar as an upright phone (§۵۳ ۸)
  const isShort = useMedia('(max-height: 500px)');
  const isPortrait = useMedia('(orientation: portrait)');
  const mode = p.mode ?? 'truth';
  const layouts = MODE_LAYOUTS[mode];
  const [layout, setLayoutRaw] = useState<CanvasLayout>(() => { const l = prefs.layouts?.[mode]; return l && layouts.includes(l) ? l : layouts[0]; });
  const setLayout = (l: CanvasLayout) => setLayoutRaw(layouts.includes(l) ? l : layouts[0]);
  const [onlyReview, setOnlyReview] = useState(false);
  const [showPending, setShowPending] = useState(false);
  const [showAllEdges, setShowAllEdges] = useState(false);
  const [colorFacet, setColorFacet] = useState(false);
  // the overview: deeper sections opened into their own rows, one kind only, the user's row order (display only, remembered on this device)
  const [openedRows, setOpenedRows] = useState<Set<string>>(new Set());
  const openedRowsRef = useRef(openedRows); openedRowsRef.current = openedRows;
  const [rowsBy, setRowsBy] = useState<'domain' | 'facet'>('domain');
  const [rowOrder, setRowOrder] = useState<string[]>(() => prefs.rowOrder ?? []);
  // «دور یک مورد»: the card in the middle and how many steps
  const [lineage, setLineage] = useState<{ id: string; depth: number } | null>(null);
  // «وصل کردن»: tap a card, tap another (no dragging needed; works with a keyboard)
  const [connectMode, setConnectMode] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  // the free canvas: a section's frame moves all its cards together (live offset while dragging)
  const [groupDrag, setGroupDrag] = useState<{ key: string; dx: number; dy: number } | null>(null);
  const [frameDlg, setFrameDlg] = useState<string | null>(null);
  const [frameMenuAt, setFrameMenuAt] = useState<{ key: string; anchor: HTMLElement; at: AnchorBox } | null>(null);
  const lastFrameMenu = useRef(frameMenuAt);
  if (frameMenuAt) lastFrameMenu.current = frameMenuAt;
  const [moveTo, setMoveTo] = useState<SceneItem | null>(null);
  /** «ساخت بخش از این موارد»: the name and where it hangs; the cards are the current selection */
  const [fromItems, setFromItems] = useState<{ label: string; parentId: string } | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [hoverEdge, setHoverEdge] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // «docked» takes its own column; «floating» hovers over the canvas so the canvas does not resize; «closed» hides it
  // below 1280 a docked column leaves the stage ~1.5 columns wide (docs/decisions §۴۵د): start closed there; selecting still
  // lights up what is connected, and «جزئیات» (or I) docks the column. A floating panel was tried: it covered the selected card
  const [inspectorMode, setInspectorMode] = useState<'docked' | 'floating' | 'closed'>(() => (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 1279px)').matches ? 'closed' : 'docked'));
  const inspectorOpen = inspectorMode !== 'closed';
  const setInspectorOpen = (v: boolean | ((cur: boolean) => boolean)) => setInspectorMode((cur) => {
    const open = typeof v === 'function' ? v(cur !== 'closed') : v;
    return open ? (cur === 'closed' ? 'docked' : cur) : 'closed';
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [ctx, setCtxState] = useState<{ item: SceneItem; anchor: HTMLElement | null; at: AnchorBox } | null>(null);
  const [tipsDone, setTipsDone] = useState<number[]>(readTips);
  const [hist, setHist] = useState(() => createHistory());
  useEffect(() => { try { const old = readPrefs(); localStorage.setItem(PREF_KEY, JSON.stringify({ layouts: { ...old.layouts, [mode]: layout }, rowOrder })); } catch { /* a per-viewer convenience only */ } }, [layout, mode, rowOrder]);
  // the filter comes on with the arrival from «فکر › اگر همه را تأیید کنم» only: each request is used once, so opening «مبنا»
  // directly later shows the truth as it is (round 4, the user)
  useEffect(() => { if (p.previewNonce && p.previewNonce > previewUsed) { previewUsed = p.previewNonce; setShowPending(true); } }, [p.previewNonce]);

  const root = useRef<HTMLDivElement>(null);
  const stageRow = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const now = useMemo(() => nowDate(), []);

  // asked for the suggestions by the page's filter: they are drawn, without a second switch to find
  const pendingShown = showPending || !!p.filter?.pending;
  const { onPendingShown } = p;
  useEffect(() => { onPendingShown?.(showPending); }, [showPending, onPendingShown]);
  const layoutEff: CanvasLayout = lineage ? 'lineage' : layout;
  const scene: Scene = useMemo(
    () => buildScene(layoutEff, { nodes: p.nodes, objects: lineage ? p.lineageObjects ?? p.objects : p.objects, relationships: p.relationships, deliverables: p.deliverables, notes: p.notes, thoughts: p.thoughts, canvas: p.canvas, reviewIds: p.reviewIds, staleAssetIds: p.staleAssetIds, now }, { onlyReview, showPending: pendingShown, tray: mode === 'thinking', keep: p.filter?.keep, rowsBy, opened: openedRows, rowOrder, centerId: lineage?.id, depth: lineage?.depth }),
    [layoutEff, lineage, p.lineageObjects, p.filter?.keep, rowsBy, openedRows, rowOrder, p.nodes, p.objects, p.relationships, p.deliverables, p.notes, p.thoughts, p.canvas, p.reviewIds, p.staleAssetIds, now, onlyReview, pendingShown, mode],
  );
  const byId = useMemo(() => new Map(scene.items.map((i) => [i.id, i])), [scene]);
  const frames = useMemo(() => (layoutEff === 'free' ? freeFrames(scene.items, p.nodes) : []), [layoutEff, scene.items, p.nodes]);
  const objectById = useMemo(() => new Map((p.lineageObjects ?? p.objects).map((o) => [o.id, o])), [p.lineageObjects, p.objects]);
  const facetNames = useMemo(() => [...new Set(p.objects.flatMap((o) => o.facets ?? []))].sort((a, b) => a.localeCompare(b)), [p.objects]);
  // the board's rows of thoughts, closed ones too: what one became holds its place (core/boardPlaces.ts)
  const kept = useMemo(() => p.thoughts.map((t) => ({ sourceNoteId: t.noteId, sourceLineKey: t.sourceLineKey, sourceState: t.sourceState, kind: t.kind, status: t.status, resolvedObjectId: t.resolvedObjectId })), [p.thoughts]);
  const stands = useMemo(() => standing(p.notes, kept, p.objects, p.canvas.free), [p.notes, kept, p.objects, p.canvas.free]);
  const placedIds = useMemo(() => new Set([...p.canvas.free.filter((i) => i.itemRef.startsWith('obj:')).map((i) => i.itemRef.slice(4)), ...stands.keys()]), [p.canvas.free, stands]);
  const toBring = useMemo(() => (mode === 'thinking' ? notesToBring(p.notes, kept, p.canvas.free) : []), [mode, p.notes, kept, p.canvas.free]);

  // the row labels pinned at the stage's end edge: the board's own end margin (the gutter beyond the base column) covers part of
  // their room, or more than it (then this is negative and the margin runs off the stage, so the base column always starts beside the label)
  const overviewInset = useCallback((w: number, k: number) => (layoutEff === 'overview' ? railInset(w) - (GUTTER + PAD) * k : null), [layoutEff]);
  const shapeKey = `${layoutEff}|${lineage?.id ?? ''}|${lineage?.depth ?? 0}|${p.filter?.words.join() ?? ''}|${rowsBy}|${rowOrder.join(',')}|${onlyReview}|${pendingShown}|${scene.items.length}`;
  // the overview's far level is its own representation, a list of rows (§۵۰): the board zooms continuously down to where the far level
  // begins, and one more step out (or «متناسب‌سازی» when the whole does not fit there) shows the list; a step in on a row opens it
  const [farList, setFarList] = useState(false);
  const stepIntent = useRef<ZoomSteps['intent']>(() => false);
  const steps = useMemo<ZoomSteps | undefined>(() => (layoutEff === 'overview' ? { floor: OVERVIEW_FLOOR, intent: (f, x, y, atFloor) => stepIntent.current(f, x, y, atFloor) } : undefined), [layoutEff]);
  // the board reaches to the bottom of the window (see the layout effect below); then nothing around it scrolls and a wheel pans it
  const [fitH, setFitH] = useState<number | null>(null);
  const wheelPans = fullscreen || fitH !== null;
  const zoomCards = (w: number) => ({ all: scene.items, selected: scene.items.filter((i) => selection.includes(i.id)), covered: layoutEff === 'overview' ? railInset(w) : 0 });
  const { box, view, moving, setView, size, range, fit, zoomAt, reveal, toStage, panned, holdPointer, bottomRoom, handlers } = usePanZoom({ width: scene.width, height: scene.height, arranged: scene.arrangedHeight }, shapeKey, zoomCards, fullscreen, overviewInset, layoutEff === 'free', steps, wheelPans);
  /** the free canvas has room around its cards, so a drag or a pinch can end on bare board: then the way back is offered there */
  const lost = layoutEff === 'free' && !moving && scene.items.length > 0 && !scene.items.some((i) => isOnStage(i, view, size.w, size.h));
  const toNearest = () => setView((v) => {
    const c = nearestCard(scene.items, v, size.w / 2, size.h / 2);
    return c ? { ...v, x: size.w / 2 - (c.x + c.w / 2) * v.k, y: size.h / 2 - (c.y + c.h / 2) * v.k } : v;
  });
  /** a card's menu (overlays.md «منوی زمینه»): with a mouse it opens at the pointer; held by a finger or opened from the keyboard
   *  it stands against the card's visible part (below it, or above when there is no room), so the finger never covers it */
  // the last menu's rows stay while it fades out
  const lastCtx = useRef(ctx);
  if (ctx) lastCtx.current = ctx;
  const mctx = ctx ?? lastCtx.current;
  const setCtx = useCallback((next: { item: SceneItem; x: number; y: number; by?: 'pointer' | 'card' } | null) => {
    if (!next) { setCtxState(null); return; }
    const { item, x, y, by = 'card' } = next;
    const anchor = box.current?.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(item.id)}"]`) ?? null;
    const point: AnchorBox = { top: y, bottom: y, left: x, right: x }; // check:design-ignore: viewport geometry is physical
    let at = point;
    if (by === 'card' && anchor && box.current) {
      const c = anchor.getBoundingClientRect(), s = box.current.getBoundingClientRect();
      const seen = { top: Math.max(c.top, s.top), bottom: Math.min(c.bottom, s.bottom), left: Math.max(c.left, s.left), right: Math.min(c.right, s.right) }; // check:design-ignore: viewport geometry is physical
      // a card zoomed taller than a third of the window would push the menu to the screen's edge: a band around the finger instead
      if (seen.bottom > seen.top && seen.right > seen.left) at = seen.bottom - seen.top > window.innerHeight / 3 ? { ...point, top: y - 28, bottom: y + 28 } : seen;
    }
    setCtxState({ item, anchor, at });
  }, [box]);
  useEffect(() => { setFarList(false); }, [shapeKey]);
  const sceneRef = useRef(scene); sceneRef.current = scene;
  const sizeNow = useRef(size); sizeNow.current = size;
  const viewRef = useRef(view); viewRef.current = view;
  useLayoutEffect(() => {
    const a = rowAnchor.current;
    if (!a) return;
    rowAnchor.current = null;
    const rows = scene.overview?.rows ?? [];
    const at = rows.findIndex((r) => r.nodeId === a.id);
    if (at < 0) return;
    const row = rows[at];
    // opening: what just appeared is brought on screen as far as it fits, the row it came from staying visible
    let end = at; while (a.opening && end + 1 < rows.length && rows[end + 1].depth > row.depth) end++;
    setView((v) => {
      const below = (rows[end].y + rows[end].h - row.y) * v.k;
      const screenY = a.opening ? Math.max(Math.min(a.screenY, 16), Math.min(a.screenY, size.h - 16 - below)) : a.screenY;
      return { ...v, y: screenY - row.y * v.k };
    });
  }, [scene, setView, size.h]);
  const lod = farList && layoutEff === 'overview' ? 'far' : lodOf(view.k);
  /** names drawn inside the stage (frame and group heads, line chips) keep a readable size on screen at every zoom (§۵۰) */
  const headPx = readablePx(view.k);
  const headScale = headPx / 14;
  const overviewFar = layoutEff === 'overview' && farList;
  const farListEl = useRef<HTMLDivElement>(null);
  const farAnchor = useRef<string | null>(null);

  // ── what is drawn: the viewport (snapped, so panning does not re-render the cards) ──
  const SNAP = 160;
  const gx = Math.floor(-view.x / view.k / SNAP), gy = Math.floor(-view.y / view.k / SNAP);
  const gw = Math.ceil(size.w / view.k / SNAP) + 1, gh = Math.ceil(size.h / view.k / SNAP) + 1;
  const shown = useMemo(() => {
    const x0 = gx * SNAP - SNAP, y0 = gy * SNAP - SNAP, x1 = (gx + gw) * SNAP + SNAP, y1 = (gy + gh) * SNAP + SNAP;
    return scene.items.filter((v) => (v.x + v.w >= x0 && v.x <= x1 && v.y + v.h >= y0 && v.y <= y1) || selection.includes(v.id));
  }, [scene.items, gx, gy, gw, gh, selection]);
  const shownBoxes = useMemo(() => scene.boxes.filter((b) => b.x + b.w >= gx * SNAP - SNAP && b.x <= (gx + gw) * SNAP + SNAP && b.y + b.h >= gy * SNAP - SNAP && b.y <= (gy + gh) * SNAP + SNAP), [scene.boxes, gx, gy, gw, gh]);
  const clusters = useMemo(() => (lod === 'far' && layoutEff !== 'overview' && shown.length > 900 ? clusterItems(shown, view.k) : null), [lod, layoutEff, shown, view.k]);

  // ── lines: focus mode — the selection's lines are strong, the rest dim (never hidden) ──
  const selSet = useMemo(() => new Set(selection), [selection]);
  // a mouse resting on a card previews the same focus a click pins (owner, 2026-11-19; §۴۸). Only while nothing is selected, after a
  // short rest so sweeping across the board does not flicker, and never for touch (a tap selects). A selection always wins
  const [peek, setPeek] = useState<string | null>(null);
  const peekTimer = useRef<number | undefined>(undefined);
  const onPeek = useCallback((id: string | null) => {
    window.clearTimeout(peekTimer.current);
    if (id === null) { setPeek(null); return; }
    peekTimer.current = window.setTimeout(() => setPeek(id), 160);
  }, []);
  useEffect(() => () => window.clearTimeout(peekTimer.current), []);
  const focusSet = useMemo(() => (selection.length ? selSet : peek ? new Set([peek]) : selSet), [selection.length, selSet, peek]);
  // what the focused card shakes: everything DOWNSTREAM of it, however far (a change of X reaches the decisions on decisions on X),
  // and what it rests on, one step up. The inspector says it in words (influenceSummary); here the whole chain stays lit
  const downstream = useMemo(() => {
    const out = new Set<string>();
    const next = new Map<string, string[]>();
    for (const e of scene.edges) next.set(e.influencer, [...(next.get(e.influencer) ?? []), e.influenced]);
    const walk = [...focusSet];
    while (walk.length) for (const t of next.get(walk.pop()!) ?? []) if (!out.has(t) && !focusSet.has(t)) { out.add(t); walk.push(t); }
    return out;
  }, [scene.edges, focusSet]);
  const emphasized = useMemo(() => new Set(scene.edges.filter((e) => focusSet.has(e.influencer) || focusSet.has(e.influenced) || downstream.has(e.influencer)).map((e) => e.id)), [scene.edges, focusSet, downstream]);
  const neighbours = useMemo(() => { const n = new Set<string>(downstream); for (const e of scene.edges) { if (focusSet.has(e.influenced)) n.add(e.influencer); } return n; }, [scene.edges, focusSet, downstream]);
  // what a line goes around: every card, and on the free board every section frame's name (a line used to run straight across «اشتراک (۱)»)
  const obstacles = useMemo(() => [...scene.items.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h })), ...frames.map((f) => ({ x: f.head.x, y: f.head.y, w: f.head.w, h: f.head.h }))], [scene.items, frames]);
  // every line is routed against the whole board, once per board (not per pan step): a line is drawn wherever ANY part of it crosses the
  // window — not only when one of its cards is on screen — and it keeps the same path while the board is panned (slots counted from
  // every line). Far, only the lines of what is in focus (edgeBudget 0, §۵۰)
  const router = useMemo(() => sceneRouter(scene.edges, scene.items, obstacles), [scene.edges, scene.items, obstacles]);
  const routed = useMemo(() => {
    const budget = edgeBudget(lod);
    const win: Rect = { x: gx * SNAP - SNAP, y: gy * SNAP - SNAP, w: (gw + 2) * SNAP, h: (gh + 2) * SNAP };
    const out: RoutedEdge[] = [];
    const strong = scene.edges.filter((e) => emphasized.has(e.id));
    for (const edge of strong) { const route = router.route(edge.id); if (route) out.push({ edge, route }); }
    if (budget > 0) {
      for (const edge of scene.edges) {
        if (out.length >= Math.max(budget, strong.length)) break;
        if (emphasized.has(edge.id)) continue;
        const reach = router.reachOf(edge.id);
        if (!reach || !rectsMeet(reach, win)) continue;
        const route = router.route(edge.id);
        if (!route) continue;
        const b = routeBounds(route);
        if (rectsMeet({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 }, win)) out.push({ edge, route });
      }
    }
    return out;
  }, [router, scene.edges, emphasized, lod, gx, gy, gw, gh]);
  const edge = (id: string | null) => (id ? scene.edges.find((e) => e.id === id) ?? null : null);
  // a line's name sits ON the line where it covers no card and no other name (it slides along the line from the middle); where the
  // line has no such stretch the name is left out, never drawn over or under a card (the line's own pattern still says what it is)
  const Q = 24;
  // the window, in screen px from the stage origin, snapped inward to Q (the phone's details sheet covers the lower part)
  const winQx = Math.ceil(-view.x / Q) * Q, winQy = Math.ceil(-view.y / Q) * Q;
  const winQw = Math.floor((-view.x + size.w) / Q) * Q - winQx;
  const winQh = Math.floor((-view.y + size.h - (isMobile && inspectorOpen ? bottomRoom.current : 0)) / Q) * Q - winQy;
  const winQ = useMemo(() => ({ x: winQx, y: winQy, w: winQw, h: winQh }), [winQx, winQy, winQw, winQh]);
  const chips = useMemo(() => {
    const font = typeof document === 'undefined' ? 'sans-serif' : getComputedStyle(box.current ?? document.body).fontFamily;
    // … and it is placed where it is SEEN: on the part of the line inside the window (in steps of 24 screen px, so panning re-places it seldom)
    const win: Rect = { x: winQ.x / view.k, y: winQ.y / view.k, w: winQ.w / view.k, h: winQ.h / view.k };
    // a name never covers a card, a section frame's name, or another line's name
    const placed: Rect[] = frames.map((f) => ({ x: f.head.x, y: f.head.y, w: f.head.w, h: Math.max(f.head.h, 32 * headScale) }));
    const out: Array<{ id: string; text: string; x: number; y: number }> = [];
    for (const r of routed.filter((x) => emphasized.has(x.edge.id) || x.edge.id === hoverEdge || x.edge.id === selectedEdge).slice(0, 24)) {
      const text = `${r.edge.label}${r.edge.count > 1 ? ` (${formatNumber(r.edge.count)})` : ''}`;
      const size = chipSize(text, headPx, font);
      const at = placeLabel(r.route, size, placed.length ? [...obstacles, ...placed] : obstacles, { within: win });
      if (!at) continue;
      placed.push({ x: at.x - size.w / 2, y: at.y - size.h / 2, w: size.w, h: size.h });
      out.push({ id: r.edge.id, text, x: at.x, y: at.y });
    }
    return out;
  }, [routed, emphasized, hoverEdge, selectedEdge, headPx, headScale, obstacles, frames, winQ, view.k, box]);

  // ── selection, search, reveal ──
  const select = useCallback((id: string, additive = false) => {
    if (connectMode) { pickForConnect(id); return; }
    setSelectedEdge(null);
    setSelection((cur) => (additive ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id]));
    if (isMobile) {
      setInspectorOpen(true);
      bottomRoom.current = Math.round(sizeNow.current.h * 0.55);
      // the details sheet takes up to the lower 55% of the board: a chosen card that would sit under it moves into the free top part
      const it = sceneRef.current.items.find((x) => x.id === id); const h = sizeNow.current.h, w = sizeNow.current.w;
      if (it) setView((v) => {
        const top = it.y * v.k + v.y, bottom = top + it.h * v.k, room = h * 0.42;
        const left = it.x * v.k + v.x, right = left + it.w * v.k;
        const y = bottom > room || top < 0 ? v.y + (Math.max(8, (room - it.h * v.k) / 2) - top) : v.y;
        const x = left < 0 || right > w ? v.x + ((w - it.w * v.k) / 2 - left) : v.x;
        return { ...v, x, y };
      });
    }
  }, [isMobile, connectMode, connectFrom, byId]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearSelection = useCallback(() => { setSelection([]); setSelectedEdge(null); }, []);
  const goTo = useCallback((id: string) => {
    const it = byId.get(id);
    if (!it) return;
    setSelection([id]); setSelectedEdge(null);
    if (isMobile) setInspectorOpen(true); // like a tap: the sentence about the card shows
    setView((cur) => { const k = Math.max(cur.k, 0.9); return { k, x: size.w / 2 - (it.x + it.w / 2) * k, y: size.h / 2 - (it.y + it.h / 2) * k }; });
    setTimeout(() => (box.current?.querySelector(`[data-item-id="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus({ preventScroll: true }), 80);
  }, [byId, setView, size.w, size.h, box, isMobile]);

  // ── the overview: open / close deeper rows, move a row (display only), zoom to rows ──
  // opening or closing a row's sub-sections keeps that row where it is on screen (§۴۸): refitting would throw the person back to
  // the top, away from the rows they just opened
  const rowAnchor = useRef<{ id: string; screenY: number; opening: boolean } | null>(null);
  const toggleRow = useCallback((nodeId: string) => {
    const row = sceneRef.current.overview?.rows.find((r) => r.nodeId === nodeId);
    const v = viewRef.current;
    rowAnchor.current = row ? { id: nodeId, screenY: v.y + row.y * v.k, opening: !openedRowsRef.current.has(nodeId) } : null;
    setOpenedRows((cur) => { const n = new Set(cur); if (n.has(nodeId)) n.delete(nodeId); else n.add(nodeId); return n; });
  }, []);
  const moveRow = useCallback((nodeId: string, dir: -1 | 1) => {
    const ids = (scene.overview?.rows ?? []).map((r) => r.nodeId);
    const i = ids.indexOf(nodeId), j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setRowOrder(ids);
  }, [scene.overview]);
  const zoomToRect = useCallback((x: number, y: number, w: number, h: number) => setView(() => { const k = Math.min(1, Math.max(0.5, Math.min(size.w / (w + 80), size.h / (h + 80)))); return { k, x: size.w / 2 - (x + w / 2) * k, y: size.h / 2 - (y + h / 2) * k }; }), [setView, size.w, size.h]);
  const zoomRow = useCallback((nodeId: string) => { const r = scene.overview?.rows.find((x) => x.nodeId === nodeId); if (r) zoomToRect(0, r.y, scene.width, r.h); }, [scene.overview, scene.width, zoomToRect]);
  /** one step IN from the list (button, ctrl+wheel, pinch): the board at its far floor, the row that was under the pointer (or the first
   *  row the list shows) at the same height on the stage — the inverse of the step out. A tap on a row opens that row instead */
  const leaveFar = useCallback((nodeId?: string, atY?: number) => {
    setFarList(false);
    const rows = scene.overview?.rows ?? [];
    let id = nodeId;
    const list = farListEl.current;
    if (!id) {
      const top = list?.scrollTop ?? 0;
      id = [...(list?.querySelectorAll<HTMLElement>('[data-row]') ?? [])].find((li) => li.offsetTop + li.offsetHeight > top)?.dataset.row ?? rows[0]?.nodeId;
    }
    const row = rows.find((r) => r.nodeId === id);
    const k = range.min;
    const y = row ? (atY ?? 16) - row.y * k : 16;
    setView({ k, x: firstX(size.w, scene.width * k, overviewInset(size.w, k)), y });
  }, [scene.overview, scene.width, range.min, size.w, overviewInset, setView]);
  stepIntent.current = (f, x, y, atFloor) => {
    if (farList) {
      if (f <= 1) return true; // the far list is the last step out
      const r = box.current?.getBoundingClientRect();
      const li = r ? (document.elementFromPoint(r.left + x, r.top + y) as HTMLElement | null)?.closest<HTMLElement>('[data-row]') : null;
      leaveFar(li?.dataset.row, li ? y : undefined);
      return true;
    }
    if (f < 1 && atFloor) {
      // the row at the middle of the stage stays in sight in the list
      const rows = scene.overview?.rows ?? [];
      const cy = (size.h / 2 - view.y) / view.k;
      farAnchor.current = rows.find((row) => cy >= row.y && cy < row.y + row.h)?.nodeId ?? null;
      setFarList(true);
      return true;
    }
    return false;
  };
  useLayoutEffect(() => {
    if (!farList || !farAnchor.current) return;
    const li = farListEl.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(farAnchor.current)}"]`);
    farAnchor.current = null;
    if (li && farListEl.current) farListEl.current.scrollTop = Math.max(0, li.offsetTop - (farListEl.current.clientHeight - li.offsetHeight) / 2);
  }, [farList]);
  /** «متناسب‌سازی» = the whole: on the overview, when the whole does not fit at the far floor, the whole is the list of rows */
  const fitAll = useCallback(() => { if (layoutEff === 'overview' && range.fit < range.min - 0.005) setFarList(true); else { setFarList(false); fit(); } }, [layoutEff, range.fit, range.min, fit]);
  const zoomRows = useCallback((a: string, b: string) => {
    const rs = (scene.overview?.rows ?? []).filter((x) => x.nodeId === a || x.nodeId === b);
    if (!rs.length) return;
    const top = Math.min(...rs.map((r) => r.y)), bottom = Math.max(...rs.map((r) => r.y + r.h));
    zoomToRect(0, top, scene.width, bottom - top);
  }, [scene.overview, scene.width, zoomToRect]);

  // Ctrl/⌘K → «show it here»: leave «دور یک مورد», clear filters that would hide it, then go to the card
  const revealSeen = useRef(0);
  useEffect(() => {
    const r = p.revealObject;
    if (!r || r.n === revealSeen.current) return;
    revealSeen.current = r.n;
    setLineage(null); setOnlyReview(false); p.filter?.onClear();
    setTimeout(() => goTo(`o:${r.id}`), 150);
  }, [p.revealObject]); // eslint-disable-line react-hooks/exhaustive-deps
  // ── «دور یک مورد»: in and out. Going back puts the card in the middle of the overview again, so she sees where it sits in the whole ──
  const enterLineage = useCallback((objectId: string) => { setConnectMode(false); setConnectFrom(null); setLineage({ id: objectId, depth: 2 }); setSelection([`o:${objectId}`]); setSelectedEdge(null); }, []);
  const exitLineage = useCallback(() => {
    const id = lineage?.id;
    setLineage(null);
    if (id) setTimeout(() => { setSelection([`o:${id}`]); goTo(`o:${id}`); }, 120);
  }, [lineage, goTo]);

  // ── «وصل کردن»: pick a source, then a target (a tap each); the dialog says what each sentence would do ──
  const toggleConnect = useCallback(() => { setConnectMode((v) => !v); setConnectFrom(null); }, []);
  // ── the free canvas: section frames ──
  const labelOfNode = (id: string) => labelOf(p.nodes, id, '');
  const toAction = (m: { id: string; x: number; y: number }): CanvasAction | undefined => { const it = byId.get(m.id); return it && movedTo(it, m); };
  /** a gesture is done and can be taken back, or it did not happen: there is no step for «واگرد» of what was not stored */
  const gesture = async (label: string, undoWith: CanvasAction[], redoWith: CanvasAction[]): Promise<boolean> => {
    if (!(await p.onActions(redoWith))) return false;
    push({ label, undo: undoWith, redo: redoWith });
    return true;
  };
  /** cards brought to the board stand where she is looking, none on another, and one «واگرد» takes them off again */
  const bring = async (of: { notes?: string[]; objects?: string[] }): Promise<void> => {
    const looking = layoutEff === 'free' && size.w > 0 && view.k > 0;
    const cards = [...(of.notes ?? []).map((id) => ({ id: `note:${id}`, noteId: id, nodeId: p.notes.find((n) => n.id === id)?.nodeId, x: 0, y: 0, w: NOTE_W, h: NOTE_H })), ...(of.objects ?? []).map((id) => ({ id: `o:${id}`, objectId: id, nodeId: objectById.get(id)?.nodeId, x: 0, y: 0, w: BOARD_CARD_W, h: BOARD_CARD_H }))];
    const spots = bringTo(cards, looking ? scene.items : [], p.nodes, looking ? { x: -view.x / view.k, y: -view.y / view.k, w: size.w / view.k } : { x: 0, y: 0, w: 1000 });
    const back: CanvasAction[] = cards.map((c) => ('noteId' in c ? { type: 'unplaceNote', noteId: c.noteId } : { type: 'unplaceObject', objectId: c.objectId }));
    if (await gesture('آوردن به بوم', back, cards.map((c) => movedTo(c, spots.find((m) => m.id === c.id)!)!))) { setBringing(null); setLayout('free'); const [a] = spots; setTimeout(() => reveal(a.x, a.y, NOTE_W, NOTE_H), 0); }
  };
  const offBoard = (it: Pick<SceneItem, 'noteId' | 'objectId'>) => { const a = takenOff(it, p.canvas.free, stands); return gesture('برداشتن از بوم', a.undo, a.redo); };
  const tidy = async () => {
    const next = tidyFree(scene.items, p.nodes);
    if (!next.length) { toast.show({ intent: 'info', message: 'بوم مرتب است.' }); return; }
    const was = next.map((m) => ({ id: m.id, x: byId.get(m.id)!.x, y: byId.get(m.id)!.y }));
    if (!(await gesture('مرتب کردن بوم', was.map(toAction).filter(Boolean) as CanvasAction[], next.map(toAction).filter(Boolean) as CanvasAction[]))) return;
    toast.show({ intent: 'success', message: 'مرتب شد: هر بخش در یک قاب.', action: { label: 'واگرد', onClick: () => void undoRef.current() } });
  };
  const moveFrame = (f: ReturnType<typeof freeFrames>[number], dx0: number, dy0: number) => {
    // it lands next to another section's frame, never across it (the smallest extra move; nothing else on the board moves)
    const fix = clearOf(f.parts.map((b) => ({ ...b, x: b.x + dx0, y: b.y + dy0 })), frames.filter((o) => o.nodeId !== f.nodeId).flatMap((o) => o.parts));
    const dx = dx0 + fix.dx, dy = dy0 + fix.dy;
    const next = shiftFrame(f, scene.items, dx, dy);
    const was = next.map((m) => ({ id: m.id, x: byId.get(m.id)!.x, y: byId.get(m.id)!.y }));
    if (next.every((m, i) => m.x === was[i].x && m.y === was[i].y)) return;
    void gesture(`جابه‌جایی بخش «${f.label}»`, was.map(toAction).filter(Boolean) as CanvasAction[], next.map(toAction).filter(Boolean) as CanvasAction[]);
  };
  const startFrameDrag = (e: React.PointerEvent, f: ReturnType<typeof freeFrames>[number]) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; // a finger or a mouse drags the header; the menu / dialog is the no-drag way
    e.stopPropagation();
    const origin = toStage(e.clientX, e.clientY);
    let moved = false;
    const move = (ev: PointerEvent) => { const s2 = toStage(ev.clientX, ev.clientY); if (!moved && Math.hypot(s2.x - origin.x, s2.y - origin.y) < 6) return; moved = true; setGroupDrag({ key: f.key, dx: s2.x - origin.x, dy: s2.y - origin.y }); };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setGroupDrag(null);
      if (!moved) return;
      const s2 = toStage(ev.clientX, ev.clientY);
      moveFrame(f, s2.x - origin.x, s2.y - origin.y);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const frameMenu = (f: ReturnType<typeof freeFrames>[number]) => [
    { label: 'بردن به راست', icon: 'ChevronRight' as const, onSelect: () => moveFrame(f, 160, 0) },
    { label: 'بردن به چپ', icon: 'ChevronLeft' as const, onSelect: () => moveFrame(f, -160, 0) },
    { label: 'بردن به بالا', icon: 'ChevronUp' as const, onSelect: () => moveFrame(f, 0, -120) },
    { label: 'بردن به پایین', icon: 'ChevronDown' as const, onSelect: () => moveFrame(f, 0, 120) },
    ...(frames.length > 1 ? [{ divider: true } as const, ...frames.filter((o) => o.nodeId !== f.nodeId).map((o) => ({ label: `گذاشتن کنار «${o.label}»`, icon: 'ChevronDown' as const, onSelect: () => { const d = beside(f, o); moveFrame(f, d.dx, d.dy); } }))] : []),
  ];
  /** a card or thought dropped into another section's frame (or moved by the menu) changes ITS section; clear message, Undo */
  const changeSection = async (item: SceneItem, nodeId: string, at?: { x: number; y: number }): Promise<boolean> => {
    const from = item.nodeId ?? '';
    if (!nodeId || nodeId === from) return false;
    setBusy(true);
    try {
      if (item.noteId) {
        const to = (node: string, xy?: { x: number; y: number }): CanvasAction[] => [{ type: 'moveNoteNode', noteId: item.noteId!, nodeId: node }, ...(xy ? [{ type: 'moveNote' as const, noteId: item.noteId!, x: xy.x, y: xy.y }] : [])];
        if (!(await gesture('بخشِ یادداشت', to(from, at && item), to(nodeId, at)))) return false;
        toast.show({ intent: 'success', message: `رفت به «${labelOfNode(nodeId)}». با «واگرد» برمی‌گردد.` });
      } else if (item.thought) {
        // a thought with no line of its own in a note: its section is changed on the thought itself, which says so and offers «واگرد»
        return await p.thoughtActs.onRevise(item.thought, item.thought.text, item.thought.kind, undefined, nodeId);
      } else if (item.objectId) {
        const o = objectById.get(item.objectId);
        if (!o) return false;
        // its place on the board and its section are one gesture, and «واگرد» takes both back
        const to = (node: string, xy?: { x: number; y: number }): CanvasAction[] => [{ type: 'move', objectId: o.id, lane: laneOf(o), nodeId: node }, ...(xy ? [movedTo(item, xy)!] : [])];
        if (!(await gesture(`بخشِ «${o.title}»`, to(o.nodeId, at && item), to(nodeId, at)))) return false;
        // a card dropped in another section is done at once («واگرد» takes it back), so what the place changed is said right after
        const lines = itemsMoveEffect([o], nodeId, p.objects, p.nodes, p.relationships, nowDate()).redLines;
        if (lines.length) toast.show({ intent: 'info', message: lines.map(saidText).join(' ') });
      }
      return true;
    } finally { setBusy(false); }
  };
  function pickForConnect(itemId: string) {
    const it = byId.get(itemId);
    if (!it?.objectId) return;
    if (!connectFrom) { setConnectFrom(it.objectId); setSelection([itemId]); return; }
    if (connectFrom === it.objectId) { setConnectFrom(null); setSelection([]); return; }
    setConnect({ fromId: connectFrom, toId: it.objectId });
  }
  const results = useMemo(() => {
    // folded like every other search (ي/ك, digits, half-space): «۲۰» finds «20»
    const q = persianFold(query.trim());
    if (!q) return [];
    // every match (it was the first eight); the list scrolls in its own box
    // by its labels too, as the search of the whole space does
    const labels = (i: SceneItem) => (i.objectId ? objectById.get(i.objectId)?.facets : i.thought?.facets) ?? [];
    return scene.items.filter((i) => [i.label, i.summary ?? '', ...labels(i)].some((t) => persianFold(t).includes(q)));
  }, [query, scene.items, objectById]);

  // ── history ──
  const [busy, setBusy] = useState(false);
  const push = useCallback((e: HistoryEntry) => setHist((h) => record(h, e)), []);
  const doUndo = useCallback(async () => { const r = undo(hist); if (!r.entry) return; setHist(r.history); setBusy(true); try { if (await p.onActions(r.entry.undo)) toast.show({ intent: 'success', message: `برگشت: ${r.entry.label}` }); else setHist(hist); } finally { setBusy(false); } }, [hist, p, toast]);
  // the toast's «واگرد» runs the undo of the moment it is pressed (the same as Ctrl+Z), not of the render that showed it
  const undoRef = useRef(doUndo);
  undoRef.current = doUndo;
  const doRedo = useCallback(async () => { const r = redo(hist); if (!r.entry) return; setHist(r.history); setBusy(true); try { if (!(await p.onActions(r.entry.redo))) setHist(hist); } finally { setBusy(false); } }, [hist, p]);

  const [linkDrag, setLinkDrag] = useState<{ fromId: string; x: number; y: number } | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState('');
  const [connect, setConnect] = useState<{ fromId: string; toId: string } | null>(null);
  /** the list open for bringing cards to the board, and what is ticked in it */
  const [bringing, setBringing] = useState<'notes' | 'basis' | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const openBring = (of: 'notes' | 'basis') => { setTicked([]); setBringing(of); };
  const [newNote, setNewNote] = useState<{ content: string; nodeId: string; x: number; y: number } | null>(null);
  const [toKnowledge, setToKnowledge] = useState<SceneItem | null>(null);
  /** a question goes by its answer: straight to the form, with no kind asked first (§۱۷۲) */
  const takeToBasis = (it?: SceneItem) => { if (it?.thought && needsAnswer(it.thought.kind)) void p.onThoughtToKnowledge(it.thought, promotionTypesForThought(it.thought.kind)[0]); else setToKnowledge(it ?? null); };
  const noteEdit = useNoteEdit(async (e) => (e.noteId ? p.onUpdateNote(e.noteId, e.text, e.base) : false)), editing = noteEdit.editing;
  const [noteDrag, setNoteDrag] = useState<{ id: string; x: number; y: number } | null>(null);

  // the thinking canvas opens ON the tray («تازه‌ها»): what has no place yet is what she came to deal with
  const trayShape = useRef('');
  useEffect(() => {
    if (mode !== 'thinking' || layout !== 'free') { trayShape.current = ''; return; }
    const first = scene.items.find((i) => i.unplaced);
    if (first && trayShape.current !== shapeKey && size.w > 0) { trayShape.current = shapeKey; setTimeout(() => reveal(first.x, first.y, first.w, first.h), 0); }
  }, [mode, layout, scene.items, size.w, reveal, shapeKey]);
  // «دور یک مورد» opens ON the item it is about: when the whole chain is wider than the stage (a phone), the first view anchors at
  // the start edge and would leave the centre card out of sight
  const lineageShape = useRef('');
  useEffect(() => {
    if (!lineage) { lineageShape.current = ''; return; }
    const c = scene.items.find((i) => i.objectId === lineage.id);
    if (c && lineageShape.current !== shapeKey && size.w > 0) { lineageShape.current = shapeKey; setTimeout(() => reveal(c.x, c.y, c.w, c.h), 0); }
  }, [lineage, scene.items, size.w, reveal, shapeKey]);
  const dragEnabled = layout === 'free';

  /** true: done, or asked in its own box */
  const request = async (payload: MovePayload): Promise<boolean> => {
    const o = objectById.get(payload.objectId);
    if (!o) return false;
    const eff = moveEffect(o, p.reviewIds, payload.lane, payload.nodeId ?? o.nodeId);
    if (eff.needsConfirm) { setReason(''); setPending({ kind: 'backward', payload, title: o.title }); return true; }
    if (eff.kind === 'accept') { setReason(''); setPending({ kind: 'accept', payload, title: o.title }); return true; }
    return run(payload);
  };
  const run = async (payload: MovePayload) => {
    setBusy(true);
    try { return await p.onMove(payload); } finally { setBusy(false); }
  };
  const confirmPending = async () => {
    if (!pending) return;
    await clearOnceSaved(() => run({ ...pending.payload, ...(reason.trim() ? { reason: reason.trim() } : {}), ...(pending.kind === 'backward' ? { confirmBackward: true } : {}) }), () => setPending(null));
  };

  /** stage coordinates of a pointer from the CURRENT view (a drag can pan the board under the finger, so no closure over `view`) */
  const stageAt = (clientX: number, clientY: number) => {
    const r = box.current?.getBoundingClientRect(); const v = viewRef.current;
    return r ? { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k } : { x: 0, y: 0 };
  };
  /** where a moved card lands (mouse or finger): into another section's frame (its section changes), or a new place; both undoable */
  const dropCard = (item: SceneItem, s: { x: number; y: number }, grab: { x: number; y: number }) => {
    let nx = Math.max(0, Math.round(s.x - grab.x)), ny = Math.max(0, Math.round(s.y - grab.y));
    if (layout !== 'free') return;
    const target = frameAt(frames, s.x, s.y, item.nodeId);
    if (target) { void changeSection(item, target.nodeId, { x: nx, y: ny }); return; }
    // dropped on empty board: its part of its section's frame keeps clear of other sections' frames by the smallest nudge (only the
    // card moves; joining its group adds only its own part). Frames are drawn around cards, so they are never resized by hand
    if (item.nodeId) {
      const fix = clearOf(partsOf({ x: nx, y: ny, w: item.w, h: item.h }), frames.filter((f) => f.nodeId !== item.nodeId).flatMap((f) => f.parts));
      nx = Math.max(0, Math.round(nx + fix.dx)); ny = Math.max(0, Math.round(ny + fix.dy));
    }
    if (item.kind === 'note' && item.noteId) { const was = { x: item.x, y: item.y }; void gesture('جابه‌جایی یادداشت', [{ type: 'moveNote', noteId: item.noteId, ...was }], [{ type: 'moveNote', noteId: item.noteId, x: nx, y: ny }]); }
    else if (item.objectId) void gesture('جابه‌جایی کارت', [movedTo(item, item)!], [movedTo(item, { x: nx, y: ny })!]);
  };
  const startDrag = (e: React.PointerEvent, item: SceneItem) => {
    if (e.pointerType === 'touch') { onCardDown(e, item); return; } // a finger: hold, then drag (below)
    if (e.button !== 0 || !dragEnabled) return;
    if ((e.target as HTMLElement).closest('button, textarea')) return;
    e.stopPropagation();
    const origin = stageAt(e.clientX, e.clientY);
    const grab = { x: origin.x - item.x, y: origin.y - item.y };
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
      moved = true;
      const s = stageAt(ev.clientX, ev.clientY);
      setNoteDrag({ id: item.id, x: s.x - grab.x, y: s.y - grab.y });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setNoteDrag(null);
      if (moved) dropCard(item, stageAt(ev.clientX, ev.clientY), grab);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  /**
   * A finger on a card of the free board: the iOS grammar (drag and drop + context menu on the same item). A finger that MOVES at once
   * pans the board (most of a dense board is cards, so panning must work on them too). A finger that RESTS lifts the card (a small
   * buzz, a shadow); moving it then carries the card, near an edge the board scrolls along, and letting go puts it down (into another
   * section's frame = that section). Letting go without moving opens the card's menu, as a long press did before. A second finger
   * puts the card back where it was and makes the gesture a pinch.
   */
  const liftTouch = (item: SceneItem, pointerId: number, x0: number, y0: number) => {
    holdPointer(pointerId);
    try { navigator.vibrate?.(8); } catch { /* optional */ }
    const origin = stageAt(x0, y0);
    const grab = { x: origin.x - item.x, y: origin.y - item.y };
    let moved = false; let last = { x: x0, y: y0 }; let raf = 0;
    setNoteDrag({ id: item.id, x: item.x, y: item.y });
    // near an edge of the board the view follows the finger, faster the closer it is (Freeform, iOS Home Screen)
    const edgePan = () => {
      const r = box.current?.getBoundingClientRect();
      if (r && moved) {
        const zone = 40, speed = 14;
        const f = (d: number) => (d < zone ? (1 - Math.max(d, 0) / zone) * speed : 0);
        const dx = f(last.x - r.left) - f(r.right - last.x), dy = f(last.y - r.top) - f(r.bottom - last.y);
        if (dx || dy) {
          setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
          const s = stageAt(last.x, last.y); setNoteDrag({ id: item.id, x: s.x - grab.x, y: s.y - grab.y });
        }
      }
      raf = requestAnimationFrame(edgePan);
    };
    raf = requestAnimationFrame(edgePan);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      last = { x: ev.clientX, y: ev.clientY };
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      moved = true;
      const s = stageAt(ev.clientX, ev.clientY);
      setNoteDrag({ id: item.id, x: s.x - grab.x, y: s.y - grab.y });
    };
    const end = (ev: PointerEvent, drop: boolean) => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('pointerdown', second, true);
      setNoteDrag(null);
      if (!drop) return;
      if (moved) dropCard(item, stageAt(ev.clientX, ev.clientY), grab);
      // the click this release makes must not land on the menu that opens under the finger (a short window covers the card)
      else {
        // the click this release may make must not land on the menu that opens under the finger (a short window covers the card);
        // after a long hold some browsers send none, so only a click in the next moment is taken
        const kill = (c: Event) => { c.preventDefault(); c.stopPropagation(); };
        document.addEventListener('click', kill, { capture: true, once: true });
        window.setTimeout(() => document.removeEventListener('click', kill, true), 350);
        setCtx({ item, x: x0, y: y0 });
      }
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId === pointerId) end(ev, true); };
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pointerId) end(ev, false); };
    const second = (ev: PointerEvent) => { if (ev.pointerId !== pointerId && ev.pointerType === 'touch') end(ev, false); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('pointerdown', second, true);
  };

  const startLink = (e: React.PointerEvent, item: SceneItem) => {
    if (e.pointerType === 'touch' || !item.objectId) return;
    e.stopPropagation();
    const move = (ev: PointerEvent) => { const s = toStage(ev.clientX, ev.clientY); setLinkDrag({ fromId: item.id, x: s.x, y: s.y }); };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setLinkDrag(null);
      const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-object-id]')?.dataset.objectId;
      if (to && to !== item.objectId) setConnect({ fromId: item.objectId!, toId: to });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const connectOpts = useMemo(() => {
    const a = connect ? objectById.get(connect.fromId) : undefined, b = connect ? objectById.get(connect.toId) : undefined;
    return a && b ? connectOptions(a, b, p.nodes, p.relationships, p.objects) : [];
  }, [connect, objectById, p.nodes, p.relationships, p.objects]);
  const confirmConnect = async (opt: ConnectOption, why: string) => {
    setBusy(true);
    try {
      const reasonPart = why ? { reason: why } : {};
      const undo = connectionUndo(opt, p.relationships);
      if (opt.type === 'depends_on') {
        if (!(await p.onConnect({ fromId: opt.fromId, toId: opt.toId, type: 'depends_on', ...reasonPart }))) return;
        if (undo.type === 'setDependencies') push({ label: 'خط تازه', undo: [undo], redo: [{ type: 'setDependencies', objectId: opt.fromId, targetIds: [...new Set([...undo.targetIds, opt.toId])] }] });
      } else if (opt.type === 'supersedes') {
        if (!(await p.onConnect({ fromId: opt.fromId, toId: opt.toId, type: 'supersedes', ...reasonPart, confirmed: true }))) return;
      } else if (p.onOverride) {
        if (!(await p.onOverride(opt.fromId, opt.toId, why || undefined))) return;
        push({ label: 'کنار گذاشتن', undo: [{ type: 'removeOverride', objectId: opt.fromId, targetId: opt.toId }], redo: [{ type: 'addOverride', objectId: opt.fromId, targetId: opt.toId, reason: why }] });
      }
      toast.show({ intent: 'success', message: opt.type === 'supersedes' ? 'جایگزین شد؛ متن قبلی در تاریخچه می‌ماند.' : 'وصل شد. با «واگرد» برمی‌گردد.' });
      setConnect(null); setConnectFrom(null); setConnectMode(false);
      setTimeout(() => box.current?.focus({ preventScroll: true }), 50); // so Ctrl+Z works right away
    } finally { setBusy(false); }
  };

  // ── keyboard ──
  const onCardKey = (e: React.KeyboardEvent, item: SceneItem) => {
    if ((e.target as HTMLElement).closest('textarea, input')) return;
    const dirs: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }; // check:design-ignore (key names)
    if (dirs[e.key]) {
      e.preventDefault(); e.stopPropagation();
      if (e.shiftKey && layout === 'free' && (item.noteId || item.objectId)) { // Shift + arrow moves a free card by a step
        const step = 24; const dir = dirs[e.key]; const d = dir === 'up' ? [0, -step] : dir === 'down' ? [0, step] : dir === 'left' ? [-step, 0] : [step, 0];
        const nx = Math.max(0, item.x + d[0]), ny = Math.max(0, item.y + d[1]);
        if (item.noteId) void gesture('جابه‌جایی یادداشت', [{ type: 'moveNote', noteId: item.noteId, x: item.x, y: item.y }], [{ type: 'moveNote', noteId: item.noteId, x: nx, y: ny }]);
        else void gesture('جابه‌جایی کارت', [movedTo(item, item)!], [movedTo(item, { x: nx, y: ny })!]);
        return;
      }
      const to = neighbourInDirection(scene.items, item.id, dirs[e.key]);
      if (to) goTo(to);
    } else if (e.key === 'Enter' || e.key === ' ') { if (e.target === e.currentTarget) { e.preventDefault(); select(item.id, e.shiftKey); } }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCtx({ item, x: r.left + 8, y: r.top + 8 }); }
  };
  const onRootKey = (e: React.KeyboardEvent) => {
    // a dialog opened here is a portal: React sends its keys through the canvas too, and they are the dialog's own (Escape closes it)
    if (!root.current?.contains(e.target as Node)) return;
    const tag = (e.target as HTMLElement).tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (e.key === 'Escape') {
      if (frameMenuAt) setFrameMenuAt(null); else if (connect) setConnect(null); else if (connectMode) { setConnectMode(false); setConnectFrom(null); } else if (ctx) setCtx(null); else if (helpOpen) setHelpOpen(false); else if (query) setQuery(''); else if (fullscreen) setFullscreen(false); else clearSelection();
      e.stopPropagation(); return;
    }
    if (fullscreen && e.key === 'Tab') { // focus trap: Tab stays inside the layer
      const els = [...(root.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex="0"]') ?? [])].filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (typing) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) void doRedo(); else void doUndo(); }
    else if (mod && e.code === 'KeyY') { e.preventDefault(); void doRedo(); }
    else if (mod && e.code === 'KeyK') { e.preventDefault(); document.getElementById('canvas-search')?.focus(); }
    else if (!mod && e.code === 'KeyC') { e.preventDefault(); toggleConnect(); }
    else if (!mod && e.code === 'KeyL' && mode === 'truth') { e.preventDefault(); const o = selection.length === 1 ? byId.get(selection[0])?.objectId : undefined; if (o) enterLineage(o); }
    else if (!mod && e.code === 'KeyF') { e.preventDefault(); setFullscreen((v) => !v); }
    else if (!mod && e.code === 'KeyI') { e.preventDefault(); setInspectorOpen((v) => !v); }
    else if (!mod && (e.key === '?' || e.key === '؟')) { e.preventDefault(); setHelpOpen((v) => !v); }
    else if (!mod && e.key === '/') { e.preventDefault(); document.getElementById('canvas-search')?.focus(); }
  };

  // ── fullscreen: an in-app layer (position fixed) — scroll locked, focus trapped, ESC leaves, nothing is rebuilt ──
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    box.current?.focus({ preventScroll: true });
    return () => { document.documentElement.style.overflow = prev; document.getElementById('canvas-fs')?.focus({ preventScroll: true }); };
  }, [fullscreen, box]);
  // the phone's back (and the browser's) leaves the full screen first, like any full-screen layer on Android and iOS: entering adds
  // one step to the history (same address, the entry's own state kept); leaving by «بستن» / ESC / F takes that step back
  useEffect(() => {
    if (!fullscreen) return;
    const ours = () => !!pageHistory.state<{ canvasFs: boolean }>().canvasFs;
    pageHistory.write(() => { if (!ours()) pageHistory.push({ ...pageHistory.state(), canvasFs: true }, window.location.href); });
    const onPop = () => setFullscreen(false);
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('popstate', onPop); pageHistory.write(() => { if (ours()) pageHistory.backQuietly(); }); };
  }, [fullscreen]);
  const browserFullscreen = () => { try { if (document.fullscreenElement) void document.exitFullscreen(); else void root.current?.requestFullscreen(); } catch { /* optional */ } };

  // ── double-click on the empty stage = a new note; long press (touch) = the card menu ──
  // a note made from the menu or the button lands where she is looking (the middle of the free board in view), not at the board's
  // corner, off screen and under whatever sits there. Another layout switches to «آزاد» on save, whose view is not this one: the corner
  const freeNoteSpot = () => (layoutEff === 'free' && size.w > 0 && view.k > 0
    ? { x: Math.max(0, Math.round((size.w / 2 - view.x) / view.k - NOTE_W / 2)), y: Math.max(0, Math.round((size.h / 2 - view.y) / view.k - NOTE_H / 2)) }
    : { x: 0, y: 0 });
  const onStageDouble = (e: React.MouseEvent) => {
    if (mode !== 'thinking' || (e.target as HTMLElement).closest('[data-item-id], button, [data-no-pan]')) return;
    const s = toStage(e.clientX, e.clientY);
    setNewNote({ content: '', nodeId: '', x: Math.max(0, Math.round(s.x)), y: Math.max(0, Math.round(s.y)) });
  };
  const press = useRef<number | undefined>(undefined);
  // the fingers on the screen now: a second one makes the gesture a pinch, and a pinch never opens a card's menu (even when both
  // fingers start on a card and stay still for a moment)
  const touches = useRef(new Set<number>());
  // where the finger went down: a move beyond a tap's wobble cancels the hold (it is a pan), a tremble does not
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  function onCardDown(e: React.PointerEvent, item: SceneItem) {
    if (e.pointerType === 'touch') {
      window.clearTimeout(press.current);
      if (touches.current.size > 1 || (e.target as HTMLElement).closest('button, textarea')) return;
      const { clientX, clientY, pointerId } = e;
      pressAt.current = { x: clientX, y: clientY };
      // the free board: hold = lift (then drag, or let go for the menu); elsewhere cards keep their place and hold = the menu
      const liftable = dragEnabled && !!(item.noteId || item.objectId);
      press.current = window.setTimeout(() => { pressAt.current = null; if (liftable) liftTouch(item, pointerId, clientX, clientY); else { preventClickThrough(); setCtx({ item, x: clientX, y: clientY }); } }, liftable ? 400 : 520);
      return;
    }
    startDrag(e, item);
  }
  useEffect(() => {
    const cancelHold = () => { window.clearTimeout(press.current); pressAt.current = null; };
    const clear = (e?: PointerEvent) => { if (e && e.type === 'pointermove' && pressAt.current && Math.hypot(e.clientX - pressAt.current.x, e.clientY - pressAt.current.y) < 8) return; cancelHold(); };
    // capture: counted before any card's own handler runs
    const down = (e: PointerEvent) => { if (e.pointerType !== 'touch') return; touches.current.add(e.pointerId); if (touches.current.size > 1) cancelHold(); };
    const up = (e: PointerEvent) => { touches.current.delete(e.pointerId); cancelHold(); };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('pointermove', clear, { passive: true });
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); window.removeEventListener('pointermove', clear); };
  }, []);


  const exportCanvas = () => {
    const cards = scene.items.filter((i) => i.kind === 'object' || i.kind === 'note').map((i) => ({ id: i.id, text: `${i.label}\n${i.summary ?? ''}`, x: i.x, y: i.y, w: i.w, h: i.h }));
    const ids = new Set(cards.map((c) => c.id));
    const links = scene.edges.filter((e) => ids.has(e.influencer) && ids.has(e.influenced)).map((e) => ({ id: e.id, from: e.influenced, to: e.influencer, label: e.label }));
    const url = URL.createObjectURL(new Blob([JSON.stringify(toJsonCanvas(cards, links), null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'mabda.canvas'; a.click(); URL.revokeObjectURL(url);
  };
  const importCanvas = async (file?: File) => {
    if (!file) return;
    if (fileInput.current) fileInput.current.value = '';
    try {
      const r = fromJsonCanvas(await file.text());
      if (!r.cards.length) { toast.show({ intent: 'info', message: 'در این فایل کارت متنی نبود.' }); return; }
      if (!(await p.onCreateNotes(r.cards.map((c) => ({ content: c.text, x: Math.max(0, Math.round(c.x)), y: Math.max(0, Math.round(c.y)) }))))) return; // none was stored, and the message said why
      toast.show({ intent: 'success', message: `${formatNumber(r.cards.length)} یادداشت در بوم فکر گذاشته شد${r.skipped ? ` (${formatNumber(r.skipped)} مورد از نوع دیگر نیامد)` : ''}.` });
      setLayout('free');
    } catch (e) { toast.show({ intent: 'danger', message: e instanceof Error ? e.message : 'ورود فایل ناموفق بود.' }); }
  };

  const tips = mode === 'thinking' ? (isTouch ? TIPS_THINKING_TOUCH : TIPS_THINKING) : TIPS;
  const tipBase = mode === 'thinking' ? 10 : 0; // thinking tips are remembered on their own
  const tip = tips.findIndex((_, i) => !tipsDone.includes(tipBase + i)) < 0 ? undefined : tips.findIndex((_, i) => !tipsDone.includes(tipBase + i));
  const dismissTip = (i: number) => { const next = [...tipsDone, tipBase + i]; setTipsDone(next); try { localStorage.setItem(TIPS_KEY, JSON.stringify(next)); } catch { /* optional */ } };

  const hasContent = mode === 'truth' ? p.objects.some(isActiveContext) : p.objects.length > 0 || p.deliverables.length > 0 || p.notes.length > 0;
  const sel1 = selection.length === 1 ? byId.get(selection[0]) : undefined;
  // what the selection holds that can go into a section (notes, thoughts, knowledge); files and outputs cannot
  const picked = selection.map((id) => byId.get(id)).filter((i): i is NonNullable<typeof i> => !!i && !!(i.noteId || i.thoughtId || i.objectId));
  const canMakeSection = mode === 'thinking' && !!p.onSectionFromItems && picked.length > 0;
  const openFromItems = (label = '', items = picked) => {
    const shared = new Set(items.map((i) => i.nodeId ?? ''));
    // all from one section: the new one goes under it (the cluster is a part of that section); otherwise a main section
    setFromItems({ label, parentId: shared.size === 1 ? [...shared][0] : '' });
  };
  const { menu: thoughtMenu, edit: editThought, dialogs: thoughtDialogs } = useThoughtMenu(p.thoughtActs, { options: p.onThoughtOptions, toBasis: (t) => takeToBasis(scene.items.find((i) => i.thought?.key === t.key)), changeSection: (t) => openMoveTo(scene.items.find((i) => i.thought?.key === t.key)) });
  const editCard = (it: SceneItem) => (it.thought ? editThought(it.thought) : noteEdit.start({ id: it.id, noteId: it.noteId, text: cardEditText(it, p.notes), base: p.notes.find((n) => n.id === it.noteId)?.updatedAt }));
  const openMoveTo = (it?: SceneItem) => setMoveTo(it ?? null);
  /** the same line she draws with the mouse, from this card: then she picks the other one */
  const connectFromHere = (objectId: string) => { setConnectMode(true); setConnectFrom(objectId); setSelection([`o:${objectId}`]); };
  /** a card's menu: the item's own acts, then what is done with a card on a board. An output and a section have none: they open on a press */
  const cardMenu = (it: SceneItem): MenuItem[] => {
    const o = it.objectId ? objectById.get(it.objectId) : undefined;
    const note = !it.thought && it.noteId ? p.notes.find((n) => n.id === it.noteId) : undefined;
    const of = it.thought ? 'thought' : note ? 'note' : o ? 'basis' : 'other';
    const own = it.thought ? thoughtMenu(it.thought)
      : note ? itemMenu('note', { ...noteState(note, p.thoughts), asks: it.asks }, { edit: () => editCard(it), changeSection: () => openMoveTo(it), toBasis: () => setToKnowledge(it), toThought: () => void p.noteActs.onToThought(note.id), versions: () => p.noteActs.onVersions(note.id), delete: () => void p.onDeleteNote(note.id) })
      : o ? itemMenu('basis', { confirmed: o.status === 'Confirmed', monitored: false }, { open: () => p.onOpenObject(o), changeSection: () => openMoveTo(it), thinkAbout: () => p.onThinkAbout(o), stopMonitor: notHere('the number is in its window'), archive: () => p.onArchiveObject(o.id) })
      : [];
    const lane = it.lane ?? (o?.status === 'Confirmed' ? 'confirmed' : 'thinking');
    const card = itemMenu('card', { many: mode === 'thinking', picked: selSet.has(it.id), of, confirmed: lane === 'confirmed', free: mode === 'thinking' && !!p.onSectionFromItems, placed: !it.unplaced && (o ? placedIds.has(o.id) : !!it.noteId) }, {
      pickMore: () => select(it.id, true), pickLess: () => select(it.id, true),
      confirm: () => void request({ objectId: o!.id, lane: 'confirmed' }), unconfirm: () => void request({ objectId: o!.id, lane: 'thinking' }),
      makeSection: () => { select(it.id); openFromItems(sectionNameFromThought(note!.content), [it]); },
      connect: () => connectFromHere(o!.id), around: () => enterLineage(o!.id),
      onBoard: () => void bring({ objects: [o!.id] }), offBoard: () => void offBoard(it),
    });
    return [...own, ...card];
  };
  const sheet = isMobile && fullscreen;
  const compact = fullscreen && (isMobile || isShort);
  const [searchOpen, setSearchOpen] = useState(false);
  // never forced (WCAG 1.3.4: no view is locked to one orientation; and iOS cannot lock a web page): a quiet hint, once, when an
  // upright phone shows a board that is wider than it is tall. Rotating is what canvas apps on phones invite (Miro, Figma)
  const [rotateSeen, setRotateSeen] = useState(() => { try { return localStorage.getItem('mabda.canvas.rotateHint') === '1'; } catch { return false; } });
  const rotateHint = compact && isPortrait && !rotateSeen && scene.width > scene.height * 1.2;
  const dismissRotateHint = () => { setRotateSeen(true); try { localStorage.setItem('mabda.canvas.rotateHint', '1'); } catch { /* the hint simply comes back */ } };
  // desktop, not full screen: the board reaches from where it starts to the bottom of the window, so the page itself never
  // scrolls up and down and a long «جزئیات» scrolls inside its own column (one scroll per region; decisions §۴۵)
  useLayoutEffect(() => {
    if (fullscreen) { setFitH(null); return; }
    let raf = 0;
    const update = () => {
      const row = stageRow.current; const card = root.current; if (!row || !card) return;
      const main = card.closest('main');
      const px = (el: Element | null, prop: string) => (el ? parseFloat(getComputedStyle(el).getPropertyValue(prop)) || 0 : 0);
      const top = row.getBoundingClientRect().top + window.scrollY;
      const reserve = px(card, 'padding-bottom') + px(card, 'border-bottom-width') + px(main, 'padding-bottom');
      // a phone: the bottom bar covers the window's last strip, so the board ends above it
      const bar = document.querySelector('nav[aria-label="منوی پایینی موبایل"]');
      const bottom = bar && bar.getBoundingClientRect().height > 0 ? bar.getBoundingClientRect().top : window.innerHeight;
      const h = Math.max(isDesktop ? 340 : 240, Math.floor(bottom - top - reserve - (isDesktop ? 0 : 8)));
      setFitH((cur) => (cur === h ? cur : h));
    };
    const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };
    update();
    window.addEventListener('resize', schedule);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro && root.current) ro.observe(root.current);
    void document.fonts?.ready?.then(schedule);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', schedule); ro?.disconnect(); };
  }, [fullscreen, isDesktop, isMobile]);
  const fitted = fitH !== null && !sheet && !fullscreen;

  const aboutText = LAYOUT_ABOUT[layoutEff];
  const optionsCount = (onlyReview ? 1 : 0) + (showPending ? 1 : 0) + (showAllEdges ? 1 : 0) + (colorFacet ? 1 : 0) + (rowsBy !== 'domain' ? 1 : 0);
  const options = (
    <div className="flex min-w-overlay-xs flex-col gap-stack-sm p-inset-sm" role="group" aria-label="گزینه‌های نما">
      <p className="body-sm text-text-subtle">فقط نمایش؛ چیزی ذخیره نمی‌شود.</p>
      {(layoutEff === 'overview' || layoutEff === 'lineage') && <Switch label="نشان بده چه در راه است" checked={showPending} onChange={(e) => setShowPending(e.target.checked)} />}
      {layoutEff === 'overview' && facetNames.length > 0 && <RadioGroup legend="ردیف‌ها" value={rowsBy} onChange={(v) => setRowsBy(v as 'domain' | 'facet')} options={[{ value: 'domain', label: 'بخش‌ها' }, { value: 'facet', label: 'برچسب‌ها' }]} />}
      {/* on the truth map this is the page's «فیلترها» (وضعیت), the same in the four views; the free canvas has no such control */}
      {layout === 'free' && <Switch label="فقط قدیمی‌ها" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />}
      {scene.edges.length > 0 && <Switch label="نمایش همهٔ خط‌ها" checked={showAllEdges} onChange={(e) => setShowAllEdges(e.target.checked)} />}
      {facetNames.length > 0 && layout !== 'free' && <Switch label="رنگ بر اساس برچسب" checked={colorFacet} onChange={(e) => setColorFacet(e.target.checked)} />}
    </div>
  );
  // the toolbar is grouped, not long (Gestalt): view [layout · search · options] · history [undo / redo] · camera [zoom · fit · full screen] · [new note] · [details panel] · «⋯».
  // Only the rare things (auto layout, JSON Canvas, shortcuts, «this layout?») live under «⋯».
  // the overview always has one more step out (its list of rows), whatever the size of the space: a level is a level, not a fallback
  const zoomOutOff = farList || (layoutEff !== 'overview' && view.k <= range.min + 0.005);
  const zoomInOff = !farList && view.k >= range.max - 0.005;
  // the search box has one width by where it sits: on a row of its own (a phone's bars) it is the row's whole width, a 390px phone's
  // field was a 160px stub with the rest of the row empty; inline in the desktop toolbar it keeps a fixed width so the toolbar does
  // not move while she types. Its text starts at the start side (the right, in Persian) whatever she types, as every field does
  const searchBox = (ownRow: boolean) => (
      <span className={ownRow ? 'relative block w-full' : 'relative'}>
      <TextField id="canvas-search" size="md" iconStart="Search" aria-label="جستجوی کارت" placeholder="جستجوی کارت" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { goTo(results[0].id); setQuery(''); setSearchOpen(false); } }} className={ownRow ? 'w-full' : 'w-space-40'} autoFocus={ownRow} />
      {results.length > 0 && (
        <ul role="listbox" aria-label="نتیجهٔ جستجو" className={`absolute top-full z-dropdown mt-stack-xs flex max-h-overlay-xs flex-col overflow-y-auto overscroll-contain rounded-control border border-border-default bg-surface-overlay p-inset-xs shadow-raised ${ownRow ? 'w-full' : 'min-w-overlay-xs'}`}>
          {results.map((r) => <li key={r.id} role="presentation"><button type="button" role="option" aria-selected="false" className="body-sm w-full rounded-control-sm px-inset-sm py-inset-xs text-start text-text-default hover:bg-bg-neutral-subtle" onClick={() => { goTo(r.id); setQuery(''); setSearchOpen(false); }}>{r.label}</button></li>)}
        </ul>
      )}
      </span>
  );
  const moreItems: MenuItem[] = [
          // grouped like a well-made menu (decisions §۳۲): an unnamed first group of what is made here, then named groups
          // for arranging and for files, and help last; zoom joins on a phone, where its buttons are not in the bar
          ...(mode === 'thinking' ? [{ divider: true, heading: 'افزودن' } as const, { label: 'یادداشت آزاد', icon: 'StickyNote' as const, onSelect: () => setNewNote({ content: '', nodeId: '', ...freeNoteSpot() }) }, { label: 'آوردن یادداشت…', icon: 'StickyNote' as const, onSelect: () => openBring('notes') }, { label: 'آوردن کارت مبنا…', icon: 'BookOpen' as const, onSelect: () => openBring('basis') }] : []),
          { divider: true, heading: 'چیدمان' },
          ...(isMobile || compact ? [{ label: 'بزرگ‌نمایی', icon: 'ZoomIn' as const, disabled: zoomInOff, onSelect: () => (farList ? leaveFar() : zoomAt(1.25)) }, { label: 'کوچک‌نمایی', icon: 'ZoomOut' as const, disabled: zoomOutOff, onSelect: () => zoomAt(1 / 1.25) }] : []),
          ...(mode === 'thinking' && frames.length > 0 ? [{ label: 'جابه‌جایی قاب…', icon: 'Move' as const, onSelect: () => setFrameDlg(frames[0].key) }] : []),
          // the free board is arranged by her hand: tidying keeps her order and every section, one frame each, and is undone with «واگرد»
          layoutEff === 'free'
            ? { label: 'مرتب کردن', icon: 'LayoutGrid', disabled: !scene.items.some((i) => !i.unplaced), onSelect: tidy }
            : { label: 'چیدمان خودکار (پاک کردن ترتیب دستی)', icon: 'LayoutGrid', onSelect: () => { void (async () => { setBusy(true); try { await p.onAutoLayout(); } finally { setBusy(false); } })(); } },
          { label: aboutOpen ? 'بستن توضیح' : 'توضیح چیدمان', icon: 'CircleHelp', onSelect: () => setAboutOpen((v) => !v) },
          { divider: true, heading: 'فایل JSON Canvas' },
          { label: 'خروجی گرفتن', icon: 'Download', onSelect: exportCanvas },
          { label: 'وارد کردن', icon: 'Upload', onSelect: () => fileInput.current?.click() },
          { divider: true, heading: 'کمک و نمایش' },
          { label: 'میان‌برها (؟)', icon: 'Keyboard', onSelect: () => setHelpOpen(true) },
          ...(fullscreen ? [{ label: 'تمام‌صفحهٔ مرورگر', icon: 'Maximize' as const, onSelect: browserFullscreen }] : []),
  ];
  const addLabel = mode === 'thinking' ? 'افزودن فکر' : 'افزودن به مبنا';
  const addHere = () => requestAdd({ kind: mode === 'thinking' ? 'thought' : 'truth', scoped: true });
  // full screen on a phone (upright or on its side): ONE row at the top, the way a full-screen modal is on iOS and Android: a named
  // way out at the start, the view's name, then the few actions that act on the whole board; everything else under «⋯» (§۵۳ ۸).
  // Before, the desktop toolbar wrapped into three rows at the BOTTOM (157px of 844) and the way out was one unlabeled icon among nine
  const compactBar = (
    <div role="toolbar" aria-label="نوار ابزار بوم" data-testid="canvas-toolbar" data-compact="" className="flex flex-col gap-stack-xs">
      <div className="flex items-center gap-inline-xs">
        <Button id="canvas-fs" size="sm" variant="secondary" iconStart="X" aria-label="بستن تمام‌صفحه (ESC)" onClick={() => setFullscreen(false)}>بستن</Button>
        <p className="label min-w-space-0 flex-1 truncate px-inset-xs text-text-default">{mode === 'truth' ? 'نمای کلی' : 'بوم فکر'}</p>
        <IconButton icon="Search" label="جستجوی کارت" aria-pressed={searchOpen} aria-expanded={searchOpen} onClick={() => setSearchOpen((v) => !v)} />
        <Popover label="گزینه‌های نما" align="end" trigger={<IconButton icon="SlidersHorizontal" label={`گزینه‌های نما${optionsCount ? ` (${formatNumber(optionsCount)} روشن)` : ''}`} />}>{options}</Popover>
        <IconButton icon="Plus" label={addLabel} onClick={addHere} />
        <Menu label="بیشتر" align="end" trigger={<IconButton icon="Ellipsis" label="بیشتر" />} items={[
          { divider: true, heading: 'روی بوم' },
          { label: 'متناسب‌سازی', icon: 'Fullscreen', onSelect: fitAll },
          { label: 'واگرد', icon: 'Undo2', disabled: !canUndo(hist) || busy, onSelect: () => void doUndo() },
          { label: 'از نو', icon: 'Redo2', disabled: !canRedo(hist) || busy, onSelect: () => void doRedo() },
          ...(!lineage ? [{ label: connectMode ? 'پایان وصل کردن' : 'وصل کردن', icon: 'Link2' as const, onSelect: toggleConnect }] : []),
          ...(layouts.length > 1 ? [{ divider: true, heading: 'نمای بوم' } as const, ...layouts.map((k) => ({ label: `${LAYOUT_FA[k]}${k === layout ? ' (همین)' : ''}`, icon: 'Workflow' as const, disabled: k === layout, onSelect: () => { setLayout(k); clearSelection(); } }))] : []),
          ...moreItems,
        ]} />
      </div>
      {searchOpen && searchBox(true)}
      {rotateHint && (
        <div role="note" data-testid="canvas-rotate-hint" className="flex items-center justify-between gap-inline-sm">
          <p className="body-sm text-text-subtle">گوشی را افقی کن تا ستون‌های بیشتری جا شود.</p>
          <IconButton icon="X" label="دیگر نگو" size="sm" onClick={dismissRotateHint} />
        </div>
      )}
    </div>
  );
  // a phone, not full screen: the same one-row grammar as the full-screen bar (§۵۳ ۸), but the page's own bar stays above it, so
  // no «بستن» and no title. What a phone does on a board is look, find and fit: those stay; undo, redo, connecting and the layouts
  // move under «⋯» (Hick; HIG: a toolbar of a phone holds a handful of items). It wrapped into two rows (search field, then six icons)
  const phoneBar = (
    <div role="toolbar" aria-label="نوار ابزار بوم" data-testid="canvas-toolbar" className={`flex flex-col gap-stack-xs ${sheet ? 'order-last border-t border-border-default pt-inset-sm' : ''}`}>
      <div className="flex items-center gap-inline-xs">
        <IconButton icon="Search" label="جستجوی کارت" aria-pressed={searchOpen} aria-expanded={searchOpen} onClick={() => setSearchOpen((v) => !v)} />
        <Popover label="گزینه‌های نما" align="start" trigger={<Button size="sm" variant="secondary" iconStart="SlidersHorizontal">گزینه‌ها{optionsCount ? ` (${formatNumber(optionsCount)})` : ''}</Button>}>{options}</Popover>
        <IconButton icon="Fullscreen" label="متناسب‌سازی" onClick={fitAll} />
        <IconButton id="canvas-fs" icon="Maximize" label="تمام‌صفحه (F)" aria-pressed={fullscreen} onClick={() => setFullscreen(true)} />
        <span className="ms-auto">
          <Menu label="بیشتر" align="end" trigger={<IconButton icon="Ellipsis" label="بیشتر" />} items={[
            { divider: true, heading: 'روی بوم' },
            { label: 'واگرد', icon: 'Undo2', disabled: !canUndo(hist) || busy, onSelect: () => void doUndo() },
            { label: 'از نو', icon: 'Redo2', disabled: !canRedo(hist) || busy, onSelect: () => void doRedo() },
            ...(!lineage ? [{ label: connectMode ? 'پایان وصل کردن' : 'وصل کردن', icon: 'Link2' as const, onSelect: toggleConnect }] : []),
            ...(layouts.length > 1 ? [{ divider: true, heading: 'نمای بوم' } as const, ...layouts.map((k) => ({ label: `${LAYOUT_FA[k]}${k === layout ? ' (همین)' : ''}`, icon: 'Workflow' as const, disabled: k === layout, onSelect: () => { setLayout(k); clearSelection(); } }))] : []),
            ...moreItems,
          ]} />
        </span>
      </div>
      {searchOpen && searchBox(true)}
    </div>
  );
  const toolbar = compact ? compactBar : isMobile && !fullscreen ? phoneBar : (
    <div className={`flex flex-wrap items-center gap-inline-sm ${sheet ? 'order-last border-t border-border-default pt-inset-sm' : ''}`} role="toolbar" aria-label="نوار ابزار بوم" data-testid="canvas-toolbar">
      {layouts.length > 1 && <SegmentedControl label="چیدمان بوم" value={layout} onChange={(id) => { setLayout(id as CanvasLayout); clearSelection(); }} items={layouts.map((k) => ({ id: k, label: LAYOUT_FA[k] }))} />}
      {searchBox(false)}
      <Popover label="گزینه‌های نما" align={isMobile ? 'end' : 'start'} trigger={<Button size="sm" variant="secondary" iconStart="SlidersHorizontal">گزینه‌ها{optionsCount ? ` (${formatNumber(optionsCount)})` : ''}</Button>}>{options}</Popover>
      {!lineage && (isMobile
        ? <IconButton icon="Link2" label="وصل کردن" aria-pressed={connectMode} onClick={toggleConnect} />
        : <Button size="sm" variant={connectMode ? 'secondary' : 'ghost'} iconStart="Link2" aria-pressed={connectMode} onClick={toggleConnect}>وصل کردن</Button>)}
      <span className="flex items-center gap-inline-xs" role="group" aria-label="واگرد و از نو">
        <IconButton icon="Undo2" label="واگرد (Ctrl+Z)" disabled={!canUndo(hist) || busy} onClick={() => void doUndo()} />
        <IconButton icon="Redo2" label="از نو (Ctrl+Shift+Z)" disabled={!canRedo(hist) || busy} onClick={() => void doRedo()} />
      </span>
      <span className="flex items-center gap-inline-xs" role="group" aria-label="بزرگ‌نمایی">
        {!isMobile && <IconButton icon="ZoomOut" label="کوچک‌نمایی" disabled={zoomOutOff} onClick={() => zoomAt(1 / 1.25)} />}
        <IconButton icon="Fullscreen" label="متناسب‌سازی" onClick={fitAll} />
        {!isMobile && <IconButton icon="ZoomIn" label="بزرگ‌نمایی" disabled={zoomInOff} onClick={() => (farList ? leaveFar() : zoomAt(1.25))} />}
        {/* how near the camera is, beside the zoom it reports (it used to float over the board's corner and cover the first column's name) */}
        {!isMobile && <span className="caption whitespace-nowrap px-inset-xs tabular-nums text-text-subtle" data-testid="canvas-zoom-label">{overviewFar ? 'نمای دور، همهٔ بخش‌ها' : `${lod === 'far' ? 'نمای دور' : lod === 'mid' ? 'نمای متوسط' : 'نمای نزدیک'}، ${formatNumber(Math.round(view.k * 100))}٪`}</span>}
      </span>
      <IconButton id="canvas-fs" icon={fullscreen ? 'Minimize2' : 'Maximize'} label={fullscreen ? 'خروج از تمام‌صفحه (ESC)' : 'تمام‌صفحه (F)'} aria-pressed={fullscreen} onClick={() => setFullscreen((v) => !v)} />
      {/* the canvas's own add, in its own kind, only in full screen (decisions §۱۸, re-decided in §۲۸): there the layer covers the
          sidebar's «افزودن» and the phone bar; in the normal view that one is beside it, and two adds side by side ask «which one?».
          A free note (double-click where it should go, or «⋯») is the canvas's own scratch, so it is not the first thing offered */}
      {fullscreen && <Button size="sm" variant="secondary" iconStart="Plus" onClick={addHere}>{addLabel}</Button>}
      <span className="ms-auto flex items-center gap-inline-xs" data-toolbar-overflow="">
        {!sheet && <IconButton icon="PanelLeft" label={inspectorOpen ? 'بستن جزئیات (I)' : 'نمایش جزئیات (I)'} aria-pressed={inspectorOpen} onClick={() => setInspectorOpen((v) => !v)} />}
        <Menu label="بیشتر" align="end" trigger={<IconButton icon="Ellipsis" label="بیشتر" />} items={moreItems} />
      </span>
    </div>
  );

  useEffect(() => { if (!(isMobile && inspectorOpen)) bottomRoom.current = 0; }, [isMobile, inspectorOpen, bottomRoom]);

  if (!hasContent) {
    // the same empty place as its list or document, so the same picture in the same spot (figures.md): switching the view moves nothing
    return <div className="mb-page-frame">{mode === 'truth' ? p.empty : <EmptyState figure="thinking" title="بوم خالی است" description="با اولین مورد، کارت‌ها این‌جا می‌آیند." action={<Button variant="secondary" iconStart="Plus" onClick={p.onAddKnowledge}>افزودن</Button>} />}</div>;
  }

  const stageEmpty = scene.items.length === 0;
  const floating = inspectorMode === 'floating' && !sheet;
  // a phone: the details are a sheet floating at the bottom OF THE BOARD, not a block under it (it was below the fold, so a tap on a
  // card seemed to do nothing but highlight). Not modal: the lines it explains stay visible and live above it, and the chosen card is
  // moved into the free upper part of the board (Apple Maps' place card, a non-modal bottom sheet)
  const phoneSheet = isMobile;
  const inspector = (
    <aside data-testid="canvas-inspector" data-mode={phoneSheet ? 'sheet' : inspectorMode} data-no-pan="" className={`flex flex-col gap-stack-sm overflow-auto overscroll-contain border border-border-default ${phoneSheet ? 'absolute bottom-space-2 start-space-2 end-space-2 z-dropdown rounded-container bg-surface-overlay p-inset-md shadow-overlay' : floating ? 'absolute end-space-2 top-space-2 z-dropdown w-overlay-xs max-w-full rounded-control bg-surface-overlay p-inset-lg shadow-raised' : `rounded-control bg-surface-raised p-inset-lg ${fullscreen ? 'w-overlay-xs shrink-0' : 'lg:h-full lg:min-h-space-0 lg:w-overlay-xs lg:shrink-0'}`}`} style={phoneSheet ? { maxBlockSize: '55%' } : floating ? { maxBlockSize: 'calc(100% - 16px)' } : undefined} aria-label="بازرس: جزئیات مورد انتخاب‌شده" aria-live="polite">
      <div className="flex items-center justify-between gap-inline-sm">
        <span className="label-sm text-text-subtle">جزئیات</span>
        <span className="flex items-center gap-inline-xs">
          {!phoneSheet && <IconButton icon={floating ? 'PanelLeft' : 'PictureInPicture2'} label={floating ? 'جا دادن کنار بوم' : 'شناور کردن روی بوم'} aria-pressed={floating} onClick={() => setInspectorMode(floating ? 'docked' : 'floating')} />}
          <IconButton icon="X" label="بستن جزئیات (I)" onClick={() => setInspectorMode('closed')} />
        </span>
      </div>
      <CanvasInspector
        scene={scene} selection={selection} selectedEdge={edge(selectedEdge)} objects={p.lineageObjects ?? p.objects} nodes={p.nodes} relationships={p.relationships} deliverables={p.deliverables} lod={lod} now={now}
        canMoveStatus={false} onOpenObject={p.onOpenObject} onOpenAssets={p.onOpenAssets} onChangeSection={(id) => openMoveTo(scene.items.find((i) => i.objectId === id))} onConnect={connectFromHere} onAcceptReview={p.onAcceptReview} reviewNeeds={p.reviewNeeds} changes={p.changes}
        onPlace={mode === 'thinking' ? (id) => void bring({ objects: [id] }) : undefined}
        notes={p.notes} thoughts={p.thoughts} onLineage={mode === 'truth' && !lineage ? enterLineage : undefined} onOpenNote={p.onOpenNote}
        onUnplace={mode === 'thinking' ? (id) => void offBoard({ objectId: id }) : undefined} placed={!!sel1?.objectId && placedIds.has(sel1.objectId)} onClear={clearSelection} onSelect={(id) => select(id)}
        onMakeSection={canMakeSection && selection.length > 1 ? () => openFromItems() : undefined}
      />
    </aside>
  );

  const rootClass = fullscreen ? 'fixed top-space-0 bottom-space-0 start-space-0 end-space-0 z-dialog flex flex-col gap-stack-sm bg-surface-page p-inset-md' : isMobile ? 'flex flex-col gap-stack-sm' /* a phone: one container level, the stage itself (no card around a card) */ : 'flex flex-col gap-stack-md rounded-container border border-border-default bg-surface-raised p-inset-lg';
  const viewLabel = mode === 'truth' ? 'نمای کلی مبنا' : 'بوم فکر';
  const body = (
    <div ref={root} onKeyDown={onRootKey} className={rootClass} role={fullscreen ? 'dialog' : 'region'} aria-modal={fullscreen || undefined} data-add-host={fullscreen ? '' : undefined} aria-label={viewLabel} data-fullscreen={fullscreen ? 'true' : 'false'} data-testid="canvas-root">
      {(!sheet || compact) && toolbar}
      {lineage && (
        // a phone: one row, no box around it (one container level; at 320 the boxed bar took two rows from a 640px screen and the
        // details sheet fell under the bottom bar). The chosen card is the one in the middle, and the sheet names it
        <div className={`flex items-center gap-inline-sm ${isMobile ? 'justify-between' : 'flex-wrap rounded-control border border-border-selected bg-bg-selected px-inset-md py-inset-xs'}`} data-testid="lineage-bar" role="status">
          <Button size="sm" variant="secondary" iconStart="ArrowRight" aria-label="برگشت به نمای کلی" onClick={exitLineage}>{isMobile ? 'برگشت' : 'نمای کلی'}</Button>
          <span className={`body-sm min-w-space-0 flex-1 text-text-default ${isMobile ? 'sr-only' : ''}`}>دور «{objectById.get(lineage.id)?.title ?? ''}»{scene.lineage && (scene.lineage.hidden.upstream + scene.lineage.hidden.downstream) > 0 ? `، ${formatNumber(scene.lineage.hidden.upstream + scene.lineage.hidden.downstream)} مورد دورتر` : ''}</span>
          <SegmentedControl label="چند قدم" value={String(lineage.depth)} onChange={(v) => setLineage({ ...lineage, depth: Number(v) })} items={[{ id: '1', label: '۱ قدم' }, { id: '2', label: '۲ قدم' }, { id: '3', label: '۳ قدم' }]} />
        </div>
      )}
      {connectMode && (
        <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-selected bg-bg-selected px-inset-md py-inset-xs" data-testid="connect-bar" role="status">
          <span className="body-sm text-text-default">{connectFrom ? `«${objectById.get(connectFrom)?.title ?? ''}»؛ حالا کارت دوم را بزن.` : 'وصل کردن: کارت اول را بزن.'}</span>
          <Button size="sm" variant="ghost" onClick={toggleConnect}>انصراف</Button>
        </div>
      )}
      {aboutOpen && <Alert intent="info" title={`چیدمان «${LAYOUT_FA[layoutEff]}»: ${aboutText.question}`} onClose={() => setAboutOpen(false)}>{aboutText.what}</Alert>}
      {!aboutOpen && !compact && (
        <div className="flex flex-wrap items-center justify-between gap-inline-sm empty:hidden">
          {/* the question this layout answers: a line where there is room; on a phone it is one tap away («⋯» › «این چیدمان چیست؟»),
              since a standing sentence is read once and takes a row every time (research س۱) */}
          {!isMobile && <p className="body-sm text-text-subtle" data-testid="layout-about">{aboutText.question}</p>}
          {/* the chips above the board say the page's filters; full screen covers them, so there it is said here */}
          {((fullscreen && p.filter) || onlyReview || showPending || rowsBy === 'facet') && !lineage && <span role="status" data-testid="filter-active" className="body-sm rounded-pill border border-border-selected bg-bg-selected px-inset-sm text-text-default">نما فیلتر دارد: {[...(fullscreen ? p.filter?.words ?? [] : []), onlyReview ? 'فقط قدیمی‌ها' : '', showPending ? 'با آنچه در راه است' : '', rowsBy === 'facet' ? 'ردیف‌ها: برچسب' : ''].filter(Boolean).join('، ')}</span>}
          {mode === 'thinking' && p.onPreviewTruth && <Button size="sm" variant="ghost" iconStart="Eye" onClick={p.onPreviewTruth}>پیش‌نمایش تأیید</Button>}
        </div>
      )}

      <div ref={stageRow} style={fitted ? { blockSize: fitH! } : undefined} className={`flex min-h-space-0 gap-stack-md ${fitted ? 'flex-none' : 'flex-1'} ${fullscreen && !sheet ? 'flex-row' : 'flex-col lg:flex-row'}`}>
        <div className="relative flex min-w-space-0 flex-1 flex-col">
          <div
            ref={box}
            dir="ltr"
            tabIndex={0}
            role="application"
            aria-label={`${viewLabel}، چیدمان ${LAYOUT_FA[layoutEff]}. با کلیدهای جهت‌دار جابه‌جا شو؛ با Tab به کارت‌ها برو و با پیکان‌ها بین کارت‌ها حرکت کن. نمای «ساختار» جای بخش‌ها را نشان می‌دهد؛ اینجا رابطه‌های صریح دیده می‌شوند.`}
            {...handlers}
            onClick={(e) => { if (panned()) return; /* moving around to see the links keeps what is selected */ if (!(e.target as HTMLElement).closest('[data-item-id], button, [data-no-pan]')) { clearSelection(); setCtx(null); } }}
            onDoubleClick={onStageDouble}
            className="relative min-w-space-0 flex-1 touch-none select-none overflow-hidden rounded-control border border-border-default bg-surface-sunken"
            // in full screen the board takes what is left of the window and never more: a floor here pushed its bottom off a phone on its side (§۵۳ ۸)
            style={{ blockSize: fullscreen ? undefined : fitted ? '100%' : '66vh', minBlockSize: fullscreen ? 0 : isMobile ? 240 : 340 }}
            data-testid="canvas-stage"
            data-lod={lod}
          >
            <div className="absolute top-space-0 start-space-0" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: '0 0', willChange: moving ? 'transform' : undefined, inlineSize: scene.width, blockSize: scene.height }}>
              {/* far, the overview is one summary per row: the column heads belong to the cards, which are not drawn. A column head whose
                  strip is too short to hold its name at 13px on screen is not drawn rather than shrunk (§۵۰: never below 13); an empty
                  strip would be noise */}
              {shownBoxes.filter((b) => !(b.kind === 'column' && (overviewFar || b.h * 0.6 * view.k < MIN_SCREEN_TEXT))).map((b) => (
                <div key={b.id} title={b.hint} className={`absolute top-space-0 start-space-0 rounded-control-sm border ${b.kind === 'group' ? `${b.depth === 0 ? 'border-border-bold' : 'border-border-default'}` : b.kind === 'column' ? 'border-border-default bg-surface-raised' : 'border-border-subtle bg-surface-raised/40'} ${selection.length && b.kind === 'group' ? 'opacity-70' : ''}`} style={{ transform: `translate(${b.x}px, ${b.y}px)`, inlineSize: b.w, blockSize: b.h, pointerEvents: b.kind === 'group' ? 'none' : undefined }}>
                  <div dir="rtl" className={`flex items-center justify-between gap-inline-sm px-inset-sm ${b.kind === 'column' ? 'h-full justify-center' : ''}`} style={b.kind === 'group' ? { blockSize: Math.max(56, 40 * headScale), pointerEvents: 'auto', fontSize: headPx } : undefined}>
                    <span className="flex min-w-space-0 items-center gap-inline-xs"><span className={`${b.kind === 'column' ? 'label text-text-default' : 'label truncate text-text-subtle'}`} style={b.kind === 'row' ? { paddingInlineEnd: b.depth * 12 } : b.kind === 'column' ? { fontSize: Math.min(headPx, b.h * 0.6) } : b.kind === 'group' || b.kind === 'zone' ? { fontSize: headPx } : undefined}>{layoutEff === 'overview' && b.kind === 'row' ? '' : b.label}</span>{b.kind === 'zone' && b.count ? <span className="label shrink-0 text-text-subtle" style={{ fontSize: headPx }}>({formatNumber(b.count)})</span> : null}{b.kind === 'group' && (b.count ?? 0) > 0 && <Badge intent="neutral" icon={false}>{formatNumber(b.count!)} مورد</Badge>}</span>
                  </div>
                </div>
              ))}
              {/* section frames: one outline round the room of all its members (core/canvasFrames.ts), then the name on the top member */}
              {frames.map((f) => {
                const live = groupDrag?.key === f.key ? { dx: groupDrag.dx, dy: groupDrag.dy } : { dx: 0, dy: 0 };
                return (
                  <svg key={`frame-${f.key}`} data-testid="section-frame" data-frame={f.nodeId} aria-hidden="true" className="pointer-events-none absolute top-space-0 start-space-0 overflow-visible" width={f.w} height={f.h} style={{ transform: `translate(${f.x + live.dx}px, ${f.y + live.dy}px)` }}>
                    <path className="fill-none stroke-border-bold" strokeWidth={1 / Math.max(view.k, 0.5)} d={outlineOf(f.parts, f)} />
                  </svg>
                );
              })}
              {frames.map((f) => {
                const live = groupDrag?.key === f.key ? { dx: groupDrag.dx, dy: groupDrag.dy } : { dx: 0, dy: 0 };
                return (
                  /* the name keeps to the one line above its cards at every zoom, and its count is never cut (Miro and FigJam keep frame
                     titles readable at every zoom). Its «⋯» waits until it is a target one can hit */
                  /* positioned in the stage's own (LTR) coordinates; dir="rtl" sits on the inner row, or `start` would resolve to the stage's right edge */
                  <div key={`head-${f.key}`} data-testid="section-frame-head" data-frame={f.nodeId} data-no-pan="" className="absolute top-space-0 start-space-0 cursor-grab"
                    style={{ transform: `translate(${f.head.x + live.dx}px, ${f.head.y + live.dy}px)`, inlineSize: f.head.w, minBlockSize: f.head.h }} onPointerDown={(e) => startFrameDrag(e, f)}>
                   <div dir="rtl" className="flex items-center justify-between gap-inline-sm px-inset-sm" style={{ minBlockSize: f.head.h }}>
                    <span className="flex min-w-space-0 items-center gap-inline-xs"><span className="label truncate text-text-subtle" style={{ fontSize: headPx }}>{f.label}</span><span className="label shrink-0 text-text-subtle" style={{ fontSize: headPx }}>({formatNumber(f.ids.length)})</span></span>
                    {view.k >= MID_MARKS_FROM && <IconButton icon="Ellipsis" label={`جابه‌جایی: ${f.label}`} aria-haspopup="menu" aria-expanded={frameMenuAt?.key === f.key} onClick={(e) => { const b = e.currentTarget as HTMLElement; setFrameMenuAt(frameMenuAt?.key === f.key ? null : { key: f.key, anchor: b, at: b.getBoundingClientRect() }); }} />}
                   </div>
                  </div>
                );
              })}
              <CanvasEdges width={scene.width} height={scene.height} routed={routed} emphasized={emphasized} hasFocus={focusSet.size > 0 || !!selectedEdge} showAll={showAllEdges} hovered={hoverEdge} selectedEdge={selectedEdge} onHover={setHoverEdge} onSelect={(id) => { setSelectedEdge(id); setSelection([]); if (isMobile) setInspectorOpen(true); }} />
              {linkDrag && (() => { const f = byId.get(linkDrag.fromId); return f ? <svg className="pointer-events-none absolute top-space-0 start-space-0 overflow-visible" width={scene.width} height={scene.height} aria-hidden="true"><line x1={f.x + f.w / 2} y1={f.y + f.h / 2} x2={linkDrag.x} y2={linkDrag.y} className="stroke-border-selected" strokeWidth={2} strokeDasharray="6 4" /></svg> : null; })()}
              {clusters
                ? clusters.map((c) => <button key={c.id} type="button" data-no-pan="" aria-label={`${formatNumber(c.count)} مورد؛ بزرگ‌نمایی`} onClick={() => { setView((cur) => { const k = 0.6; return { k, x: size.w / 2 - c.x * k, y: size.h / 2 - c.y * k }; }); }} className="absolute top-space-0 start-space-0 flex items-center justify-center rounded-pill border border-border-bold bg-surface-raised label text-text-default" style={{ transform: `translate(${c.x - 40}px, ${c.y - 40}px)`, inlineSize: 80, blockSize: 80 }}>{formatNumber(c.count)}</button>)
                : overviewFar ? null : shown.map((i) => {
                  const inGroup = !!groupDrag && !!frames.find((f) => f.key === groupDrag.key)?.ids.includes(i.id);
                  const at0 = i.kind === 'note' && noteDrag?.id === i.id ? { ...i, x: noteDrag.x, y: noteDrag.y } : layout === 'free' && noteDrag?.id === i.id ? { ...i, x: noteDrag.x, y: noteDrag.y } : i;
                  const at = inGroup ? { ...at0, x: at0.x + groupDrag!.dx, y: at0.y + groupDrag!.dy } : at0;
                  const common = { lod, k: view.k, selected: selSet.has(i.id), dimmed: false, draggable: dragEnabled, onSelect: select, onFocus: (it: SceneItem) => { if (document.activeElement?.matches(':focus-visible')) reveal(it.x, it.y, it.w, it.h); }, /* keyboard focus only: a tap that pans the card away mid-press would land its click on the empty stage (§۴۸) */ onKey: onCardKey };
                  if (i.kind === 'note') {
                    return <CanvasNoteCard key={i.id} item={at} {...common} editing={editing?.id === i.id ? { text: editing.text, saving: editing.saving } : undefined} dragging={noteDrag?.id === i.id} onPointerDown={startDrag} onContext={(it, x, y) => setCtx({ item: it, x, y, by: 'pointer' })}
                      onEdit={editCard} onEditText={noteEdit.write}
                      onSave={() => void noteEdit.save()} onCancel={noteEdit.cancel} onConvert={takeToBasis} onDelete={(it) => it.noteId && void p.onDeleteNote(it.noteId)} />;
                  }
                  return <CanvasItemCard key={i.id} item={at} {...common} neighbour={neighbours.has(i.id)} dragging={noteDrag?.id === i.id} tint={colorFacet && i.facet ? FACET_TINT[facetNames.indexOf(i.facet) % FACET_TINT.length] : undefined}
                    dimmed={focusSet.size > 0 && !showAllEdges && !focusSet.has(i.id) && !neighbours.has(i.id)} onPeek={i.kind === 'object' ? onPeek : undefined} onOpen={(it) => { const o = it.objectId ? objectById.get(it.objectId) : undefined; if (o) p.onOpenObject(o); else if (it.kind === 'asset' || it.kind === 'assets') p.onOpenAssets(); }}
                    onContext={(it, x, y) => setCtx({ item: it, x, y, by: 'pointer' })} onPointerDown={onCardDown} onLink={i.kind === 'object' ? startLink : undefined} onActions={(it) => it.objectId && connectFromHere(it.objectId)} />;
                })}
              {/* the names of the lines in focus, above the cards (placeLabel keeps them off every card, so a card dragged over one is the only overlap) */}
              {chips.map((c) => (
                <span key={`chip-${c.id}`} data-edge-chip={c.id} className="body-sm pointer-events-none absolute top-space-0 start-space-0 whitespace-nowrap rounded-pill border border-border-bold bg-mabda-edge-chip-bg px-inset-sm text-text-default" style={{ transform: `translate(${c.x}px, ${c.y}px) translate(-50%, -50%)`, fontSize: headPx }}>{c.text}</span>
              ))}
            </div>
            {overviewFar && <OverviewFarList scene={scene} listRef={farListEl} topRoom={!inspectorOpen && !sheet && !isMobile} onZoomRow={(id) => { setFarList(false); zoomRow(id); }} onZoomRows={(a, b) => { setFarList(false); zoomRows(a, b); }} />}
            {layoutEff === 'overview' && !overviewFar && <RowRail scene={scene} view={view} size={size} opened={openedRows} onToggleRow={toggleRow} onMoveRow={moveRow} />}
            {/* the minimap: whenever the canvas is larger than the window (and the window is wide enough not to hide cards), at the START-bottom corner where nothing else lives */}
            <div className="pointer-events-none absolute bottom-space-2 start-space-2 flex flex-col items-start gap-stack-xs">
              {!isMobile && !overviewFar && fullscreen && size.w >= 640 && scene.items.length > 0 && ( scene.width * view.k > size.w * 1.15 || scene.height * view.k > size.h * 1.15) && <CanvasMinimap items={scene.items} width={scene.width} height={scene.height} view={view} size={size} selected={selSet} onJump={(x, y) => setView((cur) => ({ ...cur, x: size.w / 2 - x * cur.k, y: size.h / 2 - y * cur.k }))} />}
            </div>
            {/* what is said over the board reads right to left like every sentence of hers: only the drawing (coordinates, zoom) is laid
                out left to right. Inside it a sentence took the drawing's direction, and its full stop and «…» went to the wrong end */}
            <div dir="rtl" className="contents" data-testid="canvas-over">
            {stageEmpty && (
              <div className="pointer-events-none absolute top-space-0 bottom-space-0 start-space-0 end-space-0 flex items-center justify-center p-inset-lg">
                <div className="pointer-events-auto flex max-w-overlay-xs flex-col items-center gap-stack-sm text-center" data-no-pan="">
                  <p className="body text-text-default">{layout === 'free' ? toBring.length ? 'چیزی روی بوم نیست. یادداشت‌هایت را بیاور و کنار هم بچین.' : 'چیزی روی بوم نیست. فکرها و یادداشت‌هایت را این‌جا بچین.' : p.filter ? 'با این فیلترها چیزی در نما نیست.' : onlyReview ? 'چیز قدیمی‌ای نیست.' : 'چیزی برای نمایش در این چیدمان نیست.'}</p>
                  {layout === 'free' && toBring.length > 0 && <Button size="sm" variant="secondary" iconStart="StickyNote" onClick={() => openBring('notes')}>آوردن یادداشت…</Button>}
                  <Button size="sm" variant={layout === 'free' && toBring.length > 0 ? 'ghost' : 'secondary'} iconStart={p.filter ? undefined : 'Plus'} onClick={layout === 'free' ? () => setNewNote({ content: '', nodeId: '', ...freeNoteSpot() }) : p.filter ? p.filter.onClear : onlyReview ? () => setOnlyReview(false) : p.onAddKnowledge}>{layout === 'free' ? 'یادداشت آزاد تازه' : p.filter ? 'پاک کردن فیلترها' : onlyReview ? 'نمایش همه' : 'افزودن'}</Button>
                </div>
              </div>
            )}
            {lost && (
              <div className="pointer-events-none absolute top-space-0 bottom-space-0 start-space-0 end-space-0 flex items-center justify-center">
                <span className="pointer-events-auto" data-no-pan=""><Button size="sm" variant="secondary" data-testid="canvas-nearest" onClick={toNearest}>نزدیک‌ترین کارت</Button></span>
              </div>
            )}
            {!inspectorOpen && !sheet && !isMobile && <div className="absolute end-space-2 top-space-2" data-no-pan=""><Button size="sm" variant="secondary" iconStart="PanelLeft" onClick={() => setInspectorMode('docked')}>جزئیات</Button></div>}
            {/* the one-time tip floats at the bottom of the board, over it rather than above it: it no longer pushes the board down
                (on a phone it took 120px of a 340px board), and it sits where the hands are */}
            {tip !== undefined && !stageEmpty && !(phoneSheet && inspectorOpen) && (
              <div role="note" data-testid="canvas-tip" data-no-pan="" className="absolute bottom-space-2 end-space-2 start-space-2 mx-auto flex max-w-overlay-sm items-center justify-between gap-inline-sm rounded-control border border-border-default bg-surface-overlay px-inset-md py-inset-xs shadow-raised">
                <p className="body-sm text-text-default"><b>نکته:</b> {tips[tip]}</p>
                <Button size="sm" variant="ghost" onClick={() => dismissTip(tip)}>فهمیدم</Button>
              </div>
            )}
            </div>
          </div>
          {layoutEff === 'overview' && scene.overview && (
            <div className="sr-only" data-testid="overview-text">
              <h3>خلاصهٔ ردیف‌ها</h3>
              <ul aria-label="ردیف‌ها">{scene.overview.rows.map((r) => <li key={r.nodeId}>{r.label}: {formatNumber(r.counts.knowledge)} مورد، {formatNumber(r.counts.redLines)} خط قرمز، {formatNumber(r.counts.stale)} قدیمی، {formatNumber(r.counts.openThoughts)} فکر باز، {formatNumber(r.counts.waiting)} منتظر تو</li>)}</ul>
              <ul aria-label="وابستگی‌های بین ردیف‌ها">{scene.overview.rowEdges.map((e) => <li key={e.id}>{formatNumber(e.count)} مورد از «{scene.overview!.rows.find((r) => r.nodeId === e.to)?.label}» به «{scene.overview!.rows.find((r) => r.nodeId === e.from)?.label}» وابسته است</li>)}</ul>
            </div>
          )}
          {(() => {
            // the frame's ⋯ stands on the zoomed board: its menu lives in the overlay layer, placed against the button like any menu
            const m = frameMenuAt ?? lastFrameMenu.current;
            const f = m ? frames.find((x) => x.key === m.key) : undefined;
            return <ContextMenu open={!!frameMenuAt && !!f} anchor={m?.anchor ?? null} at={m?.at ?? null} testId="frame-menu" label={f ? `جابه‌جا کردن بخش ${f.label}` : 'جابه‌جا کردن بخش'}
              onClose={() => setFrameMenuAt(null)} items={f ? frameMenu(f) : []} />;
          })()}
          <ContextMenu open={!!ctx} anchor={ctx?.anchor ?? null} at={ctx?.at ?? null} label="منوی کارت" onClose={() => setCtx(null)}
            items={mctx ? cardMenu(mctx.item) : []} />
          {inspectorOpen && (floating || phoneSheet) && inspector}
        </div>
        {inspectorOpen && !floating && !phoneSheet && inspector}
      </div>
      {lineage && scene.lineage && (() => {
        const t = lineageText(scene.lineage, (id) => objectById.get(id)?.title ?? id);
        return (
          <div className="mt-stack-sm grid gap-stack-sm sm:grid-cols-2" data-testid="lineage-text">
            <section aria-label="بر این‌ها تکیه دارد"><h3 className="label text-text-default">بر این‌ها تکیه دارد</h3>{t.rests.length ? <ul className="body-sm list-inside list-disc text-text-default">{t.rests.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="body-sm text-text-subtle">به چیزی وصل نشده.</p>}</section>
            <section aria-label="این‌ها بر آن تکیه دارند"><h3 className="label text-text-default">این‌ها بر آن تکیه دارند</h3>{t.affects.length ? <ul className="body-sm list-inside list-disc text-text-default">{t.affects.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="body-sm text-text-subtle">چیزی به آن وصل نشده.</p>}</section>
            {t.ifApproved.length > 0 && <section aria-label="اگر تأیید شود" className="sm:col-span-2"><h3 className="label text-text-default">با تأیید این، این‌ها بازبینی می‌خواهند</h3><ul className="body-sm list-inside list-disc text-text-default">{t.ifApproved.map((x) => <li key={x}>{x}</li>)}</ul></section>}
          </div>
        );
      })()}
      {sheet && !compact && toolbar}

      <input ref={fileInput} type="file" accept=".canvas,application/json" className="sr-only" aria-label="انتخاب فایل بوم" tabIndex={-1} onChange={(e) => void importCanvas(e.target.files?.[0])} />

      {mode === 'thinking' && (
        <Dialog open={!!bringing} onClose={() => setBringing(null)} size="md" title={bringing === 'basis' ? 'آوردن کارت مبنا به بوم' : 'آوردن یادداشت به بوم'}
          description={bringing === 'basis' ? 'خودِ کارت مبنا است، نه کپی.' : 'خودِ یادداشت است، نه کپی.'}
          footer={<><Button variant="ghost" data-cancel onClick={() => setBringing(null)}>انصراف</Button><Button variant="primary" loading={busy} disabled={!ticked.length} onClick={() => { setBusy(true); void bring(bringing === 'basis' ? { objects: ticked } : { notes: ticked }).finally(() => setBusy(false)); }}>گذاشتن روی بوم</Button></>}>
          <TruthList mode="multi" nodes={p.nodes} selected={ticked} onToggle={(id) => setTicked((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]))} autoFocus
            ownLines={bringing === 'notes'} label={bringing === 'basis' ? 'کارت‌های مبنا' : 'یادداشت‌ها'} empty={bringing === 'basis' ? 'کارتی از مبنا نیست که روی بوم نباشد.' : 'یادداشتی نیست که روی بوم نباشد.'}
            items={bringing === 'basis' ? p.objects.filter((o) => isActiveContext(o) && o.status === 'Confirmed' && !o.sample && !placedIds.has(o.id)) : toBring.map((n) => ({ id: n.id, nodeId: n.nodeId, ...lineAndRest(n.content) }))} />
        </Dialog>
      )}

      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} size="sm" title="میان‌برهای بوم">
        <dl className="flex flex-col gap-stack-sm">{SHORTCUTS.map(([k, v]) => <div key={k} className="flex items-start justify-between gap-inline-md"><dt className="label text-text-default"><kbd>{k}</kbd></dt><dd className="body-sm text-text-subtle">{v}</dd></div>)}</dl>
      </Dialog>

      <Dialog
        open={!!pending} onClose={() => setPending(null)} size="sm" title={pending?.kind === 'accept' ? 'تأیید این مورد؟' : 'برگرداندن مورد تأییدشده'}
        footer={<><Button variant="ghost" data-cancel onClick={() => setPending(null)}>انصراف</Button><Button variant="primary" loading={busy} onClick={confirmPending}>{pending?.kind === 'accept' ? 'تأیید' : 'برگرداندن'}</Button></>}
      >
        {pending && (
          <div className="flex flex-col gap-stack-md">
            <p className="body text-text-default">{pending.kind === 'accept' ? `«${pending.title}» به مبنا می‌رود و در خروجی‌ها می‌آید.` : `«${pending.title}» دیگر در مبنا نیست و در خروجی‌های بعدی نمی‌آید.`}</p>
            {pending.kind === 'accept' && objectById.get(pending.payload.objectId) && <WaitingAside item={objectById.get(pending.payload.objectId)!} objects={p.objects} nodes={p.nodes} relationships={p.relationships} />}
            <TextField label="دلیل (اختیاری)" hint="در تاریخچه ثبت می‌شود، نه در متن." value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
      </Dialog>

      <ConnectDialog open={!!connect} from={connect ? objectById.get(connect.fromId)?.title : undefined} to={connect ? objectById.get(connect.toId)?.title : undefined} options={connectOpts} busy={busy} onClose={() => { setConnect(null); setConnectFrom(null); }} onConfirm={(o, why) => void confirmConnect(o, why)} />

      <Dialog open={!!frameDlg} onClose={() => setFrameDlg(null)} size="sm" title="جابه‌جا کردن یک بخش" description="همهٔ کارت‌های بخش با هم می‌روند.">
        {frameDlg && (() => {
          const f = frames.find((x) => x.key === frameDlg);
          if (!f) return null;
          return (
            <div className="flex flex-col gap-stack-md" data-testid="frame-dialog">
              <Select label="کدام بخش؟" value={frameDlg} onChange={(e) => setFrameDlg(e.target.value)} options={frames.map((x) => ({ value: x.key, label: `${x.label} (${formatNumber(x.ids.length)})` }))} />
              <div className="grid grid-cols-2 gap-inline-sm">
                <Button variant="secondary" onClick={() => moveFrame(f, 160, 0)}>سمت راست</Button>
                <Button variant="secondary" onClick={() => moveFrame(f, -160, 0)}>سمت چپ</Button>
                <Button variant="secondary" onClick={() => moveFrame(f, 0, -120)}>بالاتر</Button>
                <Button variant="secondary" onClick={() => moveFrame(f, 0, 120)}>پایین‌تر</Button>
              </div>
              {frames.length > 1 && <Select label="گذاشتن کنار" value="" onChange={(e) => { const o = frames.find((x) => x.key === e.target.value); if (o) { const d = beside(f, o); moveFrame(f, d.dx, d.dy); } }} options={[{ value: '', label: 'یکی را انتخاب کن' }, ...frames.filter((x) => x.nodeId !== f.nodeId).map((x) => ({ value: x.key, label: `${x.label} (${formatNumber(x.ids.length)})` }))]} />}
            </div>
          );
        })()}
      </Dialog>

      {moveTo && <ChangeSectionDialog nodes={p.nodes} from={moveTo.nodeId ?? ''} description="فقط بخش عوض می‌شود، نه جای کارت." onClose={() => setMoveTo(null)} onMove={(nodeId) => changeSection(moveTo, nodeId)} onCreateSection={p.thoughtActs.onCreateSection} />}

      <Dialog open={!!fromItems} onClose={busy ? undefined : () => setFromItems(null)} dirty={Boolean(fromItems?.label.trim())} size="sm" title={`ساخت بخش از ${formatNumber(picked.length)} مورد`}
        description="متن موردها دست نمی‌خورد."
        footer={<><Button variant="ghost" data-cancel onClick={() => setFromItems(null)}>انصراف</Button><Button variant="primary" disabled={!fromItems?.label.trim() || picked.length === 0} loading={busy} onClick={async () => {
          if (!fromItems || !p.onSectionFromItems) return;
          setBusy(true);
          try {
            const ok = await p.onSectionFromItems({ label: fromItems.label.trim(), ...(fromItems.parentId ? { parentId: fromItems.parentId } : {}), notes: picked.flatMap((i) => (i.noteId ? [i.noteId] : [])), thoughts: picked.flatMap((i) => (i.thoughtId ? [i.thoughtId] : [])), objects: picked.flatMap((i) => (i.objectId ? [i.objectId] : [])) });
            if (ok) { setFromItems(null); clearSelection(); }
          } finally { setBusy(false); }
        }}>ساخت بخش</Button></>}>
        {fromItems && (
          <div className="flex flex-col gap-stack-sm">
            <TextField label="نام بخش" required autoFocus value={fromItems.label} onChange={(e) => setFromItems({ ...fromItems, label: e.target.value })} />
            <NodePickerField label="زیر کدام بخش" nodes={p.nodes} value={fromItems.parentId} onChange={(v) => setFromItems({ ...fromItems, parentId: v })} extra={[{ value: '', label: 'بخش اصلی تازه' }]} />
            <ul className="body-sm flex max-h-overlay-xs flex-col gap-stack-xs overflow-y-auto overscroll-contain text-text-subtle" aria-label="موارد انتخاب‌شده">{picked.map((i) => <li key={i.id}>{i.label}</li>)}</ul>
          </div>
        )}
      </Dialog>

      <Dialog open={!!newNote} onClose={busy ? undefined : () => setNewNote(null)} dirty={Boolean(newNote?.content.trim())} size="sm" title="یادداشت آزاد روی بوم"
        footer={<><Button variant="ghost" data-cancel onClick={() => setNewNote(null)}>انصراف</Button><Button variant="primary" disabled={!newNote?.content.trim()} loading={busy} onClick={async () => { if (!newNote) return; setBusy(true); try { await clearOnceSaved(() => p.onCreateNote({ content: newNote.content.trim(), x: newNote.x, y: newNote.y, nodeId: newNote.nodeId }), () => { setNewNote(null); setLayout('free'); }); } finally { setBusy(false); } }}>ذخیره</Button></>}>
        {newNote && (
          <div className="flex flex-col gap-stack-md">
            <Textarea label="یادداشت خام" rows={4} value={newNote.content} onChange={(e) => setNewNote({ ...newNote, content: e.target.value })} hint="کنار یادداشت‌های «فکر» هم هست. ایده، سؤال یا فرض: «افزودن فکر»." />
            <NodePickerField label="به کدام بخش مربوط است؟" nodes={p.nodes} value={newNote.nodeId} onChange={(v) => setNewNote({ ...newNote, nodeId: v })} />
          </div>
        )}
      </Dialog>

      <Dialog open={!!toKnowledge} onClose={() => setToKnowledge(null)} size="sm" title={ACTS.toBasis.label}>
        {toKnowledge && (
          <div className="flex flex-col gap-stack-md">
            {toKnowledge.noteId && <p className="body text-text-default">{toKnowledge.thought ? 'یادداشتش روی بوم می‌ماند.' : 'یادداشت هم می‌ماند.'}</p>}
            <div className="flex flex-wrap gap-inline-xs">{(toKnowledge.thought ? promotionTypesForThought(toKnowledge.thought.kind) : KIND_ORDER).map((t) => [t, `${kindWord(t)}${asksFirst(t, toKnowledge.thought ?? p.notes.find((n) => n.id === toKnowledge.noteId)) ? '…' : ''}`] as const).map(([t, label]) => <Button key={t} size="sm" variant="secondary" onClick={async () => { const it = toKnowledge; setToKnowledge(null); if (it.thought) await p.onThoughtToKnowledge(it.thought, t); else if (it.noteId) await p.onNoteToKnowledge(it.noteId, t); }}>{label}</Button>)}</div>
          </div>
        )}
      </Dialog>
      {thoughtDialogs}
    </div>
  );
  // full screen is an in-app layer rendered at the end of <body>: no ancestor can clip it or change what «fixed» means
  return fullscreen ? createPortal(body, document.body) : body;
};
