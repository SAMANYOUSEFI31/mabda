/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { changeDraft, dropDraft, storedWhole, useDraft } from '../../services/unsentDrafts';
import { addBox, closeAddBox, switchKind } from '../../services/addBox';
import { nowDate, nowMs } from '../../core/clock';
import { isActiveContext, isPastStatus } from '../../core/contextStatus';
import { HeldDraft } from '../shared/HeldDraft';
import { Names, SaidText } from '../shared/Names';
import { WaitingAside } from './WaitingAside';
import { MoveEffectNote } from '../shared/MoveEffectNote';
import { itemMenu, notHere } from '../shared/itemMenu';
import type { Contradiction } from '../../types';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ContextDraft, ContextObject, RedlineExample, Metric, GeneratedDeliverable, ContextProvenance, ContextRelationship, ContextStatus, ContextType, TreeNode } from '../../types';
import { dependentsOf, planDecisions, unitOf } from '../../core/decisionGraph';
import { openDecisionNodes } from '../../core/openDecisions';
import { ReviewEvidence } from './ReviewEvidence';
import { logUi } from '../../services/activity';
import type { ReviewNeed } from '../../core/decisionGraph';
import { effectPlacesOf, exceptionsOf, placesOf, proposalHasScope, reachOf } from '../../core/effectiveContext';
import { ProposalApproval } from './ProposalApproval';
import { DELETED_SECTION, ancestorIds, defaultNodeId , labelOf } from '../../core/nodeTree';
import { itemsMoveEffect, scopeEffect } from '../../core/scopeMove';
import { indirectReach, redundantLinks } from '../../core/dependencyReduction';
import { thoughtsAbout, stripAbout } from '../../core/thoughtAbout';
import { needsAnswer } from '../../core/answering';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { reachSaid } from '../../core/packScope';
import { influenceOf } from '../../core/influence';
import { InfluencePanel } from './InfluencePanel';
import { MentionTextarea } from '../shared/MentionTextarea';
import { RelationPicker } from './RelationPicker';
import { BeforeAfter } from '../shared/BeforeAfter';
import { affectPlan, affectedBy } from '../../core/relationPlan';
import { basisToOffer, hasTable, kindUnsaid } from '../../core/outputParts';
import { DecisionRecordFields } from './DecisionRecordFields';
import { recordDraftOf, recordDraftOk, recordOf } from '../../core/decisionRecordDraft';
import { BasisOffer } from './BasisOffer';
import { draftRenames, guessTitle, guessType, isAutoTitle, isLeftoverTitle, kindSign } from '../../core/knowledgeGuess';
import { findExactDuplicate, findNearDuplicate, normalizeForDuplicate } from '../../core/quickCapture';
import type { ExactDuplicate } from '../../core/quickCapture';
import { TRUTH_WORD, relabel, thoughtLabel, truthLabel } from '../../core/typedKind';
import { suggestLinks } from '../../core/mentions';
import { AroundPanel } from './AroundPanel';
import { brokenRedLines, governingRedLines } from '../../core/governingRedLines';
import { GoverningRedLines } from '../shared/GoverningRedLines';
import { proposalContext, sameTitled } from '../../core/proposalContext';
import { isExpired } from '../../core/validity';
import { aroundOf } from '../../core/around';
import { EarlierThought } from '../shared/ThoughtPath';
import { ApprovalBadge, EarlierLives, VersionHistoryView } from './VersionHistoryView';
import { conflictPartners, displayState, rivalsPhrase } from '../../core/displayState';
import { AddKindSwitch } from '../shared/AddKindSwitch';
import { AddPlace, isAnswer, packOf, Resumed, useAddWays } from '../shared/AddWays';
import type { AddDraft } from '../../core/addDraft';
import { reasonAllowed, versionHistory, earlierLives } from '../../core/versionHistory';
import type { ContextChange, Measurement, Note } from '../../types';
import { EXAMPLE_LIMIT, EXAMPLE_MAX_CHARS, canHaveExamples, cleanExamples } from '../../core/redlineExamples';
import { metricLabel, monitorOf, unlinkedMetrics } from '../../core/metrics';
import { MonitorFields, MonitorPanel, clearPendingMonitorLink, monitorDraftOf, monitorDraftOk, takePendingMonitorLink } from '../metrics/Monitor';
import type { MonitorDraft } from '../metrics/Monitor';
import { dataApi } from '../../services/dataApi';
import { saveThenClose } from '../../core/saveFlow';
import { useContinuous } from '../shared/continuousAdd';
import { useOwnClose, thinkingLabel, DateField, stopAtUnreadDate, Alert, Badge, Button, Checkbox, Dialog, Icon, Menu, Nuqta, SegmentedControl, Tabs, TextBody, TextField, Textarea, formatJalaliDate, formatNumber, type DialogProps } from '../../ui';
import { NodePicker, NodePickerField } from '../structure/NodePicker';
import { reveal } from '../../ui/keyboard';
import { REACH_WORD, KIND_ASK, KIND_EXAMPLE, KIND_ORDER, defaultReach, hasReachChoice, kindWord } from '../../core/kinds';
import { todayIso } from '../../core/tehranDate';
import { LabelField, useLabelDraft } from '../shared/LabelField';
import { clipWords, joinNames, listNames } from '../../core/said';

/** what the form says beside the item itself; stored with it, all or none (§۱۵۴). Absent: not touched */
export interface ItemExtras {
  /** what this rests on (the whole list) */
  dependsOn?: string[];
  /** what rests on this (the whole list) */
  affects?: string[];
  monitor?: { draft: MonitorDraft; current?: Metric };
}
export interface SaveItemOptions extends ItemExtras { reason?: string; asDraft?: boolean; quiet?: boolean; /** the version this form was opened on */ shownAt?: string }

interface ContextDetailModalProps {
  /** internal: the next round of «ثبت پشت‌سرهم» (set by the wrapper, never by a caller) */
  again?: { saved: number };
  onAgain?: (nodeId: string, count: number) => void;
  /** the app's unresolved contradictions, so the «تناقض» marker matches the counters (UX-04) */
  conflicts?: Contradiction[];
  object: ContextObject | null;
  isOpen: boolean;
  /** set while the form is open: whoever opens another item asks through it first (useAppCore.openContext) */
  leaveRef?: DialogProps['leaveRef'];
  /** which opening this is: another item, or another prefilled draft (drafts have no id yet), is another form */
  opening?: number;
  onClose: () => void;
  /** `reason` only for an edit of confirmed knowledge: it is stored in the Change, never in the text */
  /** resolves to the saved object, or undefined when the save failed (the caller already showed why) */
  /** a member of a concurrent unit: the surface where the whole unit is read and settled together */
  onOpenTogether?: (id: string) => void;
  onSave: (saved: ContextDraft, opts?: SaveItemOptions) => Promise<ContextObject | undefined>;
  /** the unapproved rewrite of this confirmed knowledge: approve (it replaces the text) / reject (it is dropped) */
  /** true once the server took it; on false (409 from another tab, a dropped line) the dialog stays open */
  /** the item as this dialog shows it, so the server can refuse when a newer one was stored */
  onApproveDraft?: (shown: ContextObject) => Promise<boolean>;
  onRejectDraft?: (shown: ContextObject) => Promise<boolean>;
  /** a waiting suggestion is decided here too (true once it is done: refused or failed, the dialog stays), by the same handlers as its card on Home («N مورد یک نگاه می‌خواهد» opens it here, §۱۰۹) */
  onDecideProposal?: { accept: (o: ContextObject) => Promise<boolean | undefined>; replace: (o: ContextObject, replacesId: string) => Promise<boolean | undefined>; reject: (o: ContextObject) => Promise<boolean | undefined> };
  onArchive: (id: string) => void;
  nodes: TreeNode[];
  workspaceId: string;
  defaultNodeId?: string;
  /** every object + the `depends_on` relations: «وابسته به» (what this decision rests on) is chosen here */
  /** the metrics a decision can state an expectation about, and «پایش» (a number on a truth) */
  metrics?: Metric[];
  measurements?: Measurement[];
  /** the workspace's change log: when each decision was made (the vertical lines on a monitor's chart) */
  workspaceChanges?: Array<Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'> & { before?: ContextChange['before'] }>;
  onStopMonitor?: (metricId: string) => Promise<void>;
  onRecordNumber?: (metricId: string, value: number) => Promise<boolean>;
  onConfirmNumber?: (measurementId: string) => Promise<void>;
  onRemoveNumber?: (measurementId: string) => Promise<void>;

  allObjects?: ContextObject[];
  /** every label of the space («مبنا», «فکر» and «خروجی‌ها»: one list, decisions §۱۰۵) */
  knownLabels?: string[];
  relationships?: ContextRelationship[];
  /** the document of «افزودن», kept in several notes */
  onSaveInPieces?: () => void;
  /** the open thoughts (derived from notes): the ones that name this knowledge are listed as «فکرهای باز دربارهٔ این» */
  thoughts?: NoteThinkingItem[];
  onOpenThinking?: () => void;
  onThinkAbout?: (object: ContextObject) => void;
  /** «تغییر بخش…»: the same small window as everywhere; this one closes, asking about unsaved words first (§۱۲۶) */
  onChangeSection: (object: ContextObject) => void;
  /** derived «needs review»: a dependency changed and nobody reviewed this object since */
  reviewNeed?: ReviewNeed;
  /** how many times this decision was replaced or rewritten with a reason, when that is often (decisionGraph.flipFlops) */
  timesChanged?: number;
  titleOf?: (id: string) => string;
  onAcceptReview?: (shown: ContextObject) => void;
  /** for «اثرگذاران و اثرپذیران»: the assets built from this object */
  deliverables?: GeneratedDeliverable[];
  /** for «منشأ» (the thought a piece of knowledge came from) */
  notes?: Note[];
  /** a provenance link to a thought: go to it */
  onOpenNote?: (noteId: string, nodeId: string) => void;
  /** a provenance link to an output */
  onOpenAssets?: () => void;
  onOpenRelated?: (o: ContextObject) => void;
  /** one targeted edit with a reason (a Change) — «بردن به بالا» */
  onPatchObject?: (id: string, patch: { reach: 'global' | 'position'; effectNodeIds?: string[]; reason: string; expectedUpdatedAt: string }) => Promise<unknown>;
  /** «جایی به کار نرود…»: the item is set aside for one section, in that section's own list (decisions §۱۲۸) */
  onSetAside?: (object: ContextObject, nodeId: string) => void;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  /** she pressed «ویرایش»: the form, not the reading view */
  startEdit?: boolean;
}

/**
 * The form state is initialised from `object` every time the modal opens,
 * so the stateful part is a child that mounts fresh on open.
 */

