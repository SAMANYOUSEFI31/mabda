/**
 * The canvas scene: ONE shape for the three layouts of the unified «بوم», built from the models that already exist
 * (swimlane, lineage, and stored positions for «آزاد»). Pure — the view only draws a scene.
 *
 *  · items  — cards (object, node summary, asset, asset cluster, free note) with a fixed anatomy: type icon, title,
 *             status chip, small badges (review, expired, global reach; an assumption lives in «فکر», §۵۸)
 *  · boxes  — what the grouping looks like: domain boxes, board columns/rows (they carry no order unless the layout says so)
 *  · edges  — typed, always drawn from the INFLUENCER to the influenced
 * Nothing is stored here: a layout and its options are a changeable view.
 */

import { nowDate } from './clock';
import type { ContextObject, ContextRelationship, GeneratedDeliverable, Note, TreeNode } from '../types';
import type { CanvasItem } from '../types/state';
import { CARD_H as BOARD_CARD_H, CARD_W as BOARD_CARD_W } from './canvasModel';
import type { BoardColumns, BoardRows } from './canvasModel';
import { isProposal, isActiveContext } from './contextStatus';
import { isSingleThought } from './thinkingMarkers';
import { closedIn, standing } from './boardPlaces';
import { holdsQuestion, keepsThoughtsOnly } from './noteRecord';
import type { NoteThinkingItem } from './thinkingMarkers';
import { openThoughts } from './thinkingSpace';
import { EDGE_LABEL } from './sceneEdges';
import type { EdgeKind } from './sceneEdges';

export type CanvasLayout = 'free' | 'overview' | 'lineage';
export const LAYOUT_FA: Record<CanvasLayout, string> = { free: 'آزاد', overview: 'نمای کلی', lineage: 'دور یک مورد' };
/** the one-sentence answer each layout gives (shown as «این چیست؟») */
export const LAYOUT_ABOUT: Record<CanvasLayout, { question: string; what: string }> = {
  overview: { question: 'همه چطور به هم وصل‌اند؟', what: 'هر ردیف یک بخش، هر خط یک وابستگی ثبت‌شده. دور: خلاصهٔ ردیف‌ها؛ نزدیک: کارت‌ها.' },
  lineage: { question: 'به چه تکیه دارد، روی چه اثر دارد؟', what: 'این مورد وسط؛ تکیه‌گاه‌ها سمت شروع، اثرپذیرها سمت پایان.' },
  free: { question: 'فکر کردن، پیش از ساختار.', what: 'فکر، یادداشت و کارت را هر جا بگذار. تا «به مبنا» را نزنی، فکر فکر می‌ماند.' },
};
export const EDGE_ABOUT: Record<EdgeKind, string> = {
  dependency: 'ته پیکان عوض شود، سرِ آن بازبینی می‌خواهد.',
  lineage: 'مبنا عوض شود، خروجی قدیمی می‌شود.',
  supersedes: 'ته پیکان جای سرش را گرفته؛ قبلی در تاریخچه می‌ماند.',
};

export const NOTE_W = 220;
export const NOTE_H = 120;

