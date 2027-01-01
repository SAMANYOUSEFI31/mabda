/**
 * What the page and the server say to each other (docs/decisions §۱۵۶; docs/current/engineering/architecture.md «قرارداد»).
 *
 * One row for each request: what is sent, and what is answered. Both sides are written against this row and nothing else: the page asks with
 * `ask('POST /…')` (src/services/dataApi.ts), the server answers under the same name (`on('POST /…')`, server/db/routes/context.ts). So a
 * field renamed on one side does not compile on the other, and a request of another shape is refused at the door before any of it is read.
 *
 * The lists of the space are in no answer: what an act did to them comes with every act alike (`changed`, docs/decisions §۱۵۵).
 */
import type {
  ChatSession, ContextChange, ContextDraft, ContextObject, ContextProvenance, ContextStatus, ContextType, DecisionRecord, ExpectationVerdict, GeneratedDeliverable, LedgerEntry,
  Measurement, Metric, MetricCadence, MetricDirection, Note, ObjectSource, PackSelection, RedlineExample, SavedPack, SessionSource, StoredFile, TextVersion, Thought, ThoughtHistoryReport, ThoughtKind,
  ThoughtRevision, TreeNode, Workspace, WorkstreamSpec,
} from '../types';
import type { ContentBlock, UsageSummary } from '../types/ai';
import type { CoachQuota, CoachResultInfo, CostReportRowInfo, FileChargeInfo, FileQuotaInfo, ImpactInfo, ImportParseResult, PackInfo, ProcessedFile, UsageInfo, WorkspaceState } from '../types/state';
import type { AiRequestResult, RequestKind } from './aiRequest';
import type { ImportChunk } from './docImportEdit';
import type { Explain } from './scopeExplain';
import { asked, fields, flag, listOf, loose, num, opt, orNull, recordOf, text, word, type Of, type Shape } from './shape.ts';

/** an act whose answer is only that it was stored */
export type Stored = object;
/** what she ticked: the places that lose the words too */
export type PurgePicks = Record<'notes' | 'thoughts' | 'sessions' | 'deliverables' | 'items', string[]>;
/** what an erase for good would touch (server/db/removal.ts → purgeImpact) */
export interface PurgeImpactInfo {
  title: string; status: string; versions: number; changes: number; relationships: number;
  /** its monitor and every number go with it */
  monitor: { numbers: number } | null;
  usedIn: Array<{ id: string; title: string }>;
  /** thoughts that were only ABOUT it or became it: they stay and say «منبع حذف‌شده» */
  pointers: { thoughtsAbout: number; thoughtsConverted: number };
  /** where else its words are (server/db/purgeCopies.ts). `sure` = ticked from the start: only these words would go */
  copies: {
    notes: Array<{ id: string; nodeLabel: string; lines: number; earlier: number; sure: boolean }>;
    /** `origin`: the living item it became, whose quote of it goes with it */
    thoughts: Array<{ id: string; nodeLabel: string; status: string; sure: boolean; origin?: string }>;
    sessions: Array<{ id: string; title: string }>;
    /** `now`: today's text says it, so the whole output goes; else only its earlier versions lose the lines */
    deliverables: Array<{ id: string; title: string; now: boolean; earlier: number; sure: boolean }>;
    /** other items that say it only in their past */
    items: Array<{ id: string; title: string }>;
    files: Array<{ id: string; name: string }>;
    stays: Array<{ kind: 'item' | 'template' | 'request' | 'section' | 'number' | 'record'; name?: string }>;
  };
  /** the mark of what she was shown: sent back with the last press, so nothing newer than it is erased */
  seen: string;
}
export interface ArchiveInfo {
  objects: ContextObject[]; restoreTo?: Record<string, string>;
  /** `draft`: «برگرداندن» puts the old text as a draft on it (a version), else it comes back as a suggestion */
  supersededBy?: Record<string, { id: string; title: string; active: boolean; draft?: boolean }>;
  removals: Array<{ id: string; kind: string; label: string; createdAt: string }>; deliverables: GeneratedDeliverable[];
}
/** «سند به یادداشت‌ها»: the preview of the notes a document would become (nothing is saved) and the commit */
export interface DocumentPreviewInfo {
  name: string; text: string; hash: string; chars: number; chunks: ImportChunk[]; headings: string[];
  duplicate?: { fileId: string; name: string; importedAt: string; noteCount: number };
}
export interface DocumentImportResult { duplicate: boolean; file: StoredFile; notes: Note[]; thoughts: Thought[]; nodes: TreeNode[] }
/** what an «درخواست برای ابزار دیگر» asked, kept on its record so «درخواست دوباره» reopens the same one. `excludeIds`: taken off by hand; `only`: nothing but what she chose; `replaces`: the output its answer updates */
export interface PackRequest { kind: RequestKind; request: string; scopeNodeIds: string[]; withChildren?: boolean; facets?: string[]; extraIds?: string[]; excludeIds?: string[]; only?: boolean; replaces?: string }
export interface SavedTemplate { id: string; kind: 'node' | 'workstream'; name: string; payload: unknown; createdAt: string }
type PackCounts = Record<string, number>;
/** what each act of a group answered with, in order */
export type Together = { acts: Array<{ object?: ContextObject; note?: Note; metric?: Metric; undoId?: string }>; impact: ImpactInfo };

