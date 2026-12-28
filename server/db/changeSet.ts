/**
 * What an act did to a space, row by row, for every kind of record the page keeps (docs/decisions §۱۵۵; the page's half: src/core/spaceView.ts).
 *
 * Goal: the page shows everything an act changed, and no route has to remember to say so. Method: every write of the act passes one door
 * (`watched`), and there the database itself says which rows it wrote to (`RETURNING`). At the end those rows, and only those, are read as
 * the page reads them. So the cost is that of the act, not that of the space.
 *
 * Two things could be wrong here, and each has its guard: a list that is read from a table it does not name (`changeSet.test.ts` compares
 * the names with the tables its own reading touches), and a row that changed without being written to. For that one, in test runs every act of
 * every test is compared whole, the page before with what is said against the page after (`checkBefore`, `checkAfter`). The live server never pays for it.
 */
import type { SqlDatabase, SqlStatement } from './sql/types.ts';
import type { Repo, Scope } from './repo.ts';
import { KIND_NAMES, KINDS_KEPT, putRows, WHOLE_NAMES, type ChangedKinds, type KindName, type SpaceChanged, type Whole } from '../../src/core/spaceView.ts';

/** the column by which each table says which row of the page it belongs to. A table that is not here is not on the page */
export const ROW_OF = {
  tree_nodes: 'id', context_objects: 'id', context_relationships: 'id', notes: 'id', thoughts: 'id', deliverables: 'id', files: 'id', specs: 'id', chat_sessions: 'id', metrics: 'id', measurements: 'id', ledger: 'id', context_packs: 'id',
  text_versions: 'owner_id', note_earlier_texts: 'note_id', thought_about: 'thought_id', thought_events: 'thought_id', file_chunks: 'file_id',
  contradiction_judgments: 'pair_key', canvas_view_items: 'item_ref', workspaces: 'id', context_judgments: 'object_id',
} as const;
type Table = keyof typeof ROW_OF;
/** the ids written to are the list's own, or (a function) which of the list's rows rest on them */
type From = true | ((repo: Repo, s: Scope, ids: string[]) => string[]);
interface Kind { tables: { [T in Table]?: From }; read: (repo: Repo, s: Scope, ids?: string[]) => unknown[] }

const idsOf = (rows: unknown[]) => (rows as Array<{ id: string }>).map((r) => r.id);
const marks = (ids: string[]) => ids.map(() => '?').join(',');
/** a relation is hidden while a thought at its end is closed */
const relationsAt: From = (r, s, ids) => idsOf(r.db.prepare(`SELECT id FROM context_relationships WHERE workspace_id = ? AND user_id = ? AND (source_id IN (${marks(ids)}) OR target_id IN (${marks(ids)}))`).all(s.workspaceId, s.userId, ...ids, ...ids));
/** an output says when, and from where, the request it answers was made */
const outputsOf: From = (r, s, ids) => { const of = new Set(ids); return r.listDeliverables(s).filter((d) => d.sourcePackId && of.has(d.sourcePackId)).map((d) => d.id); };

export const KINDS: Record<KindName, Kind> = {
  nodes: { tables: { tree_nodes: true }, read: (r, s, ids) => r.listNodes(s, ids) },
  objects: { tables: { context_objects: true }, read: (r, s, ids) => r.listObjects(s, ids) },
  samples: { tables: { context_objects: true }, read: (r, s, ids) => r.listSampleObjects(s, ids) },
  relationships: { tables: { context_relationships: true, thoughts: relationsAt }, read: (r, s, ids) => r.listRelationships(s, ids) },
  notes: { tables: { notes: true, text_versions: true, note_earlier_texts: true }, read: (r, s, ids) => r.listNotes(s, ids) },
  thoughts: { tables: { thoughts: true, thought_about: true, thought_events: true }, read: (r, s, ids) => r.listThoughts(s, { includeResolved: true, ids }) },
  deliverables: { tables: { deliverables: true, text_versions: true, context_packs: outputsOf }, read: (r, s, ids) => r.listDeliverables(s, ids) },
  files: { tables: { files: true, file_chunks: true }, read: (r, s, ids) => r.listFiles(s, ids) },
  specs: { tables: { specs: true }, read: (r, s) => r.listSpecs(s) },
  sessions: { tables: { chat_sessions: true }, read: (r, s, ids) => r.listSessions(s, ids) },
  metrics: { tables: { metrics: true }, read: (r, s) => r.listMetrics(s) },
  measurements: { tables: { measurements: true }, read: (r, s, ids) => r.listMeasurements(s, { ids }) },
  pairJudgments: { tables: { contradiction_judgments: true }, read: (r, s) => r.listPairJudgments(s) },
  ledger: { tables: { ledger: true }, read: (r, s, ids) => r.listLedger(s, ids) },
  decisions: { tables: { canvas_view_items: true }, read: (r, s, refs) => r.listCanvasItems(s, 'decisions', refs) },
  free: { tables: { canvas_view_items: true }, read: (r, s, refs) => r.listCanvasItems(s, 'free', refs) },
};
/** no list of records: one small thing each, sent whole when it was written to */
export const WHOLES: { [K in keyof Whole]: { tables: { [T in Table]?: From }; read: (repo: Repo, s: Scope) => Whole[K] } } = {
  workspace: { tables: { workspaces: true }, read: (r, s) => r.getWorkspace(s.userId, s.workspaceId)! },
  judgments: { tables: { context_judgments: true }, read: (r, s) => r.listJudgments(s) },
};

