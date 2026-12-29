/**
 * Section frames of the FREE canvas («بوم فکر»): every section that has placed cards or notes gets one frame around them. A frame
 * is derived (the box around its members, never stored): dragging it moves all its members, dropping a card into another
 * section's frame changes that card's section. Both have a no-drag equivalent (a menu: «جابه‌جایی به…»). Pure.
 */

import type { TreeNode } from '../types';
import type { SceneItem } from './canvasScene';

export const FRAME_PAD = 28;
export const FRAME_HEAD = 44;

export interface Frame { /** unique per frame (a section can have several groups on the board) */ key: string; nodeId: string; label: string; x: number; y: number; w: number; h: number; /** the scene ids of its cards and notes */ ids: string[]; /** the outline's pieces, one per member */ parts: Box[]; /** where the name and its «⋯» sit */ head: Box }
export type Placed = Pick<SceneItem, 'id' | 'x' | 'y' | 'w' | 'h' | 'nodeId' | 'unplaced'>;
export interface Box { x: number; y: number; w: number; h: number }

/** two cards of a section closer than this (between their frames) share one frame */
export const FRAME_MERGE = 32;
/** the room a frame keeps from another section's frame */
export const FRAME_GAP = 24;

/** the frame drawn around one card: its padding at the sides and bottom, the name's room on top */
export const padded = (i: Box): Box => ({ x: i.x - FRAME_PAD, y: i.y - FRAME_HEAD, w: i.w + 2 * FRAME_PAD, h: i.h + FRAME_HEAD + FRAME_PAD });
/** a member's part of the frame's outline: its padded box, grown by half the merge distance so neighbours in a group touch */
const part = (i: Box): Box => {
  const b = padded(i); const m = FRAME_MERGE / 2;
  const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m); // never past the board's top or start: the outline stops at its edge
  return { x, y, w: b.x + b.w + m - x, h: b.y + b.h + m - y };
};
const near = (a: Box, b: Box, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
const inside = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/**
 * A frame is the room AROUND a section's cards that sit together, drawn as the outline of their parts (not one rectangle: the
 * rectangle around an L-shaped group covered an empty corner, and a card of another section set there sat inside a foreign frame,
 * or one frame swallowed another). Cards whose frames come within FRAME_MERGE share one; a section's cards far apart get a frame
 * each, with the same name (a card carried across the board no longer stretches its frame over everything on the way).
 * `x, y, w, h` is the outline's bounding box; `parts` its pieces; `head` where the name sits (on the top member, first in reading order).
 */
export function freeFrames(items: Placed[], nodes: TreeNode[]): Frame[] {
  const label = new Map(nodes.map((n) => [n.id, n.label]));
  const by = new Map<string, Placed[]>();
  for (const it of items) if (it.nodeId && !it.unplaced && label.has(it.nodeId)) by.set(it.nodeId, [...(by.get(it.nodeId) ?? []), it]);
  const out: Frame[] = [];
  for (const [nodeId, list] of by) {
    const parent = list.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    const boxes = list.map(padded);
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) if (near(boxes[a], boxes[b], FRAME_MERGE)) parent[root(a)] = root(b);
    const groups = new Map<number, Placed[]>();
    list.forEach((it, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), it]); });
    for (const g of groups.values()) {
      const parts = level(g.map(part));
      const x0 = Math.min(...parts.map((b) => b.x)), y0 = Math.min(...parts.map((b) => b.y));
      const x1 = Math.max(...parts.map((b) => b.x + b.w)), y1 = Math.max(...parts.map((b) => b.y + b.h));
      // the name: on the topmost member (the one at the start edge if two are level; the stage is LTR, the start of an RTL row is its right)
      const top = [...g].sort((m, n) => m.y - n.y || (n.x + n.w) - (m.x + m.w))[0];
      const tp = parts[g.indexOf(top)];
      const ids = g.map((i) => i.id).sort();
      out.push({ key: `${nodeId}|${ids[0]}`, nodeId, label: label.get(nodeId)!, x: x0, y: y0, w: x1 - x0, h: y1 - y0, ids, parts, head: { x: tp.x, y: tp.y, w: tp.w, h: FRAME_HEAD + FRAME_MERGE / 2 } });
    }
  }
  return out.sort((a, b) => a.nodeId.localeCompare(b.nodeId) || a.y - b.y || a.x - b.x || a.key.localeCompare(b.key));
}

/**
 * One frame, one shape: edges of its parts that differ by no more than half the room between two frames stand on one line. A card of
 * «مبنا» is a little wider than a note, and each stepped the outline where they met. Half the room: two frames that both grow never cross.
 */
