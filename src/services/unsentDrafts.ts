/**
 * What she is adding and has not stored yet (docs/decisions §۱۷۹, §۱۸۵): each one a record of its own (src/core/addDraft.ts), PER SPACE, in
 * sessionStorage, so a refresh does not lose it and it goes with the tab. One place reads and writes them, so «ادامهٔ کار» on «خانه» names
 * exactly the ones the box will open with.
 */
import { useSyncExternalStore } from 'react';
import type { AddDraft, DraftKind } from '../core/addDraft';
import { isEmptyDraft, leftRows, lostOnTheWay } from '../core/addDraft';
import { clientId } from '../core/ids';
import { nowDate } from '../core/clock';

const keyOf = (wid: string) => `mabda.addDrafts.${wid}`;
const listeners = new Set<() => void>();
/** the last reading of each space, by the very words it was read from: storage emptied (sign-out) or written elsewhere is seen at once */
const seen = new Map<string, { raw: string | null; list: readonly AddDraft[] }>();
/** a browser that keeps nothing, or has no more room: this page still holds them */
const held = new Map<string, readonly AddDraft[]>();
const NONE: readonly AddDraft[] = [];

/** the boxes of a page open since before §۱۸۵, one per kind: read once, into drafts of their own */
function fromBefore(wid: string): AddDraft[] {
  const take = (of: string) => { const k = `mabda.${of}.${wid}`, v = sessionStorage.getItem(k) ?? ''; if (v) sessionStorage.removeItem(k); return v; };
  const made = (kind: DraftKind, text: string, title = ''): AddDraft => ({ id: clientId('draft'), kind, kindPicked: true, text, ...(title ? { title } : {}), nodeId: '', at: nowDate().toISOString() });
  const quick = take('quickDraft'), note = take('quickNote') === '1', old = take('noteDraft'), truth = take('truthDraft'), name = take('outputName'), output = take('outputDraft');
  const t = (() => { try { return JSON.parse(truth || 'null') as { title?: string; content?: string } | null; } catch { return null; } })();
  return [made(note ? 'note' : 'thought', quick), made('note', old), made('truth', t?.content ?? '', t?.title), made('output', output, name)].filter((d) => !isEmptyDraft(d));
}

function read(wid: string): readonly AddDraft[] {
  const own = held.get(wid);
  if (own) return own;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(keyOf(wid));
    if (raw === null) { const was = fromBefore(wid); if (was.length) { raw = JSON.stringify(was); sessionStorage.setItem(keyOf(wid), raw); } }
  } catch { /* nothing kept */ }
  const last = seen.get(wid);
  if (last && last.raw === raw) return last.list;
  let list: readonly AddDraft[] = NONE;
  try { const v = JSON.parse(raw ?? 'null') as AddDraft[] | null; if (Array.isArray(v)) list = v.filter((d) => typeof d?.id === 'string' && typeof d.text === 'string').map(lostOnTheWay); } catch { /* unreadable: none */ }
  seen.set(wid, { raw, list });
  return list;
}
function write(wid: string, list: readonly AddDraft[]) {
  try {
    const raw = list.length ? JSON.stringify(list) : null;
    if (raw) sessionStorage.setItem(keyOf(wid), raw); else sessionStorage.removeItem(keyOf(wid));
    held.delete(wid);
    // this page's own writing is not read back: only words that were there before it opened are (`lostOnTheWay`)
    seen.set(wid, { raw, list: list.length ? list : NONE });
  } catch { held.set(wid, list); }
  for (const l of listeners) l();
}