export type SceneItemKind = 'object' | 'node' | 'asset' | 'assets' | 'note';
export interface SceneItem {
  id: string;
  kind: SceneItemKind;
  label: string;
  /** a short extract (shown at the near zoom level) */
  summary?: string;
  x: number; y: number; w: number; h: number;
  objectId?: string; nodeId?: string; assetId?: string; noteId?: string;
  /** a tray card for an open thought whose note is gone (display only: there is no note to place) */
  thoughtId?: string;
  /** the open thought this card IS (its note holds nothing else, or is gone): named by its kind, edited and sent to «مبنا» as that thought */
  thought?: NoteThinkingItem;
  /** a note that holds open thoughts among other words, or several of them: how many */
  thoughtCount?: number;
  /** several thoughts written together, no note (§۱۰۶): the card says «۲ فکر» */
  thoughtsOnly?: boolean;
  /** one of them is an open question or decision: they go to «مبنا» one by one, not as this card (§۱۷۲) */
  asks?: boolean;
  /** an item of «مبنا» standing where the thought it came from stood: the row whose place it holds (§۱۷۳) */
  standsAt?: string;
  type?: ContextObject['type'];
  status?: ContextObject['status'];
  /** badges */
  review?: boolean; expired?: boolean; global?: boolean; sample?: boolean;
  /** not approved yet (a suggestion or a «needs review»): only drawn when «نشان بده چه در راه است» is on */
  pending?: boolean;
  /** a cycle of dependencies: these are decided together (the same id for every member) */
  together?: string;
  /** the overview row (a tree node id) the card sits in */
  rowId?: string;
  /** lineage: what the pending center would put in need of a review if it were approved (a what-if, not a state) */
  ifApproved?: boolean;
  /** lineage: how far from the center (0 = the center; negative = it rests on; positive = it affects) */
  depthFrom?: number;
  /** thinking canvas: not placed yet — shown in the «تازه‌ها» tray until she drags it somewhere */
  unplaced?: boolean;
  facet?: string;
  count?: number;
  expanded?: boolean;
  /** board: the status column (for the move rules) */
  lane?: 'thinking' | 'confirmed';
}
export interface SceneBox { id: string; kind: 'group' | 'column' | 'row' | 'zone'; label: string; depth: number; x: number; y: number; w: number; h: number; nodeId?: string; count?: number; expanded?: boolean; hint?: string }
export interface SceneEdge { id: string; kind: EdgeKind; label: string; /** one end is not approved yet: a suggested relation — it becomes real by itself when that end is approved */ pending?: boolean; /** the one that acts */ influencer: string; /** the one that is acted on */ influenced: string; count: number; /** a direct link that adds nothing: the same reach goes through another card — drawn quieter, never hidden */ redundant?: boolean }
export interface Scene { /** free: the height of what she arranged, when things not arranged yet stand beside it */ arrangedHeight?: number; /** lineage: the levels around the center and the what-if list */ lineage?: import('./lineage').Lineage; /** overview: the rows with their counters, the lines between rows and the layer count */ overview?: import('./swimlane').OverviewData; /** board: the ordered object ids of every cell (`column|row`) — what an undo of a move restores */ cells?: Record<string, string[]>; layout: CanvasLayout; items: SceneItem[]; boxes: SceneBox[]; edges: SceneEdge[]; width: number; height: number; summary: { objects: number; assets: number; notes: number; /** cards that are a thought, counted apart from the notes */ thoughts?: number }; /** the board's column / row kinds (display only unless columns = status) */ board?: { columns: BoardColumns; rows: BoardRows } }

export interface SceneInput {
  nodes: TreeNode[];
  objects: ContextObject[];
  relationships: ContextRelationship[];
  deliverables: GeneratedDeliverable[];
  notes: Note[];
  /** the stored Thoughts (what the thinking space lists); the tray and the overview rows read them, not the note lines */
  thoughts?: NoteThinkingItem[];
  /** stored positions: decision-board ranks and free-zone x/y */
  canvas: { decisions: CanvasItem[]; free: CanvasItem[] };
  reviewIds: Set<string>;
  staleAssetIds: Set<string>;
  now?: Date;
}
export interface SceneOptions {
  /** relations: show assets / replaced objects / the domain boxes; expanded nodes (default: automatic) */
  showAssets?: boolean; includeHistory?: boolean; boxes?: boolean; expanded?: Set<string>;
  /** board */
  columns?: BoardColumns; rows?: BoardRows;
  /** keep only what needs a review (a filter, not a column) */
  onlyReview?: boolean;
  /** relations («بوم حقیقت»): the map shows only what is approved; with this on, suggestions and what needs a look appear too — drawn faint, so their effect is seen BEFORE a yes */
  showPending?: boolean;
  /** lineage: the card in the middle and how many steps */
  centerId?: string; depth?: number;
  /** overview: the items the page's «فیلترها» leave; sections opened beyond the first two levels; the user's row order; «inside a section» */
  keep?: ReadonlySet<string>; rowsBy?: 'domain' | 'facet'; opened?: Set<string>; rowOrder?: string[]; scopeNodeId?: string;
  /** free («بوم فکر»): also show what has no place yet — open thoughts and suggestions — in a «تازه‌ها» tray */
  tray?: boolean;
}

/** a relation with an end that is not approved yet (a suggestion): a suggested relation, not truth */
export const isPendingRelation = (r: { sourceId: string; targetId: string }, byId: Map<string, Pick<ContextObject, 'status'>>): boolean => {
  const bad = (id: string) => { const o = byId.get(id); return !!o && isProposal(o); };
  return bad(r.sourceId) || bad(r.targetId);
};

import { badges, extract, noteCardLabel } from './sceneParts';
import { buildOverviewScene } from './swimlane';
import { buildLineageScene } from './lineage';

/** what editing a card starts from: the whole text, never the card's extract (saving the extract cut the note; §۹۳) */
export const cardEditText = (item: SceneItem, notes: Pick<Note, 'id' | 'content'>[]): string => item.thought?.text ?? notes.find((n) => n.id === item.noteId)?.content ?? '';

