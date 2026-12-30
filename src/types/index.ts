/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The kinds of «مبنا» (decisions §۸۳): a kind is its own only where it BEHAVES differently. Fact: how it is now (a new version
 * when it changes). Observation: what happened on a day (dated, never «قدیمی», evidence for the rest). Decision: one choice
 * (options, «نتیجه چه شد؟»). Principle: a standing guide that may be outweighed (a preference to the AI, not watched for
 * contradictions). Constraint (خط قرمز): binding, the one kind the contradiction engine watches. Names: src/core/kinds.ts
 */
export type ContextType = 'Fact' | 'Observation' | 'Decision' | 'Principle' | 'Constraint';
/** what an item IS. «قدیمی» is not one of them: a truth that needs a look is still truth (§۹۳), so nothing can forget to count it */
export type ContextStatus = 'Confirmed' | 'Proposed' | 'Superseded' | 'Archived';
/** what an item is SHOWN as (and what older rows and the change history may hold as a status): asked through src/core/contextStatus.ts */
export type ContextState = ContextStatus | 'Needs Review';
/** `Sample`: written by Mabda as an example (first-run spaces, the showcase, the long-use sample), never by the person; only the server sets it */
export type ContextProvenance = 'Onboarding' | 'User Input' | 'AI Suggested' | 'Asset Derived' | 'Imported' | 'Sample';
export type ThoughtKind = 'idea' | 'question' | 'assumption' | 'open_decision';

/** Where a suggestion came from — legacy source kinds remain readable for stored records. */
export interface ObjectSource {
  kind: 'mcp' | 'chat' | 'coach' | 'file' | 'note' | 'paste' | 'user' | 'asset';
  /** legacy external-source label, file name, … */
  label?: string;
  /** why the AI suggested it (shown in the inbox) */
  reason?: string;
  /** the exact passage of the source text this was taken from (verified to occur in it) */
  quote?: string;
  /** kind 'note': the note and the line (a hash of its text) the object was made from — ties a thinking item to its «✓ converted» mark */
  noteId?: string;
  /** stable Thought identity when this object was promoted from a persisted Thought */
  thoughtId?: string;
  /** `quote` is the question (or open decision) this item was written as the answer to; only the server says so (core/answering.ts) */
  asked?: true;
  lineKey?: string;
  /** kind 'asset': the output it was taken from, and which pieces of its text (hashes), so the output says «در مبنا» by them (core/outputParts.ts) */
  outputId?: string;
  partKeys?: string[];
  at: string;
}

export type ThoughtStatus = 'open' | 'resolved';

/** A durable, actionable thought; its source Note is raw Material and may change independently. */
export interface Thought {
  id: string;
  workspaceId: string;
  nodeId: string;
  kind: ThoughtKind | null;
  text: string;
  status: ThoughtStatus;
  sourceNoteId?: string;
  sourceLine?: number;
  sourceLineKey?: string;
  sourceQuote?: string;
  inferred?: boolean;
  resolvedObjectId?: string;
  /** the knowledge this thought became was erased for good: the pointer is gone, the thought says «منبع حذف‌شده» */
  resolvedRemoved?: boolean;
  /** a closed thought that became no item: she set it aside, or it became this section. Read from its history; absent = not recorded */
  closedAs?: { how: 'set_aside' } | { how: 'note' } | { how: 'section'; nodeId: string };
  /** where it came from is no longer there: its line was removed from the note, or the note was deleted (the thought stays) */
  sourceState?: 'line_deleted' | 'note_deleted';
  aboutObjectIds?: string[];
  aboutNodeIds?: string[];
  /**
   * An assumption (kind 'assumption') the person works on: «رویش کار می‌کنم» (docs/current/product/product-scope.md → «هویت بخش‌ها»). It stays a
   * thought, never truth; while open it goes to packs in its own labelled section, is checked against red lines and facts, and
   * says so to the outputs made with it. Absent = a raw assumption (or any other thought)
   */
  workingSince?: string;
  /** YYYY-MM-DD: when she wants to look at this thought again, whatever its kind; on that day it waits in «منتظر تو» (decisions §۱۲۴) */
  reviewBy?: string;
  /** «غلط بود»: the working assumption was reviewed and found wrong (status 'resolved', kept in history) */
  refutedAt?: string;
  /** «برچسب»ها (decisions §۱۰۵): the same free labels an item of «مبنا» and an output carry (core/labels.ts) */
  facets?: string[];
  /** +1 on every revision of the text; what an output carried is compared with it (Context Replay). Absent = 1 */
  version?: number;
  /** «نشست»: the work she is doing on this thought, with what she put beside it (core/workSession.ts, decisions §۱۸۰). Absent = none */
  session?: ThoughtSession;
  createdAt: string;
  updatedAt: string;
}
/** one thing put beside a thought in its session. Of an item of «مبنا», the version she had: it does not move when the item does */
export interface SessionSource { kind: 'object' | 'note' | 'thought' | 'asset'; id: string; version?: number }
export interface ThoughtSession {
  sources: SessionSource[];
  draft?: string;
  /** when it was last stored; a save says which one it saw (409 otherwise) */
  at: string;
}