/** the rows an act wrote to, by table; `check` is only there in test runs */
export interface Touched { s: Scope; rows: Map<Table, Set<string>>; check?: Map<KindName, unknown[]> }
export const CHECKING = process.env.MABDA_CHECK_LINKS === '1';
export const nothingYet = (s: Scope): Touched => ({ s, rows: new Map(), ...(CHECKING ? { check: new Map() } : {}) });

let last = 0;
/** acts and readings in the order they are done: this process does one at a time, and its clock carries the order over a restart */
export const nextSeq = (): number => (last = Math.max(last + 1, Date.now() * 1000));

const WRITES = /^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(\w+)/i;

/**
 * The same database, whose every write is noted: `before` is told the table, and when an act is open the ids of the rows written to are kept.
 * One statement, one answer: the ids come from the write itself, so nothing can be written and not noted.
 */
export function watched(db: SqlDatabase, on: { act: () => Touched | undefined; before: (table: string) => void }): SqlDatabase {
  const prepare = (sql: string): SqlStatement => {
    const table = WRITES.exec(sql)?.[1].toLowerCase(), plain = db.prepare(sql);
    if (!table) return plain;
    const column = ROW_OF[table as Table];
    if (column && new RegExp(`\\bSET\\b(?:(?!\\bWHERE\\b)[\\s\\S])*\\b${column}\\s*=`, 'i').test(sql) && !/^\s*INSERT/i.test(sql)) throw new Error(`${table}.${column} says which row of the page this is, so it is not changed in place: take the row away and write another`);
    let telling: SqlStatement | undefined;
    const run = (...p: unknown[]) => {
      const act = on.act();
      on.before(table);
      if (!act || !column) return plain.run(...p);
      telling ??= db.prepare(`${sql} RETURNING ${column}`);
      const rows = telling.all(...p) as Array<Record<string, string>>;
      let ids = act.rows.get(table as Table);
      if (!ids) act.rows.set(table as Table, ids = new Set());
      for (const r of rows) ids.add(r[column]);
      return { changes: rows.length };
    };
    const no = () => { throw new Error('a write is done with run()'); };
    return { get: no, all: no, run };
  };
  return new Proxy(db, { get: (of, name) => { if (name === 'prepare') return prepare; const v = Reflect.get(of, name, of) as unknown; return typeof v === 'function' ? v.bind(of) : v; } });
}

/** above this many rows the whole list is read and the others left out: one question instead of a very long one */
const ONE_BY_ONE = 500;
/** what the act did to the space, as the page keeps it. A space that is gone has nothing to say */
export function spaceChanged(repo: Repo, t: Touched): SpaceChanged | undefined {
  const { s } = t;
  if (!repo.getWorkspace(s.userId, s.workspaceId)) return undefined;
  const kinds: ChangedKinds = {};
  for (const k of KIND_NAMES) {
    const ids = new Set<string>();
    for (const [table, from] of Object.entries(KINDS[k].tables) as Array<[Table, From]>) {
      const wrote = [...(t.rows.get(table) ?? [])];
      if (from === true) for (const id of wrote) ids.add(id);
      else for (let i = 0; i < wrote.length; i += ONE_BY_ONE) for (const id of from(repo, s, wrote.slice(i, i + ONE_BY_ONE))) ids.add(id);
    }
    if (!ids.size) continue;
    const { key, small } = KINDS_KEPT[k] as { key: string; small?: true };
    if (small) { kinds[k] = { all: KINDS[k].read(repo, s) }; continue; }
    const keyed = (r: unknown) => (r as Record<string, string>)[key];
    const rows = ids.size > ONE_BY_ONE ? KINDS[k].read(repo, s).filter((r) => ids.has(keyed(r))) : KINDS[k].read(repo, s, [...ids]);
    for (const r of rows) ids.delete(keyed(r));
    kinds[k] = { rows, ...(ids.size ? { gone: [...ids] } : {}) };
  }
  const whole: Record<string, unknown> = {};
  for (const k of WHOLE_NAMES) if (Object.keys(WHOLES[k].tables).some((table) => t.rows.get(table as Table)?.size)) whole[k] = WHOLES[k].read(repo, s);
  if (t.check) checkAfter(repo, t, kinds);
  return { workspaceId: s.workspaceId, seq: nextSeq(), kinds, whole: whole as Partial<Whole> };
}

/** test runs only: the lists read from this table, kept as they are before the act's first write to it */
export function checkBefore(repo: Repo, t: Touched, table: string): void {
  if (!t.check) return;
  for (const k of KIND_NAMES) if (!t.check.has(k) && table in KINDS[k].tables) t.check.set(k, KINDS[k].read(repo, t.s));
}
function checkAfter(repo: Repo, t: Touched, kinds: ChangedKinds): void {
  for (const [k, was] of t.check!) {
    const is = KINDS[k].read(repo, t.s), said = kinds[k];
    const page = JSON.stringify(said ? putRows(was, said, KINDS_KEPT[k]) : was);
    if (page !== JSON.stringify(putRows(is, { rows: [] }, KINDS_KEPT[k]))) throw new Error(`the act changed «${k}» and did not say it, or not all of it (docs/decisions §۱۵۵)`);
  }
}
