/**
 * Edge routing for the canvas. Pure.
 *
 * What a drawn line must never do (the three faults of the old map):
 *  · hook — both ends leave from the same side, so two stacked cards got a loop. Here the two FACING sides are chosen:
 *    vertical (bottom → top) for cards stacked on each other, horizontal (end → start) for cards side by side.
 *  · cross a card — every segment is tested against the other cards; if the direct channel is blocked another channel
 *    is tried, and as a last resort the line goes around through a free corridor above or below them.
 *  · sit on another line — edges that share a card side get separate attachment slots, and two edges between the same
 *    pair of cards get separate lanes.
 * The path is orthogonal with rounded corners; `mid` is where a label chip sits and `endDir` the direction of the last
 * segment (the arrow always points INTO the influenced card — callers pass influencer first, influenced second).
 * Coordinates are plain numbers (e = larger x, s = larger y); nothing here knows about RTL.
 */

export interface Rect { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }
export type Side = 'n' | 's' | 'e' | 'w';

export interface RouteOptions {
  /** every other card (the two ends are ignored if they are in the list) */
  obstacles?: Rect[];
  /** parallel edges between the same two cards get lanes … -1, 0, 1 … (spacing apart) */
  lane?: number;
  /** offset of the attachment point along the side of the first / second card */
  slotA?: number;
  slotB?: number;
  /** distance kept from the cards (default 8) */
  clearance?: number;
}
export interface Route {
  sideA: Side;
  sideB: Side;
  start: Pt;
  end: Pt;
  points: Pt[];
  /** SVG path with rounded corners */
  d: string;
  /** a point halfway along the line (label anchor) */
  mid: Pt;
  /** unit direction of the last segment (into the second card) */
  endDir: Pt;
  length: number;
  /** the straight channel was blocked and the line goes around */
  detour: boolean;
}

export const LANE_SPACING = 12;
const STUB = 16;
/**
 * How far out of its card a detour runs before it turns (and how far the «C» corridor stands off), for each lane. Lane −1 goes IN, to
 * 8px: the overview stacks a cell's sub-columns 24px apart (swimlane SUBGAP), and only a corridor under 22px (the cards are inflated
 * by 2) fits between them — 16 + 12 did not, so a second line there fell back to running under the cards (bench B9). Every other lane
 * steps 8px (more than the 6px a corridor needs to count as another one, LANE_SPACING / 2), and the sign counts: the two lines of one
 * pair (lanes −½ and +½) stood off by the same amount and ran on top of each other.
 */
export const standOff = (lane: number): number => (lane >= -1.25 ? Math.max(6, STUB + 8 * lane) : STUB + 8 * Math.abs(lane) + 4);
const CORNER = 12;
const EDGE_MARGIN = 14; // an attachment point keeps this far from the corners of the side

const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const inflate = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
const transposeRect = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });
const transposePt = (p: Pt): Pt => ({ x: p.y, y: p.x });

/** does the axis-aligned segment p→q pass through the interior of r? */
export function segmentHitsRect(p: Pt, q: Pt, r: Rect): boolean {
  const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
  return x1 > r.x && x0 < r.x + r.w && y1 > r.y && y0 < r.y + r.h;
}
export const pathHitsAny = (pts: Pt[], rects: Rect[]): boolean => {
  for (let i = 0; i < pts.length - 1; i++) for (const r of rects) if (segmentHitsRect(pts[i], pts[i + 1], r)) return true;
  return false;
};

/** which sides face each other */
export function facingSides(a: Rect, b: Rect): [Side, Side] {
  const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const stacked = overlapX > Math.min(a.w, b.w) * 0.25; // share a column
  const beside = overlapY > Math.min(a.h, b.h) * 0.25;  // share a row
  const vertical = (): [Side, Side] => (a.y + a.h / 2 <= b.y + b.h / 2 ? ['s', 'n'] : ['n', 's']);
  const horizontal = (): [Side, Side] => (a.x + a.w / 2 <= b.x + b.w / 2 ? ['e', 'w'] : ['w', 'e']);
  if (stacked && !beside) return vertical();
  if (beside && !stacked) return horizontal();
  if (stacked && beside) return Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? horizontal() : vertical(); // overlapping cards: the longer axis
  // diagonal: leave along the axis with the larger gap, so the line has room for its bend
  const gapX = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const gapY = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  return gapX >= gapY ? horizontal() : vertical();
}

