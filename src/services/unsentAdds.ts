/**
 * «ثبت پشت‌سرهم» (docs/decisions §۱۷۱): the box is free for the next one the moment a thought or note is sent. What was sent waits HERE,
 * not in the box: until the server says it is stored it is still only on this page. It goes away when it is stored; when it is not,
 * it stands as a row of its own by the box, exactly as it was sent, so «دوباره» is the same act (§۱۳۵) and nothing is mixed with
 * the words she has begun since.
 */
import { useSyncExternalStore } from 'react';
import type { NotStored, TellHere } from '../core/notStored';

export interface UnsentAdd {
  id: number;
  wid: string;
  kind: 'thought' | 'note';
  nodeId: string;
  /** her words as she typed them (not the stored form, which can carry a mark of its kind) */
  text: string;
  /** `refused`: it is not stored; `unknown`: no answer came, so nobody can say (§۱۳۵) */
  state: 'sending' | 'refused' | 'unknown';
  why: string;
  /** the same words would be refused every time, so it is not sent again: she takes it back and changes it */
  never: boolean;
  /** on its way right now, the first time or again */
  busy: boolean;
  /** a box on the page shows it right now */
  seen: boolean;
}
/** the save itself: it tells why when it fails, and shows nothing by itself */
export type Run = (tell: TellHere) => Promise<boolean>;
interface Held extends UnsentAdd { run: Run; stored?: () => void }

const eyes = new Map<number, number>();
let held: Held[] = [], shown: readonly UnsentAdd[] = [], next = 0;
const listeners = new Set<() => void>();
const set = (to: Held[]) => { held = to; shown = to.map(({ run: _run, stored: _stored, ...u }) => ({ ...u, seen: eyes.has(u.id) })); for (const l of listeners) l(); };
const send = async (h: Held): Promise<void> => {
  let said: NotStored = { outcome: 'refused', why: '' };
  const ok = await h.run((n) => { said = n; }).catch(() => false);
  const { outcome, why, never = false } = said;
  set(ok || outcome === 'stored' ? held.filter((x) => x.id !== h.id) : held.map((x) => (x.id === h.id ? { ...x, state: outcome, why, never, busy: false } : x)));
  if (ok || outcome === 'stored') h.stored?.();
};

export function sendAdd(add: Omit<UnsentAdd, 'id' | 'state' | 'seen' | 'why' | 'never' | 'busy'>, run: Run, stored?: () => void): Promise<void> {
  const h: Held = { ...add, id: ++next, state: 'sending', why: '', never: false, busy: true, seen: false, run, stored };
  set([...held, h]);
  return send(h);
}
/** every one of them, each as the very same act; they stay in sight as they were until each has its answer */
export function sendAgain(ids: readonly number[]): void {
  const mine = held.filter((x) => ids.includes(x.id) && !x.busy && !x.never);
  set(held.map((x) => (mine.includes(x) ? { ...x, busy: true } : x)));
  for (const h of mine) void send(h);
}
/** back into the box she writes in, to be changed: only one that is surely not stored, or the changed text would be a second one */
export const takeBack = (id: number): void => set(held.filter((x) => x.id !== id || x.busy || x.state !== 'refused'));
/** the box that shows it; call what comes back when it no longer does */
export function see(id: number): () => void {
  const by = (n: number) => { const to = (eyes.get(id) ?? 0) + n; if (to > 0) eyes.set(id, to); else eyes.delete(id); set(held); };
  by(1);
  return () => by(-1);
}
/** her words are only on this page: it must not reload by itself, and leaving it asks */
export const anyUnsent = (): boolean => held.length > 0;

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const unsentNow = (): readonly UnsentAdd[] => shown;
export const useUnsent = (): readonly UnsentAdd[] => useSyncExternalStore(subscribe, unsentNow, unsentNow);

if (typeof window !== 'undefined') window.addEventListener?.('beforeunload', (e) => { if (anyUnsent()) e.preventDefault(); });
