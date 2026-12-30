/**
 * The words of «افزودن» that are not stored yet: one draft per kind and PER SPACE, in sessionStorage, so a refresh does not lose them and
 * they go with the tab. One place reads and writes them, so «ادامهٔ کار» on «خانه» names exactly the ones the box will open with (§۱۷۹).
 */
import { useEffect, useState } from 'react';
import type { AddKind } from '../core/addRequest';

// «quickNote»: the draft in «quickDraft» is a note, not a thought. «noteDraft»: the separate note box of a page open since before §۱۴۴
export type DraftOf = 'quickDraft' | 'quickNote' | 'noteDraft' | 'outputDraft' | 'outputName' | 'truthDraft';
const CHANGED = 'mabda:drafts';
const keyOf = (of: DraftOf, wid: string) => `mabda.${of}.${wid}`;

export const readDraft = (of: DraftOf, wid: string): string => { try { return sessionStorage.getItem(keyOf(of, wid)) ?? ''; } catch { return ''; } };
export function writeDraft(of: DraftOf, wid: string, text: string): void {
  if (readDraft(of, wid) === text) return;
  try { if (text) sessionStorage.setItem(keyOf(of, wid), text); else sessionStorage.removeItem(keyOf(of, wid)); } catch { /* optional */ }
  window.dispatchEvent(new Event(CHANGED));
}

export interface TruthDraft { title: string; content: string }
export function readTruthDraft(wid: string): TruthDraft {
  try {
    const v = JSON.parse(readDraft('truthDraft', wid) || 'null') as { title?: unknown; content?: unknown } | null;
    return { title: typeof v?.title === 'string' ? v.title : '', content: typeof v?.content === 'string' ? v.content : '' };
  } catch { return { title: '', content: '' }; }
}
export const writeTruthDraft = (wid: string, d: TruthDraft): void => writeDraft('truthDraft', wid, d.title.trim() || d.content.trim() ? JSON.stringify(d) : '');

export interface UnsentDraft { kind: Extract<AddKind, 'note' | 'thought' | 'truth' | 'output'>; text: string }
function draftsOf(wid: string): UnsentDraft[] {
  const truth = readTruthDraft(wid);
  return ([
    { kind: readDraft('quickNote', wid) === '1' ? 'note' : 'thought', text: readDraft('quickDraft', wid) },
    { kind: 'truth', text: truth.title.trim() || truth.content },
    { kind: 'output', text: readDraft('outputName', wid).trim() || readDraft('outputDraft', wid) },
  ] satisfies UnsentDraft[]).filter((d) => d.text.trim() !== '');
}

/** what is waiting in «افزودن» of this space right now */
export function useUnsentDrafts(wid: string): UnsentDraft[] {
  const [now, setNow] = useState(() => ({ wid, list: draftsOf(wid) }));
  useEffect(() => {
    const on = () => setNow({ wid, list: draftsOf(wid) });
    on();
    window.addEventListener(CHANGED, on);
    return () => window.removeEventListener(CHANGED, on);
  }, [wid]);
  return now.wid === wid ? now.list : [];
}