/** Only explicit semantic edits are recorded; presentation edits and reclassification do not create history. */
export interface ThoughtRevision {
  thoughtId: string;
  revision: number;
  beforeText: string;
  afterText: string;
  at: string;
}

export interface ThoughtHistoryEntry {
  kind: 'created' | 'revision' | 'reclassification' | 'resolved' | 'derived' | 'about_updated' | 'source_line_deleted' | 'source_note_deleted' | 'moved'
    /** an assumption: «رویش کار می‌کنم» on / off, its review date, and the three ways of its review */
    | 'working' | 'not_working' | 'review_date' | 'confirmed' | 'refuted'
    /** «کنار گذاشتن» and its undo (or a refused proposal that gave the thought back) */
    | 'set_aside' | 'reopened'
    /** a line of a note, or a whole note, became this thought (its day; none is stored for thoughts from before) */
    | 'became_thought'
    /** its words became a note (decisions §۱۱۰) */
    | 'kept_as_note'
    /** what an open decision rests on was changed (§۱۱۴) */
    | 'rests_on'
    /** what happened to it while it was kept as a fact-with-a-flag in «مبنا» (before §۵۸), carried over word for word */
    | 'truth_history';
  at: string;
  actor: string;
  details: {
    beforeText?: string;
    afterText?: string;
    beforeKind?: ThoughtKind | null;
    afterKind?: ThoughtKind | null;
    parentIds?: string[];
    objectId?: string;
    sourceNoteId?: string;
    sourceQuote?: string;
    /** «moved»: the section before and after, and why when she did not move the thought itself (its section was removed) */
    beforeNodeId?: string;
    afterNodeId?: string;
    reason?: string;
    /** review_date / working: the date; confirmed / refuted: her note (evidence or why) */
    reviewBy?: string;
    note?: string;
    /** truth_history: the Change as it was recorded */
    change?: { kind: string; reason?: string; fromVersion?: number; toVersion?: number; before?: Record<string, unknown>; after?: Record<string, unknown> };
  };
}

export interface ThoughtHistoryReport {
  thought: Thought;
  entries: ThoughtHistoryEntry[];
  derivedThoughts: Thought[];
  proposedObject?: ContextObject;
  /** the thoughts it was made from */
  parents: Array<Pick<Thought, 'id' | 'text'>>;
  /** what the note said before, when the whole note became this thought; a line of a note leaves that note its own history */
  noteTexts: TextVersion[];
  /** what each closing or review of it made, by the id its entry names: an item as it stands today, or a section */
  made: Record<string, { object: Pick<ContextObject, 'id' | 'title' | 'status'> } | { section: string }>;
}

/** question, what was weighed (and why each rejected option was rejected), what is expected, and when to look back */
export interface DecisionRecord {
  question?: string;
  options?: Array<{ title: string; /** present = rejected; the reason it was */ rejectedReason?: string }>;
  expectation?: string;
  /** YYYY-MM-DD */
  reviewOn?: string;
  /** what the user expects to see in a Metric by a date — a statement to compare against, never a claim about cause */
  metricExpectation?: MetricExpectation;
}

