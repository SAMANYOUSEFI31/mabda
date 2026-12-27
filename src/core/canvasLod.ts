/**
 * Semantic zoom of the canvas (docs/decisions §۵۰). Every range is defined by what can be READ on screen, in CSS pixels, so the
 * same rule holds on every device; only the stage size (fit-all, the card's share of the width) differs between devices.
 *   far  — a card no longer holds two lines of its title: one line of it is left, under the section frames' names and counts (with
 *          hundreds in view, clusters with a count). The overview never gets here: it has a list of its rows
 *          instead, one step past OVERVIEW_FLOOR
 *   mid  — the card's marks and title, counter-scaled so they read at about their natural size on screen (never under
 *          MIN_SCREEN_TEXT); as many title lines as the card holds; below MID_MARKS_FROM the title alone; the summary waits for «near»
 *   near — the whole card at its natural size: marks, title, a short summary. The full text is in «جزئیات», never on the card
 * Edges follow the same rule: far draws only the emphasized ones. Pure.
 */

export type Lod = 'far' | 'mid' | 'near';
/** the smallest text the canvas ever draws, in screen px (the design system's caption size is the floor for readable text) */
export const MIN_SCREEN_TEXT = 13;
/** a card title's natural size (body-sm) */
export const TITLE_PX = 14;
/**
 * From here a card (120 high) holds TWO lines of its title at MIN_SCREEN_TEXT, about four words: enough to tell which thought it is.
 * Below it one line of a word or two remains, a hint, better than a blank shape, but no longer the level to land on (§۱۲۲).
 */
export const LOD_FAR_BELOW = 0.35;
/** the overview's board stops here: one step further out its list of rows says more than cards under 100px wide (§۵۰) */
export const OVERVIEW_FLOOR = 0.45;
/** from here the card drawn as itself reads: its 14px title is ≥ 12.6px and its 12px chips ≥ 11px on screen */
export const LOD_NEAR_FROM = 0.9;
/** in «mid», from here the marks (type, status, red line) still fit above a title line once the card's content is counter-scaled, and
 *  a 40px control drawn on the board is still a 24px target (WCAG 2.5.8); nearer out neither the marks nor the controls are drawn */
export const MID_MARKS_FROM = 0.6;
/**
 * The first view of every board, on every device (§۵۰, §۱۲۲): the widest view in which every card still shows its marks
 * (type, «پیشنهاد», red line: a proposal must never read as a fact) AND two lines of title. Below it a title loses its second line
 * (0.6) or its marks (under MID_MARKS_FROM); above it fewer columns fit, and the question of this view is how columns connect.
 */
export const FIRST_VIEW_K = 0.65;
/** zoomed out further than this, a card (55px) is too narrow for one word of its title */
export const FAR_MIN_K = 0.25;
/** zoomed in past this the card only grows: its title is ~18px (comfortable reading) and no new information appears */
export const ZOOM_MAX = 1.25;

export function lodOf(k: number): Lod {
  return k < LOD_FAR_BELOW ? 'far' : k >= LOD_NEAR_FROM ? 'near' : 'mid';
}
export const LOD_FA: Record<Lod, string> = { far: 'دور', mid: 'متوسط', near: 'نزدیک' };

/** how much text inside the stage is enlarged at zoom k so it reads at MIN_SCREEN_TEXT or more (1 = natural size) */
export const readableScale = (k: number, natural = TITLE_PX): number => Math.max(1, MIN_SCREEN_TEXT / (natural * Math.max(k, 0.01)));
/** stage-px font size of text that must stay readable at zoom k: its natural size, or larger so it never reads under MIN_SCREEN_TEXT */
export const readablePx = (k: number, natural = TITLE_PX): number => Math.max(natural, MIN_SCREEN_TEXT / Math.max(k, 0.01));
/** a card title's line height while its content is counter-scaled: a line or two of a name, not a paragraph (the frame names' too) */
export const TITLE_LEADING = 1.4;
/** how many lines of that text fit in `room` stage px, between 1 and `most` */
export const linesThatFit = (room: number, px: number, most = 3): number => Math.max(1, Math.min(most, Math.floor(room / (px * TITLE_LEADING) + 1e-9)));

/**
 * «mid»: the card's content is counter-scaled (CSS zoom `s`) so its marks and title read at about their natural size on screen; the
 * title gets as many lines as the card still holds (`h` = card height in stage px; 16 = its padding, 30 = the marks row).
 */
export const midLayout = (k: number, h: number, marks: boolean) => {
  const s = readableScale(k);
  const room = (h - 16) / s - (marks ? 30 : 0);
  return { s, lines: linesThatFit(room, TITLE_PX) };
};

