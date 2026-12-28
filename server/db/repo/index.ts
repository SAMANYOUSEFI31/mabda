import type { SqlDatabase, SqlLike } from '../sql/types.ts';
import { asSql } from '../sql/sqlite.ts';
import { workspacesMethods } from './workspaces.ts';
import { nodesMethods } from './nodes.ts';
import { objectsMethods } from './objects.ts';
import { changesMethods, type LogJournal } from './changes.ts';
import type { Scope } from './shared.ts';
import { checkBefore, watched } from '../changeSet.ts';
import { canvasMethods } from './canvas.ts';
import { relationsMethods } from './relations.ts';
import { thoughtsMethods } from './thoughts.ts';
import { notesMethods } from './notes.ts';
import { deliverablesMethods } from './deliverables.ts';
import { textVersionsMethods } from './textVersions.ts';
import { ledgerMethods } from './ledger.ts';
import { sessionsMethods } from './sessions.ts';
import { specsMethods } from './specs.ts';
import { filesMethods } from './files.ts';
import { judgmentsMethods } from './judgments.ts';
import { packsMethods } from './packs.ts';
import { templatesMethods } from './templates.ts';
import { metricsMethods } from './metrics.ts';
import { usageMethods } from './usage.ts';
import { stateMethods } from './state.ts';

export * from './shared.ts';

/** in test runs a list that several readers share cannot be changed by one of them: such a line is an error there, not a wrong answer later */
const SHARED_IS_FROZEN = process.env.MABDA_CHECK_LINKS === '1';
const frozen = <T>(v: T): T => { if (Array.isArray(v)) v.forEach((r) => Object.freeze(r)); return Object.freeze(v); };

/**
 * The one entrance to the data. The domains live in their own files (one per concern, see docs/current/engineering/architecture.md → نقشهٔ پوشه‌ها) and are
 * mixed into this class, so `repo.createObject(...)`, `repo.transaction(...)` and every cross-domain call are unchanged.
 */
export class Repo {
  /** the storage adapter (SQLite or Postgres, server/db/sql); a raw better-sqlite3 handle is wrapped */
  readonly db: SqlDatabase;
  /** every row an act writes to is noted here, whichever code writes it (server/db/changeSet.ts) */
  constructor(db: SqlLike) {
    this.db = watched(asSql(db), {
      act: () => this.journal?.touched,
      before: (table) => { if (this.journal?.touched) checkBefore(this, this.journal.touched, table); this.journal?.reads.clear(); },
    });
  }
  /**
   * A whole list read inside an act is read once until something is written: the same act asks for the same lists several times (what it
   * touched, what is stale, what it answers). Outside an act every reading is a fresh one.
   */
  once<T>(s: Scope, name: string, ids: string[] | undefined, read: () => T): T {
    const reads = this.journal?.reads; if (!reads || ids) return read();
    const key = `${name} ${s.workspaceId} ${s.userId}`;
    if (!reads.has(key)) reads.set(key, SHARED_IS_FROZEN ? frozen(read()) : read());
    return reads.get(key) as T;
  }

  /** how deep we are in `withImpact` (objects.ts): only the outermost one reads the whole space */
  impactDepth = 0;

  /** run several writes as one unit (all or none) */
  /** set while an act is being written (server/db/writeBoundary.ts): what it does to the change log */
  journal?: LogJournal;
  /** set while a group of acts is being written (server/db/routes/together.ts): how much text the person keeps, as `assertRoom` last knew it */
  countedText?: { userId: string; stored: number };
  transaction<T>(fn: () => T): T { return this.db.transaction(fn)(); }
}

type Methods = typeof workspacesMethods &
  typeof nodesMethods &
  typeof objectsMethods &
  typeof changesMethods &
  typeof canvasMethods &
  typeof relationsMethods &
  typeof thoughtsMethods &
  typeof notesMethods &
  typeof deliverablesMethods &
  typeof textVersionsMethods &
  typeof ledgerMethods &
  typeof sessionsMethods &
  typeof specsMethods &
  typeof filesMethods &
  typeof judgmentsMethods &
  typeof packsMethods &
  typeof templatesMethods &
  typeof metricsMethods &
  typeof usageMethods &
  typeof stateMethods;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Repo extends Methods {}

Object.assign(Repo.prototype, workspacesMethods, nodesMethods, objectsMethods, changesMethods, canvasMethods, relationsMethods, thoughtsMethods, notesMethods, deliverablesMethods, textVersionsMethods, ledgerMethods, sessionsMethods, specsMethods, filesMethods, judgmentsMethods, packsMethods, templatesMethods, metricsMethods, usageMethods, stateMethods);