export function buildScene(layout: CanvasLayout, input: SceneInput, opts: SceneOptions = {}): Scene {
  const now = input.now ?? nowDate();
  const byId = new Map(input.objects.map((o) => [o.id, o]));

  if (layout === 'lineage') return buildLineageScene({ objects: input.objects, relationships: input.relationships, reviewIds: input.reviewIds, now }, { centerId: opts.centerId ?? '', depth: opts.depth, showPending: opts.showPending });
  if (layout === 'overview') return buildOverviewScene(input, { showPending: opts.showPending, onlyReview: opts.onlyReview, keep: opts.keep, opened: opts.opened, rowOrder: opts.rowOrder, scopeNodeId: opts.scopeNodeId, rowsBy: opts.rowsBy });

  // free: notes and cards placed by the user, at the positions she stored (display only; nothing reads x / y)
  const items: SceneItem[] = [];
  // the open Thoughts, the same list as «فکر»; a note that is exactly one of them is drawn as that thought (§۹۳)
  const open = openThoughts({ thoughts: input.thoughts, notes: input.notes, objects: input.objects });
  const stored = (input.thoughts ?? []).map((t) => ({ sourceNoteId: t.noteId, sourceLineKey: t.sourceLineKey, sourceState: t.sourceState, kind: t.kind, status: t.status, resolvedObjectId: t.resolvedObjectId }));
  const thoughtOf = (n: Note) => (isSingleThought(n.content) ? open.find((t) => t.noteId === n.id && !t.sourceState) : undefined);
  const noteCard = (n: Note) => { const t = thoughtOf(n); const text = t?.text ?? n.content; const held = open.filter((x) => x.noteId === n.id && !x.sourceState).length; return { label: noteCardLabel(text), summary: extract(text, 400), noteId: n.id, nodeId: n.nodeId, ...(t ? { thought: t } : held ? { thoughtCount: held, ...(keepsThoughtsOnly(n, stored) ? { thoughtsOnly: true, ...(holdsQuestion(n, stored) ? { asks: true } : {}) } : {}) } : {}) }; };
  const place = (o: ContextObject, i: CanvasItem, standsAt?: string) => { if (!opts.onlyReview || input.reviewIds.has(o.id)) items.push({ id: `o:${o.id}`, kind: 'object', label: o.title, summary: extract(o.content), x: i.x ?? 0, y: i.y ?? 0, w: BOARD_CARD_W, h: BOARD_CARD_H, objectId: o.id, nodeId: o.nodeId, type: o.type, status: o.status, ...(standsAt ? { standsAt } : {}), ...badges(o, input.reviewIds.has(o.id), now) }); };
  for (const i of input.canvas.free) {
    if (i.itemRef.startsWith('note:')) {
      const note = input.notes.find((n) => `note:${n.id}` === i.itemRef);
      if (note && !closedIn(note, stored)) items.push({ id: i.itemRef, kind: 'note', ...noteCard(note), x: i.x ?? 0, y: i.y ?? 0, w: NOTE_W, h: NOTE_H });
    } else if (i.itemRef.startsWith('obj:')) {
      const o = byId.get(i.itemRef.slice(4));
      if (o) place(o, i);
    }
  }
  // what a closed thought became stands where the thought stood, unless she gave it a place of its own (§۱۷۳)
  for (const [id, [noteId]] of standing(input.notes, stored, input.objects, input.canvas.free)) {
    if (!input.canvas.free.some((i) => i.itemRef === `obj:${id}`)) place(byId.get(id)!, input.canvas.free.find((i) => i.itemRef === `note:${noteId}`)!, noteId);
  }
  for (const it of items) if (it.objectId) { const o = byId.get(it.objectId); if (o && isProposal(o)) it.pending = true; }
  const boxes: SceneBox[] = [];
  let arrangedHeight: number | undefined;
  if (opts.tray) {
    // what has no place yet and is NOT truth yet: suggestions and notes holding an open thought (what the tray's own hint says), in
    // one column after everything placed. A truth that needs a look is truth: it was here by its stored «Needs Review» only, a second
    // «قدیمی» (§۷۰ has one); it is decided in the list's «منتظر تو», which the canvas names and opens (§۷۶)
    const placedObj = new Set(items.map((i) => i.objectId).filter(Boolean));
    const placedNote = new Set(items.map((i) => i.noteId).filter(Boolean));
    const loose: SceneItem[] = [];
    for (const o of input.objects) {
      if (o.status !== 'Proposed' || o.sample || placedObj.has(o.id)) continue;
      if (opts.onlyReview && !input.reviewIds.has(o.id)) continue;
      loose.push({ id: `o:${o.id}`, kind: 'object', label: o.title, summary: extract(o.content), x: 0, y: 0, w: BOARD_CARD_W, h: BOARD_CARD_H, objectId: o.id, nodeId: o.nodeId, type: o.type, status: o.status, pending: true, unplaced: true, ...badges(o, input.reviewIds.has(o.id), now) });
    }
    const placedNoteIds = new Set(input.canvas.free.filter((i) => i.itemRef.startsWith('note:')).map((i) => i.itemRef.slice(5)));
    // the open Thoughts decide what is here (the same list as the thinking space): a note shows up while it holds one; a thought
    // whose note was deleted has no note to place, so it gets a card of its own (display only)
    const noteIdsWithOpen = new Set(open.map((t) => t.noteId).filter(Boolean));
    const liveNotes = new Set(input.notes.map((n) => n.id));
    for (const n of input.notes) {
      if (placedNote.has(n.id) || placedNoteIds.has(n.id) || !noteIdsWithOpen.has(n.id)) continue;
      loose.push({ id: `note:${n.id}`, kind: 'note', ...noteCard(n), x: 0, y: 0, w: NOTE_W, h: NOTE_H, unplaced: true });
    }
    for (const t of open) {
      if (t.noteId && liveNotes.has(t.noteId)) continue;
      loose.push({ id: `thought:${t.id ?? t.key}`, kind: 'note', label: noteCardLabel(t.text), summary: extract(t.text, 400), x: 0, y: 0, w: NOTE_W, h: NOTE_H, thoughtId: t.id ?? t.key, thought: t, nodeId: t.nodeId, unplaced: true });
    }
    if (loose.length) {
      arrangedHeight = Math.max(0, ...items.map((i) => i.y + i.h + 60));
      const x0 = items.length ? Math.max(...items.map((i) => i.x + i.w)) + 80 : 40;
      let y = 68; // under its name, which keeps 13px on screen at every zoom
      for (const it of loose) { it.x = x0; it.y = y; y += it.h + 24; items.push(it); }
      boxes.push({ id: 'zone:tray', kind: 'zone', label: 'هنوز روی بوم نیامده', count: loose.length, depth: 0, x: x0 - 20, y: 10, w: Math.max(...loose.map((i) => i.w)) + 40, h: y - 10, hint: 'فکرها و پیشنهادهایی که هنوز روی بوم نیستند؛ بکش و هرجا خواستی بگذار.' });
    }
  }
  const present = new Set(items.map((i) => i.objectId));
  const edges: SceneEdge[] = [];
  for (const r of input.relationships) {
    if (r.type !== 'depends_on' || !present.has(r.sourceId) || !present.has(r.targetId)) continue;
    edges.push({ id: `dependency|o:${r.sourceId}|o:${r.targetId}`, kind: 'dependency', label: EDGE_LABEL.dependency, influencer: `o:${r.targetId}`, influenced: `o:${r.sourceId}`, count: 1, ...(isPendingRelation(r, byId) ? { pending: true } : {}) });
  }
  const width = Math.max(960, ...items.map((i) => i.x + i.w + 60));
  const height = Math.max(520, ...items.map((i) => i.y + i.h + 60));
  return { layout, items, boxes, edges, width, height, ...(arrangedHeight !== undefined ? { arrangedHeight } : {}), summary: { objects: items.filter((i) => i.kind === 'object').length, assets: 0, notes: items.filter((i) => i.kind === 'note' && !i.thought).length, thoughts: items.filter((i) => i.thought).length } };
}

/**
 * Keyboard navigation between cards: the nearest card in a direction (up / down / toward the start side / toward the end side).
 * Coordinates are stage coordinates; for RTL the caller maps «start» to the larger x.
 */
export function neighbourInDirection(items: Array<Pick<SceneItem, 'id' | 'x' | 'y' | 'w' | 'h'>>, fromId: string, dir: 'up' | 'down' | 'left' | 'right'): string | undefined {
  const from = items.find((i) => i.id === fromId);
  if (!from) return undefined;
  const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
  let best: { id: string; score: number } | undefined;
  for (const it of items) {
    if (it.id === fromId) continue;
    const dx = it.x + it.w / 2 - cx, dy = it.y + it.h / 2 - cy;
    const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
    if (along <= 1) continue;
    const across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    const score = along + across * 2; // prefer the card that is mostly in line
    if (!best || score < best.score || (score === best.score && it.id < best.id)) best = { id: it.id, score };
  }
  return best?.id;
}