export interface ZoomRange { min: number; max: number; fit: number }
/**
 * The zoom range of a stage, from what each end is for:
 *  · out: to see the whole shape. Past «everything fits» nothing new appears, and past FAR_MIN_K the far summaries no longer fit, so
 *    the floor is a little under fit-all, never under FAR_MIN_K, and never above the near level (a small board can still step back);
 *  · in: to read a card. Past ZOOM_MAX nothing new appears; and a card wider than 60% of the stage hides where its lines go, so on a
 *    narrow stage (a phone) the ceiling is lower, never under 1 (the natural size).
 */
export function zoomRange(o: { stageW: number; stageH: number; contentW: number; contentH: number; cardW: number }): ZoomRange {
  const fit = Math.min((o.stageW - 32) / Math.max(o.contentW, 1), (o.stageH - 32) / Math.max(o.contentH, 1));
  const min = Math.min(LOD_NEAR_FROM, Math.max(FAR_MIN_K, fit * 0.9));
  const max = Math.min(ZOOM_MAX, Math.max(1, (0.6 * o.stageW) / o.cardW));
  return { min, max, fit };
}

/**
 * «متناسب‌سازی»: the whole board, when the whole can be seen. Two things never cost the cards their two-line names (§۱۲۲):
 *  · the tail of the column of things not arranged yet. Their place says nothing, and one long column of them shrank the board she
 *    did arrange: it runs off the bottom (its head says how many) down to where names read;
 *  · a board too large to be seen whole even at the floor: giving up the names there would not buy the whole.
 * `arrangedH`: the height of what she arranged (the content's, when nothing waits).
 */
export function fitZoom(o: { stageW: number; stageH: number; contentW: number; contentH: number; arrangedH?: number }): number {
  const at = (h: number) => Math.min((o.stageW - 32) / Math.max(o.contentW, 1), (o.stageH - 32) / Math.max(h, 1));
  const whole = at(o.contentH), arranged = at(Math.min(o.arrangedH ?? o.contentH, o.contentH));
  if (whole >= LOD_FAR_BELOW) return Math.min(1, whole);
  return arranged >= FAR_MIN_K && arranged < LOD_FAR_BELOW ? arranged : LOD_FAR_BELOW;
}

export interface CardBox { x: number; y: number; w: number; h: number }
/** how far a screen point is from a card drawn at view `v` (0 inside it), and the card's point nearest to it */
const nearestOn = (b: CardBox, v: { x: number; y: number; k: number }, cx: number, cy: number) => {
  const x = Math.min(Math.max(cx, v.x + b.x * v.k), v.x + (b.x + b.w) * v.k);
  const y = Math.min(Math.max(cy, v.y + b.y * v.k), v.y + (b.y + b.h) * v.k);
  return { x, y, d: Math.hypot(x - cx, y - cy) };
};
export const isOnStage = (b: CardBox, v: { x: number; y: number; k: number }, w: number, h: number): boolean =>
  v.x + (b.x + b.w) * v.k > 0 && v.x + b.x * v.k < w && v.y + (b.y + b.h) * v.k > 0 && v.y + b.y * v.k < h;
/** the card nearest to a screen point */
export function nearestCard<T extends CardBox>(cards: T[], v: { x: number; y: number; k: number }, cx: number, cy: number): T | undefined {
  let best: T | undefined, d = Infinity;
  for (const b of cards) { const n = nearestOn(b, v, cx, cy).d; if (n < d) { d = n; best = b; } }
  return best;
}

/**
 * Zoom without a pointer (a button, a key, a menu row). A wheel or a pinch says WHERE it zooms; a button does not, and taking the
 * stage's middle zoomed into bare board whenever the cards were elsewhere (after «متناسب‌سازی», which starts at the top and the start
 * edge, four presses emptied the stage). So it zooms on a card: the selected one if it is in sight, else the one nearest the middle.
 * With a card under the middle nothing moves but the scale; else, zooming in, the card comes to the middle, so the empty part never
 * grows into the view. The card stays whole on the stage while it fits there. `w`, `h`: the part of the stage nothing covers.
 * `startX`: a board read from its start edge beside pinned names (the overview). While the view stands at that start it stays there at
 * every zoom: going around the middle slid the first column under the row names and off the edge, and on a phone that is the column
 * the rows begin with. A view she moved away from the start, or a selected card, is followed instead.
 */