function level(parts: Box[]): Box[] {
  const line = (values: number[], outward: 1 | -1): Map<number, number> => {
    const to = new Map<number, number>(); let at: number | undefined;
    for (const v of [...new Set(values)].sort((a, b) => outward * (b - a))) { if (at === undefined || Math.abs(at - v) > FRAME_GAP / 2) at = v; to.set(v, at); }
    return to;
  };
  const x0 = line(parts.map((b) => b.x), -1), y0 = line(parts.map((b) => b.y), -1), x1 = line(parts.map((b) => b.x + b.w), 1), y1 = line(parts.map((b) => b.y + b.h), 1);
  return parts.map((b) => { const x = x0.get(b.x)!, y = y0.get(b.y)!; return { x, y, w: x1.get(b.x + b.w)! - x, h: y1.get(b.y + b.h)! - y }; });
}

/**
 * The outer edge of the parts taken together, as one SVG path with rounded corners, relative to `from`. Drawn part by part (each
 * stroked, then each filled over), the line was twice as dark wherever two parts lay on each other.
 */
export function outlineOf(parts: Box[], from: { x: number; y: number }, radius = 16): string {
  const xs = [...new Set(parts.flatMap((b) => [b.x, b.x + b.w]))].sort((a, b) => a - b), ys = [...new Set(parts.flatMap((b) => [b.y, b.y + b.h]))].sort((a, b) => a - b);
  const full = (i: number, j: number) => i >= 0 && j >= 0 && i < xs.length - 1 && j < ys.length - 1 && parts.some((b) => b.x <= xs[i] && xs[i + 1] <= b.x + b.w && b.y <= ys[j] && ys[j + 1] <= b.y + b.h);
  // the edges between inside and outside, each going clockwise round the inside
  const next = new Map<string, Array<[number, number]>>();
  const edge = (a: [number, number], b: [number, number]) => next.set(a.join(), [...(next.get(a.join()) ?? []), b]);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!full(i, j)) continue;
    if (!full(i, j - 1)) edge([i, j], [i + 1, j]);
    if (!full(i + 1, j)) edge([i + 1, j], [i + 1, j + 1]);
    if (!full(i, j + 1)) edge([i + 1, j + 1], [i, j + 1]);
    if (!full(i - 1, j)) edge([i, j + 1], [i, j]);
  }
  let d = '';
  for (const start of [...next.keys()]) while (next.get(start)?.length) {
    const loop: Array<[number, number]> = []; let at = start.split(',').map(Number) as [number, number];
    do { loop.push(at); at = next.get(at.join())!.pop()!; } while (at.join() !== start);
    const all = loop.map(([i, j]) => ({ x: xs[i] - from.x, y: ys[j] - from.y }));
    const corners = all.filter((p, n) => { const a = all[(n + all.length - 1) % all.length], b = all[(n + 1) % all.length]; return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y)); });
    corners.forEach((p, n) => {
      const a = corners[(n + corners.length - 1) % corners.length], b = corners[(n + 1) % corners.length];
      const toward = (q: { x: number; y: number }) => { const l = Math.abs(q.x - p.x) + Math.abs(q.y - p.y), r = Math.min(radius, l / 2); return `${p.x + ((q.x - p.x) / l) * r} ${p.y + ((q.y - p.y) / l) * r}`; };
      d += `${n ? 'L' : 'M'}${toward(a)}Q${p.x} ${p.y} ${toward(b)}`;
    });
    d += 'Z';
  }
  return d;
}

/** the parts (outline pieces) a card would add to a frame at (x, y) */
export const partsOf = (i: Box): Box[] => [part(i)];

/**
 * The smallest move that takes every box of `mine` clear of every box in `others` (FRAME_GAP apart), never past the canvas's top
 * or start (x, y ≥ 0). A dropped card or a moved frame lands NEXT TO another section's frame instead of across it: the person's own
 * move is kept as nearly as possible and nothing else on the board moves. {0, 0} when already clear (or no clear spot nearby).
 */
export function clearOf(mine: Box | Box[], others: Box[], gap = FRAME_GAP): { dx: number; dy: number } {
  const own = Array.isArray(mine) ? mine : [mine];
  if (!own.length) return { dx: 0, dy: 0 };
  let dx = 0, dy = 0;
  const minX = Math.min(...own.map((b) => b.x)), minY = Math.min(...own.map((b) => b.y));
  for (let round = 0; round < 24; round++) {
    let hit: { b: Box; o: Box } | undefined;
    for (const b0 of own) { const b = { x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h }; const o = others.find((x) => near(b, x, gap - 0.5)); if (o) { hit = { b, o }; break; } }
    if (!hit) return { dx, dy };
    const { b, o } = hit;
    const options = [
      { dx: o.x + o.w + gap - b.x, dy: 0 },
      { dx: o.x - gap - (b.x + b.w), dy: 0 },
      { dx: 0, dy: o.y + o.h + gap - b.y },
      { dx: 0, dy: o.y - gap - (b.y + b.h) },
    ].filter((m) => minX + dx + m.dx >= 0 && minY + dy + m.dy >= 0).sort((m, n) => Math.abs(m.dx) + Math.abs(m.dy) - (Math.abs(n.dx) + Math.abs(n.dy)));
    if (!options.length) return { dx: 0, dy: 0 };
    dx += options[0].dx; dy += options[0].dy;
  }
  return { dx: 0, dy: 0 };
}