/** «انتظار»: the Metric, which way it should go, an optional target, and the date by which it is looked at */
export interface MetricExpectation {
  metricId: string;
  direction: MetricDirection;
  targetValue?: number;
  /** YYYY-MM-DD */
  by: string;
}

/** a number the user follows (not a Context object, never a fact): `up` = higher is better */
export type MetricDirection = 'up' | 'down';
export interface Metric {
  id: string;
  workspaceId: string;
  name: string;
  unit: string;
  direction: MetricDirection;
  target?: number;
  archived?: boolean;
  /** «پایش»: the truth (a Context object) this number belongs to. A metric made before monitoring moved onto truths has none
   *  until the person links it (docs/current/product/product-scope.md) */
  objectId?: string;
  /** how often a new number is expected; the calm reminder in «منتظر تو» comes from it. Unset = no reminder */
  cadence?: MetricCadence;
  createdAt: string;
  updatedAt: string;
}
/** weekly or monthly only: a daily number is a habit tracker's rhythm, not the calm upkeep of a truth (product-scope test 2) */
export type MetricCadence = 'week' | 'month';
export type MeasurementSource = 'manual' | 'csv' | 'mcp' | 'demo';
/** one recorded value. Legacy external suggestions remain Proposed until the user confirms them. */
export interface Measurement {
  id: string;
  workspaceId: string;
  metricId: string;
  value: number;
  /** YYYY-MM-DD */
  at: string;
  note?: string;
  source: MeasurementSource;
  status: 'Confirmed' | 'Proposed';
  /** the decision being reviewed when the value was recorded (for future analysis; no meaning is derived from it here) */
  decisionId?: string;
  createdAt: string;
}
/** the user's verdict on a decision's expectation, written with «نتیجه چه شد؟» */
export type ExpectationVerdict = 'met' | 'partial' | 'missed';

export interface RedlineExample { kind: 'good' | 'bad'; text: string }

/** an edit of CONFIRMED knowledge that nobody approved yet: it sits on the object, and no AI, pack, export or engine ever reads it — they read the object's own (approved) text */
export interface ObjectDraft { title: string; content: string; examples?: RedlineExample[]; at: string; reason?: string }

