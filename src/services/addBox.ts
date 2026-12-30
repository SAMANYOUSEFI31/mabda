/**
 * The one box of «افزودن» (docs/decisions §۱۸۵): which draft is open in it now. What it looks like follows from the draft itself (its kind, or
 * its rows), so another kind or the review is a change of the draft, never another box with words handed over.
 */
import { useSyncExternalStore } from 'react';
import type { DraftKind } from '../core/addDraft';
import { changeDraft, draftOf, lastDraft, leaveDraft, startDraft } from './unsentDrafts';
import { logUi } from './activity';

export interface AddBox { wid: string; id: string; /** opened from a place that already says what is added: no switch of kinds */ scoped: boolean; /** she goes on with words kept from before */ resumed: boolean }
let box: AddBox | null = null;
const listeners = new Set<() => void>();
export const addBox = (): AddBox | null => box;
export function setAddBox(to: AddBox | null): void { box = to; for (const l of listeners) l(); }
export const useAddBox = (): AddBox | null => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, addBox, addBox);

/** a request she copied in this visit and has not answered: Home and «خروجی‌ها» say it, and «پاسخ یک درخواست» stays in sight in the box (§۱۸۸) */
export interface WaitingAnswer { wid: string; packId?: string }
let waiting: WaitingAnswer | null = null;
export function setWaitingAnswer(to: WaitingAnswer | null): void { waiting = to; for (const l of listeners) l(); }
export const useWaitingAnswer = (): WaitingAnswer | null => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => waiting, () => waiting);

/** the blank form of «مبنا» opened from a place of its own (a section's «+»): it is a kind of «افزودن» too, so it opens on a draft: the one she left
 *  for this place, or a new one. One that is open in the box already (another kind, the way back from the review) is that one */
export function openTruthBox(wid: string, nodeId: string): void {
  const open = box?.wid === wid ? draftOf(wid, box.id) : undefined;
  if (open?.kind === 'truth' && !open.reviewing) return;
  const was = lastDraft(wid, ['truth'], nodeId);
  setAddBox({ wid, id: (was ?? startDraft(wid, { kind: 'truth', kindPicked: true, text: '', nodeId, nodePicked: true })).id, scoped: true, resumed: !!was });
}
export function closeAddBox(wid: string, id: string): void {
  if (box?.id === id) setAddBox(null);
  leaveDraft(wid, id);
}
/** the same box over the same draft, in another shape: no exit and no enter (components.css «is-steady») */
function inPlace(): void {
  const root = document.documentElement;
  // the next shape clears this mark when it opens (Overlay.tsx); the timer is only a safety if it never does
  root.dataset.addSwitch = '1';
  setTimeout(() => { delete root.dataset.addSwitch; }, 3000);
}
const QUICK = new Set<DraftKind>(['note', 'thought']);
/** another kind: the words, the place and the rows stay. `picked` = she said so herself */
export function switchKind(wid: string, id: string, to: DraftKind, picked = true): void {
  const d = draftOf(wid, id);
  if (!d || d.kind === to) return;
  logUi('feature', { key: 'action.add-switch', from: d.kind, to });
  if (!(QUICK.has(d.kind) && QUICK.has(to))) inPlace();
  changeDraft(wid, id, { kind: to, ...(picked ? { kindPicked: true } : {}) });
}
/** to the review of several, and back to the one text */
export function showReview(wid: string, id: string, on: boolean): void {
  inPlace();
  changeDraft(wid, id, { reviewing: on });
}