const clip = (t: string) => clipWords(t, 80);
const normalizedSame = (d: ExactDuplicate, text: string) => normalizeForDuplicate(d.text) === normalizeForDuplicate(text);

/**
 * «ثبت پشت‌سرهم» for a new truth: after a save the form starts again, empty, in the same place, with no motion (the same swap as the
 * kinds of «افزودن»: a steady dialog over <html data-add-switch>). A fresh form, not a reset of thirty fields one by one, so nothing
 * of the last truth (a date, an example, a dependency) can ride into the next one.
 */
const NO_LABELS: string[] = [];
const NO_DRAFT: AddDraft = { id: '', kind: 'truth', text: '', nodeId: '', at: '' };
export const ContextDetailModal: React.FC<ContextDetailModalProps> = (props) => {
  const [round, setRound] = useState<{ n: number; node: string; saved: number }>({ n: 0, node: '', saved: 0 });
  useEffect(() => { if (!props.isOpen) setRound((r) => (r.n ? { n: 0, node: '', saved: 0 } : r)); }, [props.isOpen]);
  // the same item, opened again under her because its text turned out newer (`showNow`): she is asked to read it and decide again, so
  // the box with that text and its choices is what she sees, not the top of the sheet
  const id = props.isOpen ? props.object?.id : undefined;
  const shown = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const again = id && shown.current === id;
    shown.current = id;
    const box = again ? document.querySelector('.mb-dialog-layer:not([data-state=closed]) [data-decide]') : null;
    const body = box?.closest('.mb-dialog__body');
    if (!box || !body) return;
    // the message that says so takes its room from the sheet, sooner or later than the sheet opens: the box stays in sight through
    // that, until she moves something herself
    const follow = new ResizeObserver(() => box.scrollIntoView({ block: 'nearest' }));
    const stop = () => { follow.disconnect(); for (const e of ['wheel', 'pointerdown', 'keydown'] as const) window.removeEventListener(e, stop, true); };
    for (const e of ['wheel', 'pointerdown', 'keydown'] as const) window.addEventListener(e, stop, { capture: true, passive: true });
    box.scrollIntoView({ block: 'nearest' });
    follow.observe(body);
    return stop;
  }, [id, props.opening]);
  if (!props.isOpen) return null;
  const onAgain = (node: string, count: number) => {
    document.documentElement.setAttribute('data-add-switch', '');
    setRound((r) => ({ n: r.n + 1, node, saved: r.saved + count }));
  };
  // one form per item: opening another one from inside this one («اطراف این مورد») starts from ITS text, never this one's
  return <ContextDetailForm key={`${round.n}:${props.opening ?? 0}:${props.object?.id ?? ''}`} {...props} {...(round.n ? { defaultNodeId: round.node, again: { saved: round.saved } } : {})} onAgain={props.object ? undefined : onAgain} />;
};

/**
 * The state of a piece of knowledge is a LIFECYCLE moved by actions (approve, replace, archive, restore), not a field to pick:
 * «گذشته» without a successor or an archive entry was a broken state, and «قدیمی» is set by the engines. The only choice the form
 * still offers is the one that has no other door: turning a proposal into truth (docs/decisions §۱). Where it came from
 * («منبع») is a record, shown on the card, never an input.
 */
/** what is SETTLED (docs/current/product/product-scope.md → «هویت بخش‌ها»): what is, and what she has set. «فرض» is not settled, so it is not a kind
 *  of truth; it lives in «فکر» (decisions §۵۸), and the form offers the way there instead of a fourth kind */
const KIND_CHIPS: Array<{ id: ContextType; label: string }> = KIND_ORDER.map((id) => ({ id, label: kindWord(id) }));