export interface ContextObject {
  id: string;
  workspaceId: string;
  type: ContextType;
  status: ContextStatus;
  /** a truth someone marked «needs a look» by hand (older data, samples). Read it through `isStale`, never alone */
  reviewMark?: true;
  provenance: ContextProvenance;
  title: string;
  content: string;
  nodeId: string; // id of a TreeNode in the same workspace
  /** starts at 1; +1 on every edit of title/content/type (see server/db/repo.ts); a superseding object continues the number */
  version: number;
  supersededById?: string;
  /** set on objects that were SUGGESTED (Proposed): where from and when */
  source?: ObjectSource;
  /** the Gap item (spec requiredContext/suggestedContext `key`) this object fills; objects without it are matched by title (legacy data only) */
  slotKey?: string;
  /** how far the object's effect reaches: 'position' = its node and sub-nodes; 'global' = everywhere. Absent = the type's default (Constraint: global, Fact/Decision: position) */
  reach?: 'global' | 'position';
  /** Stable section anchors for effect. Unset retains the legacy scope; an empty list does not infer an anchor. */
  effectNodeIds?: string[];
  /** up to three short «right / wrong» examples of a red line (a Constraint, or a Decision that reaches everywhere): they travel next to it into the AI request, the Context pack and the validator. Never on samples */
  examples?: RedlineExample[];
  /** the unapproved rewrite of this (Confirmed) object, if any. The text above is still the truth until it is approved */
  draft?: ObjectDraft;
  /** the same rewrite on an item that is not a truth now (archived, replaced, back as a suggestion): nothing is asked about it there, so it is never `draft`; once the item is Confirmed again it is `draft` again (decisions §۱۴۱) */
  heldDraft?: ObjectDraft;
  /** ISO date after which the object no longer applies (never injected, kept in history). Absent = no end */
  validUntil?: string;
  /** an Observation: the day it happened (YYYY-MM-DD). Absent on other kinds; on an Observation stored without one, its creation day */
  observedOn?: string;
  /** «بخش‌های دیگر» (decisions §۸۷): other sections this item belongs to, beside its one home (`nodeId`); one item, never a copy */
  alsoIn?: string[];
  /**
   * NEVER stored on an object (assumptions live in «فکر», docs/decisions §۵۸). Set only on the engines' view of a working
   * assumption (`assumptionAsContext` in src/core/assumptions.ts: a Thought shown to the pack, contradiction and Context Replay
   * engines as a Fact flagged «not knowledge»), so every engine keeps one rule for it
   */
  assumption?: boolean;
  /** YYYY-MM-DD: the engines' view of a working assumption carries its review date (see `assumption`) */
  reviewBy?: string;
  /** optional record of how a Decision was made (kept closed by default in the editor) */
  record?: DecisionRecord;
  /** one free axis across the tree: names the user picks («مخاطب سازمانی», «فصل پاییز»). Not a hierarchy */
  facets?: string[];
  /** an example that came with a starter or a template: shown grey as «نمونه», and NEVER seen by any AI or engine (repo.listObjects hides it) until the user writes her own over it */
  sample?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** what the UI hands over to be saved: the server assigns id, version and timestamps */
export type ContextDraft = Omit<ContextObject, 'id' | 'version' | 'createdAt' | 'updatedAt'> & Partial<Pick<ContextObject, 'id' | 'version' | 'createdAt' | 'updatedAt'>>;

export type RelationshipType = 'belongs_to' | 'depends_on' | 'supersedes' | 'derived_from' | 'overrides';

export interface ContextRelationship {
  id: string;
  sourceId: string;
  targetId: string;
  type: RelationshipType;
  createdAt: string;
}

export type ContextChangeKind =
  | 'created' | 'edited' | 'status_changed' | 'superseded' | 'archived'
  | 'proposal_accepted' | 'proposal_rejected' | 'contradiction_resolved' | 'imported' | 'review_accepted' | 'outcome_noted' | 'node_from_note' | 'node_deleted' | 'node_restored' | 'node_moved' | 'purged'
  | 'metric_created' | 'metric_edited' | 'metric_archived' | 'metric_restored' | 'measurement_added' | 'measurement_proposed' | 'measurement_removed';
export type ContextChangeActor = 'user' | 'mcp' | 'chat' | 'coach' | 'import' | 'system';

/** One append-only record of what happened to a Context object. `reason` is for people only: it is never injected into a model prompt. */
export interface ContextChange {
  id: string;
  workspaceId: string;
  objectId: string;
  fromVersion: number;
  toVersion: number;
  kind: ContextChangeKind;
  actor: ContextChangeActor;
  /** e.g. a legacy external-source label or the file name */
  actorLabel?: string;
  reason?: string;
  /** only the fields that changed */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  at: string;
}

export interface TreeNode {
  id: string;
  label: string;
  parentId?: string;
  description: string;
  /** system nodes can only be renamed: no delete, no move */
  /** position among siblings */
  order?: number;
}

/** Free-form note on a node. Never injected into the model; «extract» turns it into Proposed objects. */
export interface Note {
  id: string;
  workspaceId: string;
  nodeId: string;
  content: string;
  /** what she wrote it as (decisions §۱۰۶): true = written as thoughts, the row only keeps their lines; false = a note of hers;
   *  absent = from before it was recorded, so its text decides (core/noteRecord.ts) */
  asThought?: boolean;
  /** how many «نسخه‌های قبلی» it has (§۱۱۷); counted by the server on every read, absent = none */
  earlierTexts?: number;
  createdAt: string;
  updatedAt: string;
}

/** Exactly which version of which object was injected into the model when an asset was produced. */
export interface UsedContextRef {
  id: string;
  version: number;
  /** the section the item stood in when the output was built: the place is part of what the reader saw («node» in the pack).
   *  A later move to another section makes the output «قدیمی» (scope_changed). Absent on outputs made before it was kept. */
  nodeId?: string;
  /** the section's place in the tree at that time (`placeOf`: its id, then its parents up to the root). Moving the whole section
   *  elsewhere changes it even though `nodeId` stays: the pack's «node» path changed, so the output is stale too */
  place?: string;
  /** a monitored truth whose number went into the text (the pack's «اندازه‌گیری‌ها»): which monitor and which recorded number it
   *  carried. A newer confirmed number with another value makes only these outputs «قدیمی» (docs/decisions §۴۲) */
  number?: NumberRef;
  /** the item was taken out of this text (§۱۱۶), at this time: the text has to match it, but was not made from it. What changed before that
   *  moment is no news for it, and it is never counted among what the output was built from */
  takenAt?: string;
}

export interface NumberRef {
  metricId: string;
  measurementId: string;
  value: number;
  at: string;
}

export interface UsedFileChunk {
  fileId: string;
  index: number;
}

export type FileStatus = 'uploaded' | 'processing' | 'ready' | 'failed';

export interface StoredFile {
  id: string;
  workspaceId: string;
  nodeId?: string;
  name: string;
  mime: string;
  sizeBytes: number;
  status: FileStatus;
  /** estimated tokens of the extracted text (this is what the monthly quota counts) */
  tokens: number;
  chunkCount: number;
  summary?: string;
  error?: string;
  createdAt: string;
}

export interface WorkstreamSpec {
  id: string;
  title: string;
  target: string;
  description: string;
  requiredContext: Array<{
    key: string;
    label: string;
    description: string;
    nodeId: string;
    dependsOn?: string[];
  }>;
  suggestedContext: Array<{
    key: string;
    label: string;
    description: string;
    nodeId: string;
  }>;
  optionalContext: Array<{
    key: string;
    label: string;
    description: string;
    nodeId: string;
  }>;
  deliverables: Array<DeliverableSpec>;
  /** the public framework this workstream follows (named, never quoted) */
  reference?: string;
  /** the kinds of space it is written for (audience.md); absent = work */
  purposes?: Array<'personal' | 'work' | 'project' | 'other'>;
  /** rules every output of this workstream must obey; Confirmed Constraint objects are applied on top automatically */
  guardrails?: string[];
}

export type OutputBandId = 'short' | 'medium' | 'long';

export interface DeliverableSpec {
  id: string;
  title: string;
  type: 'Asset' | 'Deliverable';
  description: string;
  order: number;
  /** ids of other deliverables of the same spec that must exist before this one can be built (graph, no cycles) */
  dependsOn?: string[];
  /** length of the output; default depends on the type */
  outputBand?: OutputBandId;
  acceptanceCriteria: string[];
}

export interface GapItem {
  key: string;
  label: string;
  importance: 'required' | 'suggested' | 'optional';
  nodeId: string;
  status: 'missing' | 'ambiguous' | 'confirmed';
  question: string;
  suggestedAnswers: string[];
  dependsOn?: string[];
}

export interface ReadinessResult {
  score: number; // 0 to 100
  status: 'ready' | 'needs_work' | 'blocked';
  /** every required item is Confirmed, not an assumption and not ambiguous — only then may the summary say «all confirmed» */
  fullyConfirmed: boolean;
  /** required items that are really confirmed (a Proposed or ambiguous one does not count, whatever the weighted score) */
  confirmedCount: number;
  totalRequired: number;
  gaps: GapItem[];
  summary: string;
}

/** how a contradiction was found: deterministic rule, or the decision layer's answer for a candidate pair */
export type ContradictionSource = 'rule' | 'semantic';

export interface Contradiction {
  source?: ContradictionSource;
  id: string;
  itemA: ContextObject;
  itemB: ContextObject;
  reason: string;
  suggestedResolution: string;
}

export type ExecutionMode = 'fast' | 'auto' | 'critique' | 'sensitive';

/** one change she saw behind an output and answered «هنوز درست است»: the exact change (core/impactEngine.ts staleKey), so a later one asks again */
export interface AnsweredChange { ids: string[]; state: string }

/** a text an output had before, with its own basis and source */
export type EarlierOutputText = Pick<GeneratedDeliverable, 'content' | 'usedContext' | 'createdAt' | 'blocks' | 'source' | 'sourcePackId' | 'stillRight' | 'editedAt'>;

/** what can have «نسخه‌های قبلی»: a thought and an item of «مبنا» keep their own history */
export type TextOwner = 'note' | 'output';
/** one earlier text of a note or an output (decisions §۱۱۷); `at` = when it was written */
export interface TextVersion {
  id: string;
  at: string;
  content: string;
  /** of an output: what that text rested on and came from */
  output?: Omit<EarlierOutputText, 'content'>;
}

export interface GeneratedDeliverable {
  id: string;
  /** archived: out of the list (and of the stale count), still replayable; set only by the server */
  archivedAt?: string;
  workspaceId: string;
  workstreamId: string;
  deliverableId: string;
  title: string;
  content: string;
  executionMode: ExecutionMode;
  /** the exact objects (id + version) injected into the model — Context Replay and the impact engine read this */
  usedContext: UsedContextRef[];
  /** knowledge this output was built from that was later erased for good (permanent delete): the output keeps its text; Replay says «N منبع حذف‌شده» */
  removedSources?: number;
  usedFileChunks?: UsedFileChunk[];
  /** made outside Mabda (for example a pasted answer): which AI, and the Context pack it was built from */
  source?: ObjectSource;
  sourcePackId?: string;
  /** what the request it came from was for: its sections (empty = the whole space) and labels. Read from the request's record by the
   *  server on every read, never stored on the output (core/outputPlace.ts, decisions §۱۰۵) */
  madeFrom?: { nodeIds: string[]; facets?: string[] };
  /** when that request was copied: the text has read its basis up to then, not up to the paste. Read from the record like `madeFrom` (§۱۳۴) */
  askedAt?: string;
  /** «بخش و برچسب» she set herself; absent = what the records say (core/outputPlace.ts). An empty list is her choice of none */
  nodeIds?: string[];
  facets?: string[];
  /** per-criterion / per-guardrail validator results shown under the output */
  checks?: import('./ai').CheckResult[];
  critiqueFeedback?: {
    score: number;
    strengths: string[];
    improvementsMade: string[];
    checklistPassed: string[];
  };
  rebuildCount: number;
  createdAt: string;
  /** set by the server on every save: the version a later save must have seen (409 otherwise) */
  updatedAt?: string;
  /** when she last corrected this text by hand (§۱۱۹); a text that took its place starts without it. It never says the text matches today's
   *  basis: only her answer (`stillRight`) does */
  editedAt?: string;
  /** the one earlier text an output kept before §۱۱۷, with what THAT text rested on. No longer written: it is read as this output's
   *  first version (server/db/repo/textVersions.ts), and stays where it is */
  previous?: EarlierOutputText;
  /** how many «نسخه‌های قبلی» it has (§۱۱۷); counted by the server on every read, never stored */
  earlierTexts?: number;
  /** «هنوز درست است» on an output: the changes she saw and judged its text right after (decisions §۱۰۹). About this text only: a new text
   *  starts with none, an earlier one brought back has the answers that were given about it (§۱۱۷) */
  stillRight?: AnsweredChange[];
  /** `content` is Markdown; blocks keep the per-block structure for Context/asset actions */
  blocks?: ContentBlock[];
  plan?: AiPlan;
  usage?: UsageSummary;
  /** the validator did not approve the final output (shown honestly) */
  validationFailed?: boolean;
}

export interface ContextSuggestion {
  id: string;
  type: ContextType;
  nodeId: string;
  title: string;
  content: string;
  reason: string;
}

import type { AiErrorInfo, AiPlan, ContentBlock, UsageSummary } from './ai';

export type ChatMode = 'discovery' | 'audit' | 'advisor';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  executionMode: 'auto' | 'deep';
  suggestions?: ContextSuggestion[];
  /** structured answer (Markdown blocks); `content` is the same text as Markdown */
  blocks?: ContentBlock[];
  plan?: AiPlan;
  usage?: UsageSummary;
  /** set when the request failed — the UI shows it with a retry button instead of any answer text */
  error?: AiErrorInfo;
  streaming?: boolean;
  /** exact objects (id + version) injected for this answer — saved with an asset made from one of its blocks */
  usedContext?: UsedContextRef[];
  groundedNodeIds?: string[];
  groundedCount?: number;
  reasoningNotes?: string;
}

