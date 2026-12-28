/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate, nowMs } from '../../core/clock';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { defaultNodeId, labelOf } from '../../core/nodeTree';
import { logUi } from '../../services/activity';
import type { ContextObject, ContextType, DecisionRecord, GeneratedDeliverable, ObjectSource, Thought, ThoughtKind, TreeNode } from '../../types';
import type { ImportParseResult } from '../../types/state';
import type { ParsedBlock } from '../../core/answerParser';
import { contextTypeOf, isContextKind, isThoughtKind, thoughtKindOf } from '../../core/answerParser';
import { sessionSummaryPrompt, thoughtsOfMarker } from '../../core/answerFormat';
import { recordOfChoice } from '../../core/decisionOptions';
import { clipWords } from '../../core/said';
import { emptyHeadings } from '../../core/emptyPlaces';
import { Names } from '../shared/Names';
import { stripAbout } from '../../core/thoughtAbout';
import { ACTION_FA, mapAnswer, markWords } from '../../core/answerMapping';
import { cutAt, isBlockActionable, isImportComplete, mergeBlockInto, mergeImportBlocks, normalizeParsedBlocks, cutBy, openingBlocks, outputLands, splitLines, noteText, wholeAsNote } from '../../core/importFlow';
import { inForceOf } from '../../core/outputParts';
import { BasisOffer } from '../knowledge/BasisOffer';
import { TruthPicker } from '../knowledge/TruthPicker';
import type { BlockMapping, MapAction } from '../../core/answerMapping';
import { withVersion } from '../../core/outputText';
import { NodePickerField } from '../structure/NodePicker';
import { hasMarkdown, splitBlock, splitKind } from '../../core/answerStructure';
import { dataApi, DataApiError } from '../../services/dataApi';
import { titleAfter } from '../../core/knowledgeGuess';
import { todayIso } from '../../core/tehranDate';
import { whenSaid } from '../../ui/format';
import { Alert, Badge, Button, Checkbox, DateField, Dialog, IconButton, Markdown, Menu, Select, TextField, Textarea, formatJalaliDate, formatNumber, useToast } from '../../ui';
import { clientId } from '../../core/ids';
import { LIMITS, importTextLimitMessage } from '../../core/limits';
import { KIND_WORD, kindWord } from '../../core/kinds';
import { reveal } from '../../ui/keyboard';
import { composeThought } from '../../core/thoughts';
import { addSwitchable, clearPendingAddText, clearPendingDocText, importableFile, markAddSwitchable, pendingImportFile, setPendingDocText, setPendingImportFile, takePendingAddText } from '../../core/addRequest';
import { AddKindSwitch } from '../shared/AddKindSwitch';
import { copyText } from '../../services/clipboard';

const KIND_FA: Record<ParsedBlock['kind'], string> = { decision: KIND_WORD.Decision, fact: KIND_WORD.Fact, observation: KIND_WORD.Observation, constraint: KIND_WORD.Constraint, principle: KIND_WORD.Principle, asset: 'خروجی', thought: 'فکر', question: 'سؤال', idea: 'ایده', assumption: 'فرض', open_decision: 'تصمیم باز', note: 'یادداشت', paragraph: 'متن' };
/** what an item can be: the same words as everywhere (knowledge is suggested, a thought is hers, an output goes to outputs) */
const KIND_OPTIONS: Array<{ value: ParsedBlock['kind']; label: string }> = [
  ...(['fact', 'observation', 'decision', 'principle', 'constraint'] as const).map((value) => ({ value, label: `${kindWord(contextTypeOf(value))} (پیشنهاد)` })),
  { value: 'thought', label: 'فکر (بدون نوع)' }, { value: 'idea', label: 'ایده (فکر)' }, { value: 'question', label: 'سؤال (فکر)' }, { value: 'assumption', label: 'فرض (فکر)' }, { value: 'open_decision', label: 'تصمیم باز (فکر)' },
  { value: 'note', label: 'یادداشت (فقط نگه داشته می‌شود)' },
  { value: 'asset', label: 'خروجی' },
];
const METHOD_FA = { headings: 'بر اساس سرتیترها', structure: 'بر اساس ساختار خود متن', ai: 'تقسیم با لایهٔ تصمیم', raw: 'متن خام' } as const;
/** the action-menu value of «به‌روزرسانی حقیقتی دیگر…»: an update whose target she picks */
const UPDATE_OTHER = 'update-other';
const BASIS_FA: Record<BlockMapping['basis'], string> = { explicit: 'نشانهٔ صریح', similar: 'از روی متن', none: 'بدون سرنخ' };

interface Props {
  open: boolean;
  workspaceId: string;
  /** opened as the next step of a request just copied: the answer is that request's (see `packId`) */
  initialPackId?: string;
  onClose: () => void;
  nodes?: TreeNode[];
  objects?: ContextObject[];
  /** `source.thoughtId`: the open thought this suggestion answers (it is resolved by it, as «تبدیل» in «فکر» does); `record`: a decision's set-aside options */
  onProposeContext: (p: { type: ContextType; title: string; content: string; nodeId: string; source: ObjectSource; record?: DecisionRecord; observedOn?: string; /** what she said this rests on, among what the request carried */ dependsOn?: string[] }) => Promise<boolean>;
  /** an update of knowledge that already exists: a DRAFT on it (the person approves it later), never an overwrite */
  onUpdateDraft?: (objectId: string, p: { title: string; content: string; reason: string }) => Promise<boolean>;
  onSaveAsset: (asset: GeneratedDeliverable) => Promise<boolean>;
  /** the space's outputs: an answer to «درخواست دوباره» of one of them updates it (the request carried its id) */
  deliverables?: GeneratedDeliverable[];
  /** a question of the answer (or a thought she keeps) → a thought in a section: hers, never truth, so no approval (quiet: one toast) */
  onSaveThought?: (nodeId: string, content: string, quiet?: boolean) => Promise<boolean>;
  /** text she only keeps → a note in a section, as it is (decisions §۱۱۰) */
  onSaveNote?: (nodeId: string, content: string, quiet?: boolean) => Promise<boolean>;
  /** to the notes, when everything she kept from this text is a note */
  onOpenNotes?: () => void;
  /** «بخش تازه»: makes the section an item goes to (once per name, before the item is saved); resolves its id, or null */
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  /** her thoughts: an answer is checked against the open ones (the same thought is not written twice; an answer can close one) */
  thoughts?: Thought[];
  /** a thought that continues the thoughts the request was made from: a NEW thought derived from them (they stay as they are) */
  onDeriveThought?: (parentIds: string[], nodeId: string, kind: ThoughtKind | null, text: string) => Promise<boolean>;
  /** a file or long document in pieces, each a note, with the document itself kept as a file */
  onSaveAsNotes?: () => void;
  /** jump to «فکر» when imported items wait there and the user is on another tab */
  onOpenThinking?: () => void;
  /** where a suggestion or a draft is decided: «منتظر تو» on Home (decisions §۸۳) */
  onOpenWaiting?: () => void;
  /** jump to «خروجی‌ها» when imported outputs were saved there and the user is on another tab */
  onOpenAssets?: () => void;
}

/** the picker's own value for an AI-named section that is not in the tree yet */
const NEW_SECTION = '__new_section__';
/** from this length on, a text can also be kept in pieces («تکه‌تکه»); as one note it can be kept at any length */
const LONG_DOC_CHARS = 800;
const clip = (s: string, n = 60) => clipWords(stripAbout(s), n);