/** the frame a point falls in (the smallest if two overlap); `except` = the card's own section */
export function frameAt(frames: Frame[], x: number, y: number, except?: string): Frame | undefined {
  return frames.filter((f) => f.nodeId !== except && f.parts.some((b) => inside(b, x, y))).sort((a, b) => a.w * a.h - b.w * b.h || a.nodeId.localeCompare(b.nodeId))[0];
}

/** the new place of every member when the frame moves by (dx, dy); nothing leaves the canvas (x, y ≥ 0) — and then the SAME shift applies to all, so the group keeps its shape */
export function shiftFrame(frame: Frame, items: Placed[], dx: number, dy: number): Array<{ id: string; x: number; y: number }> {
  const members = items.filter((i) => frame.ids.includes(i.id));
  const minX = Math.min(...members.map((m) => m.x)), minY = Math.min(...members.map((m) => m.y));
  const sx = Math.round(Math.max(dx, -minX)), sy = Math.round(Math.max(dy, -minY));
  return members.map((m) => ({ id: m.id, x: m.x + sx, y: m.y + sy }));
}

/** where `frame` goes to sit beside `target` (on its right, tops aligned, with a gap): the menu alternative to dragging */
export function beside(frame: Frame, target: Frame, gap = 48): { dx: number; dy: number } {
  return { dx: target.x + target.w + gap - frame.x, dy: target.y - frame.y };
}

/** the room between two tidied sections: their outlines never touch (two pads, the merge reach and a clear gap) */
export const TIDY_GAP = 2 * FRAME_PAD + FRAME_MERGE + FRAME_GAP;
const TIDY_CELL_GAP = 24;

/**
 * «مرتب کن»: every placed card and note of a section in ONE grid (one frame per section, never split), the sections side by side
 * in rows of about √n from the start edge (the stage is LTR: the start of an RTL row is its right). Nothing changes section, and the ORDER she
 * made is kept: sections by where their first card stood (reading order: top first, then the start edge), cards inside a section the
 * same way. A section with more than six items gets two columns. Items with no section form a group of their own, last.
 * Unplaced items (the tray) are not touched. Returns the new positions of the items that move. Pure.
 */
export function tidyFree(items: Placed[], nodes: TreeNode[], origin = { x: 40, y: 40 }): Array<{ id: string; x: number; y: number }> {
  const known = new Set(nodes.map((n) => n.id));
  const placed = items.filter((i) => !i.unplaced);
  if (!placed.length) return [];
  const reading = (a: Placed, b: Placed) => a.y - b.y || (b.x + b.w) - (a.x + a.w) || a.id.localeCompare(b.id);
  const by = new Map<string, Placed[]>();
  for (const it of [...placed].sort(reading)) { const k = it.nodeId && known.has(it.nodeId) ? it.nodeId : ''; by.set(k, [...(by.get(k) ?? []), it]); }
  const groups = [...by].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : reading(a[1][0], b[1][0])));
  const shapes = groups.map(([, list]) => {
    const cols = list.length > 6 ? 2 : 1;
    const cw = Math.max(...list.map((i) => i.w)), ch = Math.max(...list.map((i) => i.h));
    return { list, cols, cw, ch, w: cols * cw + (cols - 1) * TIDY_CELL_GAP };
  });
  // rows of about √n sections (6 → 3 + 3, 10 → 4 + 4 + 2): the board stays about as wide as it is tall, never one endless row
  const perRow = Math.max(1, Math.ceil(Math.sqrt(shapes.length)));
  const rowsOf = Array.from({ length: Math.ceil(shapes.length / perRow) }, (_, r) => shapes.slice(r * perRow, (r + 1) * perRow));
  const widest = Math.max(...rowsOf.map((r) => r.reduce((s, g) => s + g.w, 0) + (r.length - 1) * TIDY_GAP));
  const out: Array<{ id: string; x: number; y: number }> = [];
  let top = origin.y + FRAME_HEAD;
  for (const row of rowsOf) {
    // the first section of a row at the start edge (right), the next ones toward the end
    let right = origin.x + FRAME_PAD + widest;
    let tallest = 0;
    for (const g of row) {
      const x0 = right - g.w;
      g.list.forEach((it, i) => {
        const col = i % g.cols, r = Math.floor(i / g.cols);
        // the first column at the start edge of the section
        const x = x0 + (g.cols - 1 - col) * (g.cw + TIDY_CELL_GAP) + (g.cw - it.w);
        const y = top + r * (g.ch + TIDY_CELL_GAP);
        if (x !== it.x || y !== it.y) out.push({ id: it.id, x: Math.round(x), y: Math.round(y) });
      });
      tallest = Math.max(tallest, Math.ceil(g.list.length / g.cols) * (g.ch + TIDY_CELL_GAP) - TIDY_CELL_GAP);
      right = x0 - TIDY_GAP;
    }
    top += tallest + TIDY_GAP + FRAME_HEAD;
  }
  return out;
}