export interface ChatSession {
  id: string;
  workspaceId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  chatMode: ChatMode;
  selectedNodeIds: string[]; // specific nodes selected for grounding, or empty for all
  /** node chat: grounded in this node (+ ancestors) and allowed to propose updates only inside its sub-tree */
  scopeNodeId?: string;
  messages: ChatMessage[];
}

export interface LedgerEntry {
  id: string;
  timestamp: string;
  workspaceId: string;
  action: string;
  mode: ExecutionMode | 'chat_auto' | 'chat_deep' | 'file_processing' | 'note_extract' | 'gap_judge' | 'coach' | 'import_parse' | 'contradiction' | 'memory_import' | 'thread' | 'asset_extract';
  inputTokens: number;
  outputTokens: number;
  estimatedAiCostUsd: number;
  status: 'completed' | 'refunded';
  /** real usage (absent on seed data) */
  cachedTokens?: number;
  thinkingTokens?: number;
  plan?: AiPlan;
  stages?: import('./ai').StageUsage[];
  /** Historical payer marker retained only to report pre-MVP entries correctly; new entries omit it. */
  byok?: boolean;
}

/** a saved Context pack: WHAT to include, resolved through the effective context at the chosen nodes (so scope is respected) */
export interface PackSelection {
  /** nodes the pack is FOR (empty = the whole tree) */
  nodeIds: string[];
  /** only objects with one of these facets (empty = any) */
  facets: string[];
  /** besides Confirmed (always), which other statuses are listed — always under «تأییدنشده, واقعیت نیست» */
  statuses: Array<'Proposed' | 'Needs Review'>;
  /** assumptions go in their own labelled section, with the rule */
  includeAssumptions: boolean;
  /** the sub-sections of the picked sections are read too (src/core/packScope.ts). Absent = no: a pack saved before this switch keeps what it had */
  withChildren?: boolean;
  /** `facets` chooses the assumptions too (§۱۰۵). Absent = no: when the pack was saved an assumption could carry no label, so she never chose to leave one out; an unlabelled one still comes */
  assumptionsByLabel?: boolean;
}
export interface SavedPack {
  id: string; workspaceId: string; name: string; selection: PackSelection; /** a short instruction for the AI that opens the pack */ instruction: string; createdAt: string; updatedAt: string;
  /** a saved «درخواست برای AI»: the kind of work and the user's one line (the template). Both absent = a plain pack. It is resolved afresh each time (src/core/aiRequest.ts) */
  kind?: 'question' | 'audit' | 'draft' | 'decision' | 'change_review' | 'free';
  template?: string;
}