/** the card already names the item: a first line that only repeats that name is not shown twice (the saved text keeps it) */
const withoutTitleLine = (md: string, title: string) => {
  const t = title.trim();
  if (!t) return md;
  const lines = md.split('\n');
  const first = lines[0].replace(/^#{1,6}\s+/, '').replace(/[*_]/g, '').trim();
  return first === t && lines.slice(1).some((l) => l.trim()) ? lines.slice(1).join('\n').replace(/^\s*\n/, '') : md;
};

/** what became of an item once it was applied: kept in «فکر» / the proposals inbox, saved as an output, or set aside (nothing saved).
 *  The closing line reads this, never the wording of `done` */
type Outcome = 'saved' | 'note' | 'output' | 'skipped' | 'waiting';
type ReviewBlock = ParsedBlock & { done?: string; outcome?: Outcome; titleEdited?: boolean };

/**
 * Two-step import («۱. چسباندن متن → ۲. مرور و ثبت موردها»):
 * Paste an outside answer or text → split deterministically → review each item (kind, destination, section, inline edit) →
 * save one by one or all at once (including outputs). Nothing is saved without the user's explicit step.
 */
/** each request by its name and day; the hour only when that day has another of the same name, and the newest says so when even the minute is one */
function packOptions(packs: Array<{ id: string; title: string; createdAt?: string }>): Array<{ value: string; label: string }> {
  const named = packs.map((p) => ({ value: p.id, at: p.createdAt ?? '', label: p.createdAt ? `${p.title}، ${whenSaid(packs.filter((x) => x.title === p.title && x.createdAt).map((x) => x.createdAt!))(p.createdAt)}` : p.title }));
  return named.map(({ value, at, label }) => {
    const twins = named.filter((x) => x.label === label);
    return { value, label: twins.length > 1 && twins.every((x) => x.at <= at) ? `${label} (تازه‌ترین)` : label };
  });
}

export const ImportAnswerDialog: React.FC<Props> = (props) => (props.open ? <Importer {...props} /> : null);

interface Choice { /** «به کدام وابسته است؟»: opened, and what she ticked (§۱۱۶) */ asksBasis?: boolean; dependsOn?: string[]; /** the kind the choice was made for: a new kind is a new mapping */ kind?: ParsedBlock['kind']; action: MapAction; nodeId: string; /** with nodeId NEW_SECTION: the new section's name and parent */ newLabel?: string; parentId?: string; /** knowledge: the suggestion closes the mapping's thought */ closes?: boolean; /** «به‌روزرسانی موردی دیگر…»: the truth she picked herself (else the mapping's) */ targetId?: string; pick?: boolean; /** an observation's day, said by her: the day of the paste is not the day it happened */ observedOn?: string }

const Importer: React.FC<Props> = ({ initialPackId, workspaceId, onClose, nodes = [], objects = [], onProposeContext, onUpdateDraft, onSaveAsset, deliverables = [], onSaveThought, onSaveNote, onOpenNotes, onCreateSection, thoughts = [], onDeriveThought, onSaveAsNotes, onOpenThinking, onOpenWaiting, onOpenAssets }) => {
  const toast = useToast();
  // opened as «افزودن › وارد کردن»: the kind switch on top, and the words she had typed come along (patterns.md §۳)
  const [switchable] = useState(() => addSwitchable());
  useEffect(() => () => markAddSwitchable(false), []);
  const [text, setText] = useState(() => takePendingAddText());
  useEffect(() => () => clearPendingAddText(), []);
  const [packs, setPacks] = useState<Array<{ id: string; title: string; createdAt?: string; replaces?: string }>>([]);
  // default is «هیچ‌کدام»: a real answer carries <!-- mabda-pack:... --> and binds itself; an unrelated paste must never attach to
  // yesterday's pack. The one exception is no guess: opened as the next step of a request she just copied (its «وارد کردن متن»,
  // or the line that waits for its answer), the answer is THAT request's, so it binds even when the other tool dropped the marker
  // and a «درخواست دوباره» answer still lands on its own output (never a silent twin). Shown in the field, one tap changes it.
  const [packId, setPackId] = useState(initialPackId ?? '');
  const [busy, setBusy] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [blockErrors, setBlockErrors] = useState<Record<string, string>>({});
  const [res, setRes] = useState<ImportParseResult | null>(null);
  const [editingSource, setEditingSource] = useState(false);
  const [blocks, setBlocks] = useState<ReviewBlock[]>([]);
  const [beforeMerge, setBeforeMerge] = useState<ReviewBlock[] | null>(null);
  /** the parts of an answer that opened as one output (openingBlocks): «بخش‌به‌بخش» shows them instead */
  const [parts, setParts] = useState<ReviewBlock[] | null>(null);
  /** the answer opened as one output, uncut */
  const [whole, setWhole] = useState(false);
  /** «ادغام با…»: the item being merged; the list turns into a choice of where it goes (each other item shows «اینجا») */
  const [mergeFrom, setMergeFrom] = useState<string | null>(null);
  // the choice ends by itself when its item is gone (re-split, «یکی کردن», undo); Escape leaves the choice, not the whole window
  useEffect(() => { if (mergeFrom && !blocks.some((x) => x.id === mergeFrom && !x.done)) setMergeFrom(null); }, [blocks, mergeFrom]);
  useEffect(() => {
    if (!mergeFrom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setMergeFrom(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mergeFrom]);
  const [removed, setRemoved] = useState<ReviewBlock[]>([]);
  const [expandedDone, setExpandedDone] = useState<Set<string>>(new Set());
  const [editingBlock, setEditingBlock] = useState<{ id: string; title: string; markdown: string } | null>(null);
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  /** the thoughts the pasted request was made from (its marker), read when the answer is split */
  const [fromThoughts, setFromThoughts] = useState<string[]>([]);
  // the thoughts as they were when the answer was split: closing one with an item must not re-map the others under her hands
  const [thoughtsAtParse, setThoughtsAtParse] = useState<Thought[]>([]);
  const openThought = (id?: string) => (id ? thoughts.find((t) => t.id === id && t.status === 'open') : undefined);
  const copySummary = async (source: 'chat' | 'file' = 'chat') => {
    const ok = await copyText(sessionSummaryPrompt(nodes, source));
    toast.show(ok ? { intent: 'success', message: source === 'file' ? 'دستور کپی شد؛ با فایل به ابزارت بده و جواب را همین‌جا بچسبان.' : 'دستور کپی شد؛ آخر گفتگو بفرستش و جواب را همین‌جا بچسبان.' } : { intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. دوباره امتحان کن.' });
  };
  const filePick = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [fileTrouble, setFileTrouble] = useState<{ message: string; suggestAi: boolean } | null>(null);
  const readFile = async (f: File) => {
    setFileTrouble(null); setParseError(null);
    setReading(true);
    try {
      const { readLocalFile } = await import('../../services/localFileReader');
      const extracted = await readLocalFile(f, workspaceId);
      setPickedFile(f); setText(extracted); setRes(null); setBlocks([]); setBeforeMerge(null); setRemoved([]); setEditingSource(false);
    } catch (e) {
      const suggestAi = Boolean(e && typeof e === 'object' && 'suggestAi' in e && (e as { suggestAi?: boolean }).suggestAi);
      setFileTrouble({ message: e instanceof Error && e.message ? e.message : 'فایل خوانده نشد.', suggestAi });
    } finally { setReading(false); }
  };

  // a list that was not read is not an empty one: she is told, and can ask again (§۱۳۴)
  const [packsFailed, setPacksFailed] = useState(false);
  const loadPacks = () => { setPacksFailed(false); dataApi.listPacks(workspaceId).then(setPacks).catch(() => setPacksFailed(true)); };
  useEffect(loadPacks, [workspaceId]);
  useEffect(() => { const f = pendingImportFile(); if (!f) return; setPendingImportFile(null); void readFile(f); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const clearBlockError = (id: string) => setBlockErrors((prev) => { if (!prev[id]) return prev; const next = { ...prev }; delete next[id]; return next; });
  const setBlockError = (id: string, msg: string) => setBlockErrors((prev) => ({ ...prev, [id]: msg }));

  // the mapping of every item: explicit marks first, then rules among the pack's knowledge — recomputed only when blocks or edits change
  const shape = blocks.map((b) => `${b.id}:${b.kind}:${b.title}\u0000${b.markdown}`).join('|');
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const maps = useMemo(() => (res ? mapAnswer(blocksRef.current, { objects, nodes, pack: res.packId ? res.usedContext : null, thoughts: thoughtsAtParse, fromThoughts }) : new Map<string, BlockMapping>()), [res, shape, objects, nodes, thoughtsAtParse, fromThoughts]);
  // a new item, or an item whose kind she changed, gets the mapping's choice; the choices she already made for the others stay
  const canCreateSection = !!onCreateSection;
  useEffect(() => {
    const choiceOf = (b: ParsedBlock, m: BlockMapping): Choice => ({ kind: b.kind, ...(m.newSection && canCreateSection ? { action: m.action, nodeId: NEW_SECTION, newLabel: m.newSection.label, parentId: m.newSection.parentId } : { action: m.action, nodeId: m.nodeId }), ...(m.closesThought ? { closes: true } : {}) });
    setChoice((prev) => Object.fromEntries(blocksRef.current.filter((b) => maps.has(b.id)).map((b) => [b.id, prev[b.id]?.kind === b.kind ? prev[b.id] : { ...choiceOf(b, maps.get(b.id)!), ...(prev[b.id]?.asksBasis ? { asksBasis: true, dependsOn: prev[b.id].dependsOn } : {}) }])));
  }, [maps, canCreateSection]);
  const setKind = (id: string, kind: ParsedBlock['kind']) => { clearBlockError(id); setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, kind, kindGuessed: false } : b))); };
  const split = (id: string) => { clearBlockError(id); setBeforeMerge(null); setBlocks((bs) => bs.flatMap((b) => (b.id === id && !b.done ? normalizeParsedBlocks(splitBlock(b) ?? splitLines(b) ?? [b]) : [b]))); };
  /** in the edit box, at the cursor: what she typed so far is kept in the two pieces */
  const [cursor, setCursor] = useState(0);
  const cutHere = (b: ReviewBlock) => editingBlock && !b.done ? cutAt({ ...b, title: editingBlock.title.trim() || b.title, markdown: editingBlock.markdown }, cursor) : null;
  const cutBlock = (b: ReviewBlock) => {
    const two = cutHere(b);
    if (!two) return;
    clearBlockError(b.id); setBeforeMerge(null); setEditingBlock(null);
    setBlocks((bs) => bs.flatMap((x) => (x.id === b.id ? two : [x])));
  };
  /** «یکی کردن»: merges every block into one item, preserving a shared kind and allowing instant undo */
  const keepWhole = () => {
    setBeforeMerge(blocks);
    setEditingBlock(null);
    setBlockErrors({});
    setBlocks([mergeImportBlocks(blocks, text, res?.method ?? 'raw')]);
  };
  const mergeInto = (sourceId: string, targetId: string) => {
    setMergeFrom(null);
    setBeforeMerge(blocks);
    if (editingBlock?.id === sourceId || editingBlock?.id === targetId) setEditingBlock(null);
    clearBlockError(sourceId);
    clearBlockError(targetId);
    setBlocks((bs) => mergeBlockInto(bs, sourceId, targetId));
  };
  const undoMerge = () => {
    if (!beforeMerge) return;
    setBlocks(beforeMerge);
    setBeforeMerge(null);
    setEditingBlock(null);
    setBlockErrors({});
  };
  const removeBlock = (b: ReviewBlock) => {
    if (editingBlock?.id === b.id) setEditingBlock(null);
    clearBlockError(b.id);
    setRemoved((r) => [...r, b]);
    setBeforeMerge(null);
    setBlocks((bs) => bs.filter((x) => x.id !== b.id));
  };
  const restoreRemoved = () => {
    if (!removed.length) return;
    setBeforeMerge(null);
    setBlocks((bs) => [...bs, ...removed]);
    setRemoved([]);
  };
  const saveBlockEdit = () => {
    if (!editingBlock) return;
    const nextTitle = editingBlock.title.trim();
    const nextMd = editingBlock.markdown.trim();
    if (!nextMd) { setBlockError(editingBlock.id, 'متن نمی‌تواند خالی باشد.'); return; }
    clearBlockError(editingBlock.id);
    setBeforeMerge(null);
    setBlocks((bs) => bs.map((b) => (b.id === editingBlock.id ? { ...b, title: nextTitle || b.title, markdown: nextMd, ...(nextTitle && nextTitle !== b.title ? { titleEdited: true } : {}) } : b)));
    setEditingBlock(null);
  };

  // one new section per name, whatever number of items go to it (a second item waits for the first one's section)
  const made = useRef(new Map<string, Promise<string | null>>());
  const sectionOf = async (blockId: string, c: Choice): Promise<string | null> => {
    if (c.nodeId !== NEW_SECTION) return c.nodeId;
    const label = (c.newLabel ?? '').trim();
    if (!label || !onCreateSection) { logUi('validation_error', { form: 'import_answer', field: 'section_name' }); setBlockError(blockId, 'نام بخش تازه را بنویس یا بخشی از فهرست انتخاب کن.'); return null; }
    const key = `${c.parentId ?? ''}|${label}`;
    if (!made.current.has(key)) made.current.set(key, onCreateSection(label, c.parentId).then((id) => { if (!id) made.current.delete(key); return id; }));
    return made.current.get(key)!;
  };

  const parse = async () => {
    if (text.trim().length > LIMITS.importTextChars) { logUi('validation_error', { form: 'import_answer', field: 'text_limit' }); setParseError(importTextLimitMessage()); return; }
    setBusy(true); setParseError(null); setBlockErrors({});
    try {
      // the mark the request left in the text names the exact copy and wins; the server reads it, her own pick is for a text without one
      const r = await dataApi.parseImport(workspaceId, { text, packId: packId || undefined });
      const marks = thoughtsOfMarker(text);
      setFromThoughts(marks); setThoughtsAtParse(thoughts);
      setRes(r);
      const first = openingBlocks(r.blocks, { method: r.method, bound: Boolean(r.packId), fromThoughts: marks.length > 0, text });
      setBlocks(first.blocks); setParts(first.parts); setWhole(first.whole);
      setBeforeMerge(null); setRemoved([]); setEditingBlock(null); setExpandedDone(new Set()); setEditingSource(false);
    } catch (e) { setParseError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); } finally { setBusy(false); }
  };

  const cut = res ? cutBy(res.method, { whole, count: blocks.length }) : null;
  const mark = (id: string, done: string, outcome: Outcome = 'saved') => { setBeforeMerge(null); setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, done, outcome } : b))); };
  const at = () => nowDate().toISOString();
  const titleOf = (id?: string) => objects.find((o) => o.id === id)?.title ?? '';
  const defaultSectionLabel = labelOf(nodes, defaultNodeId(nodes), '');

  // «درخواست دوباره» of an output: the answer UPDATES that output once; any further output is saved as its own
  const [replaced, setReplaced] = useState(false);
  const target = !replaced && res?.packReplaces ? deliverables.find((d) => d.id === res.packReplaces && !d.archivedAt) : undefined;
  const saveAsAsset = async (b: ParsedBlock): Promise<boolean> => {
    if (target) {
      // another text on the same output: nothing said or cut from the text before it comes along (core/outputText.ts)
      const updated: GeneratedDeliverable = { ...withVersion(target, { content: b.markdown, output: { usedContext: res?.usedContext ?? [], createdAt: target.createdAt, source: { kind: 'paste', label: res?.packTitle ?? undefined, at: at() }, ...(res?.packId ? { sourcePackId: res.packId } : {}) } }), rebuildCount: (target.rebuildCount ?? 0) + 1 };
      const ok = await onSaveAsset(updated);
      if (ok) { setReplaced(true); mark(b.id, `خروجی «${clip(target.title, 40)}» به‌روز شد`, 'output'); }
      return ok;
    }
    const forOutput = b.kind === 'asset' && res?.packDeliverableId && res.packSpecId;
    const asset: GeneratedDeliverable = {
      id: clientId('del_paste'), workspaceId, workstreamId: forOutput ? res!.packSpecId! : 'external',
      deliverableId: forOutput ? res!.packDeliverableId! : `external_${nowMs()}`, title: b.title, content: b.markdown,
      executionMode: 'auto', usedContext: res?.usedContext ?? [], rebuildCount: 0, createdAt: at(),
      source: { kind: 'paste', label: res?.packTitle ?? undefined, at: at() }, ...(res?.packId ? { sourcePackId: res.packId } : {}),
    };
    const ok = await onSaveAsset(asset);
    if (ok) mark(b.id, 'در خروجی‌ها ذخیره شد', 'output');
    return ok;
  };

  /** applies ONE item according to its chosen kind & destination; returns whether anything was saved */
  const apply = async (b: ParsedBlock): Promise<boolean> => {
    clearBlockError(b.id);
    if (b.kind === 'asset') return saveAsAsset(b);
    const m = maps.get(b.id); const c = choice[b.id];
    if (b.kind === 'note') {
      if (!c || !onSaveNote) return false;
      const dest = await sectionOf(b.id, c);
      if (dest === null) return false;
      const ok = await onSaveNote(dest, noteText(b), true);
      if (ok) mark(b.id, 'یادداشت شد', 'note');
      return ok;
    }
    if (m && c && isThoughtKind(b.kind) && onSaveThought) {
      if (c.action !== 'new') { mark(b.id, c.action === 'duplicate' ? 'همین فکر را داری؛ چیزی ثبت نشد' : 'نادیده گرفته شد', 'skipped'); return false; }
      const words = b.title && !m.body.includes(b.title) ? `${b.title}\n\n${m.body}` : m.body;
      const dest = await sectionOf(b.id, c);
      if (dest === null) return false;
      const parents = (m.parentIds ?? []).filter((id) => openThought(id));
      const home = dest || openThought(parents[0])?.nodeId || '';
      const ok = parents.length && onDeriveThought && home ? await onDeriveThought(parents, home, thoughtKindOf(b.kind), words.trim()) : await onSaveThought(dest, composeThought(words.trim(), thoughtKindOf(b.kind)), true);
      if (ok) mark(b.id, 'به «فکر» رفت');
      return ok;
    }
    if (!m || !c || !isContextKind(b.kind)) return false;
    if (c.action === 'ignore' || c.action === 'duplicate') { mark(b.id, c.action === 'duplicate' ? 'تکراری بود؛ چیزی ثبت نشد' : 'نادیده گرفته شد', 'skipped'); return false; }
    const tid = c.pick ? c.targetId : m.targetId;
    if (c.action === 'update' && !tid) { setBlockError(b.id, 'موردی را که باید به‌روز شود انتخاب کن.'); return false; }
    if (c.action === 'update' && tid && onUpdateDraft) {
      const existing = objects.find((o) => o.id === tid);
      if (!existing || existing.status !== 'Confirmed') { setBlockError(b.id, 'موردی که باید به‌روز شود دیگر تأییدشده نیست؛ «تازه» را انتخاب کن.'); return false; }
      const ok = await onUpdateDraft(tid, { title: (b as ReviewBlock).titleEdited ? b.title : titleAfter(existing.title, existing.content, m.body), content: m.body, reason: `از پاسخ واردشدهٔ ابزار دیگر${res?.packTitle ? ` (بستهٔ «${res.packTitle}»)` : ''}` });
      if (ok) mark(b.id, `پیش‌نویس روی «${existing.title}» ساخته شد؛ در «خانه» منتظر توست`, 'waiting');
      return ok;
    }
    if (b.kind === 'observation' && !c.observedOn) { logUi('validation_error', { form: 'import_answer', field: 'observed_on' }); setBlockError(b.id, 'روز این مشاهده را بگو: کی رخ داد یا دیده شد؟'); return false; }
    const nodeId = await sectionOf(b.id, c);
    if (nodeId === null) return false;
    const closes = c.closes ? openThought(m.thoughtId) : undefined;
    const record = b.kind === 'decision' && (m.rejected?.length || closes) ? recordOfChoice(stripAbout(closes?.text ?? ''), b.title, m.rejected ?? []) : undefined;
    const ok = await onProposeContext({ type: contextTypeOf(b.kind), title: b.title, content: m.body, nodeId, source: { kind: 'paste', label: res?.packTitle ?? undefined, at: at(), ...(closes ? { thoughtId: closes.id } : {}) }, ...(record ? { record } : {}), ...(b.kind === 'observation' ? { observedOn: c.observedOn } : c.dependsOn?.length ? { dependsOn: c.dependsOn } : {}) });
    if (ok) mark(b.id, closes ? `به صندوق پیشنهادها رفت و فکر «${clip(closes.text, 40)}» با آن بسته شد` : 'به صندوق پیشنهادها رفت', 'waiting');
    return ok;
  };

  /** the block being applied: a second click while it saves must not create duplicates */
  const [applying, setApplying] = useState<string | null>(null);
  const applyOne = async (b: ParsedBlock) => {
    if (applying || busy) return;
    setApplying(b.id);
    try { await apply(b); } finally { setApplying(null); }
  };

  const actionableOpts = { hasSaveThought: Boolean(onSaveThought), hasSaveNote: Boolean(onSaveNote), hasUpdateDraft: Boolean(onUpdateDraft) };
  const ready = blocks.filter((b) => isBlockActionable(b, maps.get(b.id), choice[b.id], actionableOpts));
  const allDone = Boolean(res) && isImportComplete(blocks, maps, choice, actionableOpts);
  const skippedCount = blocks.filter((b) => !b.done && b.kind !== 'asset' && (choice[b.id]?.action === 'duplicate' || choice[b.id]?.action === 'ignore')).length;
  /** after «ثبت N مورد»: the first row that did not go is brought to her with its reason; in a long paste it is far below the button */
  const [stayed, setStayed] = useState<{ id: string } | null>(null);
  const rows = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    const row = stayed && rows.current.get(stayed.id);
    if (row) { reveal(row); row.focus({ preventScroll: true }); }
  }, [stayed]);
  const applyAll = async () => {
    if (busy || applying || editingBlock) return;
    setBusy(true);
    let first: string | null = null;
    try {
      for (const b of ready) {
        // eslint-disable-next-line no-await-in-loop -- each row of the answer is an act of its own and shows its own result; one bad row does not hold back the good ones
        if (!(await apply(b))) first ??= b.id;
      }
    } finally { setBusy(false); setStayed(first ? { id: first } : null); }
  };

  /** what the request of this answer carried, as it stands today: any item of the answer may rest on some of it */
  const carried = useMemo(() => inForceOf(res?.usedContext ?? [], objects), [res, objects]);
  const thoughtText = (id?: string) => clip(thoughtsAtParse.find((t) => t.id === id)?.text ?? '', 40);
  const actionOptions = (m: BlockMapping, b: ParsedBlock) => b.kind === 'note' ? [] : isThoughtKind(b.kind) ? [
    { value: 'new', label: 'فکر تازه' },
    ...(m.thoughtId && m.action === 'duplicate' ? [{ value: 'duplicate', label: `${ACTION_FA.duplicate} با «${thoughtText(m.thoughtId)}» (ثبت نشود)` }] : []),
    ...(choice[b.id]?.action === 'ignore' ? [{ value: 'ignore', label: ACTION_FA.ignore }] : []),
  ] : [
    { value: 'new', label: 'پیشنهاد تازه' },
    ...(m.targetId ? [{ value: 'update', label: `${ACTION_FA.update} «${titleOf(m.targetId)}»` }, { value: 'duplicate', label: `${ACTION_FA.duplicate} با «${titleOf(m.targetId)}» (ثبت نشود)` }] : []),
    ...(onUpdateDraft && truths.length ? [{ value: UPDATE_OTHER, label: m.targetId ? `${ACTION_FA.update} موردی دیگر…` : `${ACTION_FA.update} یک مورد…` }] : []),
    ...(m.action === 'ignore' || choice[b.id]?.action === 'ignore' ? [{ value: 'ignore', label: ACTION_FA.ignore }] : []),
  ];
  /** the truths an item can update, by section then title (a draft goes on a CONFIRMED one only) */
  const truths = useMemo(() => objects.filter((o) => o.status === 'Confirmed').sort((a, b) => labelOf(nodes, a.nodeId, '').localeCompare(labelOf(nodes, b.nodeId, ''), 'fa') || a.title.localeCompare(b.title, 'fa')), [objects, nodes]);

  const showSource = !res || editingSource;
  /** «نگه داشتن به‌عنوان یادداشت»: nothing is cut or read; the review holds one note, and she only says where it goes */
  const keepAsNote = () => {
    if (text.trim().length > LIMITS.importTextChars) { logUi('validation_error', { form: 'import_answer', field: 'text_limit' }); setParseError(importTextLimitMessage()); return; }
    setParseError(null); setBlockErrors({});
    setRes({ blocks: [], method: 'raw', packId: null, packTitle: null, packSpecId: null, packDeliverableId: null, usedContext: [], ledger: [] });
    setFromThoughts([]); setBlocks([wholeAsNote(text)]); setParts(null); setWhole(true);
    setBeforeMerge(null); setRemoved([]); setEditingBlock(null); setExpandedDone(new Set()); setEditingSource(false);
  };
  const canSaveInPieces = Boolean(onSaveAsNotes) && !res && (Boolean(pickedFile) || text.trim().length >= LONG_DOC_CHARS);
  const saveAsNotes = () => {
    if (!onSaveAsNotes) return;
    setPendingImportFile(null);
    setPendingDocText(text, pickedFile?.name ?? '');
    onSaveAsNotes();
  };
  const dirty = Boolean(text.trim()) && !allDone;
  const savedToThinking = allDone && blocks.some((b) => b.outcome === 'saved');
  const savedAsNote = allDone && blocks.some((b) => b.outcome === 'note');
  const savedToWaiting = allDone && blocks.some((b) => b.outcome === 'waiting');
  const savedToAssets = allDone && blocks.some((b) => b.outcome === 'output');
  const toggleDonePreview = (id: string) => setExpandedDone((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <Dialog activityKey="import"
      open
      onClose={busy || Boolean(applying) ? undefined : onClose}
      dirty={dirty}
      onDiscard={() => { setText(''); setRes(null); setBlocks([]); }}
      size={res && !editingSource ? 'xl' : switchable ? 'md' : 'xl'}
      steady={switchable && !res}
      title={switchable ? 'افزودن' : 'وارد کردن متن'}
      description={switchable ? undefined : 'تا تأیید نکنی چیزی ثبت نمی‌شود.'}
      footer={(
        <>
          {savedToWaiting && onOpenWaiting ? (
            <Button variant="secondary" iconEnd="ChevronLeft" disabled={busy || Boolean(applying)} onClick={() => { onClose(); onOpenWaiting(); }}>مرور در «خانه»</Button>
          ) : savedToThinking && onOpenThinking ? (
            <Button variant="secondary" iconEnd="ChevronLeft" disabled={busy || Boolean(applying)} onClick={() => { onClose(); onOpenThinking(); }}>مرور در «فکر»</Button>
          ) : savedAsNote && onOpenNotes ? (
            <Button variant="secondary" iconEnd="ChevronLeft" disabled={busy || Boolean(applying)} onClick={() => { onClose(); onOpenNotes(); }}>دیدن یادداشت‌ها</Button>
          ) : savedToAssets && onOpenAssets ? (
            <Button variant="secondary" iconEnd="ChevronLeft" disabled={busy || Boolean(applying)} onClick={() => { onClose(); onOpenAssets(); }}>دیدن خروجی‌ها</Button>
          ) : null}
          <Button variant={allDone ? 'primary' : 'ghost'} disabled={busy || Boolean(applying)} data-cancel={allDone ? undefined : ''} onClick={onClose}>{allDone ? 'تمام' : 'بستن'}</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-stack-lg">
        {switchable && !res && <AddKindSwitch value="answer" text={text} onLeave={onClose} />}

        {showSource && (
          <div className="flex flex-col gap-stack-md">
            <Textarea label="متن" pasteShape="keep" rows={8} value={text} onChange={(e) => { setText(e.target.value); if (pickedFile) setPickedFile(null); }} placeholder="پاسخ ChatGPT، متن یک صفحه، یک پیام…" hint={switchable ? 'تا تأیید نکنی چیزی ثبت نمی‌شود.' : undefined} />
            <div className="flex flex-col gap-stack-xs">
              <input ref={filePick} type="file" accept=".txt,.md,.docx,.doc,.pdf,image/*" className="sr-only" tabIndex={-1} aria-label="انتخاب فایل" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readFile(f); }} />
              <div className="flex flex-wrap items-center gap-inline-sm" data-testid="summary-prompt">
                <Button size="sm" variant="ghost" iconStart="Upload" className="-ms-inset-md" loading={reading} onClick={() => filePick.current?.click()}>از فایل</Button>
                <Button size="sm" variant="ghost" iconStart="Copy" onClick={() => void copySummary('chat')}>کپی دستور جمع‌بندی</Button>
                <span className="body-sm text-text-subtle">برای گرفتن جواب مرتب از گفتگوی آزاد در ابزار دیگر.</span>
              </div>
              {fileTrouble && (
                <Alert intent="warning" action={fileTrouble.suggestAi ? <Button size="sm" variant="secondary" iconStart="Copy" onClick={() => void copySummary('file')}>کپی دستور</Button> : undefined}>
                  {fileTrouble.suggestAi ? `${fileTrouble.message} فایل را با این دستور به ابزار هوش مصنوعی خودت بده و جوابش را این‌جا بچسبان.` : fileTrouble.message}
                </Alert>
              )}
            </div>
            {packsFailed && <Alert intent="warning" action={<Button size="sm" variant="secondary" onClick={loadPacks}>دوباره</Button>}>درخواست‌های قبلی‌ات خوانده نشد؛ فعلاً نمی‌شود این‌جا یکی را انتخاب کرد.</Alert>}
            <div className="flex flex-col gap-inline-sm sm:flex-row sm:items-end">
              {packs.length > 0 && <div className="sm:flex-1">
                <Select label="این جواب کدام درخواست است؟ (اختیاری)" value={packId} onChange={(e) => setPackId(e.target.value)}
                  // said before she splits it: the answer of a «درخواست دوباره» takes the place of its output (not a second one)
                  hint={(() => { const o = deliverables.find((d) => d.id === packs.find((p) => p.id === packId)?.replaces && !d.archivedAt); return o ? `جای خروجی «${clip(o.title, 40)}» می‌نشیند.` : undefined; })()}
                  options={[{ value: '', label: 'هیچ‌کدام' }, ...packOptions(packs)]} />
              </div>}
              <div className="flex flex-wrap items-center gap-inline-xs sm:flex-1">
                {res && editingSource && <Button variant="ghost" disabled={busy} onClick={() => setEditingSource(false)}>برگشت به موردها</Button>}
                <Button variant="primary" loading={busy} disabled={!text.trim()} iconStart="ScanText" onClick={parse}>{res ? 'جدا کردن دوباره' : 'جدا کردن موردها'}</Button>
                {/* the other answer to «what should become of this text?», beside the first and in the words «فکر» uses for the same act (§۱۱۰) */}
                {onSaveNote && !res && text.trim() && <Button variant="ghost" iconStart="StickyNote" data-testid="keep-as-note" onClick={keepAsNote}>نگه داشتن به‌عنوان یادداشت</Button>}
                {onSaveNote && !res && canSaveInPieces && <Button variant="ghost" iconStart="Split" onClick={saveAsNotes}>نگه داشتن در چند یادداشت</Button>}
              </div>
            </div>
          </div>
        )}

        {parseError && <Alert intent="danger" action={<Button size="sm" variant="secondary" onClick={parse}>دوباره</Button>}>{parseError}</Alert>}

        {res && !editingSource && (
          <div className="flex flex-col gap-stack-md">
            <div className="flex flex-wrap items-center justify-between gap-inline-sm">
              <div className="flex flex-wrap items-center gap-inline-sm">
                {cut && <Badge intent="neutral" icon={false}>{METHOD_FA[cut]}</Badge>}
                <Badge intent="neutral" icon={false}>{formatNumber(blocks.length)} مورد</Badge>
                {blocks.length > 1 && !blocks.some((b) => b.done) && <Button size="sm" variant="ghost" iconStart="Combine" onClick={keepWhole}>یکی کردن</Button>}
                {res.method === 'raw' && blocks.length === 1 && !blocks[0].done && splitLines(blocks[0]) && <Button size="sm" variant="ghost" iconStart="Split" onClick={() => { setEditingBlock(null); split(blocks[0].id); }}>هر خط جدا</Button>}
                {parts && blocks.length === 1 && blocks[0].kind === 'asset' && !blocks[0].done && <Button size="sm" variant="ghost" iconStart="Split" onClick={() => { setEditingBlock(null); setBlockErrors({}); setBlocks(parts); setParts(null); setWhole(false); }}>جدا کردن بخش‌ها</Button>}
                {beforeMerge && <Button size="sm" variant="ghost" iconStart="Undo2" onClick={undoMerge}>برگرداندن ادغام</Button>}
                {removed.length > 0 && <Button size="sm" variant="ghost" iconStart="Undo2" onClick={restoreRemoved}>برگرداندن ({formatNumber(removed.length)})</Button>}
                {res.packId ? <Badge icon="Link2">جواب درخواست «{res.packTitle}»{res.usedContext.length > 0 ? `، با ${formatNumber(res.usedContext.length)} مورد` : ''}</Badge> : null}
              </div>
              <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => setEditingSource(true)}>ویرایش متن</Button>
            </div>
            {res.warning && <Alert intent="warning">{res.warning}</Alert>}
            {res.packUnknown && (
              <Alert intent="info" action={packs.length > 0 ? <Button size="sm" variant="secondary" onClick={() => setEditingSource(true)}>انتخاب درخواست</Button> : undefined}>
                درخواست این جواب در این فضا پیدا نشد؛ پس معلوم نیست از کدام موردها ساخته شده.
              </Alert>
            )}
            {mergeFrom && (
              <div role="status" className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-selected p-inset-md" data-testid="merge-pick">
                <p className="body-sm text-text-default">«{clip(blocks.find((x) => x.id === mergeFrom)?.title ?? '', 40)}» به کدام مورد اضافه شود؟</p>
                <Button size="sm" variant="ghost" onClick={() => setMergeFrom(null)}>انصراف</Button>
              </div>
            )}
            {!mergeFrom && ready.length > 1 && (
              <div className="flex flex-wrap items-center gap-inline-sm" data-testid="apply-all">
                <Button size="sm" variant="primary" iconStart="Check" loading={busy} disabled={Boolean(applying) || Boolean(editingBlock)} onClick={applyAll}>ثبت {formatNumber(ready.length)} مورد</Button>
                {skippedCount > 0 && <span className="body-sm text-text-subtle">{formatNumber(skippedCount)} مورد تکراری یا نادیده‌گرفته‌شده ثبت نمی‌شود.</span>}
              </div>
            )}
            {blocks.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md">
                <p className="body-sm text-text-subtle">همهٔ موردها برداشته شدند.</p>
                {removed.length > 0 && <Button size="sm" variant="secondary" iconStart="Undo2" onClick={restoreRemoved}>برگرداندن ({formatNumber(removed.length)})</Button>}
              </div>
            )}
            {blocks.map((b, blockIdx) => {
              const undoneOthers = !b.done ? blocks.filter((x) => !x.done && x.id !== b.id) : [];
              const prevUndone = !b.done ? [...blocks.slice(0, blockIdx)].reverse().find((x) => !x.done) : undefined;
              const m = maps.get(b.id);
              const c = choice[b.id];
              const isAsset = b.kind === 'asset';
              const isThought = isThoughtKind(b.kind);
              const isNote = b.kind === 'note';
              const ctx = isContextKind(b.kind) || (isNote && Boolean(onSaveNote)) || (isThought && Boolean(onSaveThought));
              const isEditing = editingBlock?.id === b.id;
              const shownBody = isNote ? b.markdown : m?.body ?? b.markdown; // a note is kept as it came
              const doneBody = shownBody;
              // she reads it, then says what it is: the words stand under their title. A text of pages stands after the choices, or they
              // would be pages away. By its length, not its kind: changing the kind must not move the field under her finger
              const emptyParts = isAsset ? [...new Set(emptyHeadings(b.markdown))] : [];
              const textFirst = b.markdown.length < LONG_DOC_CHARS;
              const words = isEditing ? (
                <div className="flex flex-col gap-stack-sm">
                  <TextField personal label="عنوان" value={editingBlock.title} onChange={(e) => setEditingBlock({ ...editingBlock, title: e.target.value })} />
                  <Textarea label="متن مورد" rows={5} value={editingBlock.markdown} onSelect={(e) => setCursor(e.currentTarget.selectionStart)} onChange={(e) => { setCursor(e.target.selectionStart); setEditingBlock({ ...editingBlock, markdown: e.target.value }); }} />
                  <div className="flex flex-wrap gap-inline-xs">
                    <Button size="sm" variant="secondary" iconStart="Check" onClick={saveBlockEdit}>ذخیره</Button>
                    <Button size="sm" variant="ghost" onClick={() => { clearBlockError(b.id); setEditingBlock(null); }}>انصراف</Button>
                    {/* one item that is really two: the cursor says where the second begins; offered only when both sides hold words */}
                    {cutHere(b) && <Button size="sm" variant="ghost" iconStart="Split" onClick={() => cutBlock(b)}>جدا کردن از جای نشانگر</Button>}
                  </div>
                </div>
              ) : (
                isNote ? <p className="body whitespace-pre-wrap text-text-default" data-testid="note-whole">{noteText(b)}</p> : <Markdown>{withoutTitleLine(shownBody, b.title)}</Markdown>
              );
              const autoOpenDone = hasMarkdown(doneBody) && doneBody.length <= 1200;
              const doneOpen = expandedDone.has(b.id) ? !autoOpenDone : autoOpenDone;
              const cardErr = blockErrors[b.id];
              const canRun = isBlockActionable(b, m, c, actionableOpts);
              const skipped = !b.done && !isAsset && (c?.action === 'duplicate' || c?.action === 'ignore');
              const actOpts = ctx && m && c ? actionOptions(m, b) : [];
              // why this was chosen sits with the field it explains: a new item's reason is about its section, any other is about «چه شود؟»
              const basisOfSection = m?.action === 'new' && c?.action === 'new';
              // a section the text names is said only while it is not the one chosen; a note with no clue already stands in its section
              const offers = basisOfSection && m && c ? [...new Set([m.hintNodeId, m.altNodeId])].filter((id): id is string => Boolean(id) && id !== (c.nodeId || defaultNodeId(nodes))) : [];
              const quiet = basisOfSection && (m?.hintNodeId ? offers.length === 0 : isNote && m?.basis === 'none');
              const basis = m && c && !c.pick && !quiet && <p className="body-sm text-text-subtle"><Badge intent="neutral" icon={false}>{BASIS_FA[m.basis]}</Badge> {m.reason}</p>;

              if (mergeFrom && !b.done) {
                const source = b.id === mergeFrom;
                return (
                  <div key={b.id} className={`flex flex-col gap-stack-xs rounded-control-sm border bg-surface-sunken p-inset-md ${source ? 'border-border-selected' : 'border-border-default'}`} data-testid="answer-block">
                    <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                      <span className="label min-w-space-0 text-text-default">{b.title}</span>
                      {source
                        ? <Badge intent="neutral" icon={false}>همین مورد</Badge>
                        : <Button size="sm" variant="secondary" iconStart="Combine" aria-label={`اینجا: ادغام در «${b.title}»`} onClick={() => mergeInto(mergeFrom, b.id)}>اینجا</Button>}
                    </div>
                    <p className="body-sm text-text-subtle">{clip(withoutTitleLine(m?.body ?? b.markdown, b.title), 160)}</p>
                  </div>
                );
              }

              if (b.done) {
                return (
                  <div key={b.id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken px-inset-md py-inset-sm" data-testid="answer-block">
                    <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                      <div className="flex min-w-space-0 flex-wrap items-center gap-inline-sm">
                        <Badge icon="Check">{b.done}</Badge>
                        {b.outcome !== 'output' && <Badge intent="neutral" icon={false}>{KIND_FA[b.kind]}</Badge>}
                        <span className="body-sm min-w-space-0 text-text-default">{b.title}</span>
                      </div>
                      <Button size="sm" variant="ghost" iconStart={doneOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={doneOpen} onClick={() => toggleDonePreview(b.id)}>{doneOpen ? 'بستن متن' : 'نمایش متن'}</Button>
                    </div>
                    {doneOpen && <Markdown>{shownBody}</Markdown>}
                  </div>
                );
              }

              return (
                <div key={b.id} ref={(el) => { if (el) rows.current.set(b.id, el); else rows.current.delete(b.id); }} tabIndex={-1} role="group" aria-label={b.title} className="flex flex-col gap-stack-sm rounded-control-sm border border-border-default bg-surface-sunken p-inset-lg" data-testid="answer-block">
                  <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                    <div className="flex min-w-space-0 flex-wrap items-center gap-inline-sm">
                      {/* a note is one text: its first line stays in it, not lifted over the fields as a title */}
                      <span className="label min-w-space-0 text-text-default">{isNote ? 'یادداشت' : b.title}</span>
                      {skipped && <Badge intent="neutral" icon={false}>{c?.action === 'duplicate' ? 'تکراری' : 'ثبت نمی‌شود'}</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-inline-xs">
                      {canRun && !isEditing && (
                        <Button
                          size="sm"
                          variant="secondary"
                          iconStart={isAsset ? 'Package' : isNote ? 'StickyNote' : 'Check'}
                          loading={applying === b.id}
                          disabled={busy || (Boolean(applying) && applying !== b.id)}
                          onClick={() => void applyOne(b)}
                        >
                          {isAsset ? (target ? 'به‌روزرسانی خروجی' : 'ذخیره خروجی') : c?.action === 'update' ? 'ساخت پیش‌نویس' : isNote ? 'ثبت یادداشت' : isThought ? 'فرستادن به فکر' : 'ثبت پیشنهاد'}
                        </Button>
                      )}
                      {/* one ⋯ for what reshapes the item (the one-menu grammar of PR 150): on a phone the card keeps one action and one menu,
                          not five buttons over three wrapped rows */}
                      {!isEditing && (
                        <Menu
                          label="کارهای این مورد"
                          align="end"
                          trigger={<IconButton icon="Ellipsis" label="کارهای این مورد" size="sm" />}
                          items={[
                            { label: 'ویرایش', icon: 'Pencil' as const, onSelect: () => { clearBlockError(b.id); setEditingBlock({ id: b.id, title: b.title, markdown: b.markdown }); } },
                            ...(splitKind(b.markdown, b.atom) ? [{ label: splitKind(b.markdown, b.atom) === 'rows' ? 'هر سطر جدا' : 'هر مورد جدا', icon: 'Split' as const, onSelect: () => split(b.id) }] : splitLines(b) ? [{ label: 'هر خط جدا', icon: 'Split' as const, onSelect: () => split(b.id) }] : []),
                            // the common case is one tap (two neighbours split by mistake); any other target is chosen on the list
                            // itself, where every item's text is in view — not from a list of cut titles, and never a second window
                            ...(prevUndone ? [{ label: 'ادغام با قبلی', icon: 'Combine' as const, onSelect: () => mergeInto(b.id, prevUndone.id) }] : []),
                            ...(undoneOthers.some((x) => x.id !== prevUndone?.id) ? [{ label: 'ادغام با…', icon: 'Combine' as const, onSelect: () => { setEditingBlock(null); setMergeFrom(b.id); } }] : []),
                            { divider: true as const },
                            { label: 'برداشتن', icon: 'X' as const, onSelect: () => removeBlock(b) },
                          ]}
                        />
                      )}
                    </div>
                  </div>

                  {cardErr && <Alert intent="danger">{cardErr}</Alert>}

                  {textFirst && words}
                  <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md" data-testid="block-mapping">
                    <div className="grid grid-cols-1 gap-inline-md sm:grid-cols-2">
                      <Select label="چیست؟" value={b.kind === 'paragraph' ? 'thought' : b.kind} onChange={(e) => setKind(b.id, e.target.value as ParsedBlock['kind'])} options={KIND_OPTIONS} hint={b.kindGuessed && b.kind === 'question' ? 'سؤال، چون «؟» دارد.' : undefined} />
                      {ctx && m && c && actOpts.length > 1 && <Select label="چه شود؟" value={c.pick ? UPDATE_OTHER : c.action} onChange={(e) => { clearBlockError(b.id); const v = e.target.value; setChoice((s) => ({ ...s, [b.id]: v === UPDATE_OTHER ? { ...c, action: 'update', pick: true } : { ...c, action: v as MapAction, pick: false } })); }} options={actOpts} />}
                      {ctx && m && c && c.pick && <div className="sm:col-span-2"><TruthPicker options={truths} nodes={nodes} value={c.targetId} onChange={(id) => { clearBlockError(b.id); setChoice((s) => ({ ...s, [b.id]: { ...c, targetId: id } })); }} /></div>}
                      {b.kind === 'observation' && c?.action === 'new' && <DateField label="کی؟" value={c.observedOn ?? ''} max={todayIso()} onValueChange={(v) => { clearBlockError(b.id); setChoice((s) => ({ ...s, [b.id]: { ...c, observedOn: v } })); }} hint="روزی که این اتفاق افتاد یا دیده شد." />}
                      {ctx && m && c && c.action === 'new' && (
                        <div className="flex flex-col gap-stack-xs">
                          <NodePickerField
                            label="در کدام بخش؟"
                            nodes={nodes}
                            value={c.nodeId}
                            onChange={(v) => { clearBlockError(b.id); setChoice((s) => ({ ...s, [b.id]: { ...c, nodeId: v, ...(v === NEW_SECTION && !c.newLabel ? { newLabel: b.title.slice(0, 80) } : {}) } })); }}
                            onCreate={onCreateSection}
                            extra={[{ value: '', label: defaultSectionLabel ? `بخش پیش‌فرض (${defaultSectionLabel})` : 'بخش پیش‌فرض' }, ...(c.nodeId === NEW_SECTION ? [{ value: NEW_SECTION, label: `بخش تازه: «${c.newLabel || b.title}»` }] : [])]}
                          />
                          {basisOfSection && basis}
                          {/* the way to the section the text names, under the field it fills */}
                          {offers.length > 0 && (
                            <div className="flex flex-wrap gap-inline-xs">
                              {offers.map((id) => (
                                <Button key={id} personal size="sm" variant="ghost" iconStart="FolderTree" onClick={() => setChoice((s) => ({ ...s, [b.id]: { ...c, nodeId: id } }))}>{`انتخاب «${labelOf(nodes, id, '')}»`}</Button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {ctx && m && c && c.action === 'new' && c.nodeId === NEW_SECTION && <TextField label={c.parentId ? `نام بخش تازه، زیر «${labelOf(nodes, c.parentId, '')}»` : 'نام بخش تازه'} value={c.newLabel ?? ''} onChange={(e) => setChoice((s) => ({ ...s, [b.id]: { ...c, newLabel: e.target.value } }))} hint="با ثبت ساخته می‌شود." />}
                    </div>

                    {isAsset && (
                      <p className="body-sm text-text-subtle">
                        {target ? `جایگزین متن خروجی «${clip(target.title, 40)}» می‌شود؛ متن قبلی کنارش می‌ماند.` : outputLands(res?.usedContext.length ?? 0)}
                      </p>
                    )}
                    {/* a part that came with no text (§۱۲۹): seen here, she can still ask her tool for it */}
                    {isAsset && emptyParts.length > 0 && <p className="body-sm text-text-subtle" data-testid="import-empty">زیر <Names names={emptyParts} noun="تیتر" /> چیزی نوشته نشده.</p>}

                    {ctx && m && c && (<>
                      <div className="flex flex-col gap-stack-xs">
                        {!basisOfSection && basis}
                        {c.action === 'new' && m.targetId && m.alike && (
                          <p className="body-sm truncate text-text-subtle" title={titleOf(m.targetId)}>
                            {'words' in m.alike
                              ? <>واژه‌های مشترک با «{markWords(titleOf(m.targetId), m.alike.words).map((w, i) => (w.shared ? <span key={i} className="label-sm text-text-default">{w.text}</span> : w.text))}»</>
                              : <>بیشتر واژه‌های این متن در «<span className="text-text-default">{titleOf(m.targetId)}</span>» هم هست</>}
                          </p>
                        )}
                      </div>
                      {c.action === 'update' && <p className="body-sm text-text-subtle">متن فعلی عوض نمی‌شود تا در «خانه» «جایگزینی» را بزنی.</p>}
                      {isContextKind(b.kind) && c.action === 'new' && m.thoughtId && openThought(m.thoughtId) && (
                        <Checkbox
                          label={`فکر «${thoughtText(m.thoughtId)}» با همین پیشنهاد بسته شود`}
                          hint="فکر از فکرهای باز بیرون می‌رود؛ پیشنهاد هنوز منتظر تأیید توست."
                          checked={Boolean(c.closes)}
                          onChange={(e) => setChoice((s) => ({ ...s, [b.id]: { ...c, closes: e.target.checked } }))}
                        />
                      )}
                      {/* a closed question on each item, not a list on each: an answer of ten items must stay readable. An observation is the
                          record of a day and never goes stale, so it is not asked */}
                      {isContextKind(b.kind) && b.kind !== 'observation' && c.action === 'new' && carried.length > 0 && (c.asksBasis
                        ? <BasisOffer focus items={carried} nodes={nodes} picked={c.dependsOn ?? []} from="درخواست این جواب این‌ها را داشت." onChange={(ids) => setChoice((s) => ({ ...s, [b.id]: { ...c, dependsOn: ids } }))} />
                        : <div><Button size="sm" variant="ghost" iconStart="ChevronDown" className="-ms-inset-md" aria-expanded={false} onClick={() => setChoice((s) => ({ ...s, [b.id]: { ...c, asksBasis: true } }))}>به کدام وابسته است؟</Button></div>)}
                      {Boolean(m.rejected?.length) && (
                        <div className="flex flex-col gap-stack-xs" data-testid="block-rejected">
                          <span className="body-sm text-text-default">گزینه‌های کنارگذاشته:</span>
                          <ul className="body-sm list-disc ps-inset-lg text-text-subtle">{m.rejected!.map((r) => <li key={r.title}>{r.title}{r.reason ? ` — ${r.reason}` : ''}</li>)}</ul>
                        </div>
                      )}
                    </>)}
                  </div>
                  {!textFirst && words}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
};