export function attachPoint(r: Rect, side: Side, slot = 0): Pt {
  const clampAlong = (len: number) => Math.max(-len / 2 + EDGE_MARGIN, Math.min(len / 2 - EDGE_MARGIN, slot));
  if (side === 'e') return { x: r.x + r.w, y: r.y + r.h / 2 + clampAlong(r.h) };
  if (side === 'w') return { x: r.x, y: r.y + r.h / 2 + clampAlong(r.h) };
  if (side === 's') return { x: r.x + r.w / 2 + clampAlong(r.w), y: r.y + r.h };
  return { x: r.x + r.w / 2 + clampAlong(r.w), y: r.y };
}

const dedupe = (pts: Pt[]): Pt[] => {
  const out: Pt[] = [];
  for (const p of pts) { const l = out[out.length - 1]; if (!l || Math.abs(l.x - p.x) > 0.01 || Math.abs(l.y - p.y) > 0.01) out.push(p); }
  // drop collinear middle points
  return out.filter((p, i) => {
    if (i === 0 || i === out.length - 1) return true;
    const a = out[i - 1], b = out[i + 1];
    return !((Math.abs(a.x - p.x) < 0.01 && Math.abs(p.x - b.x) < 0.01) || (Math.abs(a.y - p.y) < 0.01 && Math.abs(p.y - b.y) < 0.01));
  });
};

/** the horizontal case: leave `a` through its east or west side, enter `b` through the facing one. Everything else is this, transposed. */
function routeHorizontal(start: Pt, end: Pt, dirOut: 1 | -1, a: Rect, b: Rect, obstacles: Rect[], lane: number, clearance: number): { pts: Pt[]; detour: boolean } {
  const blockers = obstacles.map((o) => inflate(o, 2));
  const ends = [a, b];
  const inside = (p: Pt, r: Rect) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h;
  // a line must not cross another card, and its bends must not sit inside one of its own two cards
  const ok = (pts: Pt[]) => !pathHitsAny(pts, blockers) && !pts.slice(1, -1).some((p) => ends.some((r) => inside(p, r)));
  // the target lies ahead: a single vertical channel between the cards. Two stacked cards of the overview are only 16px apart, so the
  // clearance shrinks to half the gap there; the old «more than twice the clearance» sent them on a detour whose stubs crossed, and
  // the line ran a box back over itself (bench B9)
  const gap = (end.x - start.x) * dirOut;
  const facing = gap > 0;
  if (facing) {
    const c = Math.min(clearance, gap / 2);
    const base = (start.x + end.x) / 2 + lane * LANE_SPACING;
    const lo = Math.min(start.x, end.x) + c, hi = Math.max(start.x, end.x) - c;
    const candidates = [base];
    for (let i = 1; i <= 14; i++) candidates.push(base + i * 14, base - i * 14);
    for (const x of candidates) {
      if (x < lo || x > hi) continue;
      const pts = dedupe([start, { x, y: start.y }, { x, y: end.y }, end]);
      if (ok(pts)) return { pts, detour: false };
    }
  }
  // detour: leave straight out, run through a free corridor above or below everything in the way, come back in
  const out = start.x + dirOut * standOff(lane);
  const inn = end.x - dirOut * standOff(lane);
  const xs = [start.x, end.x, out, inn];
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const span = blockers.filter((r) => r.x + r.w > lo && r.x < hi);
  const top = Math.min(a.y, b.y, ...span.map((r) => r.y)) - 12 - Math.abs(lane) * LANE_SPACING;
  const bottom = Math.max(a.y + a.h, b.y + b.h, ...span.map((r) => r.y + r.h)) + 12 + Math.abs(lane) * LANE_SPACING;
  // stubs that cross (the cards are closer than two stubs) would make the line run back over itself: no detour then
  const crossing = (inn - out) * dirOut < 0 && (end.x - start.x) * dirOut > 0;
  const tries = crossing ? [] : [top, bottom].map((cy) => dedupe([start, { x: out, y: start.y }, { x: out, y: cy }, { x: inn, y: cy }, { x: inn, y: end.y }, end]));
  const length = (pts: Pt[]) => pts.slice(1).reduce((s, p, i) => s + Math.abs(p.x - pts[i].x) + Math.abs(p.y - pts[i].y), 0);
  const valid = tries.filter(ok).sort((p, q) => length(p) - length(q));
  if (valid.length) return { pts: valid[0], detour: true };
  // nothing is clear (a wall of cards): the straight channel anyway, so the edge is at least drawn
  const x = (start.x + end.x) / 2;
  return { pts: dedupe([start, { x, y: start.y }, { x, y: end.y }, end]), detour: true };
}