export interface Workspace {
  /** what the space is for, chosen when it is made: it picks the wording and which start templates are offered (absent = work, as
   *  before). «دیگر» ('other') was stored as 'empty' before; the server reads it through `purposeOf` */
  purpose?: 'personal' | 'work' | 'project' | 'other';
  /** the space's own colour, 1–6 (src/core/spaceColor.ts; tokens `swatch.<n>-*`): given by the server when the space is made,
   *  changed by her in the space menu. Only «which space am I in», never status */
  color?: number;
  /** the start template the space was made from (src/core/spaceTemplates.ts); set once, by the server, when it is made */
  startTemplate?: string;
  /** the workspace is archived: hidden from the menu, nothing deleted; set only by the server («بایگانی») */
  archivedAt?: string;
  id: string;
  name: string;
  slug: string;
  description: string;
  todayChatCount: number;
  /** YYYY-MM-DD (Tehran) the count belongs to; a different day means the count is 0 */
  chatCountDay?: string;
  /** the built-in showcase workspace: never counted against the fair-use limits (workspaces, objects, files) or the account's usage; set only by the server */
  isDemo?: boolean;
  /** which built-in workstreams of the library this workspace shows. Absent = all of them (workspaces that existed before the library keep their behaviour); new workspaces start with none */
  enabledSpecIds?: string[];
  createdAt: string;
}
export * from './ai';
export * from './state';
