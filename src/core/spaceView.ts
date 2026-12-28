/**
 * How the lists of a space change on the page (docs/decisions §۱۵۵; the server's half: server/db/changeSet.ts). Pure, and the same code on
 * both sides: the server says a difference with `diffRows`, the page puts it in with `SpaceView`.
 */
import type { WorkspaceState } from '../types/state';

type Fields = Record<string, unknown>;
/** by one or more fields of the row, each up or down; equal ones stay as they stood. Texts are compared by their letters, as the database does */
const by = (...fields: string[]) => (a: unknown, b: unknown): number => {
  for (const f of fields) {
    const down = f.startsWith('-'), name = down ? f.slice(1) : f;
    const x = ((a as Fields)[name] ?? '') as string, y = ((b as Fields)[name] ?? '') as string;
    if (x !== y) return x < y === down ? 1 : -1;
  }
  return 0;
};
/** the lists that are kept this way: what tells one row from another, and the order they stand in. The few short ones are sent whole */
export const KINDS_KEPT = {
  nodes: { key: 'id', order: by('order', 'id') }, objects: { key: 'id', order: by('-createdAt', 'id') }, samples: { key: 'id', order: by('-createdAt', 'id') }, relationships: { key: 'id', order: by('createdAt') },
  notes: { key: 'id', order: by('-createdAt', 'id') }, thoughts: { key: 'id', order: by('createdAt', 'id') }, deliverables: { key: 'id', order: by('-createdAt', 'id') }, files: { key: 'id', order: by('-createdAt', 'id') },
  sessions: { key: 'id', order: by('-updatedAt', 'id') }, measurements: { key: 'id', order: by('at', 'createdAt', 'id') }, ledger: { key: 'id', order: by('-timestamp', 'id') },
  specs: { key: 'id', small: true }, metrics: { key: 'id', small: true }, pairJudgments: { key: 'key', small: true },
  // the two boards are lists inside `canvas`, each place told from another by what stands on it
  decisions: { key: 'itemRef', order: by('itemRef'), in: 'canvas' }, free: { key: 'itemRef', order: by('itemRef'), in: 'canvas' },
} as const satisfies Record<string, KeptAs>;
interface KeptAs { key: string; order?: (a: unknown, b: unknown) => number; small?: true; in?: 'canvas' }
export type KindName = keyof typeof KINDS_KEPT;
export const KIND_NAMES = Object.keys(KINDS_KEPT) as KindName[];

/** what an act did to one list: the rows it wrote to as they are now, and the ones that are not in the list any more; or a short list, whole */
export type RowsChanged<T = unknown> = { rows: T[]; gone?: string[] } | { all: T[] };
export type ChangedKinds = { [K in KindName]?: RowsChanged };
/** what is no list of records: small, and sent whole when the act wrote to it */
export type Whole = Pick<WorkspaceState, 'workspace' | 'judgments'>;
export const WHOLE_NAMES = ['workspace', 'judgments'] as const satisfies ReadonlyArray<keyof Whole>;

const keyOf = (row: unknown, key: string) => String((row as Fields)[key]);

/** a list with what an act did in it, in its order */
export function putRows<T>(list: readonly T[], c: RowsChanged<T>, { key, order }: KeptAs): T[] {
  if ('all' in c) return [...c.all];
  const fresh = new Map(c.rows.map((r) => [keyOf(r, key), r])), gone = new Set(c.gone);
  const kept = list.filter((r) => !gone.has(keyOf(r, key))).map((r) => { const k = keyOf(r, key), n = fresh.get(k); fresh.delete(k); return n ?? r; });
  const out = [...kept, ...c.rows.filter((r) => fresh.has(keyOf(r, key)))];
  return order ? out.sort(order) : out;
}

/** what an act did, and when: a later act has a greater number, and so has a reading that was made after it */
export interface SpaceChanged { workspaceId: string; seq: number; kinds: ChangedKinds; whole: Partial<Whole> }

/**
 * The page's order of what it is told (docs/decisions §۱۵۵). Answers can come in another order than the acts were done, and a whole
 * reading can be older than an act that is already on the page. So each row remembers the act it came from: an older act never puts its
 * row over a newer one, and a reading gets back what was done after it.
 */
export class SpaceView {
  private workspaceId = '';
  /** the act (or reading) each row on the page is from; what has none is from the reading */
  private from = new Map<string, number>();
  private readSeq = 0;
  private late: SpaceChanged[] = [];

  /** a whole reading came. An old server gives no number: then it is taken as it is */
  read<D extends WorkspaceState>(st: D, seq = 0): D {
    const id = st.workspace.id;
    this.workspaceId = id; this.readSeq = seq; this.from.clear();
    this.late = this.late.filter((c) => c.workspaceId === id && seq > 0 && c.seq > seq);
    // in the page's own order from the start, so the first act moves nothing that it did not change
    const every: ChangedKinds = Object.fromEntries(KIND_NAMES.filter((k) => 'order' in KINDS_KEPT[k]).map((k) => [k, { rows: [] }]));
    return this.late.reduce((d, c) => this.put(d, c), this.put(st, { workspaceId: id, seq, kinds: every, whole: {} }));
  }
  /** an act was answered: it is kept for a reading that may have been made before it */
  add(c: SpaceChanged): void { this.late.push(c); }
  /** the page with that act in it. Asked twice, or for a space that is not on the page, it changes nothing more */
  withAct<D extends Omit<WorkspaceState, 'changes'>>(d: D | null, c: SpaceChanged): D | null {
    if (!d || d.workspace.id !== c.workspaceId || this.workspaceId !== c.workspaceId || c.seq <= this.readSeq) return d;
    return this.put(d, c);
  }
  private put<D extends Omit<WorkspaceState, 'changes'>>(d: D, c: SpaceChanged): D {
    const next = { ...d } as Record<string, unknown>;
    for (const k of WHOLE_NAMES) if (c.whole[k] !== undefined && (this.from.get(k) ?? 0) <= c.seq) { next[k] = c.whole[k]; this.from.set(k, c.seq); }
    for (const k of KIND_NAMES) {
      const said = c.kinds[k]; if (!said) continue;
      const as: KeptAs = KINDS_KEPT[k];
      const newer = (id: string) => (this.from.get(`${k} ${id}`) ?? 0) > c.seq;
      const set = (put: (list: unknown[]) => unknown[]) => {
        if (!as.in) next[k] = put(next[k] as unknown[]);
        else { const box = next[as.in] as Record<string, unknown[]>; next[as.in] = { ...box, [k]: put(box[k]) }; }
      };
      if ('all' in said) { if (!newer('')) { this.from.set(`${k} `, c.seq); set(() => said.all); } continue; }
      const rows = said.rows.filter((r) => !newer(keyOf(r, as.key))), gone = said.gone?.filter((id) => !newer(id));
      for (const id of [...rows.map((r) => keyOf(r, as.key)), ...(gone ?? [])]) this.from.set(`${k} ${id}`, c.seq);
      set((list) => putRows(list, { rows, gone }, as));
    }
    return next as D;
  }
}