const lengthOf = (pts: Pt[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
function pointAt(pts: Pt[], at: number): Pt {
  let left = at;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (left <= seg || i === pts.length - 1) { const t = seg === 0 ? 0 : Math.min(1, left / seg); return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }; }
    left -= seg;
  }
  return pts[pts.length - 1];
}
const n2 = (n: number) => Math.round(n * 100) / 100;
/** polyline → SVG path with rounded corners */
export function roundedPath(pts: Pt[], radius = CORNER): string {
  if (pts.length < 2) return '';
  let d = `M ${n2(pts[0].x)} ${n2(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const la = Math.hypot(p.x - a.x, p.y - a.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
    const r = Math.min(radius, la / 2, lb / 2);
    const p0 = { x: p.x + ((a.x - p.x) / la) * r, y: p.y + ((a.y - p.y) / la) * r };
    const p1 = { x: p.x + ((b.x - p.x) / lb) * r, y: p.y + ((b.y - p.y) / lb) * r };
    d += ` L ${n2(p0.x)} ${n2(p0.y)} Q ${n2(p.x)} ${n2(p.y)} ${n2(p1.x)} ${n2(p1.y)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${n2(last.x)} ${n2(last.y)}`;
}

/** the «C» route: out of `a` and into `b` through the same outer side, along a corridor clear of every card between them; the shortest of the given sides, or null */
function hugRoute(a: Rect, b: Rect, sides: Side[], others: Rect[], lane: number, slotA: number, slotB: number): { pts: Pt[]; side: Side } | null {
  const blockers = others.map((o) => inflate(o, 2));
  const gap = standOff(lane);
  let best: { pts: Pt[]; side: Side; len: number } | null = null;
  for (const side of sides) {
    const s = attachPoint(a, side, slotA), e = attachPoint(b, side, slotB);
    const horizontalSide = side === 'e' || side === 'w';
    const dir = side === 'e' || side === 's' ? 1 : -1;
    // the corridor starts just outside both cards and moves outward past whatever its run would cross (a few steps at most)
    let c = dir > 0 ? Math.max(horizontalSide ? Math.max(a.x + a.w, b.x + b.w) : Math.max(a.y + a.h, b.y + b.h)) + gap : (horizontalSide ? Math.min(a.x, b.x) : Math.min(a.y, b.y)) - gap;
    const make = (at: number): Pt[] => (horizontalSide ? [s, { x: at, y: s.y }, { x: at, y: e.y }, e] : [s, { x: s.x, y: at }, { x: e.x, y: at }, e]);
    let pts = make(c);
    for (let i = 0; i < 12; i++) {
      const hit = blockers.find((r) => segmentHitsRect(pts[1], pts[2], r));
      if (!hit) break;
      c = dir > 0 ? (horizontalSide ? hit.x + hit.w : hit.y + hit.h) + gap : (horizontalSide ? hit.x : hit.y) - gap;
      pts = make(c);
    }
    pts = dedupe(pts);
    if (pathHitsAny(pts, blockers)) continue;
    const len = lengthOf(pts);
    if (!best || len < best.len - 0.01) best = { pts, side, len };
  }
  return best && { pts: best.pts, side: best.side };
}

/** the route of ONE line from `a` (the influencer) to `b` (the influenced) */
export function routeEdge(a: Rect, b: Rect, o: RouteOptions = {}): Route {
  const clearance = o.clearance ?? 8;
  // only cards near the two ends matter (keeps a map of thousands of cards fast)
  const reach = 480;
  const bx0 = Math.min(a.x, b.x) - reach, bx1 = Math.max(a.x + a.w, b.x + b.w) + reach, by0 = Math.min(a.y, b.y) - reach, by1 = Math.max(a.y + a.h, b.y + b.h) + reach;
  const others = (o.obstacles ?? []).filter((r) => !same(r, a) && !same(r, b) && r.x + r.w > bx0 && r.x < bx1 && r.y + r.h > by0 && r.y < by1);
  const [sideA, sideB] = facingSides(a, b);
  const lane = o.lane ?? 0;
  const start = attachPoint(a, sideA, o.slotA ?? lane * LANE_SPACING);
  const end = attachPoint(b, sideB, o.slotB ?? lane * LANE_SPACING);
  let pts: Pt[]; let detour: boolean;
  if (sideA === 'e' || sideA === 'w') {
    ({ pts, detour } = routeHorizontal(start, end, sideA === 'e' ? 1 : -1, a, b, others, lane, clearance));
  } else {
    const r = routeHorizontal(transposePt(start), transposePt(end), sideA === 's' ? 1 : -1, transposeRect(a), transposeRect(b), others.map(transposeRect), lane, clearance);
    pts = r.pts.map(transposePt); detour = r.detour;
  }
  let sides: [Side, Side] = [sideA, sideB], ends = { start, end };
  // a wall of cards between the two (a column of stacked cards — the overview puts a section's cards one under the other with a
  // narrow gap): the facing sides have no way through, and the old fallback ran the line straight UNDER every card in between, so it
  // showed only in the gaps («a line that comes and goes»). Then the line leaves and enters by the same OUTER side of both cards and
  // runs in the free corridor beside them (a «C»), the usual answer of orthogonal connectors (draw.io, Visio)
  if (detour && pathHitsAny(pts, others.map((r) => inflate(r, 2)))) {
    const hug = hugRoute(a, b, sideA === 'n' || sideA === 's' ? ['w', 'e'] : ['n', 's'], others, lane, o.slotA ?? 0, o.slotB ?? 0);
    if (hug) { pts = hug.pts; sides = [hug.side, hug.side]; ends = { start: pts[0], end: pts[pts.length - 1] }; }
  }
  const len = lengthOf(pts);
  const last = pts[pts.length - 1], prev = pts[pts.length - 2] ?? pts[0];
  const ll = Math.hypot(last.x - prev.x, last.y - prev.y) || 1;
  return { sideA: sides[0], sideB: sides[1], start: ends.start, end: ends.end, points: pts, d: roundedPath(pts), mid: pointAt(pts, len / 2), endDir: { x: (last.x - prev.x) / ll, y: (last.y - prev.y) / ll }, length: len, detour };
}

export interface RouteEdgeInput { id: string; /** the influencer */ from: string; /** the influenced */ to: string }

/**
 * All lines at once: edges that meet the same side of a card are spread over separate slots (ordered by where the other
 * end is, so they do not cross at the card), and edges between the same two cards get separate lanes.
 */
export function routeEdges(edges: RouteEdgeInput[], rects: Map<string, Rect>, o: { obstacles?: Rect[]; slotSpacing?: number } = {}): Map<string, Route> {
  const router = createRouter(edges, rects, o);
  const out = new Map<string, Route>();
  for (const id of [...router.ids].sort((p, q) => p.localeCompare(q))) out.set(id, router.route(id)!);
  return out;
}

/** the axis-aligned box of a route (its corners only: the rounding stays inside) */
export function routeBounds(r: Route): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of r.points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export const rectsMeet = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** how far a line can leave the box of its two cards: a detour runs through a corridor found among the obstacles within `reach` (480) */
export const DETOUR_REACH = 600;

/**
 * A router over ALL the lines of a board that routes each line only when it is asked for, and then keeps it.
 * Why: the canvas used to route only the lines whose cards were on screen. Two faults followed — a line whose two cards were both
 * off screen vanished even where it crossed the window, and the slots on a card side (shared by every line meeting there) were
 * counted from what happened to be on screen, so a line moved as the board was panned. Here the slots and lanes are counted once
 * from every line, and a route never changes until the board itself does.
 */
export function createRouter(edges: RouteEdgeInput[], rects: Map<string, Rect>, o: { obstacles?: Rect[]; slotSpacing?: number } = {}) {
  const spacing = o.slotSpacing ?? 14;
  const live = edges.filter((e) => rects.has(e.from) && rects.has(e.to) && e.from !== e.to);
  const byId = new Map(live.map((e) => [e.id, e]));
  const bySide = new Map<string, Array<{ id: string; end: 'a' | 'b'; other: Pt }>>();
  for (const e of live) {
    const ra = rects.get(e.from)!, rb = rects.get(e.to)!;
    const [sa, sb] = facingSides(ra, rb);
    const push = (card: string, side: Side, end: 'a' | 'b', other: Rect) => { const k = `${card}|${side}`; let l = bySide.get(k); if (!l) bySide.set(k, (l = [])); l.push({ id: e.id, end, other: { x: other.x + other.w / 2, y: other.y + other.h / 2 } }); };
    push(e.from, sa, 'a', rb); push(e.to, sb, 'b', ra);
  }
  const slotOf = new Map<string, number>();
  for (const [k, list] of bySide) {
    const side = k.slice(k.lastIndexOf('|') + 1) as Side;
    const along = (p: Pt) => (side === 'n' || side === 's' ? p.x : p.y);
    list.sort((p, q) => along(p.other) - along(q.other) || p.id.localeCompare(q.id));
    const card = rects.get(k.slice(0, k.lastIndexOf('|')))!;
    const sideLen = side === 'n' || side === 's' ? card.w : card.h;
    const step = Math.min(spacing, Math.max(4, (sideLen - 2 * EDGE_MARGIN) / Math.max(1, list.length - 1)));
    list.forEach((it, i) => slotOf.set(`${it.id}|${it.end}`, list.length === 1 ? 0 : (i - (list.length - 1) / 2) * step));
  }
  const pair = new Map<string, string[]>();
  for (const e of live) { const k = [e.from, e.to].sort().join('|'); let l = pair.get(k); if (!l) pair.set(k, (l = [])); l.push(e.id); }
  const laneOf = new Map<string, number>();
  for (const ids of pair.values()) ids.sort().forEach((id, i) => laneOf.set(id, ids.length === 1 ? 0 : i - (ids.length - 1) / 2));
  const obstacles = o.obstacles ?? [...rects.values()];
  // a coarse grid over the obstacles: a line only looks at the cards near it (routeEdge's reach), not at every card of the board
  const CELL = 512;
  const grid = new Map<string, Rect[]>();
  for (const r of obstacles) {
    for (let gx = Math.floor(r.x / CELL); gx <= Math.floor((r.x + r.w) / CELL); gx++) for (let gy = Math.floor(r.y / CELL); gy <= Math.floor((r.y + r.h) / CELL); gy++) {
      const k = `${gx},${gy}`; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(r);
    }
  }
  const near = (a: Rect, b: Rect): Rect[] => {
    const x0 = Math.floor((Math.min(a.x, b.x) - 480) / CELL), x1 = Math.floor((Math.max(a.x + a.w, b.x + b.w) + 480) / CELL);
    const y0 = Math.floor((Math.min(a.y, b.y) - 480) / CELL), y1 = Math.floor((Math.max(a.y + a.h, b.y + b.h) + 480) / CELL);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > grid.size) return obstacles;
    const out = new Set<Rect>();
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) for (const r of grid.get(`${gx},${gy}`) ?? []) out.add(r);
    return [...out];
  };
  const route1 = (e: RouteEdgeInput, lane = laneOf.get(e.id) ?? 0) => { const a = rects.get(e.from)!, b = rects.get(e.to)!; return routeEdge(a, b, { obstacles: near(a, b), lane, slotA: slotOf.get(`${e.id}|a`), slotB: slotOf.get(`${e.id}|b`) }); };
  // detours of DIFFERENT pairs can pick the same corridor around the same obstacles: one line on top of another hides which card
  // goes where. Each detour that would run along a corridor already taken moves one lane further out (a few tries at most).
  // (indexed by the corridor's coordinate, so checking a run looks at the few runs near it, not at every detour of the board)
  type Run = { horizontal: boolean; at: number; lo: number; hi: number };
  const taken = new Map<string, Run[]>();
  const bucket = (h: boolean, at: number) => `${h ? 'h' : 'v'}${Math.floor(at / LANE_SPACING)}`;
  const take = (list: Run[]) => { for (const x of list) { const k = bucket(x.horizontal, x.at); let l = taken.get(k); if (!l) taken.set(k, (l = [])); l.push(x); } };
  const runs = (r: Route) => r.points.slice(1).map((q, i) => { const p = r.points[i]; const horizontal = Math.abs(p.y - q.y) < 0.01; return { horizontal, at: horizontal ? p.y : p.x, lo: Math.min(horizontal ? p.x : p.y, horizontal ? q.x : q.y), hi: Math.max(horizontal ? p.x : p.y, horizontal ? q.x : q.y) }; }).filter((x) => x.hi - x.lo > STUB * 2);
  const clashes = (r: Route) => runs(r).some((x) => [-1, 0, 1].some((d) => (taken.get(bucket(x.horizontal, x.at + d * LANE_SPACING)) ?? []).some((t) => Math.abs(t.at - x.at) < LANE_SPACING / 2 && Math.min(t.hi, x.hi) - Math.max(t.lo, x.lo) > 0)));
  const cache = new Map<string, Route>();
  /** the box a line can possibly occupy before it is routed: its two cards, widened by the farthest a detour can go */
  const reachOf = (id: string): Rect | null => {
    const e = byId.get(id); if (!e) return null;
    const a = rects.get(e.from)!, b = rects.get(e.to)!;
    const x = Math.min(a.x, b.x) - DETOUR_REACH, y = Math.min(a.y, b.y) - DETOUR_REACH;
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) + DETOUR_REACH - x, h: Math.max(a.y + a.h, b.y + b.h) + DETOUR_REACH - y };
  };
  const route = (id: string): Route | null => {
    const hit = cache.get(id); if (hit) return hit;
    const e = byId.get(id); if (!e) return null;
    let r = route1(e);
    if (r.detour) {
      // another lane is taken only when it is CLEAR: a lane that runs under a card is worse than sharing a corridor (it replaced a
      // clean route with the fallback under the cards, bench B9). The first clear lane that shares no corridor wins, else the first clear one
      const a = rects.get(e.from)!, b = rects.get(e.to)!;
      const blockers = near(a, b).filter((x) => !same(x, a) && !same(x, b)).map((x) => inflate(x, 2));
      const clear = (x: Route) => !pathHitsAny(x.points, blockers);
      if (clashes(r)) {
        const base = laneOf.get(e.id) ?? 0;
        const tries = [r];
        for (let k = 1; k <= 4; k++) tries.push(route1(e, base - k), route1(e, base + k));
        r = tries.find((x) => clear(x) && !clashes(x)) ?? tries.find(clear) ?? r;
      }
      take(runs(r));
    }
    cache.set(id, r);
    return r;
  };
  return { route, reachOf, ids: live.map((e) => e.id) };
}

/**
 * Where a line's name chip goes: on the line, as near its middle as it can be, where the chip covers NO card and no chip already
 * placed. It slides along the line (both ways from the middle) and keeps clear of the two ends (the arrow and the card it enters).
 * `within` (the window on screen): the chip goes where it can be SEEN — the free point nearest the middle of the line that is on screen,
 * so a long line in focus whose middle is off screen still says what it is.
 * Null when the line has no free stretch long enough: then the chip is not drawn rather than drawn over a card (the line keeps its
 * own pattern, and the details name the relation).
 */
export function placeLabel(r: Route, size: { w: number; h: number }, avoid: Rect[], o: { step?: number; endGap?: number; pad?: number; within?: Rect } = {}): Pt | null {
  const step = o.step ?? 6, pad = o.pad ?? 4;
  const endGap = (o.endGap ?? 14) + Math.min(size.w, size.h) / 2;
  const len = r.length;
  if (len < endGap * 2) return null;
  const box = (p: Pt): Rect => ({ x: p.x - size.w / 2 - pad, y: p.y - size.h / 2 - pad, w: size.w + 2 * pad, h: size.h + 2 * pad });
  const rb = routeBounds(r);
  const near = avoid.filter((a) => rectsMeet(a, { x: rb.x - size.w, y: rb.y - size.h, w: rb.w + 2 * size.w, h: rb.h + 2 * size.h }));
  const half = len / 2;
  for (let d = 0; d <= half - endGap; d += step) {
    for (const at of d === 0 ? [half] : [half + d, half - d]) {
      if (at < endGap || at > len - endGap) continue;
      const p = pointAt(r.points, at);
      const b = box(p);
      if (o.within && !(b.x >= o.within.x && b.y >= o.within.y && b.x + b.w <= o.within.x + o.within.w && b.y + b.h <= o.within.y + o.within.h)) continue;
      if (!near.some((a) => rectsMeet(a, b))) return p;
    }
  }
  return null;
}
