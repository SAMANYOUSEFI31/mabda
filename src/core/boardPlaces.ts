/**
 * What stands on the thinking board, and where (decisions §۱۷۳). A stored place belongs to a note's row (`note:…`) or to an item of
 * «مبنا» (`obj:…`). Most thoughts live in a row of their own, so a closed thought leaves its row, and its place, behind: that row is no
 * longer a card. Shown, it was called «یادداشت», a note she never wrote. What the thought became stands in its place, and a thought
 * opened again is back where it was. Pure.
 */
import type { ContextObject, Note, Thought, TreeNode } from '../types';
import type { CanvasItem } from '../types/state';
import { FRAME_HEAD, FRAME_PAD, TIDY_GAP, tidyFree } from './canvasFrames';
import type { Placed } from './canvasFrames';
import type { CanvasAction } from './canvasHistory';
import { isActiveContext } from './contextStatus';
import { plainLine, previewLine } from './knowledgeGuess';
import { keepsThoughtsOnly, ownNotes } from './noteRecord';

type Kept = Pick<Thought, 'sourceNoteId' | 'sourceLineKey' | 'sourceState' | 'kind' | 'resolvedObjectId'> & { status?: Thought['status'] };
type Spot = { x: number; y: number };

/** the thoughts of a row that kept nothing else, once all of them are closed */
export function closedIn<T extends Kept>(note: Pick<Note, 'id' | 'content' | 'asThought'>, thoughts: T[]): T[] | undefined {
  const mine = thoughts.filter((t) => t.sourceNoteId === note.id && !t.sourceState);
  return mine.length > 0 && mine.every((t) => t.status === 'resolved') && keepsThoughtsOnly(note, mine) ? mine : undefined;
}

/** the items of «مبنا» standing where the one thought they came from stood: item → the rows whose place it holds */
export function standing(notes: Note[], thoughts: Kept[], objects: ContextObject[], free: CanvasItem[]): Map<string, string[]> {
  const live = new Set(objects.filter((o) => isActiveContext(o)).map((o) => o.id));
  const out = new Map<string, string[]>();
  for (const i of free) {
    const note = i.itemRef.startsWith('note:') ? notes.find((n) => n.id === i.itemRef.slice(5)) : undefined;
    const closed = note && closedIn(note, thoughts);
    const id = closed?.length === 1 ? closed[0].resolvedObjectId : undefined;
    if (note && id && live.has(id)) out.set(id, [...(out.get(id) ?? []), note.id]);
  }
  return out;
}

/** a card moved: its own place, or the place it holds for the thought it came from (so the thought comes back to where the card is) */
export const movedTo = (c: { noteId?: string; objectId?: string; standsAt?: string }, at: Spot): CanvasAction | undefined => {
  const noteId = c.noteId ?? c.standsAt;
  return noteId ? { type: 'moveNote', noteId, x: at.x, y: at.y } : c.objectId ? { type: 'placeObject', objectId: c.objectId, x: at.x, y: at.y } : undefined;
};

/** a card taken off the board, and what puts it back: every place that would draw it */
export function takenOff(c: { noteId?: string; objectId?: string }, free: CanvasItem[], stands: Map<string, string[]>): { redo: CanvasAction[]; undo: CanvasAction[] } {
  const refs = c.noteId ? [`note:${c.noteId}`] : c.objectId ? [`obj:${c.objectId}`, ...(stands.get(c.objectId) ?? []).map((n) => `note:${n}`)] : [];
  const places = free.filter((i) => refs.includes(i.itemRef));
  const act = (i: CanvasItem, on: boolean): CanvasAction => {
    const [kind, id] = [i.itemRef.slice(0, i.itemRef.indexOf(':')), i.itemRef.slice(i.itemRef.indexOf(':') + 1)];
    const at = { x: i.x ?? 0, y: i.y ?? 0 };
    if (kind === 'note') return on ? { type: 'moveNote', noteId: id, ...at } : { type: 'unplaceNote', noteId: id };
    return on ? { type: 'placeObject', objectId: id, ...at } : { type: 'unplaceObject', objectId: id };
  };
  return { redo: places.map((i) => act(i, false)), undo: places.map((i) => act(i, true)) };
}

/** her notes that are not on the board, newest first. One that holds an open thought is already waiting in «هنوز روی بوم نیامده» */
export function notesToBring(notes: Note[], thoughts: Kept[], free: CanvasItem[]): Note[] {
  const placed = new Set(free.map((i) => i.itemRef));
  const waiting = new Set(thoughts.filter((t) => t.status !== 'resolved' && !t.sourceState).map((t) => t.sourceNoteId));
  return ownNotes(notes, thoughts).filter((n) => !placed.has(`note:${n.id}`) && !waiting.has(n.id)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Where cards brought together go: each section in a frame of its own, as «مرتب کردن» lays them, in the part of the board she is
 * looking at (its start edge first). When a card is already there, the whole group goes under everything placed: nothing is covered
 * and no frame is crossed.
 */
export function bringTo(cards: Placed[], onBoard: Placed[], nodes: TreeNode[], looking: { x: number; y: number; w: number }): Array<Spot & { id: string }> {
  if (!cards.length) return [];
  const far = -1e6; // off every grid, so each card is given a place
  const laid = tidyFree(cards.map((c, i) => ({ ...c, unplaced: false, x: far, y: far + i })), nodes, { x: 0, y: 0 });
  const size = new Map(cards.map((c) => [c.id, c]));
  const left = Math.min(...laid.map((m) => m.x)), top = Math.min(...laid.map((m) => m.y));
  const w = Math.max(...laid.map((m) => m.x + size.get(m.id)!.w)) - left, h = Math.max(...laid.map((m) => m.y + size.get(m.id)!.h)) - top;
  const x = Math.max(FRAME_PAD, Math.round(looking.x + looking.w - w - 2 * FRAME_PAD));
  let y = Math.max(0, Math.round(looking.y)) + FRAME_HEAD + FRAME_PAD;
  const there = onBoard.filter((c) => !c.unplaced);
  if (there.some((c) => x - TIDY_GAP < c.x + c.w && c.x < x + w + TIDY_GAP && y - TIDY_GAP < c.y + c.h && c.y < y + h + TIDY_GAP)) y = Math.max(...there.map((c) => c.y + c.h)) + TIDY_GAP + FRAME_HEAD;
  return laid.map((m) => ({ id: m.id, x: m.x - left + x, y: m.y - top + y }));
}

/** a note has no title: its first line, whole, names it as the notes list shows it, and the lines after it are its preview */
export function lineAndRest(content: string): { title: string; content: string } {
  const lines = content.split(/\r?\n/);
  const at = lines.findIndex((l) => plainLine(l));
  return { title: at < 0 ? content.trim() : plainLine(lines[at]), content: at < 0 ? '' : previewLine(lines.slice(at + 1).join('\n')) };
}
