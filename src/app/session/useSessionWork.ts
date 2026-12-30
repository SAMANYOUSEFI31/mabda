/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The work of one «نشست» on the screen (core/workSession.ts, decisions §۱۸۰): what she put beside the thought and her draft. It is stored by
 * itself a moment after she stops, and again when she leaves; until the server has it, a copy waits in this tab, so a refresh or a lost
 * connection loses nothing. Two pages with the same session never write over each other in silence: she is asked which one stays.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { emptySession, readSession } from '../../core/workSession';
import { DataApiError, dataApi, isNewerElsewhere } from '../../services/dataApi';
import type { SessionSource, Thought, ThoughtSession } from '../../types';
import type { AppScope } from '../shared';

interface Work { sources: SessionSource[]; draft: string }
const REST_MS = 900;
const EMPTY: Work = { sources: [], draft: '' };
const workOf = (s: Pick<ThoughtSession, 'sources' | 'draft'> | null | undefined): Work => (s ? { sources: s.sources, draft: s.draft ?? '' } : EMPTY);
const same = (a: Work, b: Work) => a.draft === b.draft && JSON.stringify(a.sources) === JSON.stringify(b.sources);
/** what is sent: a draft of nothing but spaces is none */
const sent = (w: Work) => (emptySession(w) ? null : { sources: w.sources, ...(w.draft.trim() ? { draft: w.draft } : {}) });

const keyOf = (id: string) => `mabda.sessionWork.${id}`;
function readCopy(id: string): { work: Work; seen: string | null } | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(keyOf(id)) ?? 'null') as { seen?: unknown } | null;
    const s = readSession(v);
    return s ? { work: workOf(s), seen: typeof v?.seen === 'string' ? v.seen : null } : null;
  } catch { return null; }
}
const keepCopy = (id: string, work: Work | null, seen: string | null) => { try { if (work) sessionStorage.setItem(keyOf(id), JSON.stringify({ ...work, seen })); else sessionStorage.removeItem(keyOf(id)); } catch { /* storage off: the page still has it */ } };

/** `saved`: the server has it · `saving`: on its way · `failed`: not stored, waits here · `elsewhere`: another page stored a newer one */
export type SessionState = 'saved' | 'saving' | 'failed' | 'elsewhere';

export function useSessionWork({ wid, thought, attempt, reload }: Pick<AppScope, 'wid' | 'attempt' | 'reload'> & { thought: Thought }) {
  const id = thought.id;
  const stored = thought.session;
  const [start] = useState(() => readCopy(id));
  const [work, setWork] = useState<Work>(() => start?.work ?? workOf(stored));
  const [state, setState] = useState<SessionState>(start ? 'saving' : 'saved');
  const [why, setWhy] = useState('');
  /** the stored one this work stands on */
  const seen = useRef<string | null>(start ? start.seen : stored?.at ?? null);
  const now = useRef(work);
  const dirty = useRef(!!start);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const again = useRef(reload); again.current = reload;

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    if (busy.current || !dirty.current) return;
    busy.current = true;
    const going = now.current;
    setState('saving');
    try {
      const r = await dataApi.saveThoughtSession(wid, id, { session: sent(going), seen: seen.current });
      seen.current = r.thought.session?.at ?? null;
      busy.current = false;
      if (same(going, now.current)) { dirty.current = false; keepCopy(id, null, null); setState('saved'); return; }
      keepCopy(id, now.current, seen.current);
      await save();
    } catch (e) {
      busy.current = false;
      setWhy(e instanceof DataApiError ? e.message : '');
      setState(isNewerElsewhere(e) ? 'elsewhere' : 'failed');
      // the other one is read now, so she chooses between two she can see
      if (isNewerElsewhere(e)) void again.current(wid);
    }
  }, [wid, id]);

  const change = (next: Partial<Work>) => {
    now.current = { ...now.current, ...next };
    dirty.current = true;
    setWork(now.current);
    keepCopy(id, now.current, seen.current);
    if (state === 'elsewhere') return; // which one stays is hers to say first
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), REST_MS);
  };

  // what waited in this tab from before a refresh goes now
  useEffect(() => { if (dirty.current) void save(); }, [save]);
  // stored from another page while nothing here waits: this page shows it
  useEffect(() => {
    if (dirty.current || busy.current || (stored?.at ?? null) === seen.current) return;
    seen.current = stored?.at ?? null; now.current = workOf(stored); setWork(now.current);
  }, [stored]);
  // the connection is back
  useEffect(() => { const on = () => void save(); window.addEventListener('online', on); return () => window.removeEventListener('online', on); }, [save]);
  // she leaves before the moment has passed: it goes now, and a failure is said on the page she is on by then
  const last = useRef(attempt); last.current = attempt;
  useEffect(() => {
    return () => {
      clearTimeout(timer.current);
      if (!dirty.current || busy.current) return;
      const going = now.current;
      void last.current(() => dataApi.saveThoughtSession(wid, id, { session: sent(going), seen: seen.current })).then((r) => { if (r) keepCopy(id, null, null); });
    };
  }, [wid, id]);

  /** `mine`: what is on this page takes the place of the stored one; else the stored one is shown and this one is let go */
  const settle = (mine: boolean) => {
    seen.current = stored?.at ?? null;
    if (mine) { dirty.current = true; void save(); return; }
    dirty.current = false; keepCopy(id, null, null); now.current = workOf(stored); setWork(now.current); setState('saved');
  };
  return { sources: work.sources, draft: work.draft, state, why, change, settle, /** the other one has been read: there are two to choose from */ other: (stored?.at ?? null) !== seen.current, retry: () => void save() };
}