const ContextDetailForm: React.FC<ContextDetailModalProps> = ({
  conflicts,
  object,
  onClose,
  onSave,
  onApproveDraft,
  onRejectDraft,
  onDecideProposal,
  onArchive,
  nodes,
  workspaceId,
  defaultNodeId: defaultNodeIdProp = '',
  allObjects = [],
  knownLabels = NO_LABELS,
  metrics = [],
  measurements = [],
  workspaceChanges = [],
  onStopMonitor,
  onRecordNumber,
  onConfirmNumber,
  onRemoveNumber,
  relationships = [],
  onSaveInPieces,
  thoughts = [],
  onOpenThinking: onOpenThinkingRaw,
  onThinkAbout: onThinkAboutRaw,
  onChangeSection: onChangeSectionRaw,
  reviewNeed,
  timesChanged,
  titleOf,
  onAcceptReview,
  deliverables = [],
  notes = [],
  onOpenNote: onOpenNoteRaw,
  onOpenAssets: onOpenAssetsRaw,
  onOpenRelated,
  onSetAside, onPatchObject,
  onOpenTogether: onOpenTogetherRaw,
  onCreateSection,
  startEdit,
  again,
  onAgain,
  leaveRef,
}) => {
  // every link out of the form asks first when something is unsaved, as × does; opening another item asks in openContext itself
  const own = useRef<((go: () => void) => void) | null>(null);
  const leave = leaveRef ?? own;
  const out = <A extends unknown[]>(fn?: (...a: A) => void) => fn && ((...a: A) => { if (leave.current) leave.current(() => fn(...a)); else fn(...a); });
  const shutNow = useRef<() => void>(onClose);
  /** a button that acts on the item at once and closes the form («بایگانی»، «انتقال»، …): unsaved writing in the form asks first */
  const ownClose = useOwnClose(() => shutNow.current());
  // until the item's answer comes the words here stand still, and it closes this form only (§۱۵۹)
  const [acting, setActing] = useState(false);
  const aside = (act: (close: () => void) => unknown) => () => {
    const go = async () => { setActing(true); try { await act(ownClose()); } finally { setActing(false); } };
    if (leave.current) leave.current(() => { void go(); }); else void go();
  };
  const onOpenThinking = out(onOpenThinkingRaw), onThinkAbout = out(onThinkAboutRaw), onChangeSection = out(onChangeSectionRaw)!, onOpenNote = out(onOpenNoteRaw);
  const onOpenAssets = out(onOpenAssetsRaw), onOpenTogether = out(onOpenTogetherRaw);
  const isEditing = !!object && object.id !== ''; // id '' = a prefilled draft (e.g. from an AI block)
  const [reading, setReading] = useState(() => isEditing && !startEdit);
  // a NEW item of «مبنا» is one kind of «افزودن»: its words, title, kind and place are the draft that is open in the box (§۱۸۵), so another
  // kind, the review, a closed box and a refresh all find them again
  const [box] = useState(() => (object ? null : addBox()));
  const kept = useDraft(workspaceId, box?.id);
  const lastKept = useRef(kept);
  if (kept) lastKept.current = kept; // stored and gone: the box that is closing still shows what it held
  const draft = lastKept.current;
  const change = (c: Partial<AddDraft>) => { if (draft) changeDraft(workspaceId, draft.id, c); };
  /** the box closes, not only this shape of it */
  const shut = shutNow.current = () => { if (box) closeAddBox(box.wid, box.id); onClose(); };
  const switchable = !!box && !box.scoped;
  // «ثبت پشت‌سرهم»: the same preference as every «افزودن» (continuousAdd.ts); only for a NEW truth written here (not a prefilled one)
  const [continuous, setContinuous] = useContinuous();
  const goesOn = !object && !!onAgain && continuous;
  const saved = again?.saved ?? 0;

  // opening a knowledge that has a waiting draft shows what she clicked: the CONFIRMED text, the same as the card. The draft is shown
  // against it in the notice below, with «ادامهٔ ویرایش پیش‌نویس» to bring it into the editor (docs/decisions §۱۲)
  const [title, setTitle] = useState(object?.title ?? draft?.title ?? '');
  const [ownContent, setOwnContent] = useState(object?.content ?? '');
  const content = draft ? draft.text : ownContent;
  const setContent = (t: string) => { if (draft) change({ text: t }); else setOwnContent(t); };
  const dropUnsent = () => { if (draft) dropDraft(workspaceId, draft.id); };
  const [onDraft, setOnDraft] = useState(false);
  const [contentError, setContentError] = useState('');
  /** a save on its way (the button waits; a second press does nothing) and one that failed (her text stays, with the reason) */
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [applyNow, setApplyNow] = useState(false);
  const [linkMetricId] = useState(() => (object && object.id !== '' ? '' : takePendingMonitorLink()));
  useEffect(() => () => clearPendingMonitorLink(), []);
  const [moreOpen, setMoreOpen] = useState(!!linkMetricId);
  /** the form of a question or an open decision on its way to «مبنا»: that stands above, and what is written here is its answer (§۱۷۲) */
  const [asked] = useState(() => (object && !object.id && object.source?.thoughtId ? thoughts.find((t) => t.id === object.source!.thoughtId && needsAnswer(t.kind)) : undefined));
  // the kind and the title are guessed from the text until the user picks / writes her own (src/core/knowledgeGuess.ts)
  const keepsOwn = !!object; // editing, or a prefilled draft that already has them
  const [typeTouched, setTypeTouched] = useState(keepsOwn || !!draft?.truthType);
  const [titleTouched, setTitleTouched] = useState(draft ? !!draft.title?.trim() : keepsOwn && !!object?.title && !isAutoTitle(object.title, object.content ?? ''));
  const [type, setTypeOf] = useState<ContextType>(object?.type || draft?.truthType || 'Fact');
  /** taken out of an output, with nothing that says its kind: no chip is on, and saving asks for one (§۱۱۶) */
  const [kindOpen, setKindOpen] = useState(!!object && !object.id && (kindUnsaid(object.source) || (asked?.kind === 'question' && !object.content)));
  const [kindError, setKindError] = useState(false);
  const [placeError, setPlaceError] = useState(false);
  const setType = (t: ContextType) => { setTypeOf(t); setKindOpen(false); setKindError(false); };
  // «افزودن» with the kind switch makes a proposal. The basis form itself («افزودن به مبنا») records confirmed knowledge.
  const captured = !!draft && !object?.id && switchable;
  const status: ContextStatus = object?.status ?? (captured ? 'Proposed' : 'Confirmed');
  const [nodeId, setNodeId] = useState(object?.nodeId ?? draft?.nodeId ?? defaultNodeIdProp ?? defaultNodeId(nodes));
  const [nodePickerOpen, setNodePickerOpen] = useState(false);
  const nodePickerBtn = useRef<HTMLButtonElement>(null);
  const [provenance] = useState<ContextProvenance>(
    object?.provenance || 'User Input'
  );
  const [reach, setReach] = useState<'global' | 'position'>(object?.reach ?? (!object?.id ? 'global' : defaultReach(object.type)));
  // an observation says the day it happened (decisions §۸۳): today unless she says another day
  const [observedOn, setObservedOn] = useState(object?.observedOn ?? todayIso());
  const [validUntil, setValidUntil] = useState(object?.validUntil ?? '');
  const labels = useLabelDraft(object?.facets, knownLabels);
  const [examples, setExamples] = useState<RedlineExample[]>(object?.examples ?? []); // the draft's examples come with «ادامهٔ ویرایش پیش‌نویس»
  const continueDraft = () => {
    if (!object?.draft) return;
    setContent(object.draft.content); setTitle(object.draft.title ?? object.title); setTitleTouched(!isAutoTitle(object.draft.title ?? object.title, object.draft.content)); if (object.draft.examples) setExamples(object.draft.examples); setOnDraft(true);
    setReading(false);
    setTimeout(() => { const el = document.getElementById('context-content') as HTMLTextAreaElement | null; el?.focus({ preventScroll: true }); reveal(el); }, 30);
  };
  // «بخش‌های دیگر» (decisions §۸۷): other sections this item belongs to; set on an item she already has, never while adding
  const [alsoIn, setAlsoIn] = useState<string[]>(object?.alsoIn ?? []);
  const [recordOpen, setRecordOpen] = useState(false);
  const [record, setRecord] = useState(() => recordDraftOf(object?.record));
  // «پایش»: one monitor per truth; a number made earlier can be brought onto a NEW or an unmonitored truth with its history
  const currentMonitor = isEditing && object ? monitorOf(object.id, metrics) : undefined;
  const linkable = unlinkedMetrics(metrics);
  const [monitor, setMonitor] = useState<MonitorDraft>(() => monitorDraftOf(currentMonitor ?? linkable.find((m) => m.id === linkMetricId), currentMonitor ? '' : linkable.some((m) => m.id === linkMetricId) ? linkMetricId! : ''));
  const canMonitor = type === 'Fact' && !kindOpen;
  const [promote, setPromote] = useState<null | { to: string; reason: string }>(null);
  const [approval, setApproval] = useState<{ replaces?: string } | null>(null);
  const currentDeps = object && isEditing ? relationships.filter((r) => r.type === 'depends_on' && r.sourceId === object.id).map((r) => r.targetId) : [];
  const [deps, setDeps] = useState<string[]>(currentDeps);
  const currentEffects = object && isEditing ? affectedBy(object.id, relationships) : [];
  const [effects, setEffects] = useState<string[]>(currentEffects);
  const candidates = allObjects.filter((o) => o.id !== object?.id && isActiveContext(o) && o.status !== 'Proposed');
  /** taken out of an output: what THAT was made from, offered as what this rests on (core/outputParts.ts, §۱۱۶) */
  const offered = !isEditing ? basisToOffer(object?.source, deliverables, allObjects) : [];
  const sameDeps = deps.slice().sort().join('|') === currentDeps.slice().sort().join('|');
  // the rest of an existing item's form (reason, options, examples, section, links …): changed since it opened = unsaved, like the text
  const rest = JSON.stringify([type, status, nodeId, provenance, reach, observedOn, validUntil, labels.labels, labels.draft, onDraft && object?.draft?.examples === examples ? object?.examples ?? [] : examples, alsoIn, record, monitor, deps, effects]);
  const [restAtOpen] = useState(rest);
  const plan = isEditing && object ? planDecisions(allObjects, relationships) : null;
  const unit = plan?.layers.flat().find((u) => u.ids.includes(object!.id));
  // what it still waits for, an open decision of «فکر» included (§۱۱۴)
  const waitsOn = useMemo(() => (isEditing && object ? unitOf(planDecisions([...allObjects, ...openDecisionNodes(allObjects, thoughts ?? [], relationships)], relationships), object.id)?.blockedBy ?? [] : []), [isEditing, object, allObjects, thoughts, relationships]);
  const dependents = isEditing && object ? dependentsOf(object.id, relationships, allObjects) : [];
  const around = useMemo(() => (isEditing && object ? aroundOf({ objectId: object.id, objects: allObjects, relationships, nodes, thoughts, notes, deliverables }) : undefined), [isEditing, object, allObjects, relationships, nodes, thoughts, notes, deliverables]);
  const influence = useMemo(() => (isEditing && object ? influenceOf(object.id, allObjects, nodes, relationships, deliverables, nowDate()) : undefined), [isEditing, object, allObjects, nodes, relationships, deliverables]);
  const ways = useAddWays({ wid: workspaceId, draft: draft ?? NO_DRAFT, text: content, onText: (f) => { if (draft) changeDraft(workspaceId, draft.id, (d) => ({ ...d, text: f(d.text) })); }, nodes, deliverables, busy: saving, onLeave: onClose, onSaveInPieces });
  const [changes, setChanges] = useState<ContextChange[]>([]);
  const [editReason, setEditReason] = useState('');
  // «تصمیم: …» at the start says the kind by typing (typedKind.ts); only while writing something NEW: an existing text is never re-read
  const typed = !object ? truthLabel(content) : null;
  /** what is saved: the text without its kind label (the label is a command, not content) */
  const body = typed ? typed.rest : content;
  const thoughtTyped = !object && !typed ? thoughtLabel(content) : null;
  // the kind moves only on a sign it can name (knowledgeGuess.ts: the precision rule); with none, «واقعیت» and nothing said
  const sign = (!object || kindOpen) && !typed ? kindSign(body) : null;
  useEffect(() => { if (!typeTouched) setType(typed?.label.kind ?? guessType(content)); }, [content, typeTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  // the same truth is already here: said once, with its title (only the same text, or the same words in another order)
  const dup = useMemo(() => { if (object || !body.trim()) return null; return findExactDuplicate(body, [], allObjects) ?? findNearDuplicate(body, [], allObjects); }, [object, body, allObjects]);
  useEffect(() => { if (!titleTouched) setTitle(body.trim() ? guessTitle(body) : ''); }, [body, titleTouched]);
  // what she said herself goes with the words; what was read from them is read again
  useEffect(() => { if (kept && ((kept.title ?? '') !== (titleTouched ? title : '') || kept.truthType !== (typeTouched ? type : undefined))) changeDraft(workspaceId, kept.id, { title: titleTouched ? title : undefined, truthType: typeTouched ? type : undefined }); }, [kept, title, titleTouched, type, typeTouched, workspaceId]);
  // «@» references only SUGGEST a link: nothing is linked until she says yes; «نه» is remembered per pair
  const noKey = (targetId: string) => `${object?.id ?? 'new'}>${targetId}`;
  const readNo = (): string[] => { try { return JSON.parse(localStorage.getItem('mabda.mentions.no') ?? '[]') as string[]; } catch { return []; } };
  const [turnedDown, setTurnedDown] = useState<string[]>(readNo);
  const linkSuggestions = useMemo(() => {
    const dismissed = [...deps, ...allObjects.map((o) => o.id).filter((id) => turnedDown.includes(noKey(id)))];
    // only what she NAMED («@»): a title that shares words with another is no evidence that one depends on the other
    return suggestLinks({ text: content, selfId: object?.id, objects: allObjects, relationships, dismissed });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, object?.id, allObjects, relationships, deps, turnedDown]);
  const turnDown = (targetId: string) => { const next = [...turnedDown, noKey(targetId)].slice(-200); setTurnedDown(next); try { localStorage.setItem('mabda.mentions.no', JSON.stringify(next)); } catch { /* optional */ } };
  const history = useMemo(() => versionHistory(changes), [changes]);
  const objectId = object?.id;
  const earlier = useMemo(() => (objectId ? earlierLives(objectId, allObjects) : []), [objectId, allObjects]);
  // the thought an item came from is its earlier life, with every step it had there (decisions §۱۲۰)
  const originOf = (id?: string) => {
    const o = allObjects.find((x) => x.id === id);
    return o?.source?.thoughtId ? <EarlierThought id={o.source.thoughtId} text={o.source.quote} workspaceId={o.workspaceId} sectionName={(n) => labelOf(nodes, n, DELETED_SECTION)} /> : null;
  };
  const loadEarlier = useCallback((id: string) => dataApi.changeLog(object!.workspaceId, { objectId: id }).then((r) => r.changes), [object]);
  // a title that is not the text's own never moves by itself; once the text has moved on, that is said, with the one press that lets it
  // follow (decisions §۱۰۱)
  const titleLeft = useMemo(() => !!object && !onDraft && title === object.title && isLeftoverTitle(object, changes), [object, onDraft, title, changes]);
  const titleStays = isEditing && titleTouched && !!body.trim() && title.trim() !== guessTitle(body) && (titleLeft || body.trim() !== ((onDraft ? object?.draft?.content : object?.content) ?? '').trim());
  const [tab, setTab] = useState<'edit' | 'history' | 'around'>('edit');
  // a history that was not read is not a history with nothing in it (§۱۳۴)
  const [historyFailed, setHistoryFailed] = useState(false), [historyTry, setHistoryTry] = useState(0);
  useEffect(() => {
    if (!isEditing || !object) return;
    let live = true; setHistoryFailed(false);
    dataApi.changeLog(object.workspaceId, { objectId: object.id }).then((r) => { if (live) setChanges(r.changes); }).catch(() => { if (live) setHistoryFailed(true); });
    return () => { live = false; };
  }, [isEditing, object, historyTry]);

  const partners = useMemo(() => conflictPartners(allObjects, conflicts), [allObjects, conflicts]);
  const conflictWith = object ? partners.get(object.id) : undefined;
  // the other live items under this title (§۹۴); one already named as a contradiction above is not named twice
  const namesakes = object && isActiveContext(object) ? sameTitled(object, allObjects).filter((o) => !conflictWith?.some((c) => c.id === o.id)) : [];
  // the red lines that apply where this will stand (§۹۵); one already said above as a contradiction is not explained twice
  // «در: …» with another section chosen and not saved yet: what the move changes is said there, before «ذخیره»
  const moveSaid = useMemo(() => (object?.id && nodeId !== object.nodeId ? itemsMoveEffect([object], nodeId, allObjects, nodes, relationships ?? [], nowDate()) : null), [object, nodeId, allObjects, nodes, relationships]);
  const redLines = useMemo(() => (type === 'Constraint' ? [] : governingRedLines([nodeId, ...alsoIn.filter((x) => x !== nodeId)], allObjects, nodes, relationships, nowDate(), object?.id || undefined)), [type, nodeId, alsoIn, allObjects, nodes, relationships, object?.id]);
  const setAsideIn = useMemo(() => (object?.id ? exceptionsOf(object, allObjects, nodes, relationships ?? [], nowDate()) : []), [object, allObjects, nodes, relationships]);
  // a section may set it aside only below it, or anywhere else when it applies everywhere (overrideProblem); by what is saved, not by a
  // reach chosen a moment ago
  const asideBlocked = useMemo(() => new Set(!object ? [] : nodes.filter((n) => placesOf(object).includes(n.id) || setAsideIn.some((b) => b.nodeId === n.id) || (reachOf(object) !== 'global' && !ancestorIds(nodes, n.id).includes(object.nodeId))).map((n) => n.id)), [object, nodes, setAsideIn]);
  const canAside = !!object?.id && !!onSetAside && object.status === 'Confirmed' && asideBlocked.size < nodes.length;
  const [asideOpen, setAsideOpen] = useState(false);
  const asideBtn = useRef<HTMLButtonElement>(null);
  const reachShown = !captured && (isEditing || hasReachChoice(type) || setAsideIn.length > 0);
  const asideControl = canAside && (
    <div>
      <Button ref={asideBtn} type="button" size="sm" variant="ghost" iconStart="Minus" aria-haspopup="dialog" aria-expanded={asideOpen} onClick={() => setAsideOpen((o) => !o)}>به کار نرفتن در یک بخش…</Button>
      <NodePicker open={asideOpen} onClose={() => setAsideOpen(false)} anchor={asideBtn} title="در کدام بخش به کار نرود؟" nodes={nodes} value="" disabledIds={asideBlocked} onPick={(v) => { setAsideOpen(false); aside(() => onSetAside!(object!, v))(); }} />
    </div>
  );
  const broken = useMemo(() => brokenRedLines({ type, title: title.trim() || guessTitle(body), content: body, nodeId }, redLines).filter((x) => !conflictWith?.some((c) => c.id === x.constraint.id)), [type, title, body, nodeId, redLines, conflictWith]);
  const shownState = object ? displayState(object, partners, { has: (id) => !!reviewNeed && id === object.id }) : 'truth';

  // editing the TEXT of confirmed knowledge: the user chooses — keep it as a draft (nothing downstream sees it) or replace the text now.
  // There is ONE way to change a truth's text: «جایگزین کردن» in «بیشتر» was a second door to the same result (the new text in use,
  // the old one in «نسخه‌ها»), so it went (decisions §۶۰)
  const confirmedEdit = isEditing && !!object && object.status === 'Confirmed' && !object.sample;
  // the examples are part of a red line's text: changing them is a change of the text (draft or replace, like the rest)
  const examplesChanged = JSON.stringify(cleanExamples(examples) ?? null) !== JSON.stringify(cleanExamples(object?.examples ?? []) ?? null);
  const textChanged = confirmedEdit && (content.trim() !== object!.content.trim() || (title.trim() || guessTitle(content)) !== object!.title || examplesChanged);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle = title.trim() || guessTitle(body);
    if (!body.trim()) { setContentError('اول متن را بنویس.'); logUi('validation_error', { form: 'truth', field: 'content' }); document.getElementById('context-content')?.focus(); return; }
    if (kindOpen) { setKindError(true); logUi('validation_error', { form: 'truth', field: 'kind' }); document.querySelector<HTMLElement>('#context-kind [role=radio]')?.focus(); return; }
    if (!nodeId && status !== 'Proposed') { setPlaceError(true); logUi('validation_error', { form: 'truth', field: 'place' }); document.querySelector<HTMLElement>('#context-place button')?.focus(); return; }
    if (type === 'Decision' && !recordDraftOk(record)) { logUi('validation_error', { form: 'truth', field: 'expectation' }); setRecordOpen(true); return; }
    if (canMonitor && !monitorDraftOk(monitor)) { logUi('validation_error', { form: 'truth', field: 'monitor' }); setMoreOpen(true); return; }

    // everything the form says beyond the text (reach, dates, dimensions, examples, the decision's record): an edit and a
    // replacement carry the same fields, so what she changed while replacing is in the new version too (before, only the text was)
    const extras: Partial<ContextDraft> = {
      ...(!isEditing && !captured && hasReachChoice(type) ? { reach } : object?.reach ? { reach: object.reach } : {}),
      ...(captured ? { effectNodeIds: [] } : object?.effectNodeIds !== undefined ? { effectNodeIds: object.effectNodeIds } : {}),
      ...(validUntil && type !== 'Observation' ? { validUntil } : {}),
      ...(type === 'Observation' ? { observedOn } : {}),
      ...(labels.final().length ? { facets: labels.final() } : {}),
      ...(isEditing ? { alsoIn: alsoIn.filter((x) => x !== nodeId) } : {}),
      ...(canHaveExamples({ type, reach: hasReachChoice(type) ? reach : object?.reach }) && cleanExamples(examples) ? { examples: cleanExamples(examples) } : {}),
      ...(type === 'Decision' && recordOf(record) ? { record: recordOf(record) } : {}),
    };
    if (saving) return;

    const keepDraft = !!object?.draft && !onDraft && !textChanged && confirmedEdit;
    const updated: ContextDraft = {
      id: isEditing ? object!.id : undefined,
      workspaceId: object?.workspaceId || workspaceId,
      type,
      status,
      provenance,
      // a waiting draft she did not touch (the editor still shows the confirmed text) is sent back as it was: saving the type or the
      // place must not throw her draft away (a direct write of the text clears it on the server)
      title: keepDraft ? (object!.draft!.title ?? finalTitle) : finalTitle,
      content: keepDraft ? object!.draft!.content : body.trim(),
      nodeId,
      supersededById: object?.supersededById,
      // the act that was done, or what she said it answers; pasted words have no origin to tell (§۱۸۸)
      source: object?.source ?? (draft && isAnswer(draft) && packOf(draft) && ways.packs.list.some((p) => p.id === packOf(draft)) ? { kind: 'paste', label: ways.packs.list.find((p) => p.id === packOf(draft))!.title, at: nowDate().toISOString() }
        : draft?.file ? { kind: 'file', label: draft.file, at: nowDate().toISOString() } : undefined),
      slotKey: object?.slotKey,
      ...extras,
    };

    // its links and its monitor are saved with it, all or none (§۱۵۴): a form that closed never left a part of itself behind
    const extra: ItemExtras = {
      ...(!sameDeps ? { dependsOn: deps } : {}),
      ...(affectPlan(object?.id ?? '', effects, relationships).length ? { affects: effects } : {}),
      ...(canMonitor && (monitor.on || currentMonitor) ? { monitor: { draft: monitor, current: currentMonitor } } : {}),
    };
    // the dialog closes only when the server said yes (decisions §۵۳ ۲): a 409 (the same item changed in another tab) or a
    // dropped network keeps it open with her text, under the error, ready to save again. Before, it closed first and the text was lost
    const asDraft = confirmedEdit && !applyNow && (textChanged || !!object?.draft);
    const reason = isEditing && reasonAllowed(object!.status) && editReason.trim() ? editReason.trim() : undefined;
    setSaving(true); setSaveFailed(false); const close = ownClose();
    void saveThenClose(
      () => onSave(updated, { ...extra, ...(isEditing ? { shownAt: object!.updatedAt } : {}), ...(reason ? { reason } : {}), ...(asDraft ? { asDraft: true } : {}), ...(goesOn ? { quiet: true } : {}) }),
      () => { if (draft) storedWhole(workspaceId, draft.id, content, goesOn); if (goesOn) onAgain!(nodeId, 1); else close(); },
    ).then((r) => { setSaving(false); if (!r.ok) setSaveFailed(true); });
  };

  const addLabel = captured ? 'ذخیرهٔ پیشنهاد' : 'افزودن به مبنا';
  const title_ = isEditing
    ? (reading ? (object?.title || kindWord(type)) : `ویرایش ${kindWord(type)}`)
    : switchable ? 'افزودن' : addLabel;
  // the main button names what it will do, and only HER choice changes it: the «متن تازه» choice sits right above it from the
  // moment the dialog opens, so typing never renames the button (it did: «ذخیرهٔ تغییرات» turned into «ذخیرهٔ پیش‌نویس» at the
  // first letter, and the choice appeared out of nowhere; decisions §۶۰). A waiting draft is decided in its own box, above
  // «پیش‌نویس بماند» keeps only a NEW TEXT aside: a save that changes no text, or changes its place, reach or other sections, makes no
  // draft, so the button says «ذخیره», true in every case (decisions §۸۷; it said «ذخیرهٔ پیش‌نویس» over a save that applied at once)
  const saveLabel = confirmedEdit ? (applyNow ? 'ذخیره و جایگزینی' : 'ذخیره') : 'ذخیرهٔ تغییرات';

  return (
    <Dialog activityKey="truth"
      personal={reading && !!object?.title}
      open
      onClose={shut}
      onDiscard={dropUnsent}
      keeps={!!draft && !!(title.trim() || content.trim())}
      leaveRef={leave}
      waiting={acting}
      size="md"
      steady={switchable || goesOn}
      // the words of a form she took back («واگرد») are nowhere else until she saves them again (§۱۷۲)
      dirty={!reading && ((!object?.id && !!object?.source?.thoughtId && !!content.trim() && content.trim() !== object.source.quote?.trim()) || content.trim() !== ((onDraft ? object?.draft?.content : undefined) ?? object?.content ?? '').trim() || title !== ((onDraft ? object?.draft?.title : undefined) ?? object?.title ?? '') || (isEditing && rest !== restAtOpen))}
      title={title_}
      // one line, only where the switch «فکر · حقیقت» is shown: the two names alone do not say the one difference that matters,
      // which of them outputs are built from (content.md rule 13, a concept at first encounter; bench B8)
      description={captured ? 'تا خودت تأیید نکنی، این پیشنهاد در مبنا به کار نمی‌رود.' : switchable ? 'آنچه قطعی است؛ خروجی‌ها از همین ساخته می‌شوند.' : undefined}
      footer={
        isEditing && (reading || tab !== 'edit') ? (
          // reading, or «تاریخچه» / «اطراف»: nothing to save. «ویرایش» is the way into the form
          <div className="flex w-full flex-wrap items-center justify-end gap-inline-sm">
            {reading && object && !object.nodeId && object.status === 'Proposed' && <Button variant="secondary" onClick={() => onChangeSection(object)}>تعیین بخش</Button>}
            {reading && object && !isPastStatus(object.status) && <Button variant="secondary" iconStart="Pencil" onClick={() => { setTab('edit'); setReading(false); }}>ویرایش</Button>}
            {reading && object && (
              <Menu
                label="کارهای دیگر با این مورد"
                side="top"
                trigger={<Button type="button" variant="ghost" iconStart="Ellipsis">بیشتر</Button>}
                items={itemMenu('basis', { confirmed: object.status === 'Confirmed', monitored: !!(currentMonitor && onStopMonitor) }, {
                  open: notHere('this is its window'), changeSection: () => onChangeSection(object), thinkAbout: notHere('a button in the window'),
                  stopMonitor: aside(() => { void onStopMonitor!(currentMonitor!.id); onClose(); }), archive: aside(() => { onArchive(object.id); onClose(); }),
                })}
              />
            )}
            <Button variant="secondary" data-cancel onClick={aside(onClose)}>بستن</Button>
          </div>
        ) : (
          <>
            {isEditing && object && (
              <Menu
                label="کارهای دیگر با این مورد"
                side="top"
                trigger={<Button type="button" variant="ghost" iconStart="Ellipsis">بیشتر</Button>}
                items={itemMenu('basis', { confirmed: object.status === 'Confirmed', monitored: !!(currentMonitor && onStopMonitor) }, {
                  open: notHere('this is its window'), changeSection: () => onChangeSection(object), thinkAbout: notHere('a button in the window'),
                  stopMonitor: aside(() => { void onStopMonitor!(currentMonitor!.id); onClose(); }), archive: aside(() => { onArchive(object.id); onClose(); }),
                })}
              />
            )}
            <Button variant="ghost" data-cancel className={draft ? 'hidden md:inline-flex' : undefined} onClick={shut}>{saved > 0 ? 'تمام' : 'انصراف'}</Button>
            <Button variant="primary" type="submit" form="context-detail-form" loading={saving} disabled={!body.trim()}>{isEditing ? saveLabel : addLabel}</Button>
            {!isEditing && (
              // where it goes and «باز بماند» sit by the button they change, in the same place in every kind of «افزودن» (§۱۸۹)
              <div className="mb-dialog__foot-row flex flex-wrap items-center justify-between gap-inline-sm">
                <span id="context-place" className="flex flex-wrap items-center gap-inline-xs">
                  <AddPlace nodes={nodes} value={nodeId} none={captured ? 'بی‌بخش' : undefined} onChange={(v) => { setNodeId(v); setPlaceError(false); change({ nodeId: v, nodePicked: true }); }} onCreate={onCreateSection} />
                  {placeError && <span role="alert" className="body-sm text-text-danger">بخشش را انتخاب کن.</span>}
                </span>
                {draft && onAgain && <span className="flex flex-wrap items-center gap-inline-sm"><span className="body-sm text-text-subtle" role="status">{saved > 0 ? `${formatNumber(saved)} مورد ثبت شد.` : ''}</span><Checkbox label="ثبت پشت‌سرهم" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} /></span>}
              </div>
            )}
            {confirmedEdit && (
              // the choice that changes the button sits by the button (§۱۴: like «Create more» beside «Create»), always on screen:
              // in the body it fell below the fold. A row of its own, above the buttons, on a phone and on a desk
              <div className="mb-dialog__foot-row flex flex-col gap-stack-xs" data-testid="draft-choice">
                <SegmentedControl label="متن تازه" fullWidth value={applyNow ? 'now' : 'draft'} onChange={(v) => setApplyNow(v === 'now')} items={[{ id: 'draft', label: 'پیش‌نویس بماند' }, { id: 'now', label: 'همین حالا جایگزین شود' }]} />
                <p className="body-sm text-text-subtle" aria-live="polite">{applyNow ? 'متن تازه از همین حالا همه‌جا به کار می‌رود.' : 'تا تأیید نکنی، همه‌جا متن و عنوان فعلی به کار می‌رود. بقیهٔ تغییرها همین حالا ثبت می‌شوند.'}</p>
              </div>
            )}
          </>
        )
      }
    >
      {isEditing && object && (
        <div className="mb-stack-md flex flex-col gap-stack-sm">
          <ApprovalBadge history={history} state={shownState} />
          {conflictWith?.length ? (
            // no margin column in a dialog: the contradiction is one short inline sentence beside its dot (meaning-map.md)
            <p className="inline-flex items-start gap-inline-xs body-sm text-text-default">
              <span className="mb-lead"><Nuqta state="conflict" size="sm" /></span>
              <span>تناقض: {rivalsPhrase(conflictWith, object?.title)}{conflictWith.length === 1 && conflictWith[0].nodeId !== object?.nodeId ? ` در بخش «${labelOf(nodes, conflictWith[0].nodeId, '—')}»` : ''} نمی‌خواند؛ در «خانه» یکی را نگه دار.</span>
            </p>
          ) : null}
          {namesakes.length > 0 && (
            <div className="body-sm text-text-subtle" data-testid="same-title">
              <p>با همین عنوان این را هم داری:</p>
              <ul className="flex flex-col">
                {namesakes.slice(0, 3).map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-inline-xs">
                    {onOpenRelated
                      ? <button type="button" className="inline-flex min-h-touch items-center text-start text-text-default underline underline-offset-2" onClick={() => onOpenRelated(o)}>{clip(o.content || o.title)}</button>
                      : <span className="text-text-default">{clip(o.content || o.title)}</span>}
                    {o.nodeId !== object?.nodeId && <span>در بخش «{labelOf(nodes, o.nodeId, '—')}»</span>}
                  </li>
                ))}
              </ul>
              {namesakes.length > 3 && <p>و موردهای دیگر</p>}
            </div>
          )}
          <Tabs label="بخش‌های جزئیات" value={tab} onChange={(v) => setTab(v as 'edit' | 'history' | 'around')} items={[{ id: 'edit', label: reading ? 'متن' : 'ویرایش' }, { id: 'history', label: 'تاریخچه' }, { id: 'around', label: 'اطراف این مورد' }]} />
        </div>
      )}
      {tab === 'around' && isEditing && object && (
        <div className="flex flex-col gap-stack-lg">
          <AroundPanel object={object} around={around!} allObjects={allObjects} onOpenObject={onOpenRelated} onOpenNote={onOpenNote} onOpenThinking={onOpenThinking} onOpenAssets={onOpenAssets} />
          {influence && <InfluencePanel influence={influence} nodes={nodes} onOpenObject={onOpenRelated} />}
        </div>
      )}
      {tab === 'history' && isEditing && (
        <div className="flex flex-col gap-stack-md">
          {historyFailed && <Alert intent="warning" action={<Button size="sm" variant="secondary" onClick={() => setHistoryTry((n) => n + 1)}>دوباره</Button>}>تاریخچه خوانده نشد.</Alert>}
          {!(historyFailed && changes.length === 0) && <VersionHistoryView changes={changes} titleOf={titleOf} nodeLabel={(id) => labelOf(nodes, id, DELETED_SECTION)} />}
          {originOf(object?.id)}
          {(around?.groups.find((g) => g.id === 'source')?.items ?? []).filter((i) => !object?.source?.thoughtId && i.target?.type !== 'object').map((i) => {
            const go = i.target?.type === 'note' ? onOpenNote && (() => onOpenNote((i.target as { noteId: string }).noteId, (i.target as { nodeId: string }).nodeId)) : object?.source?.outputId ? onOpenAssets : undefined;
            return (
              <div key={i.key} className="flex flex-wrap items-center justify-between gap-inline-sm border-t border-border-subtle pt-stack-sm" data-testid="history-origin">
                <p dir="auto" className="body-sm min-w-space-0 flex-1 text-text-subtle">{i.text}</p>
                {go && <Button size="sm" variant="ghost" onClick={go}>{object?.source?.outputId ? 'در خروجی‌ها' : 'دیدن یادداشت'}</Button>}
              </div>
            );
          })}
          {object && <EarlierLives chain={earlier} originOf={originOf} load={loadEarlier} titleOf={titleOf} nodeLabel={(id) => labelOf(nodes, id, DELETED_SECTION)} />}
        </div>
      )}
      {reading && isEditing && object && tab === 'edit' && (
        <div data-testid="record-read" className="flex flex-col gap-stack-md">
          {object.status === 'Proposed' && <p className="body-sm text-text-default">پیشنهاد</p>}
          {isPastStatus(object.status) && <p className="body-sm text-text-subtle">{object.status === 'Archived' ? 'بایگانی' : 'جایگزین‌شده'}</p>}
          {object.draft && (
            <div data-decide>
            <Alert intent="info" title="یک پیش‌نویس در انتظار تأیید داری">
              <div className="flex flex-col gap-stack-sm">
                <p className="body-sm text-text-default">متن فعلی همه‌جا به کار می‌رود. پیش‌نویس در برابرش:</p>
                {draftRenames(object) && (
                  <div className="flex flex-col gap-stack-xs">
                    <span className="label-sm text-text-subtle">تغییر عنوان</span>
                    <BeforeAfter before={object.title} after={object.draft.title!} />
                  </div>
                )}
                <BeforeAfter before={object.content} after={object.draft.content} />
                <div className="flex flex-wrap gap-inline-sm">
                  {onApproveDraft && <Button type="button" size="sm" variant="secondary" iconStart="Check" onClick={aside(async (close) => { if (await onApproveDraft(object)) close(); })}>جایگزینی</Button>}
                  <Button type="button" size="sm" variant="ghost" iconStart="Pencil" onClick={continueDraft}>ادامهٔ ویرایش پیش‌نویس</Button>
                  {onRejectDraft && <Button type="button" size="sm" variant="ghost" iconStart="X" onClick={aside(async (close) => { if (await onRejectDraft(object)) close(); })}>رد کردن</Button>}
                </div>
              </div>
            </Alert>
            </div>
          )}
          {reviewNeed && onAcceptReview && (
            <Alert intent="warning" title="قدیمی" action={<Button size="sm" variant="secondary" iconStart="Check" onClick={aside(() => { onAcceptReview(object); onClose(); })}>هنوز درست است</Button>}>
              <ReviewEvidence need={reviewNeed} objects={allObjects} changes={workspaceChanges ?? []} titleOf={(id) => titleOf?.(id) ?? id} />
            </Alert>
          )}
          {object.validUntil && object.status !== 'Proposed' && isExpired(object, nowMs()) && (
            <Alert intent="warning" title="گذشته">{`تا ${formatJalaliDate(object.validUntil)} معتبر بود و دیگر در خروجی‌ها به کار نمی‌رود.`}</Alert>
          )}
          <TextBody text={object.content} />
          {object.nodeId ? <p className="body-sm text-text-subtle">{`محل نگهداری: «${labelOf(nodes, object.nodeId, '')}»`}</p> : object.status === 'Proposed' ? <p className="body-sm text-text-subtle">بی‌بخش</p> : null}
          {object.status !== 'Proposed' && <p className="body-sm text-text-default" data-testid="reach-sentence"><SaidText said={reachSaid(object, nodes, setAsideIn.map((b) => effectPlacesOf(b)[0] ?? b.nodeId))} /></p>}
          {object.status === 'Proposed' && onDecideProposal && !unit?.concurrent && (() => {
            const { replaces } = proposalContext(object, allObjects);
            return (
              <div data-decide>
              <Alert intent="info" title="پیشنهاد">
                <div className="flex flex-col gap-stack-sm">
                  <p className="body-sm text-text-default">{replaces ? `اگر بپذیری، جای «${replaces.title}» را می‌گیرد.` : 'تا تأیید نکنی، به مبنا نمی‌رود.'}</p>
                  {replaces && <BeforeAfter before={replaces.content} after={object.content} />}
                  <WaitingAside item={object} replaces={replaces ?? undefined} objects={allObjects} nodes={nodes} relationships={relationships ?? []} />
                  <div className="flex flex-wrap gap-inline-sm">
                    <Button type="button" size="sm" variant="secondary" iconStart="Check" onClick={() => setApproval({ replaces: replaces?.id })}>{replaces ? 'جایگزینی' : 'تأیید'}</Button>
                    {approval && <ProposalApproval proposal={object} nodes={nodes} replace={!!approval.replaces} onClose={() => setApproval(null)}
                      onApprove={async (next) => {
                        const close = ownClose();
                        const ok = await (approval.replaces ? onDecideProposal.replace(next, approval.replaces) : onDecideProposal.accept(next));
                        if (ok) close();
                        return !!ok;
                      }} />}
                    <Button type="button" size="sm" variant="ghost" iconStart="X" onClick={aside(async (close) => { if (await onDecideProposal.reject(object)) close(); })}>رد کردن</Button>
                  </div>
                </div>
              </Alert>
              </div>
            );
          })()}
        </div>
      )}
      {!reading && <form id="context-detail-form" noValidate onSubmit={handleSubmit} className={`${(tab === 'history' || tab === 'around') && isEditing ? 'hidden' : 'flex'} flex-col gap-stack-md`}>
        {saveFailed && (
          // the reason is in the toast; here, the one thing she needs to know: nothing she wrote is lost (§۵۳ ۲)
          <Alert intent="danger" title="ذخیره نشد؛ متن تو همین‌جا مانده است">
            شاید همین را جای دیگری هم عوض کرده باشی؛ آن نسخه در «تاریخچه» است. اگر متن همین‌جا را می‌خواهی، دوباره ذخیره کن.
          </Alert>
        )}
        {switchable && draft && <AddKindSwitch wid={workspaceId} draft={draft} onLeave={onClose} />}
        {box && <Resumed on={box.resumed && !!content.trim()} onLeave={shut} />}
        {/* a prefilled form (a gap, a note's line) is not an item yet: there is nothing to think about */}
        {object?.id && object.status === 'Confirmed' && onThinkAbout && (
          <div>
            <Button type="button" size="sm" variant="secondary" iconStart="Thought" onClick={() => onThinkAbout(object)}>فکر دربارهٔ این</Button>
          </div>
        )}
        {currentMonitor && onRecordNumber && (
          <MonitorPanel metric={{ ...currentMonitor, name: metricLabel(currentMonitor, allObjects) }} measurements={measurements} objects={allObjects} changes={workspaceChanges} onRecord={onRecordNumber} onConfirm={onConfirmNumber ?? (async () => {})} onRemove={onRemoveNumber ?? (async () => {})} content={content} onUseText={(t) => setContent(t)} />
        )}
        {/* a member of a concurrent unit is never decided alone: the unit is named before the editor, and «باز کردن» shows all of
            them side by side where they are settled together (ConcurrentDecisionDialog) */}
        {isEditing && object && unit?.concurrent && onOpenTogether && (
          <Alert intent="info" title="تصمیم همزمان" action={<Button type="button" size="sm" variant="secondary" onClick={() => onOpenTogether(object.id)}>باز کردن</Button>}>
            {unit.ids.length > 1 ? <>با {joinNames(unit.ids.filter((x) => x !== object.id).map((x) => titleOf?.(x) ?? x))} با هم تصمیم گرفته می‌شود؛ هرکدام بر دیگری تکیه دارد.</> : 'بر خودش تکیه دارد.'}
          </Alert>
        )}
        {isEditing && object?.status === 'Proposed' && onDecideProposal && !unit?.concurrent && (() => {
          const { replaces } = proposalContext(object, allObjects);
          return (
            <div data-decide>
            <Alert intent="info" title="پیشنهاد">
              <div className="flex flex-col gap-stack-sm">
                <p className="body-sm text-text-default">{replaces ? `اگر بپذیری، جای «${replaces.title}» را می‌گیرد.` : 'تا تأیید نکنی، به مبنا نمی‌رود.'}</p>
                {replaces && <BeforeAfter before={replaces.content} after={object.content} />}
                <WaitingAside item={object} replaces={replaces ?? undefined} objects={allObjects} nodes={nodes} relationships={relationships ?? []} />
                <div className="flex flex-wrap gap-inline-sm">
                  <Button type="button" size="sm" variant="secondary" iconStart="Check" onClick={() => setApproval({ replaces: replaces?.id })}>{replaces ? 'جایگزینی' : 'تأیید'}</Button>
                  {approval && <ProposalApproval proposal={object} nodes={nodes} replace={!!approval.replaces} onClose={() => setApproval(null)}
                    onApprove={async (next) => {
                      const close = ownClose();
                      const ok = await (approval.replaces ? onDecideProposal.replace(next, approval.replaces) : onDecideProposal.accept(next));
                      if (ok) close();
                      return !!ok;
                    }} />}
                  <Button type="button" size="sm" variant="ghost" iconStart="X" onClick={aside(async (close) => { if (await onDecideProposal.reject(object)) close(); })}>رد کردن</Button>
                </div>
              </div>
            </Alert>
            </div>
          );
        })()}
        {/* its date passed: said with the one thing that brings it back, which stood unsaid under «جزئیات بیشتر» */}
        {isEditing && object?.validUntil && object.status !== 'Proposed' && isExpired(object, nowMs()) && (
          <Alert intent="warning" title="گذشته" action={<Button type="button" size="sm" variant="secondary" iconStart="CalendarDays" onClick={() => { setMoreOpen(true); requestAnimationFrame(() => { const f = document.querySelector<HTMLElement>('#context-more [data-valid-until] input, #context-more [data-valid-until] button'); f?.scrollIntoView({ block: 'center' }); f?.focus({ preventScroll: true }); }); }}>تغییر تاریخ</Button>}>
            {`تا ${formatJalaliDate(object.validUntil)} معتبر بود و دیگر در خروجی‌ها به کار نمی‌رود.`}
          </Alert>
        )}
        {/* the waiting draft is said BEFORE the editor it is about: «ادامهٔ ویرایش پیش‌نویس» puts the draft right under this notice
            and focuses it, so nothing changes out of sight (it sat under the editor, and the text changed above the fold; §۴۹) */}
        {object?.draft && (
          <div data-decide>
          <Alert intent="info" title="یک پیش‌نویس در انتظار تأیید داری">
            <div className="flex flex-col gap-stack-sm">
              <p className="body-sm text-text-default">{/* the notice sits ABOVE the editor (§۴۹): «زیر» is where the text is */}
                {onDraft ? 'زیر این کادر پیش‌نویس را ویرایش می‌کنی؛ تا تأیید نشود، همه‌جا متن فعلی به کار می‌رود.' : textChanged ? 'متن فعلی را زیر این کادر عوض کرده‌ای؛ با ذخیره، همان جای این پیش‌نویس را می‌گیرد.' : 'زیر این کادر متن فعلی است که همه‌جا به کار می‌رود. پیش‌نویس در برابرش:'}</p>
              {/* once she edits the draft the editor IS the draft: the before/after would show a text she is already changing */}
              {!onDraft && draftRenames(object) && (
                <div className="flex flex-col gap-stack-xs">
                  <span className="label-sm text-text-subtle">تغییر عنوان</span>
                  <BeforeAfter before={object.title} after={object.draft.title!} />
                </div>
              )}
              {!onDraft && <BeforeAfter before={object.content} after={object.draft.content} />}
              <div className="flex flex-wrap gap-inline-sm">
                {onApproveDraft && !onDraft && <Button type="button" size="sm" variant="secondary" iconStart="Check" onClick={aside(async (close) => { if (await onApproveDraft(object)) close(); })}>جایگزینی</Button>}
                {!onDraft && <Button type="button" size="sm" variant="ghost" iconStart="Pencil" onClick={continueDraft}>ادامهٔ ویرایش پیش‌نویس</Button>}
                {onRejectDraft && <Button type="button" size="sm" variant="ghost" iconStart="X" onClick={aside(async (close) => { if (await onRejectDraft(object)) close(); })}>رد کردن</Button>}
              </div>
            </div>
          </Alert>
          </div>
        )}
        {object && <HeldDraft of={object} note="تا این مورد به مبنا نرود، پیش‌نویسش همین‌طور می‌ماند." />}
        {asked && (
          <div className="flex flex-col gap-stack-xs" data-testid="asked">
            <span className="label-sm text-text-subtle">{thinkingLabel(asked.kind)}</span>
            <p dir="auto" className="body whitespace-pre-wrap break-words text-text-default">{stripAbout(asked.text) || asked.text}</p>
          </div>
        )}
        {/* سطح ۱: یک جعبهٔ متن، یک عنوان خودکار، سه چیپ نوع و یک چیپ بخش */}
        <MentionTextarea
          id="context-content"
          // the question opens a blank page; on an item that exists the field holds a text, so it is named like its neighbour
          // «عنوان»: «متن», or «متن پیش‌نویس» while the draft is in the editor (decisions §۴۹)
          label={isEditing ? (onDraft ? 'متن پیش‌نویس' : 'متن') : asked?.kind === 'question' ? 'جواب' : kindOpen ? 'متن' : KIND_ASK[type] ?? KIND_ASK.Fact}
          required
          error={contentError || undefined}
          rows={isEditing ? 5 : 6} grow={!!draft}
          readFirst={!isEditing && !!object?.source?.outputId && hasTable(content)}
          value={content}
          onValueChange={(v) => { setContent(v); if (contentError && v.trim()) setContentError(''); }}
          objects={allObjects}
          selfId={object?.id}
          // heading, list, bold and a readable preview right at the box; the preview that sat under «جزئیات بیشتر» is gone (§۶۱)
          structure="full"
          under={draft ? ways.row : undefined}
          hint={asked ? 'طوری بنویس که تنها هم معلوم باشد.' : undefined}
          placeholder={asked ? undefined : KIND_EXAMPLE[type] ?? KIND_EXAMPLE.Fact}
        />
        {draft && ways.below}
        <TextField
          label="عنوان"
          value={title}
          onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); }}
          placeholder={body.trim() ? guessTitle(body) : 'خودکار، از متن'}
          hint={titleTouched || !content.trim() ? undefined : 'خودکار'}
        />
        {titleStays && (
          <div className="flex flex-wrap items-center gap-inline-sm" data-testid="title-stays">
            <span className="body-sm text-text-subtle">{titleLeft ? 'این عنوان از متن قبلی مانده است.' : 'عنوان با متن عوض نمی‌شود.'}</span>
            <Button type="button" size="sm" variant="ghost" onClick={() => setTitleTouched(false)}>عنوان از متن</Button>
          </div>
        )}
        <div id="context-kind" className="flex flex-wrap items-center gap-inline-sm">
          {/* the kind is a choice in a form: a segmented control, the same shape as a thought's kind (QuickCaptureDialog) */}
          {asked?.kind !== 'open_decision' && <SegmentedControl label="نوع" fullWidth="phone" value={kindOpen ? '' : KIND_CHIPS.some((c) => c.id === type) ? type : 'Fact'}
            onChange={(id) => { const t = id as ContextObject['type']; if (typed || thoughtTyped) { setContent(relabel(content, TRUTH_WORD[t] ?? null)); setType(t); if (!TRUTH_WORD[t]) setTypeTouched(true); return; } setType(t); setTypeTouched(true); }}
            items={KIND_CHIPS} />}
          {kindError && <p id="context-kind-error" role="alert" className="body-sm w-full text-text-danger">نوعش را انتخاب کن.</p>}
          {/* the section opens as a panel (a sheet on a phone) with the whole tree and a search, not a floating list (NodePicker) */}
          {isEditing && <Button ref={nodePickerBtn} type="button" size="sm" variant="ghost" iconStart="FolderTree" aria-haspopup="dialog" aria-expanded={nodePickerOpen} onClick={() => setNodePickerOpen((o) => !o)}>در: {labelOf(nodes, nodeId) || 'بدون بخش'}</Button>}
          {isEditing && <NodePicker open={nodePickerOpen} onClose={() => setNodePickerOpen(false)} anchor={nodePickerBtn} title="این مورد در کدام بخش باشد؟" nodes={nodes} value={nodeId} onPick={(v) => { setNodeId(v); }} />}
        </div>
        {/* where else it stands is part of where it is: said under its section, open or closed details (§۸۷) */}
        {isEditing && alsoIn.filter((x) => x !== nodeId).length > 0 && <p className="body-sm text-text-subtle" data-testid="also-in-line">{`بخش‌های دیگر: ${listNames(alsoIn.filter((x) => x !== nodeId).map((x) => labelOf(nodes, x, 'بخشی که دیگر نیست')))}`}</p>}
        {moveSaid && <MoveEffectNote said={[...moveSaid.redLines, ...moveSaid.reach]} />}
        {type === 'Observation' && <DateField label="کی؟" value={observedOn} max={todayIso()} required onValueChange={setObservedOn} hint="روزی که این اتفاق افتاد یا دیده شد." />}
        {/* where it applies is part of what it says (a principle and a red line reach every request unless she narrows it):
            said beside its section, never only inside «جزئیات بیشتر» */}
        {reachShown && (
          <div className="flex flex-col gap-stack-xs">
            {!isEditing && hasReachChoice(type) && <SegmentedControl label={`محدودهٔ اثر این ${kindWord(type)}`} value={reach} onChange={(v) => setReach(v as 'global' | 'position')} items={[{ id: 'global', label: REACH_WORD.global }, { id: 'position', label: REACH_WORD.position }]} />}
            <p className="body-sm text-text-default" data-testid="reach-sentence">{object?.status === 'Proposed' && !proposalHasScope(object) ? 'هنوز نگفتی کجا اعمال شود.' : !nodeId && !(hasReachChoice(type) && reach === 'global') ? 'بخشش را که انتخاب کنی، همان‌جا و در زیربخش‌هایش به کار می‌رود.' : <SaidText said={reachSaid(isEditing && object ? object : { nodeId, type, reach: hasReachChoice(type) ? reach : object?.reach }, nodes, setAsideIn.map((b) => effectPlacesOf(b)[0] ?? b.nodeId))} />}</p>
            {asideControl}
          </div>
        )}
        {!typeTouched && typed && <p className="body-sm text-text-subtle" data-testid="typed-kind-note">{`نوع از «${typed.word}:»؛ این واژه ذخیره نمی‌شود.`}</p>}
        {/* words in a sentence never set the kind (what a sentence means is an open world: knowledgeGuess.ts); they are ASKED, with
            the words said back, and one tap answers. Only a typed «تصمیم: …» sets it */}
        {sign && (kindOpen || (!typeTouched && type !== sign.type)) && (
          <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="kind-ask">
            <span>«{sign.word}»؛ {kindWord(sign.type)} است؟</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => { setType(sign.type); setTypeTouched(true); }}>{kindWord(sign.type)}</Button>
          </p>
        )}
        <GoverningRedLines lines={redLines} nodes={nodes} open={type === 'Decision'} broken={broken} />
        {/* not sure yet? that is a thought, not a truth: a clear way to «فکر», never an error (decisions §۵۸) */}
        {/* with the «فکر · مبنا» switch on top, «فکر» is one tap away: the line is said only where the box is locked to «مبنا»,
            or when she typed a thought's word («فرض: …») */}
        {draft && (thoughtTyped || !switchable) && (
          <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle">
            <span>{thoughtTyped ? `جای «${thoughtTyped.word}» در «فکر» است.` : 'مطمئن نیستی؟'}</span>
            <Button type="button" size="sm" variant={thoughtTyped ? 'secondary' : 'ghost'} iconStart="Thought" onClick={() => { if (!draft) return; if (!thoughtTyped) change({ thoughtKind: 'assumption' }); switchKind(workspaceId, draft.id, 'thought'); onClose(); }}>{thoughtTyped && thoughtTyped.label.kind !== 'assumption' ? 'نوشتن در «فکر»' : 'نوشتن فرض'}</Button>
          </p>
        )}
        {dup && (
          <p className="body-sm text-text-subtle" data-testid="truth-dup">{normalizedSame(dup, body) ? `همین را پیش‌تر ثبت کرده‌ای: «${clip(dup.text)}».` : `همین واژه‌ها را پیش‌تر نوشته‌ای: «${clip(dup.text)}».`}</p>
        )}
        {linkSuggestions.length > 0 && (
          <ul className="flex flex-col gap-stack-xs" aria-label="پیشنهاد رابطه">
            {linkSuggestions.map((sg) => (
              <li key={sg.targetId} className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-default bg-surface-sunken p-inset-md">
                <span className="body-sm text-text-default">{sg.because ? `وابسته به «${sg.title}»${sg.fromNode ? ` از «${sg.fromNode}»` : ''}؟` : `وابسته به «${sg.title}»؟`} {sg.because && <span className="text-text-subtle">واژهٔ مشترک: {sg.because}</span>}</span>
                <span className="flex items-center gap-inline-xs">
                  <Button type="button" size="sm" variant="secondary" iconStart="Link2" disabled={deps.length >= 20} onClick={() => setDeps((cur) => [...cur, sg.targetId])}>وصل کردن</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => turnDown(sg.targetId)}>نه</Button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {offered.length > 0 && <BasisOffer items={offered} nodes={nodes} picked={deps} onChange={setDeps} />}

        {isEditing && object && reviewNeed && onAcceptReview && (
          <Alert
            intent="warning"
            title="قدیمی"
            action={<Button size="sm" variant="secondary" iconStart="Check" onClick={aside(() => { onAcceptReview(object); onClose(); })}>هنوز درست است</Button>}
          >
            {/* the same evidence as Home (ReviewEvidence): the sentence and the dependency's own before/after, never a sentence
                that assumes a dependency (a truth marked with no dependency printed «این مورد به  وابسته است») */}
            <ReviewEvidence need={reviewNeed} objects={allObjects} changes={workspaceChanges ?? []} titleOf={(id) => titleOf?.(id) ?? id} />
          </Alert>
        )}

        {/* said on the item itself, where it can be thought over (§۱۰۹). It stood at the end of Home: there it was neither a thing to
            do nor something she could ever clear */}
        {isEditing && !!timesChanged && <p className="body-sm flex items-start gap-inline-xs text-text-subtle" data-testid="times-changed"><span className="mb-lead"><Icon name="History" size="sm" /></span><span>{formatNumber(timesChanged)} بار عوض شده؛ شاید اطلاعات کم است.</span></p>}

        {/* progressive disclosure keeps the optional fields out of the way, but a closed «جزئیات بیشتر» gave no scent of what is in it
            (NN/g, information scent): «پایش عدد», the reason a fact brings her back each week, was found by nobody. Its main contents
            are named beside it while it is closed */}
        <div className="flex flex-wrap items-center gap-inline-sm">
          <Button type="button" size="sm" variant="ghost" iconStart={moreOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={moreOpen} aria-controls="context-more" onClick={() => { if (!stopAtUnreadDate(document.getElementById('context-more'))) setMoreOpen((v) => !v); }}>جزئیات بیشتر</Button>
          {!moreOpen && <span className="body-sm text-text-subtle">{[canHaveExamples({ type, reach: hasReachChoice(type) ? reach : object?.reach }) ? 'مثال' : null, canMonitor ? 'پایش عدد' : null, type === 'Decision' ? 'رکورد تصمیم' : null, type === 'Observation' ? null : 'اعتبار', 'برچسب', isEditing ? 'بخش‌های دیگر' : null, candidates.length > 0 ? 'بر چه تکیه دارد؟' : null].filter(Boolean).join('، ')}</span>}
        </div>
        {moreOpen && (
          <div id="context-more" className="flex flex-col gap-stack-md rounded-control border border-border-default p-inset-lg">
        {canHaveExamples({ type, reach: hasReachChoice(type) ? reach : object?.reach }) && (
          <div className="flex flex-col gap-stack-sm" role="group" aria-label="مثال‌ها" data-testid="redline-examples">
            {examples.map((ex, i) => (
              <div key={i} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle p-inset-md">
                <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                  <SegmentedControl label={`مثال ${formatNumber(i + 1)}`} value={ex.kind} onChange={(v) => setExamples((l) => l.map((x, j) => (j === i ? { ...x, kind: v as RedlineExample['kind'] } : x)))} items={[{ id: 'good', label: 'درست' }, { id: 'bad', label: 'نادرست' }]} />
                  <Button type="button" size="sm" variant="ghost" iconStart="X" aria-label={`برداشتن مثال ${formatNumber(i + 1)}`} onClick={() => setExamples((l) => l.filter((_, j) => j !== i))}>برداشتن</Button>
                </div>
                <TextField label="متن کوتاه مثال" value={ex.text} maxLength={EXAMPLE_MAX_CHARS} onChange={(e) => setExamples((l) => l.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} hint={ex.kind === 'good' ? 'یک نمونه از آنچه این قاعده را رعایت می‌کند.' : 'یک نمونه از آنچه این قاعده را می‌شکند.'} />
              </div>
            ))}
            {examples.length < EXAMPLE_LIMIT && <div><Button type="button" size="sm" variant="ghost" iconStart="Plus" onClick={() => setExamples((l) => [...l, { kind: l.some((x) => x.kind === 'good') ? 'bad' : 'good', text: '' }])}>افزودن مثال</Button></div>}
            {examples.length > 0 && <p className="body-sm text-text-subtle">{`مثال‌ها همراه این ${kindWord(type)} می‌روند تا مرزش روشن باشد.`}</p>}
          </div>
        )}
        {isEditing && reasonAllowed(object!.status) && (
          <TextField label="دلیل این ویرایش (اختیاری)" value={editReason} onChange={(e) => setEditReason(e.target.value)} hint="در تاریخچه می‌ماند، نه در متن." />
        )}
        {type !== 'Observation' && <div data-valid-until><DateField label="اعتبار تا (اختیاری)" value={validUntil} onValueChange={(v) => setValidUntil(v)} hint="از این روز به بعد در خروجی‌ها به کار نمی‌رود، ولی در تاریخچه می‌ماند." /></div>}
        {isEditing && (
          <div className="flex flex-col gap-stack-xs" role="group" aria-label="بخش‌های دیگر" data-testid="also-in">
            {/* one item in more than one section, never a copy: its home stays where it is; here it is also listed, and what holds in
                these sections (their red lines, a request for them) reaches it. Picking a section adds it; × takes it off */}
            <NodePickerField label="بخش‌های دیگر (اختیاری)" nodes={nodes} value="" placeholder="افزودن بخش" disabledIds={new Set([nodeId, ...alsoIn])} disabledReason="همین حالا این‌جاست" onChange={(v) => { if (v && v !== nodeId) setAlsoIn((l) => (l.includes(v) || l.length >= 8 ? l : [...l, v])); }} />
            {alsoIn.filter((x) => x !== nodeId).length > 0 && <div className="flex flex-wrap gap-inline-xs">{alsoIn.filter((x) => x !== nodeId).map((x) => <Button personal key={x} type="button" size="sm" variant="secondary" iconEnd="X" aria-label={`برداشتن از ${labelOf(nodes, x, 'بخشی که دیگر نیست')}`} onClick={() => setAlsoIn((l) => l.filter((y) => y !== x))}>{labelOf(nodes, x, 'بخشی که دیگر نیست')}</Button>)}</div>}
            <p className="body-sm text-text-subtle">همین مورد، بی رونوشت، در این بخش‌ها هم دیده می‌شود. جایی که اعمال می‌شود عوض نمی‌شود.</p>
          </div>
        )}
        <LabelField value={labels} />
        {canMonitor && <MonitorFields value={monitor} onChange={setMonitor} existing={!!currentMonitor} unlinked={currentMonitor ? [] : linkable} />}
        {type === 'Decision' && (
          <div className="flex flex-col gap-stack-sm">
            <div><Button type="button" size="sm" variant="ghost" iconStart={recordOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={recordOpen} onClick={() => { if (!stopAtUnreadDate(document.getElementById('context-record'))) setRecordOpen((v) => !v); }}>رکورد تصمیم (اختیاری)</Button></div>
            {recordOpen && <DecisionRecordFields value={record} onChange={setRecord} metrics={metrics} objects={allObjects} />}
          </div>
        )}
        {isEditing && object && onPatchObject && (
          <div className="flex flex-col gap-stack-xs">
            <div><Button type="button" size="sm" variant="ghost" iconStart="ArrowRight" onClick={() => setPromote((p) => (p ? null : { to: '', reason: '' }))}>کجا اعمال شود؟</Button></div>
            {!reachShown && asideControl}
            {promote && (() => {
              const eff = promote.to ? scopeEffect(nodes, relationships ?? [], allObjects, object, promote.to === 'global' ? { kind: 'global' } : { kind: 'node', nodeId: promote.to }, nowDate()) : undefined;
              const anchors = effectPlacesOf(object);
              const unchanged = promote.to === 'global' ? reachOf(object) === 'global' : reachOf(object) === 'position' && anchors.length === 1 && promote.to === anchors[0];
              // a reason is asked only when the REACH changes (to or from «همه‌جا»); a plain move to another branch is tidying, like «در: …» above
              const reachChanges = promote.to === 'global' || reachOf(object) === 'global';
              return (
                <div className="flex flex-col gap-stack-sm rounded-control border border-border-selected p-inset-lg" role="group" aria-label="کجا به کار برود">
                  <NodePickerField label="از این پس کجا اعمال شود؟" nodes={nodes} value={promote.to} onChange={(v) => setPromote({ ...promote, to: v })} extra={[{ value: 'global', label: 'کل فضا' }]} hint="با انتخاب یک بخش، این مورد در آن بخش و زیربخش‌هایش به کار می‌رود." />
                  {eff && <p className="body-sm text-text-default" aria-live="polite" data-testid="scope-effect"><SaidText said={eff.said} /></p>}
                  <Textarea label={reachChanges ? 'دلیل (لازم)' : 'دلیل (اختیاری)'} rows={2} value={promote.reason} onChange={(e) => setPromote({ ...promote, reason: e.target.value })} />
                  <div><Button type="button" size="sm" variant="secondary" disabled={!eff || unchanged || (reachChanges && !promote.reason.trim())} onClick={aside(async (close) => { if (await onPatchObject(object.id, { reach: promote.to === 'global' ? 'global' : 'position', ...(promote.to === 'global' ? {} : { effectNodeIds: [promote.to] }), reason: promote.reason.trim(), expectedUpdatedAt: object.updatedAt })) close(); })}>ثبت تغییر</Button></div>
                </div>
              );
            })()}
          </div>
        )}

        {isEditing && object && (() => {
          const about = thoughtsAbout(thoughts, object.id, allObjects, nodes);
          if (!about.length) return null;
          return (
            <section className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md" aria-label="فکرهای باز دربارهٔ این" data-testid="thoughts-about">
              <h4 className="label text-text-default">فکرهای باز دربارهٔ این ({formatNumber(about.length)})</h4>
              <ul className="flex flex-col gap-stack-xs">{about.map((t) => <li key={t.key} className="body-sm text-text-default">{stripAbout(t.text) || t.text}</li>)}</ul>
              {onOpenThinking && <div><Button type="button" size="sm" variant="ghost" iconStart="Thought" onClick={onOpenThinking}>باز کردن در «فکر»</Button></div>}
            </section>
          );
        })()}
        {candidates.length > 0 && (
          <div className="flex flex-col gap-stack-md rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md" role="group" aria-label="ارتباط با مورد دیگر" data-testid="relations">
            <RelationPicker
              label="بر چه تکیه دارد؟"
              hint="اگر این به مورد دیگری بسته است، آن را بگذار تا با تغییرش خبردار شوی."
              options={candidates} nodes={nodes} selected={deps} onChange={setDeps} titleOf={(id) => titleOf?.(id) ?? id}
            />
            <RelationPicker
              label="روی چه اثر دارد؟"
              hint="موردهایی که به این بسته‌اند؛ اگر این عوض شود، باید دوباره نگاهشان کنی."
              options={candidates} nodes={nodes} selected={effects} onChange={setEffects} titleOf={(id) => titleOf?.(id) ?? id}
            />
            {isEditing && object && redundantLinks(allObjects, [...relationships.filter((r) => !(r.type === 'depends_on' && r.sourceId === object.id)), ...deps.map((d) => ({ id: `tmp_${d}`, type: 'depends_on', sourceId: object.id, targetId: d }) as ContextRelationship)]).filter((l) => l.from === object.id && deps.includes(l.to)).map((l) => (
              <div key={l.to} className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-subtle p-inset-sm" data-testid="redundant-link">
                <p className="body-sm text-text-default">«{titleOf?.(l.to) ?? l.to}» لازم نیست؛ از راه {joinNames(l.via.map((v) => titleOf?.(v) ?? v))} به آن می‌رسد.</p>
                <Button type="button" size="sm" variant="ghost" onClick={() => setDeps(deps.filter((d) => d !== l.to))}>برداشتن</Button>
              </div>
            ))}
            {isEditing && object && (() => {
              const r = indirectReach(object.id, allObjects, relationships);
              if (!r.upstream.length && !r.downstream.length) return null;
              const names = (ids: string[]) => <Names names={ids.map((x) => titleOf?.(x) ?? x)} />;
              return (
                <p className="body-sm text-text-subtle" data-testid="indirect-reach">
                  {r.upstream.length ? <>غیرمستقیم هم از {names(r.upstream)} اثر می‌پذیرد. </> : ''}
                  {r.downstream.length ? <>غیرمستقیم روی {names(r.downstream)} هم اثر می‌گذارد.</> : ''}
                </p>
              );
            })()}
            {isEditing && (dependents.length > 0 || waitsOn.length > 0 || (unit?.concurrent && !onOpenTogether)) && (
              <p className="body-sm text-text-subtle">
                {dependents.length > 0 ? `${formatNumber(dependents.length)} مورد، مستقیم یا غیرمستقیم، به این بسته‌اند. ` : ''}
                {unit?.concurrent && !onOpenTogether ? `با ${joinNames(unit.ids.filter((x) => x !== object!.id).map((x) => titleOf?.(x) ?? x)) || 'خودش'} باید هم‌زمان تصمیم گرفته شود.` : ''}
                {!unit?.concurrent && waitsOn.length > 0 ? `هنوز منتظر ${joinNames(waitsOn.map((x) => titleOf?.(x) ?? x))} است.` : ''}
              </p>
            )}
          </div>
        )}

        {isEditing && object && (
          <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md">
            <div className="flex flex-wrap items-center gap-inline-sm">
              <Badge intent="neutral" icon={false}>نسخهٔ {formatNumber(object.version)}</Badge>
              <span className="body-sm text-text-subtle">هر ویرایش یک نسخهٔ تازه می‌سازد؛ خروجی‌هایی که از نسخهٔ قبلی ساخته شده‌اند قدیمی می‌شوند.</span>
            </div>
          </div>
        )}

          </div>
        )}
      </form>}
    </Dialog>
  );
};