export const draftsOf = (wid: string): readonly AddDraft[] => read(wid);
export const draftOf = (wid: string, id: string | null | undefined): AddDraft | undefined => read(wid).find((d) => d.id === id);
export function startDraft(wid: string, from: Omit<AddDraft, 'id' | 'at'>): AddDraft {
  const d: AddDraft = { ...from, id: clientId('draft'), at: nowDate().toISOString() };
  // an empty one left by a box that closed is nothing to keep
  write(wid, [d, ...read(wid).filter((x) => !isEmptyDraft(x))]);
  return d;
}
/** the draft as it is NOW goes in: an answer that comes late changes its own row and nothing she wrote meanwhile */
export function changeDraft(wid: string, id: string, change: Partial<AddDraft> | ((d: AddDraft) => AddDraft)): void {
  const list = read(wid), was = list.find((d) => d.id === id);
  if (!was) return;
  const next = typeof change === 'function' ? change(was) : { ...was, ...change };
  if (next === was) return;
  const at = next.text !== was.text || next.title !== was.title || next.review?.rows !== was.review?.rows ? nowDate().toISOString() : was.at;
  write(wid, list.map((d) => (d === was ? { ...next, at } : d)));
}
export const dropDraft = (wid: string, id: string): void => { if (read(wid).some((d) => d.id === id)) write(wid, read(wid).filter((d) => d.id !== id)); };
/** a box that closes with nothing in it leaves nothing */
export const leaveDraft = (wid: string, id: string): void => { const d = draftOf(wid, id); if (d && isEmptyDraft(d)) dropDraft(wid, id); };
/** the whole text is stored as one: gone from here, unless she has written on since. A row sent before that nobody can speak for yet stays,
 *  so it is not forgotten (§۱۸۷). `again`: the same box goes on, empty, with its kind and place */
export function storedWhole(wid: string, id: string, text: string, again = false): void {
  const d = draftOf(wid, id);
  if (!d || d.text !== text) return;
  const open = d.review?.rows.filter((r) => r.unknownSince !== undefined && !r.done) ?? [];
  const { id: _id, at, kind, kindPicked, nodeId, outputNodeIds, nodePicked } = d;
  const bare: AddDraft = { id, at, kind, ...(kindPicked ? { kindPicked } : {}), nodeId, ...(outputNodeIds ? { outputNodeIds } : {}), ...(nodePicked ? { nodePicked } : {}), text: '' };
  if (open.length) changeDraft(wid, id, () => ({ ...bare, review: { ...d.review!, rows: open, cutFrom: '' } }));
  else if (again) changeDraft(wid, id, () => bare);
  else dropDraft(wid, id);
}
/** signed out, or everything deleted: what only this page held goes too */
export const forgetDrafts = (): void => { held.clear(); seen.clear(); for (const l of listeners) l(); };

const newestFirst = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at);
/** the one to go on with: the last she wrote of these kinds (every kind when none is named) */
export const lastDraft = (wid: string, kinds?: readonly DraftKind[], nodeId?: string): AddDraft | undefined =>
  read(wid).filter((d) => !isEmptyDraft(d) && (!kinds || kinds.includes(d.kind)) && (nodeId === undefined || d.nodeId === nodeId)).sort(newestFirst)[0];

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useDraft = (wid: string, id: string | null | undefined): AddDraft | undefined => { const get = () => draftOf(wid, id); return useSyncExternalStore(subscribe, get, get); };

/** one entry per piece of work: a text already cut into several is one too, with how many of them are still not stored */
export interface UnsentDraft { id: string; kind: DraftKind; text: string; at: string; rows?: number }
const listed = new WeakMap<readonly AddDraft[], UnsentDraft[]>();
function unsentOf(wid: string): UnsentDraft[] {
  const list = read(wid);
  if (!listed.has(list)) listed.set(list, list.filter((d) => !isEmptyDraft(d)).sort(newestFirst).map((d) => {
    const left = leftRows(d);
    return { id: d.id, kind: d.kind, text: d.title?.trim() || d.text.trim() || left[0]?.title || '', at: d.at, ...(d.reviewing && left.length ? { rows: left.length } : {}) };
  }));
  return listed.get(list)!;
}
/** what is waiting in «افزودن» of this space right now, the last written first */
export function useUnsentDrafts(wid: string): UnsentDraft[] {
  const get = () => unsentOf(wid);
  return useSyncExternalStore(subscribe, get, get);
}