export function zoomOnCard(v: { x: number; y: number; k: number }, k: number, o: { cards: CardBox[]; selected?: CardBox[]; w: number; h: number; startX?: (k: number) => number }): { x: number; y: number; k: number } {
  const cx = o.w / 2, cy = o.h / 2, room = 16;
  const inSight = (o.selected ?? []).filter((b) => isOnStage(b, v, o.w, o.h));
  // the pan limit may hold a small board a few px off its start
  const pinned = !inSight.length && o.startX && Math.abs(v.x - o.startX(v.k)) <= 12 ? o.startX(k) : undefined;
  // pinned: only cards whole in the width that will be in view can hold the middle
  const inWidth = pinned === undefined ? [] : o.cards.filter((b) => pinned + b.x * k >= 0 && pinned + (b.x + b.w) * k <= o.w);
  const card = nearestCard(inSight.length ? inSight : inWidth.length ? inWidth : o.cards, v, cx, cy);
  const near = card ? nearestOn(card, v, cx, cy) : { x: cx, y: cy, d: 0 };
  const r = k / v.k;
  // per axis: a card under the middle keeps its place there; else, in: its centre comes to the middle; out: it stays where it is, or
  // stepping back would carry the board down the stage
  const along = (pos: number, mid: number, at: number, from: number, size: number) => {
    if (r <= 1 || near.d === 0 || !card) return at - (at - pos) * r;
    return at === mid ? mid - (mid - pos) * r : mid - (from + size / 2) * k;
  };
  const next = { k, x: pinned ?? along(v.x, cx, near.x, card?.x ?? 0, card?.w ?? 0), y: along(v.y, cy, near.y, card?.y ?? 0, card?.h ?? 0) };
  if (!card) return next;
  const whole = (pos: number, from: number, size: number, stage: number) => {
    const a = pos + from * k, len = size * k;
    return len > stage - 2 * room ? pos : pos + Math.min(Math.max(a, room), stage - room - len) - a;
  };
  return { k, x: pinned ?? whole(next.x, card.x, card.w, o.w), y: whole(next.y, card.y, card.h, o.h) };
}

/**
 * Keeps the board on screen: in each axis, a board smaller than the stage stays inside it, and a larger one never leaves more than
 * `margin` px of empty stage at either edge. Zooming out around the stage centre can no longer push the board off to one side.
 * `endInset` is room kept free at the far end of the x axis (the overview's pinned row labels).
 */
/** `bottomInset`: the lower part of the stage covered by a sheet (the phone's details): the board is kept in what stays visible */
export function clampView(v: { x: number; y: number; k: number }, o: { stageW: number; stageH: number; contentW: number; contentH: number; marginX: number; marginY: number; endInset?: number; bottomInset?: number }) {
  const axis = (pos: number, content: number, stage: number, margin: number) => {
    const c = content * v.k;
    const lo = stage - margin - c, hi = margin;
    // smaller than the stage: anywhere inside it; larger: no gap wider than the margin at either edge
    return c <= stage - 2 * margin ? Math.min(Math.max(pos, margin), stage - margin - c) : Math.min(Math.max(pos, lo), hi);
  };
  return { k: v.k, x: axis(v.x, o.contentW, o.stageW - (o.endInset ?? 0), o.marginX), y: axis(v.y, o.contentH, o.stageH - (o.bottomInset ?? 0), o.marginY) };
}

/**
 * Where a view starts on the x axis: a board larger than the stage from its start (the right edge), a smaller one in the middle.
 * With labels pinned at the start edge (`endInset` is a number: the room they take beyond the board's own margin there), a small
 * board starts beside them too: in the middle it left an empty band between a row's name and its cards.
 */
export function firstX(stageW: number, contentW: number, endInset: number | null): number {
  const room = stageW - (endInset ?? 0);
  return endInset === null && contentW <= room - 32 ? (room - contentW) / 2 : room - 16 - contentW;
}

export interface Placed { id: string; x: number; y: number; w: number; h: number }
export interface Cluster { id: string; x: number; y: number; count: number; ids: string[] }

/**
 * Far view of a dense area: items whose centres fall into the same screen cell (`cellPx` at zoom `k`) become one cluster
 * with a count; a lone item stays an item (count 1). Cluster positions are the mean of their members, in stage coordinates.
 */
export function clusterItems(items: Placed[], k: number, cellPx = 36): Cluster[] {
  const cell = cellPx / Math.max(k, 0.01);
  const buckets = new Map<string, Placed[]>();
  for (const it of items) {
    const key = `${Math.floor((it.x + it.w / 2) / cell)}:${Math.floor((it.y + it.h / 2) / cell)}`;
    const list = buckets.get(key);
    if (list) list.push(it); else buckets.set(key, [it]);
  }
  return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => ({
    id: list.length === 1 ? list[0].id : `cluster:${key}`,
    x: list.reduce((s, i) => s + i.x + i.w / 2, 0) / list.length,
    y: list.reduce((s, i) => s + i.y + i.h / 2, 0) / list.length,
    count: list.length,
    ids: list.map((i) => i.id).sort(),
  }));
}

/** how many edges are drawn at a level of detail (the emphasized ones always are) */
export const edgeBudget = (lod: Lod): number => (lod === 'far' ? 0 : lod === 'mid' ? 600 : 1200);