/** why, and by whose hand: any act that is written into the history may say it */
const why = { reason: opt(text), change: opt(loose<{ actor?: string; label?: string; reason?: string }>()) };
const nothing = fields({});
const act = <A,>() => <B,>(sent: Shape<B>) => ({ sent, answer: undefined as unknown as A });
/** a request with nothing to send: a reading, or an act that its address says whole */
const plain = <A,>() => act<A>()(nothing);
/** a file in a form (the upload part reads it), or the same as a text */
const inForm = <A,>() => act<A>()(loose<FormData | { file?: unknown; text?: string; name?: string; nodeId?: string }>());

const recordText = { type: word<ContextType>(), title: text, content: text, nodeId: text };
const place = fields({ x: num, y: num });
const savedPack = { name: text, instruction: opt(text), selection: loose<PackSelection>(), kind: opt(word<RequestKind>()), template: opt(text) };
const turns = <R extends string>() => listOf(fields({ role: word<R>(), content: text }));

export const CONTRACT = {
  // ── spaces ──
  'POST /bootstrap': act<{ workspaces: Workspace[]; imported: unknown }>()(fields({ legacy: opt(loose<object>()) })),
  'POST /demo/reset': plain<{ workspaces: Workspace[]; workspaceId: string }>(),
  'POST /demo/life/reset': plain<{ workspaces: Workspace[]; workspaceId: string }>(),
  'GET /workspaces': plain<{ workspaces: Workspace[] }>(),
  'PUT /workspaces/:wid': act<Workspace>()(recordOf<Workspace>({ id: text, name: text })),
  'GET /workspaces/:wid/state': plain<WorkspaceState>(),
  'POST /workspaces/:wid/archive': act<{ workspaces: Workspace[] }>()(fields({ archive: opt(flag) })),
  'DELETE /workspaces/:wid': act<{ removed: number; workspaces: Workspace[] }>()(fields({ confirmName: opt(text) })),
  /** «حذف همهٔ داده‌ها»: every row of this user in every table */
  'POST /account/delete-all': act<{ removed: number; workspaces: Workspace[] }>()(fields({ confirm: asked(text) })),
  'GET /workspaces/:wid/backup': plain<unknown>(),
  'POST /backup/restore': act<{ workspace: Workspace; workspaces: Workspace[] }>()(fields({ backup: loose<unknown>() })),

  // ── sections ──
  'POST /workspaces/:wid/nodes': act<{ node: TreeNode }>()(fields({ parentId: opt(text), label: text, description: opt(text) })),
  'POST /workspaces/:wid/nodes/from-items': act<{ node: TreeNode; moved: number }>()(fields({ parentId: opt(text), label: text, notes: listOf(text), thoughts: listOf(text), objects: listOf(text) })),
  /** `expected…`: what she saw. A section has no time stamp, so that is the check */
  'PATCH /workspaces/:wid/nodes/:id': act<Stored>()(fields({ label: opt(text), description: opt(text), expectedLabel: opt(text), expectedDescription: opt(text) })),
  'POST /workspaces/:wid/nodes/:id/move': act<Stored>()(fields({ parentId: opt(text), index: opt(num), reason: opt(text) })),
  'DELETE /workspaces/:wid/nodes/:id': plain<{ removal: { id: string; label: string } }>(),
  /** «واگرد»: a node removal is undone on the server (the sections, what moved, what was archived) */
  'POST /workspaces/:wid/removals/:id/undo': plain<Stored>(),
  'DELETE /workspaces/:wid/removals/:id': plain<{ ok: true }>(),

  // ── archive and erase ──
  'GET /workspaces/:wid/archive': plain<ArchiveInfo>(),
  /** `as`: what she got back: the item as a truth or a suggestion, or its old text as a draft on the truth in force */
  'POST /workspaces/:wid/objects/:id/restore': act<{ object: ContextObject; as: 'truth' | 'proposal' | 'draft'; impact: ImpactInfo }>()(fields({ nodeId: opt(text) })),
  /** `linked`: the links the same form wrote with the item, so they are not «something since» */
  'POST /workspaces/:wid/objects/:id/undo-create': act<Stored>()(fields({ linked: opt(listOf(text)) })),
  'GET /workspaces/:wid/objects/:id/purge-impact': plain<{ impact: PurgeImpactInfo }>(),
  'DELETE /workspaces/:wid/objects/:id/permanent': act<{ purged: string; scrubbed: Record<keyof PurgePicks, number> }>()(fields({
    confirm: opt(flag), seen: opt(text), copies: opt(fields({ notes: opt(listOf(text)), thoughts: opt(listOf(text)), sessions: opt(listOf(text)), deliverables: opt(listOf(text)), items: opt(listOf(text)) })),
  })),
  'POST /workspaces/:wid/deliverables/:id/archive': plain<Stored>(),
  'POST /workspaces/:wid/deliverables/:id/restore': plain<Stored>(),
  'DELETE /workspaces/:wid/deliverables/:id': plain<{ versions: TextVersion[] }>(),

  // ── items ──
  /** `dependsOn`, `affects`: written with the item, in one act: what it rests on, and what rests on it */
  'POST /workspaces/:wid/objects': act<{ object: ContextObject }>()(fields({
    /** never used: the server names a new row */ id: opt(loose<unknown>()),
    ...recordText, ...why, provenance: word<ContextProvenance>(), status: opt(word<ContextStatus>()), dependsOn: opt(listOf(text)), affects: opt(listOf(text)), source: opt(loose<ObjectSource>()), slotKey: opt(text),
    reach: opt(word<NonNullable<ContextObject['reach']>>()), effectNodeIds: opt(listOf(text)), validUntil: opt(text), assumption: opt(flag), reviewBy: opt(text), record: opt(loose<DecisionRecord>()), facets: opt(listOf(text)), examples: opt(loose<RedlineExample[]>()), observedOn: opt(text),
  })),
  'PATCH /workspaces/:wid/objects/:id': act<{ object: ContextObject; impact: ImpactInfo }>()(fields({
    ...why, type: opt(word<ContextType>()), title: opt(text), content: opt(text), nodeId: opt(text), provenance: opt(word<ContextProvenance>()), status: opt(word<ContextStatus>()), slotKey: opt(text),
    reach: opt(orNull(word<NonNullable<ContextObject['reach']>>())), effectNodeIds: opt(listOf(text)), validUntil: opt(orNull(text)), assumption: opt(flag), reviewBy: opt(orNull(text)), record: opt(orNull(loose<DecisionRecord>())),
    facets: opt(orNull(listOf(text))), alsoIn: opt(orNull(listOf(text))), examples: opt(orNull(loose<RedlineExample[]>())), observedOn: opt(orNull(text)), asDraft: opt(flag), expectedUpdatedAt: opt(text),
  })),
  /** several items labelled or moved together: all or none (decisions §۱۱۳) */
  'POST /workspaces/:wid/objects/arrange': act<{ objects: ContextObject[] }>()(fields({ items: listOf(fields({ id: text, facets: opt(orNull(listOf(text))), nodeId: opt(text), alsoIn: opt(orNull(listOf(text))), expectedUpdatedAt: opt(text) })) })),
  /** `expectedUpdatedAt`: the version whose draft she read; the act refuses without it, and says why */
  'POST /workspaces/:wid/objects/:id/draft/approve': act<{ object: ContextObject; impact: ImpactInfo }>()(fields({ ...why, expectedUpdatedAt: asked(text) })),
  'DELETE /workspaces/:wid/objects/:id/draft': act<{ object: ContextObject }>()(fields({ expectedUpdatedAt: asked(text) })),
  'POST /workspaces/:wid/objects/:id/supersede': act<{ previous: ContextObject; object: ContextObject; impact: ImpactInfo }>()(fields({ ...recordText, ...why, provenance: word<ContextProvenance>(), source: opt(loose<ObjectSource>()), record: opt(loose<DecisionRecord>()), facets: opt(listOf(text)), expectedUpdatedAt: opt(text) })),
  /** accept a proposal AND replace an existing object with it */
  'POST /workspaces/:wid/objects/:id/replace': act<{ impact: ImpactInfo }>()(fields({ ...why, replacesId: text, nodeId: opt(text), reach: opt(word<NonNullable<ContextObject['reach']>>()), effectNodeIds: opt(listOf(text)), expectedUpdatedAt: opt(text), expectedProposalUpdatedAt: opt(text) })),
  'PUT /workspaces/:wid/objects/:id/dependencies': act<Stored>()(fields({ ...why, dependsOn: listOf(text), expectedDependsOn: opt(listOf(text)) })),
  'POST /workspaces/:wid/objects/:id/overrides': act<Stored>()(fields({ ...why, targetId: text })),
  'POST /workspaces/:wid/objects/:id/overrides/remove': act<Stored>()(fields({ ...why, targetId: text })),
  'POST /workspaces/:wid/objects/:id/review-accept': act<{ change: ContextChange; object?: ContextObject }>()(fields({ ...why, expectedUpdatedAt: opt(text) })),
  'POST /workspaces/:wid/objects/:id/outcome': act<{ change: ContextChange; object?: ContextObject }>()(fields({ ...why, text: opt(text), verdict: opt(word<ExpectationVerdict>()), asObservation: opt(flag) })),
  'GET /workspaces/:wid/changes/log': plain<{ changes: ContextChange[] }>(),
  'POST /workspaces/:wid/weekly-review/done': plain<{ weeklyReviewAt: string }>(),

  // ── the two boards ──
  'POST /workspaces/:wid/canvas/decisions/move': act<{ object?: ContextObject }>()(fields({ ...why, objectId: text, lane: text, nodeId: opt(text), beforeId: opt(text), afterId: opt(text), confirmBackward: opt(flag) })),
  'POST /workspaces/:wid/canvas/decisions/reset': plain<Stored>(),
  'POST /workspaces/:wid/canvas/connect': act<Stored>()(fields({ ...why, fromId: text, toId: text, type: word<'depends_on' | 'supersedes'>(), confirmed: opt(flag) })),
  'POST /workspaces/:wid/canvas/free/notes': act<{ note: Note }>()(fields({ content: text, x: opt(num), y: opt(num), nodeId: opt(text) })),
  'PUT /workspaces/:wid/canvas/free/items/:id': act<Stored>()(place),
  'DELETE /workspaces/:wid/canvas/free/items/:id': plain<Stored>(),
  'PUT /workspaces/:wid/canvas/free/objects/:id': act<Stored>()(place),
  'DELETE /workspaces/:wid/canvas/free/objects/:id': plain<Stored>(),
  'POST /workspaces/:wid/canvas/free/reset': plain<Stored>(),
  'POST /workspaces/:wid/canvas/free/notes/:id/to-knowledge': act<{ object: ContextObject }>()(fields({ type: asked(word<ContextType>()) })),

  // ── notes and thoughts ──
  /** `as: 'note'`: written as a note, whatever its text looks like (without it the server reads it from the text) */
  'POST /workspaces/:wid/notes': act<{ note: Note }>()(fields({ nodeId: text, content: text, as: opt(word<'note'>()) })),
  'PATCH /workspaces/:wid/notes/:id': act<{ note: Note }>()(fields({ content: text, expectedUpdatedAt: opt(text) })),
  'DELETE /workspaces/:wid/notes/:id': plain<{ ok: true; note?: Note; position?: { x?: number; y?: number }; keptThoughts: number; removedThoughts: number }>(),
  'POST /workspaces/:wid/notes/restore': act<{ note: Note }>()(fields({ note: recordOf<Note>({ id: text, content: text }), position: opt(loose<{ x?: number; y?: number }>()) })),
  'POST /workspaces/:wid/notes/:id/move-node': act<{ note: Note }>()(fields({ nodeId: text })),
  'POST /workspaces/:wid/notes/:id/to-thought': plain<{ note: Note; was: Note; thought: Thought }>(),
  'POST /workspaces/:wid/notes/:id/to-thought/undo': act<{ note: Note }>()(fields({ note: recordOf<Note>({ content: text, updatedAt: text }), thoughtId: text, convertedAt: opt(text) })),
  'POST /workspaces/:wid/notes/:id/split': act<{ created: TreeNode[] }>()(fields(why)),
  'GET /workspaces/:wid/notes/:id/source': plain<object>(),
  'POST /workspaces/:wid/notes/:id/extract': plain<{ created: ContextObject[]; usage: UsageSummary }>(),
  'POST /workspaces/:wid/thoughts/:id/revise': act<{ thought: Thought; revisions: ThoughtRevision[]; note?: Note }>()(fields({ text, expectedUpdatedAt: opt(text), nodeId: opt(text), facets: opt(listOf(text)) })),
  'POST /workspaces/:wid/thoughts/:id/reclassify': act<{ thought: Thought }>()(fields({ kind: orNull(word<ThoughtKind>()) })),
  'POST /workspaces/:wid/thoughts/derive': act<{ thought: Thought; derivedFrom: string[] }>()(fields({ parentIds: listOf(text), nodeId: text, kind: orNull(word<ThoughtKind>()), text })),
  'POST /workspaces/:wid/thoughts/:id/resolve': act<{ thought: Thought }>()(fields({ objectId: opt(text), nodeId: opt(text) })),
  'POST /workspaces/:wid/thoughts/:id/set-aside': plain<{ thought: Thought }>(),
  'POST /workspaces/:wid/thoughts/:id/keep-as-note': plain<{ note: Note; thought: Thought }>(),
  'POST /workspaces/:wid/thoughts/:id/reopen': plain<{ thought: Thought }>(),
  /** what an open decision rests on: the same relation as an item's (§۱۱۴) */
  'PUT /workspaces/:wid/thoughts/:id/dependencies': act<Stored>()(fields({ dependsOn: listOf(text), expectedDependsOn: opt(listOf(text)) })),
  'POST /workspaces/:wid/thoughts/:id/decision-note': plain<{ thought: Thought; note?: Note }>(),
  /** an assumption: «رویش کار می‌کنم» on / off, or its review date (docs/decisions §۵۸) */
  'POST /workspaces/:wid/thoughts/:id/working': act<{ thought: Thought }>()(fields({ working: opt(flag), reviewBy: opt(orNull(text)) })),
  /** «نشست» (§۱۸۰): its sources and draft as they are now, or null to clear it. `seen`: the `at` of the one she worked on (null: there was none) */
  'PUT /workspaces/:wid/thoughts/:id/session': act<{ thought: Thought }>()(fields({ session: orNull(fields({ sources: listOf(fields({ kind: word<SessionSource['kind']>(), id: text, version: opt(num) })), draft: opt(text) })), seen: opt(orNull(text)) })),
  /** the review of an assumption: «درست بود» (a fact), «غلط بود» (closed), «هنوز زود است» (a new date) */
  'POST /workspaces/:wid/thoughts/:id/review': act<{ thought: Thought; object?: ContextObject }>()(fields({ verdict: word<'right' | 'wrong' | 'later'>(), note: opt(text), nodeId: opt(text), reviewBy: opt(text) })),
  'GET /workspaces/:wid/thoughts/:id/history': plain<ThoughtHistoryReport>(),
  'POST /workspaces/:wid/thoughts/:id/about': act<{ thought: Thought }>()(fields({ targets: listOf(fields({ kind: word<'object' | 'node'>(), id: text })) })),
  'POST /workspaces/:wid/thoughts/:id/split': act<{ parent: Thought; children: Thought[] }>()(fields({ children: listOf(fields({ text, kind: word<ThoughtKind>(), nodeId: opt(text) })) })),
  /** `form`: what the form says, when she went through it */
  'POST /workspaces/:wid/thoughts/:id/promote': act<{ object: ContextObject }>()(fields({ ...why, type: asked(word<ContextType>()), form: opt(loose<Partial<ContextDraft>>()), dependsOn: opt(listOf(text)), affects: opt(listOf(text)) })),

  // ── numbers ──
  'GET /workspaces/:wid/metrics': plain<object>(),
  'POST /workspaces/:wid/metrics': act<{ metric: Metric }>()(fields({ ...why, name: opt(text), unit: text, direction: word<MetricDirection>(), target: opt(num), objectId: opt(text), cadence: opt(word<MetricCadence>()) })),
  /** «پایش»: change a monitor (unit, cadence, target …) or link a number made earlier to a truth (`objectId`) */
  'PUT /workspaces/:wid/metrics/:id': act<{ metric: Metric }>()(fields({ ...why, name: opt(text), unit: opt(text), direction: opt(word<MetricDirection>()), target: opt(orNull(num)), objectId: opt(text), cadence: opt(orNull(word<MetricCadence>())) })),
  'POST /workspaces/:wid/metrics/:id/archive': act<{ metric: Metric }>()(fields(why)),
  'POST /workspaces/:wid/metrics/:id/restore': act<{ metric: Metric }>()(fields(why)),
  'POST /workspaces/:wid/measurements': act<{ measurement: Measurement }>()(fields({ ...why, metricId: text, value: num, at: opt(text), note: opt(text), decisionId: opt(text) })),
  'POST /workspaces/:wid/measurements/batch': act<{ added: Measurement[] }>()(fields({ ...why, entries: listOf(fields({ metricId: text, value: num, note: opt(text) })), at: opt(text) })),
  'POST /workspaces/:wid/measurements/csv': act<{ added: number; errors: Array<{ line: number; text: string; reason: string }> }>()(fields({ ...why, text })),
  'POST /workspaces/:wid/measurements/:id/confirm': act<{ measurement: Measurement }>()(fields(why)),
  'POST /workspaces/:wid/measurements/restore': act<Stored>()(fields({ ...why, measurement: recordOf<Measurement>({ id: text, metricId: text }) })),
  'DELETE /workspaces/:wid/measurements/:id': act<Stored>()(fields(why)),

  // ── outputs, their record and earlier versions ──
  'PUT /workspaces/:wid/deliverables/:id': act<{ deliverable: GeneratedDeliverable }>()(recordOf<GeneratedDeliverable & { versions?: TextVersion[]; expectedUpdatedAt?: string }>({ id: text, content: text, createdAt: text, usedContext: loose() })),
  'GET /workspaces/:wid/deliverables/:id/basis-versions': plain<{ versions: Array<{ id: string; version: number; title: string; content: string }> }>(),
  'POST /workspaces/:wid/deliverables/:id/extract': plain<{ created: ContextObject[]; found: number; skipped: number }>(),
  /** «نسخه‌های قبلی» of a note or an output (§۱۱۷); clearing hands them back, so «واگرد» can put them back */
  'GET /workspaces/:wid/versions/:kind/:id': plain<{ versions: TextVersion[] }>(),
  'DELETE /workspaces/:wid/versions/:kind/:id': plain<{ versions: TextVersion[] }>(),
  'POST /workspaces/:wid/versions/:kind/:id': act<{ versions: TextVersion[] }>()(fields({ versions: loose<TextVersion[]>() })),
  'POST /workspaces/:wid/ledger': act<{ entry: LedgerEntry }>()(recordOf<LedgerEntry>({ id: text, timestamp: text })),
  'PUT /workspaces/:wid/sessions/:id': act<{ session: ChatSession }>()(recordOf<ChatSession>({ id: text, updatedAt: text })),
  'DELETE /workspaces/:wid/sessions/:id': plain<{ ok: true }>(),
  'PUT /workspaces/:wid/specs/:id': act<{ spec: WorkstreamSpec }>()(recordOf<WorkstreamSpec>({ id: text, title: text, target: text, deliverables: listOf(loose()) })),

  // ── judgements and conversations of the managed AI (frozen) ──
  'POST /workspaces/:wid/gap/judge': act<{ limited: boolean }>()(fields({ objectIds: listOf(text) })),
  'POST /workspaces/:wid/contradictions/judge': act<{ judged: number; limited: boolean }>()(fields({ objectIds: opt(listOf(text)) })),
  /** the person's decision on a pair; which fields go with which `action` is asked by the act */
  'POST /workspaces/:wid/contradictions/resolve': act<{ impact: ImpactInfo; undoId?: string; exception?: { byId: string; targetId: string; added: boolean } }>()(fields({
    ...why, aId: text, bId: text, action: word<'keep' | 'separate' | 'unseparate' | 'unkeep'>(), keepId: opt(text), moveId: opt(text), nodeId: opt(text), undoId: opt(text), removeException: opt(flag), previous: opt(loose<{ conflict: boolean; reason: string }>()),
  })),
  'GET /workspaces/:wid/coach/quota': plain<CoachQuota>(),
  'POST /workspaces/:wid/coach': act<{ result: CoachResultInfo; quota: CoachQuota }>()(fields({ scope: opt(word<'onboarding' | 'node'>()), nodeId: opt(text), text, history: opt(turns<'user' | 'coach'>()) })),
  'POST /workspaces/:wid/threads/:nodeId/turn': act<{ blocks: ContentBlock[]; markdown: string; created: ContextObject[] }>()(fields({ message: text, history: opt(turns<string>()) })),
  'POST /workspaces/:wid/threads/:nodeId/finish': act<{ note: Note }>()(fields({ transcript: turns<string>() })),

  // ── texts brought in, requests taken out ──
  'POST /workspaces/:wid/memory/document/preview': inForm<DocumentPreviewInfo>(),
  'POST /workspaces/:wid/memory/document': act<DocumentImportResult>()(fields({ name: opt(text), text, chunks: listOf(fields({ text, section: opt(text) })) })),
  'POST /workspaces/:wid/memory/import': act<{ created: ContextObject[]; found: number; skipped: number; truncated: boolean }>()(fields({ text, sourceLabel: opt(text), mode: opt(word<'text' | 'memory'>()) })),
  'POST /workspaces/:wid/imports/parse': act<ImportParseResult>()(fields({ text, packId: opt(text) })),
  'POST /workspaces/:wid/packs': act<PackInfo>()(fields({ specId: opt(text), deliverableId: opt(text), nodeId: opt(text) })),
  'GET /workspaces/:wid/packs': plain<{ packs: Array<{ id: string; title: string; tokens: number; createdAt: string; replaces?: string }> }>(),
  'GET /workspaces/:wid/packs/:id': plain<{ pack: { id: string; title: string; request?: PackRequest; refs?: Array<{ id: string; version: number }> } }>(),
  'POST /workspaces/:wid/ai-requests': act<AiRequestResult & { packId: string; recorded: boolean }>()(fields({
    kind: word<RequestKind>(), request: opt(text), scopeNodeId: opt(text), scopeNodeIds: opt(listOf(text)), withChildren: opt(flag), facets: opt(listOf(text)), tokenBudget: opt(num),
    extraIds: opt(listOf(text)), excludeIds: opt(listOf(text)), only: opt(flag), thoughtIds: opt(listOf(text)), packId: opt(text), record: opt(flag), replaces: opt(text),
  })),
  'GET /workspaces/:wid/saved-packs': plain<{ packs: Array<SavedPack & { tokens: number; counts: PackCounts }> }>(),
  'POST /workspaces/:wid/saved-packs': act<{ pack: SavedPack }>()(fields(savedPack)),
  'PUT /workspaces/:wid/saved-packs/:id': act<{ pack: SavedPack }>()(fields(savedPack)),
  'DELETE /workspaces/:wid/saved-packs/:id': plain<{ ok: boolean; pack?: SavedPack }>(),
  'POST /workspaces/:wid/saved-packs/restore': act<{ pack: SavedPack }>()(fields({ pack: recordOf<SavedPack>({ id: text, name: text }) })),
  'GET /workspaces/:wid/saved-packs/:id/render': plain<{ pack: SavedPack; markdown: string; tokens: number; chars: number; counts: PackCounts; explain: Explain }>(),
  /** the copy of a saved request: its text, and the record its answer is bound to */
  'POST /workspaces/:wid/saved-packs/:id/copy': plain<{ packId: string; markdown: string }>(),
  'POST /workspaces/:wid/saved-packs/preview': act<{ markdown: string; tokens: number; chars: number; counts: PackCounts; explain: Explain }>()(fields({ ...savedPack, name: opt(text) })),

  // ── templates and examples ──
  'POST /workspaces/:wid/samples/delete': act<{ removed: number }>()(fields({ nodeIds: opt(listOf(text)) })),
  'GET /templates': plain<{ templates: SavedTemplate[] }>(),
  'DELETE /templates/:id': plain<{ ok: boolean; template?: SavedTemplate }>(),
  'POST /workspaces/:wid/templates/restore': act<{ templates: SavedTemplate[] }>()(fields({ template: recordOf<SavedTemplate>({ id: text, name: text }) })),
  'POST /workspaces/:wid/templates': act<{ id: string }>()(fields({ kind: word<'node' | 'workstream'>(), sourceId: text, name: opt(text) })),
  'POST /workspaces/:wid/templates/:id/apply': act<{ added?: number; rootId?: string; spec?: WorkstreamSpec }>()(fields({ parentId: opt(text) })),
  'POST /workspaces/:wid/start-templates/:id/apply': act<{ added: number; rootId?: string }>()(fields({ parentId: opt(text), withSamples: opt(flag) })),

  // ── files ──
  'GET /workspaces/:wid/files/quota': plain<FileQuotaInfo>(),
  'POST /workspaces/:wid/files': inForm<{ file: StoredFile; charge: FileChargeInfo; period: string; policy: 'ok' | 'blocked' }>(),
  'GET /workspaces/:wid/files/:id/text': plain<{ text: string }>(),
  'POST /workspaces/:wid/files/:id/process': plain<ProcessedFile>(),
  'POST /workspaces/:wid/files/:id/move': act<{ file: StoredFile }>()(fields({ nodeId: asked(text) })),
  'DELETE /workspaces/:wid/files/:id': plain<{ ok: true }>(),

  // ── counts ──
  'GET /workspaces/:wid/usage': plain<UsageInfo>(),
  'POST /usage': act<{ ok: true }>()(fields({ feature: text })),
  'GET /admin/usage': plain<{ rows: Array<{ feature: string; count: number; lastAt: string }> }>(),
  'GET /admin/cost-report': plain<{ month: string; rows: CostReportRowInfo[] }>(),

  /** several acts under one press (docs/decisions §۱۵۴): the body of each is held to its own row here */
  'POST /workspaces/:wid/together': act<Together>()(fields({ acts: listOf(loose<{ method: string; path: string; body?: unknown; from?: Record<string, [number, string]> }>()) })),
};

export type ActName = keyof typeof CONTRACT;
export type Sent<K extends ActName> = Of<(typeof CONTRACT)[K]['sent']>;
export type Answered<K extends ActName> = (typeof CONTRACT)[K]['answer'];
type Named<P extends string> = P extends `${string}:${infer A}/${infer R}` ? A | Named<R> : P extends `${string}:${infer A}` ? A : never;
/** what the address of a request names: the space, the item … */
export type ParamsOf<K extends ActName> = Record<Named<K>, string>;
/** the address of a request, with its names filled in */
export function addressOf<K extends ActName>(name: K, params: ParamsOf<K>): { method: string; path: string } {
  const [method, path] = name.split(' ');
  return { method, path: path.replace(/:(\w+)/g, (_, p: string) => encodeURIComponent((params as Record<string, string>)[p])) };
}
/** where what was sent does not fit its row; nothing when it does */
export const misfitOf = (name: string, sent: unknown): string | undefined => (CONTRACT as Record<string, { sent: Shape<unknown> }>)[name]?.sent.misfit(sent, '');
