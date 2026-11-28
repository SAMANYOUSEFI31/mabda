/**
 * Section frames of the FREE canvas («بوم فکر»): every section that has placed cards or notes gets one frame around them. A frame
 * is derived (the box around its members, never stored): dragging it moves all its members, dropping a card into another
 * section's frame changes that card's section. Both have a no-drag equivalent (a menu: «جابه‌جا کن به…»). Pure.
 */

import type { TreeNode } from '../types';
import type { SceneItem } from './canvasScene';

export const FRAME_PAD = 28;
export const FRAME_HEAD = 44;

export interface Frame { /** unique per frame (a section can have several groups on the board) */ key: string; nodeId: string; label: string; x: number; y: number; w: number; h: number; /** the scene ids of its cards and notes */ ids: string[] }
type Placed = Pick<SceneItem, 'id' | 'x' | 'y' | 'w' | 'h' | 'nodeId' | 'unplaced'>;
export interface Box { x: number; y: number; w: number; h: number }

/** two frames closer than this become one (their names would otherwise sit on top of each other) */
export const FRAME_MERGE = 32;
/** the room a frame keeps from another section's frame */
export const FRAME_GAP = 24;

/** the frame drawn around one card: its padding at the sides and bottom, the name's room on top */
export const padded = (i: Box): Box => ({ x: i.x - FRAME_PAD, y: i.y - FRAME_HEAD, w: i.w + 2 * FRAME_PAD, h: i.h + FRAME_HEAD + FRAME_PAD });
const near = (a: Box, b: Box, gap: number) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/**
 * A frame is the box around a section's cards that sit TOGETHER: cards of one section placed far apart get a frame each, with the
 * same name (a card carried across the board does not stretch its section's frame over every other section on the way). Cards
 * whose frames would come within FRAME_MERGE of each other are one group.
 */
export function freeFrames(items: Placed[], nodes: TreeNode[]): Frame[] {
  const label = new Map(nodes.map((n) => [n.id, n.label]));
  const by = new Map<string, Placed[]>();
  for (const it of items) if (it.nodeId && !it.unplaced && label.has(it.nodeId)) by.set(it.nodeId, [...(by.get(it.nodeId) ?? []), it]);
  const out: Frame[] = [];
  for (const [nodeId, list] of by) {
    // single-linkage groups (union–find over the padded boxes)
    const parent = list.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    const boxes = list.map(padded);
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) if (near(boxes[a], boxes[b], FRAME_MERGE)) parent[root(a)] = root(b);
    const groups = new Map<number, Placed[]>();
    list.forEach((it, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), it]); });
    for (const g of groups.values()) {
      const x0 = Math.min(...g.map((i) => i.x)) - FRAME_PAD, y0 = Math.min(...g.map((i) => i.y)) - FRAME_HEAD;
      const x1 = Math.max(...g.map((i) => i.x + i.w)) + FRAME_PAD, y1 = Math.max(...g.map((i) => i.y + i.h)) + FRAME_PAD;
      const ids = g.map((i) => i.id).sort();
      out.push({ key: `${nodeId}|${ids[0]}`, nodeId, label: label.get(nodeId)!, x: x0, y: y0, w: x1 - x0, h: y1 - y0, ids });
    }
  }
  return out.sort((a, b) => a.nodeId.localeCompare(b.nodeId) || a.y - b.y || a.x - b.x || a.key.localeCompare(b.key));
}

/**
 * The smallest move that takes `box` clear of every box in `others` (FRAME_GAP apart), never past the canvas's top or start (x, y ≥ 0).
 * A dropped card or a moved frame lands NEXT TO another section's frame instead of across it: the person's own move is kept as
 * nearly as possible and nothing else on the board moves. {0, 0} when it is already clear (or no clear spot is found nearby).
 */
export function clearOf(box: Box, others: Box[], gap = FRAME_GAP): { dx: number; dy: number } {
  let dx = 0, dy = 0;
  for (let round = 0; round < 16; round++) {
    const b = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
    const hit = others.find((o) => near(b, o, gap - 0.5));
    if (!hit) return { dx, dy };
    const options = [
      { dx: hit.x + hit.w + gap - b.x, dy: 0 },
      { dx: hit.x - gap - (b.x + b.w), dy: 0 },
      { dx: 0, dy: hit.y + hit.h + gap - b.y },
      { dx: 0, dy: hit.y - gap - (b.y + b.h) },
    ].filter((m) => b.x + m.dx >= 0 && b.y + m.dy >= 0).sort((m, n) => Math.abs(m.dx) + Math.abs(m.dy) - (Math.abs(n.dx) + Math.abs(n.dy)));
    if (!options.length) return { dx: 0, dy: 0 };
    dx += options[0].dx; dy += options[0].dy;
  }
  return { dx: 0, dy: 0 };
}

/** the frame a point falls in (the smallest if two overlap); `except` = the card's own section */
export function frameAt(frames: Frame[], x: number, y: number, except?: string): Frame | undefined {
  return frames.filter((f) => f.nodeId !== except && x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h).sort((a, b) => a.w * a.h - b.w * b.h || a.nodeId.localeCompare(b.nodeId))[0];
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
