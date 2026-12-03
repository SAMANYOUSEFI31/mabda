/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { labelOf } from '../../core/nodeTree';
import type { ContextObject, DecisionRecord, GeneratedDeliverable, ObjectSource, Thought, ThoughtKind, TreeNode } from '../../types';
import type { ImportParseResult } from '../../types/state';
import type { ParsedBlock } from '../../core/answerParser';
import { contextTypeOf, isContextKind, isThoughtKind } from '../../core/answerParser';
import { sessionSummaryPrompt, thoughtsOfMarker } from '../../core/answerFormat';
import { recordOfChoice } from '../../core/decisionOptions';
import { stripAbout } from '../../core/thoughtAbout';
import { ACTION_FA, mapAnswer, markWords } from '../../core/answerMapping';
import { TruthPicker } from '../knowledge/TruthPicker';
import type { BlockMapping, MapAction } from '../../core/answerMapping';
import { PACK_MARKER_RE } from '../../core/contextPack';
import { NodePickerField } from '../structure/NodePicker';
import { splitBlock, splitKind } from '../../core/answerStructure';
import { dataApi, DataApiError } from '../../services/dataApi';
import { Alert, Badge, Button, Checkbox, Dialog, Markdown, Select, TextField, Textarea, formatNumber, Caution, useToast } from '../../ui';
import { clientId } from '../../core/ids';
import { LIMITS, importTextLimitMessage } from '../../core/limits';
import { composeThought } from '../../core/thoughts';
import { addSwitchable, clearPendingAddText, importableFile, markAddSwitchable, takePendingAddText } from '../../core/addRequest';
import { AddKindSwitch } from '../shared/AddKindSwitch';
import { copyText } from '../../services/clipboard';

const KIND_FA: Record<ParsedBlock['kind'], string> = { decision: 'تصمیم', fact: 'واقعیت', constraint: 'خط قرمز', asset: 'خروجی', question: 'سؤال', idea: 'ایده', assumption: 'فرض', open_decision: 'تصمیم باز', paragraph: 'متن' };
/** what an item can be: the same words as everywhere (knowledge is suggested, a thought is hers, a text only stays an output) */
const KIND_OPTIONS: Array<{ value: ParsedBlock['kind']; label: string }> = [
  { value: 'fact', label: 'واقعیت (پیشنهاد حقیقت)' }, { value: 'decision', label: 'تصمیم (پیشنهاد حقیقت)' }, { value: 'constraint', label: 'خط قرمز (پیشنهاد حقیقت)' },
  { value: 'idea', label: 'ایده (فکر)' }, { value: 'question', label: 'سؤال (فکر)' }, { value: 'assumption', label: 'فرض (فکر)' }, { value: 'open_decision', label: 'تصمیم باز (فکر)' },
  { value: 'asset', label: 'فقط خروجی' },
];
const METHOD_FA = { headings: 'بر اساس سرتیترها', structure: 'بر اساس ساختار خود متن', ai: 'تقسیم با لایهٔ تصمیم', raw: 'متن خام' } as const;
/** the action-menu value of «به‌روزرسانی حقیقتی دیگر…»: an update whose target she picks */
const UPDATE_OTHER = 'update-other';
const BASIS_FA: Record<BlockMapping['basis'], string> = { explicit: 'نشانهٔ صریح', similar: 'شباهت', none: 'بدون سرنخ' };

interface Props {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  nodes?: TreeNode[];
  objects?: ContextObject[];
  /** `source.thoughtId`: the open thought this suggestion answers (it is resolved by it, as «تبدیل» in «فکر» does); `record`: a decision's set-aside options */
  onProposeContext: (p: { type: 'Fact' | 'Decision' | 'Constraint'; title: string; content: string; nodeId: string; source: ObjectSource; record?: DecisionRecord }) => Promise<boolean>;
  /** an update of knowledge that already exists: a DRAFT on it (the person approves it later), never an overwrite */
  onUpdateDraft?: (objectId: string, p: { title: string; content: string; reason: string }) => Promise<boolean>;
  onSaveAsset: (asset: GeneratedDeliverable) => Promise<boolean>;
  /** the space's outputs: an answer to «درخواست دوباره» of one of them updates it (the request carried its id) */
  deliverables?: GeneratedDeliverable[];
  /** a question of the answer (or a paragraph she keeps) → a thought in a section: hers, never truth, so no approval (quiet: one toast) */
  onSaveThought?: (nodeId: string, content: string, quiet?: boolean) => Promise<boolean>;
  /** «بخش تازه»: makes the section an item goes to (once per name, before the item is saved); resolves its id, or null */
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  /** her thoughts: an answer is checked against the open ones (the same thought is not written twice; an answer can close one) */
  thoughts?: Thought[];
  /** a thought that continues the thoughts the request was made from: a NEW thought derived from them (they stay as they are) */
  onDeriveThought?: (parentIds: string[], nodeId: string, kind: ThoughtKind, text: string) => Promise<boolean>;
}

/** the picker's own value for «a section that is not there yet»: never a real node id */
const NEW_SECTION = '__new_section__';

/** what is not knowledge but worth thinking about: a thought of its own kind, a paragraph only if she picks it (as an idea) */
const thoughtKindOf = (k: ParsedBlock['kind']): ThoughtKind | null => (isThoughtKind(k) ? k : k === 'paragraph' ? 'idea' : null);
const THOUGHT_FA: Record<ThoughtKind, string> = { question: 'سؤال', idea: 'ایده', assumption: 'فرض', open_decision: 'تصمیم باز' };
const clip = (s: string, n = 60) => { const one = stripAbout(s).replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n - 1)}…` : one; };

/**
 * Paste the answer of an outside AI → items → for each, where it goes (new · update of X · duplicate of X · ignore), with a short
 * reason and a suggested section — all changeable, none applied by itself. New → a proposal in the thinking space; update → a draft
 * on the existing knowledge (approved there, not overwritten); duplicate / ignore → nothing is saved.
 */
export const ImportAnswerDialog: React.FC<Props> = (props) => (props.open ? <Importer {...props} /> : null);

interface Choice { /** the kind the choice was made for: a new kind is a new mapping */ kind?: ParsedBlock['kind']; action: MapAction; nodeId: string; /** with nodeId NEW_SECTION: the new section's name and parent */ newLabel?: string; parentId?: string; /** knowledge: the suggestion closes the mapping's thought */ closes?: boolean; /** «به‌روزرسانی حقیقتی دیگر…»: the truth she picked herself (else the mapping's) */ targetId?: string; pick?: boolean }

const Importer: React.FC<Props> = ({ workspaceId, onClose, nodes = [], objects = [], onProposeContext, onUpdateDraft, onSaveAsset, deliverables = [], onSaveThought, onCreateSection, thoughts = [], onDeriveThought }) => {
  const toast = useToast();
  // opened as «افزودن › پاسخ ابزار»: the kind switch on top, and the words she had typed come along (patterns.md §۳)
  const [switchable] = useState(() => addSwitchable());
  useEffect(() => () => markAddSwitchable(false), []);
  const [text, setText] = useState(() => takePendingAddText());
  useEffect(() => () => clearPendingAddText(), []);
  const [packs, setPacks] = useState<Array<{ id: string; title: string }>>([]);
  const [packId, setPackId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [res, setRes] = useState<ImportParseResult | null>(null);
  const [blocks, setBlocks] = useState<Array<ParsedBlock & { done?: string; asOutput?: boolean }>>([]);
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
  // a file of hers (several truths and thoughts for several sections): its text comes into the box and goes through the same split
  // and mapping as a pasted answer, nothing saved until she says. Read by the server's document reader (txt, md, docx, text pdf);
  // a photo or a scan has no text to read here, so she is handed the extraction request for her own AI tool instead of an OCR
  const filePick = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [fileTrouble, setFileTrouble] = useState<string | null>(null);
  const readFile = async (f: File) => {
    setFileTrouble(null); setError(null);
    if (!importableFile(f.name)) { setFileTrouble(f.type.startsWith('image/') ? 'متن عکس این‌جا خوانده نمی‌شود.' : 'این نوع فایل این‌جا خوانده نمی‌شود.'); return; }
    setReading(true);
    try {
      const doc = await dataApi.previewDocument(workspaceId, { file: f });
      setText(doc.text); setRes(null); setBlocks([]);
    } catch (e) { setFileTrouble(e instanceof DataApiError ? e.message : 'فایل خوانده نشد.'); } finally { setReading(false); }
  };

  useEffect(() => { dataApi.listPacks(workspaceId).then((p) => { setPacks(p); setPackId(p[0]?.id ?? ''); }).catch(() => setPacks([])); }, [workspaceId]);

  // the mapping of every item: explicit marks first, then rules among the pack's knowledge — recomputed only when the answer changes
  // the items as they are now (her kind changes, splits, «یک فکر»), but not their «done» marks: marking one must not re-map the rest
  const shape = blocks.map((b) => `${b.id}:${b.kind}`).join('|');
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const maps = useMemo(() => (res ? mapAnswer(blocksRef.current, { objects, nodes, pack: res.packId ? res.usedContext : null, thoughts: thoughtsAtParse, fromThoughts }) : new Map<string, BlockMapping>()), [res, shape, objects, nodes, thoughtsAtParse, fromThoughts]);
  const choiceOf = (b: ParsedBlock, m: BlockMapping): Choice => ({ kind: b.kind, ...(m.newSection && onCreateSection ? { action: m.action, nodeId: NEW_SECTION, newLabel: m.newSection.label, parentId: m.newSection.parentId } : { action: m.action, nodeId: m.nodeId }), ...(m.closesThought ? { closes: true } : {}) });
  // a new item, or an item whose kind she changed, gets the mapping's choice; the choices she already made for the others stay
  useEffect(() => { setChoice((prev) => Object.fromEntries(blocksRef.current.filter((b) => maps.has(b.id)).map((b) => [b.id, prev[b.id]?.kind === b.kind ? prev[b.id] : choiceOf(b, maps.get(b.id)!)]))); }, [maps]);
  const setKind = (id: string, kind: ParsedBlock['kind']) => setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, kind, kindGuessed: false } : b)));
  const split = (id: string) => setBlocks((bs) => bs.flatMap((b) => (b.id === id && !b.done ? splitBlock(b) ?? [b] : [b])));
  /** «همه یک فکر بماند»: the whole answer as ONE item (an idea, in one section), to be split later if she wants */
  const keepWhole = () => {
    const whole = text.replace(PACK_MARKER_RE, '').replace(/<!--\s*mabda-thoughts:[A-Za-z0-9_,\s-]+-->/g, '').trim();
    setBlocks([{ id: `w${Date.now()}`, kind: 'idea', title: blocks[0]?.title ?? '', markdown: whole, method: res?.method ?? 'raw', path: [], kindGuessed: true }]);
  };
  // one new section per name, whatever number of items go to it (a second item waits for the first one's section)
  const made = useRef(new Map<string, Promise<string | null>>());
  /** the section an item really goes to: an existing one, or the new one made now; null = could not be made (the error is shown) */
  const sectionOf = async (c: Choice): Promise<string | null> => {
    if (c.nodeId !== NEW_SECTION) return c.nodeId;
    const label = (c.newLabel ?? '').trim();
    if (!label || !onCreateSection) { setError('نام بخش تازه را بنویس یا بخشی از فهرست انتخاب کن.'); return null; }
    const key = `${c.parentId ?? ''}|${label}`;
    if (!made.current.has(key)) made.current.set(key, onCreateSection(label, c.parentId).then((id) => { if (!id) made.current.delete(key); return id; }));
    return made.current.get(key)!;
  };

  const parse = async () => {
    // too long for one answer: said here, before a request that the server would refuse with the same sentence
    if (text.trim().length > LIMITS.importTextChars) { setError(importTextLimitMessage()); return; }
    setBusy(true); setError(null);
    try {
      // the marker the pack wrote into the request is the exact pack (it wins over the default of the list)
      const marked = text.match(PACK_MARKER_RE)?.[1];
      const r = await dataApi.parseImport(workspaceId, { text, packId: marked ?? (packId || undefined) });
      setFromThoughts(thoughtsOfMarker(text)); setThoughtsAtParse(thoughts);
      setRes(r); setBlocks(r.blocks);
    } catch (e) { setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); } finally { setBusy(false); }
  };

  const mark = (id: string, done: string, asOutput = false) => setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, done, asOutput } : b)));
  const at = () => new Date().toISOString();
  const titleOf = (id?: string) => objects.find((o) => o.id === id)?.title ?? '';

  /** applies ONE item the way the person chose; returns whether anything was saved */
  const apply = async (b: ParsedBlock): Promise<boolean> => {
    const m = maps.get(b.id); const c = choice[b.id];
    const tk = thoughtKindOf(b.kind);
    if (m && c && tk && onSaveThought) {
      if (c.action !== 'new') { mark(b.id, c.action === 'duplicate' ? 'همین فکر را داری؛ چیزی ثبت نشد' : 'نادیده گرفته شد'); return false; }
      // the heading stays its own line, apart from the text (a blank line between: it is not run into the first sentence)
      const words = b.title && !m.body.includes(b.title) ? `${b.title}\n\n${m.body}` : m.body;
      const at = await sectionOf(c);
      if (at === null) return false;
      // it continues thoughts of hers that are still open: a thought derived from them (they stay as they are), else a plain one
      const parents = (m.parentIds ?? []).filter((id) => openThought(id));
      const home = at || openThought(parents[0])?.nodeId || '';
      const ok = parents.length && onDeriveThought && home ? await onDeriveThought(parents, home, tk, words.trim()) : await onSaveThought(at, composeThought(words.trim(), tk), true);
      if (ok) mark(b.id, 'به «فکر» رفت');
      return ok;
    }
    if (!m || !c || !isContextKind(b.kind)) return false;
    if (c.action === 'ignore' || c.action === 'duplicate') { mark(b.id, c.action === 'duplicate' ? 'تکراری بود؛ چیزی ثبت نشد' : 'نادیده گرفته شد'); return false; }
    const tid = c.pick ? c.targetId : m.targetId;
    if (c.action === 'update' && !tid) { setError('حقیقتی را که باید به‌روز شود انتخاب کن.'); return false; }
    if (c.action === 'update' && tid && onUpdateDraft) {
      const target = objects.find((o) => o.id === tid);
      if (!target || target.status !== 'Confirmed') { setError('دانشی که باید به‌روز شود دیگر تأییدشده نیست؛ «تازه» را انتخاب کن.'); return false; }
      const ok = await onUpdateDraft(tid, { title: b.title || target.title, content: m.body, reason: `از پاسخ واردشدهٔ ابزار دیگر${res?.packTitle ? ` (بستهٔ «${res.packTitle}»)` : ''}` });
      if (ok) mark(b.id, `پیش‌نویس روی «${target.title}» ساخته شد؛ در «فکر» تأییدش کن`);
      return ok;
    }
    const nodeId = await sectionOf(c);
    if (nodeId === null) return false;
    // the thought it answers, if she kept that on and it is still open (an earlier item may have closed it already)
    const closes = c.closes ? openThought(m.thoughtId) : undefined;
    const record = b.kind === 'decision' && (m.rejected?.length || closes) ? recordOfChoice(stripAbout(closes?.text ?? ''), b.title, m.rejected ?? []) : undefined;
    const ok = await onProposeContext({ type: contextTypeOf(b.kind), title: b.title, content: m.body, nodeId, source: { kind: 'paste', label: res?.packTitle ?? undefined, at: at(), ...(closes ? { thoughtId: closes.id } : {}) }, ...(record ? { record } : {}) });
    if (ok) mark(b.id, closes ? `به صندوق پیشنهادها رفت و فکر «${clip(closes.text, 40)}» با آن بسته شد` : 'به صندوق پیشنهادها رفت');
    return ok;
  };

  /** the block being applied: a second click while it saves must not make a second suggestion or draft */
  const [applying, setApplying] = useState<string | null>(null);
  const applyOne = async (b: ParsedBlock) => {
    if (applying || busy) return;
    setApplying(b.id);
    try { await apply(b); } finally { setApplying(null); }
  };

  const allDone = !!res && blocks.length > 0 && blocks.every((b) => b.done);
  const ready = blocks.filter((b) => !b.done && (isContextKind(b.kind) || (!!thoughtKindOf(b.kind) && !!onSaveThought)) && (choice[b.id]?.action === 'new' || (choice[b.id]?.action === 'update' && !!onUpdateDraft && !!(choice[b.id]?.pick ? choice[b.id]?.targetId : maps.get(b.id)?.targetId))));
  const applyAll = async () => { if (busy || applying) return; setBusy(true); try { for (const b of ready) await apply(b); } finally { setBusy(false); } };

  /** the block being saved as an asset: a second click while it saves must not make a second asset */
  const [savingAsset, setSavingAsset] = useState<string | null>(null);
  // «درخواست دوباره» of an output: the answer UPDATES that output (its text, what it was made from, «N بار بازسازی»), so it stops
  // being «به‌روز نیست» and no second copy sits beside it. Once; any further block is saved as an output of its own
  const [replaced, setReplaced] = useState(false);
  const target = !replaced && res?.packReplaces ? deliverables.find((d) => d.id === res.packReplaces && !d.archivedAt) : undefined;
  const toAsset = async (b: ParsedBlock) => {
    if (savingAsset) return;
    if (target) {
      const updated: GeneratedDeliverable = { ...target, content: b.markdown, usedContext: res?.usedContext ?? [], rebuildCount: (target.rebuildCount ?? 0) + 1, source: { kind: 'paste', label: res?.packTitle ?? undefined, at: at() }, ...(res?.packId ? { sourcePackId: res.packId } : {}) };
      setSavingAsset(b.id);
      try { if (await onSaveAsset(updated)) { setReplaced(true); mark(b.id, `خروجی «${clip(target.title, 40)}» به‌روز شد`); } } finally { setSavingAsset(null); }
      return;
    }
    // an Asset block answering a pack made for a specific output counts as that output (unlocks what depends on it)
    const forOutput = b.kind === 'asset' && res?.packDeliverableId && res.packSpecId;
    const asset: GeneratedDeliverable = {
      id: clientId('del_paste'), workspaceId, workstreamId: forOutput ? res!.packSpecId! : 'external',
      deliverableId: forOutput ? res!.packDeliverableId! : `external_${Date.now()}`, title: b.title, content: b.markdown,
      executionMode: 'auto', usedContext: res?.usedContext ?? [], rebuildCount: 0, createdAt: at(),
      source: { kind: 'paste', label: res?.packTitle ?? undefined, at: at() }, ...(res?.packId ? { sourcePackId: res.packId } : {}),
    };
    setSavingAsset(b.id);
    try { if (await onSaveAsset(asset)) mark(b.id, 'در خروجی‌ها ذخیره شد', true); } finally { setSavingAsset(null); }
  };

  const thoughtText = (id?: string) => clip(thoughtsAtParse.find((t) => t.id === id)?.text ?? '', 40);
  const actionOptions = (m: BlockMapping, b: ParsedBlock) => thoughtKindOf(b.kind) ? [
    { value: 'new', label: `فکر تازه (${THOUGHT_FA[thoughtKindOf(b.kind)!]})` },
    ...(m.thoughtId && m.action === 'duplicate' ? [{ value: 'duplicate', label: `${ACTION_FA.duplicate} «${thoughtText(m.thoughtId)}»` }] : []),
    { value: 'ignore', label: ACTION_FA.ignore },
  ] : [
    { value: 'new', label: ACTION_FA.new },
    ...(m.targetId ? [{ value: 'update', label: `${ACTION_FA.update} «${titleOf(m.targetId)}»` }, { value: 'duplicate', label: `${ACTION_FA.duplicate} «${titleOf(m.targetId)}»` }] : []),
    // an explicit way to the truth it updates, whatever the likeness found (algorithm gate 5: one tap beats a guess)
    ...(onUpdateDraft && truths.length ? [{ value: UPDATE_OTHER, label: m.targetId ? `${ACTION_FA.update} حقیقتی دیگر…` : `${ACTION_FA.update} حقیقتی…` }] : []),
    { value: 'ignore', label: ACTION_FA.ignore },
  ];
  /** the truths an item can update, by section then title (a draft goes on a CONFIRMED one only) */
  const truths = useMemo(() => objects.filter((o) => o.status === 'Confirmed').sort((a, b) => labelOf(nodes, a.nodeId, '').localeCompare(labelOf(nodes, b.nodeId, ''), 'fa') || a.title.localeCompare(b.title, 'fa')), [objects, nodes]);

  return (
    <Dialog activityKey="import"
      open
      onClose={onClose}
      // as «افزودن › پاسخ ابزار» it is one more tab of the same box: the same size and the same title as its neighbours, and no
      // exit / enter while switching (`steady`), else the switch read as a second dialog opening over the first (the user)
      size={switchable ? 'md' : 'xl'}
      steady={switchable}
      title={switchable ? 'افزودن' : 'وارد کردن متن'}
      description={switchable ? undefined : 'تا تأیید نکنی چیزی ثبت نمی‌شود.'}
      // every item done: the box's work is over, so closing is its one main step (splitting the same answer again was the primary)
      // «بستن» is the same step as the sheet's × on a phone and steps aside there (data-cancel); «تمام» is the box's main step once
      // every item is done, so it must stay (with data-cancel it was hidden on a phone, the one moment it is the answer)
      footer={<Button variant={allDone ? 'primary' : 'ghost'} data-cancel={allDone ? undefined : ''} onClick={onClose}>{allDone ? 'تمام' : 'بستن'}</Button>}
    >
      <div className="flex flex-col gap-stack-lg">
        {switchable && <AddKindSwitch value="answer" text={text} onLeave={onClose} />}
        {/* she talked freely in her own tool: one prompt for the end of that chat, so the answer comes back in these headings */}
        {!res && (
          <div className="flex flex-col gap-inline-sm rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-md sm:flex-row sm:items-center" data-testid="summary-prompt">
            <p className="body-sm min-w-space-0 flex-1 text-text-subtle">این دستور را آخر گفتگو در ابزار دیگر بفرست تا جواب مرتب برگردد.</p>
            <Button size="sm" variant="secondary" iconStart="Copy" onClick={() => void copySummary('chat')}>کپی دستور جمع‌بندی</Button>
          </div>
        )}
        <Textarea label="متن" pasteShape="keep" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="پاسخ ChatGPT، متن یک صفحه، یک پیام…" hint={switchable ? 'تا تأیید نکنی چیزی ثبت نمی‌شود.' : undefined} />
        {!res && (
          <div className="flex flex-col gap-stack-xs">
            <input ref={filePick} type="file" accept=".txt,.md,.docx,.pdf,image/*" className="sr-only" tabIndex={-1} aria-label="انتخاب فایل" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readFile(f); }} />
            <div><Button size="sm" variant="ghost" iconStart="Upload" className="-ms-inset-md" loading={reading} onClick={() => filePick.current?.click()}>از فایل</Button></div>
            {fileTrouble && (
              <Alert intent="warning" action={<Button size="sm" variant="secondary" iconStart="Copy" onClick={() => void copySummary('file')}>کپی دستور</Button>}>
                {fileTrouble} فایل را با این دستور به ابزار هوش مصنوعی خودت بده و جوابش را این‌جا بچسبان.
              </Alert>
            )}
          </div>
        )}
        <div className="flex flex-col gap-inline-sm sm:flex-row sm:items-end">
          {/* only a space that has a «بسته» asks which one: with none, the only answer is «هیچ‌کدام» and the question is noise */}
          {packs.length > 0 && <div className="sm:flex-1">
            <Select label="این جواب از کدام بسته است؟ (اختیاری)" value={packId} onChange={(e) => setPackId(e.target.value)} options={[{ value: '', label: 'هیچ‌کدام' }, ...packs.map((p) => ({ value: p.id, label: p.title }))]} />
          </div>}
          {/* one primary per view: before the split it is «جدا کردن», after it the step that saves («انجام هر N مورد») */}
          <Button variant={res ? 'secondary' : 'primary'} loading={busy} disabled={!text.trim()} iconStart="ScanText" onClick={parse}>جدا کردن موردها</Button>
        </div>
        {error && <Alert intent="danger" action={<Button size="sm" variant="secondary" onClick={parse}>دوباره</Button>}>{error}</Alert>}

        {res && (
          <div className="flex flex-col gap-stack-md">
            <div className="flex flex-wrap items-center gap-inline-sm">
              <Badge intent="neutral" icon={false}>{METHOD_FA[res.method]}</Badge>
              <Badge intent="neutral" icon={false}>{formatNumber(blocks.length)} مورد</Badge>
              {blocks.length > 1 && !blocks.some((b) => b.done) && <Button size="sm" variant="ghost" iconStart="Combine" onClick={keepWhole}>یک فکر بماند</Button>}
              {res.packId ? <Badge icon="Link2">از بستهٔ «{res.packTitle}»، با {formatNumber(res.usedContext.length)} حقیقت</Badge> : packs.length > 0 ? <Caution>بستهٔ این جواب معلوم نیست؛ با همهٔ دانش مقایسه شد</Caution> : null}
            </div>
            {res.warning && <Alert intent="warning">{res.warning}</Alert>}
            {ready.length > 1 && (
              <div className="flex flex-wrap items-center gap-inline-sm" data-testid="apply-all">
                <Button size="sm" variant="primary" iconStart="Check" loading={busy} onClick={applyAll}>انجام هر {formatNumber(ready.length)} مورد</Button>
                <span className="body-sm text-text-subtle">موردهای «تکراری» و «نادیده» ثبت نمی‌شوند.</span>
              </div>
            )}
            {blocks.map((b) => {
              const m = maps.get(b.id); const c = choice[b.id]; const tk = onSaveThought ? thoughtKindOf(b.kind) : null; const ctx = isContextKind(b.kind) || !!tk;
              return (
                <div key={b.id} className="flex flex-col gap-stack-sm rounded-control-sm border border-border-default bg-surface-sunken p-inset-lg" data-testid="answer-block">
                  <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                    <div className="flex min-w-space-0 flex-wrap items-center gap-inline-sm">
                      {/* the kind it was saved as; an output is not «ایده», whatever the split guessed */}
                      {b.done && !b.asOutput && <Badge icon={false}>{KIND_FA[b.kind]}</Badge>}
                      <span className="label min-w-space-0 text-text-default">{b.title}</span>
                    </div>
                    {b.done ? <Badge icon="Check">{b.done}</Badge> : (
                      <div className="flex flex-wrap items-center gap-inline-xs">
                        {ctx && <Button size="sm" variant="secondary" iconStart="Check" loading={applying === b.id} disabled={busy || (!!applying && applying !== b.id)} onClick={() => void applyOne(b)}>{c?.action === 'update' ? 'ساخت پیش‌نویس' : c?.action === 'new' ? (tk ? 'به فکر بفرست' : 'پیشنهاد بده') : 'تأیید انتخاب'}</Button>}
                        {splitKind(b.markdown, b.atom) && <Button size="sm" variant="ghost" iconStart="Split" onClick={() => split(b.id)}>{splitKind(b.markdown, b.atom) === 'rows' ? 'هر سطر جدا' : 'هر مورد جدا'}</Button>}
                        {/* a kind only guessed (a plain answer, «همه یک فکر بماند») is not hers: the answer may well be the output she asked for */}
                        {(!isThoughtKind(b.kind) || b.kindGuessed) && <Button size="sm" variant="ghost" iconStart="Package" loading={savingAsset === b.id} disabled={!!savingAsset} onClick={() => toAsset(b)}>{target ? `به‌روز کردن «${clip(target.title, 24)}»` : 'ذخیره به‌عنوان خروجی'}</Button>}
                        <Button size="sm" variant="ghost" iconStart="X" onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== b.id))}>حذف</Button>
                      </div>
                    )}
                  </div>
                  {!b.done && (!ctx || (m && c)) && (
                    <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md" data-testid="block-mapping">
                      <div className="grid grid-cols-1 gap-inline-md sm:grid-cols-2">
                        <Select label="چیست؟" value={b.kind === 'paragraph' ? '' : b.kind} placeholder="انتخاب کن" onChange={(e) => setKind(b.id, e.target.value as ParsedBlock['kind'])} options={KIND_OPTIONS} hint={b.kindGuessed && b.kind === 'question' ? 'سؤال، چون «؟» دارد.' : undefined} />
                        {ctx && m && c && <Select label="کجا می‌رود؟" value={c.pick ? UPDATE_OTHER : c.action} onChange={(e) => { const v = e.target.value; setChoice((s) => ({ ...s, [b.id]: v === UPDATE_OTHER ? { ...c, action: 'update', pick: true } : { ...c, action: v as MapAction, pick: false } })); }} options={actionOptions(m, b)} />}
                        {ctx && m && c && c.pick && <div className="sm:col-span-2"><TruthPicker options={truths} nodes={nodes} value={c.targetId} onChange={(id) => setChoice((s) => ({ ...s, [b.id]: { ...c, targetId: id } }))} /></div>}
                        {ctx && m && c && c.action === 'new' && <NodePickerField label="در کدام بخش؟" nodes={nodes} value={c.nodeId} onChange={(v) => setChoice((s) => ({ ...s, [b.id]: { ...c, nodeId: v, ...(v === NEW_SECTION && !c.newLabel ? { newLabel: b.title.slice(0, 80) } : {}) } }))} extra={[{ value: '', label: 'بدون بخش مشخص' }, ...(onCreateSection ? [{ value: NEW_SECTION, label: 'بخش تازه…' }] : [])]} />}
                        {ctx && m && c && c.action === 'new' && c.nodeId === NEW_SECTION && <TextField label={c.parentId ? `نام بخش تازه، زیر «${labelOf(nodes, c.parentId, '')}»` : 'نام بخش تازه'} value={c.newLabel ?? ''} onChange={(e) => setChoice((s) => ({ ...s, [b.id]: { ...c, newLabel: e.target.value } }))} hint="با ثبت ساخته می‌شود." />}
                      </div>
                      {ctx && m && c && (<>
                      {/* the mapping's sentence is about ITS choice: once she picks the truth herself it no longer applies */}
                      <div className="flex flex-col gap-stack-xs">
                      {!c.pick && <p className="body-sm text-text-subtle"><Badge intent="neutral" icon={false}>{BASIS_FA[m.basis]}</Badge> {m.reason}
                      {/* the look-alike, once and on one line, by its evidence (gate 4): the shared words drawn inside its title, or how many
                          of the text's words it has too; «به‌روزرسانی» / «تکراری» of it are in «کجا می‌رود؟» above */}
                      {c.action === 'new' && m.targetId && m.alike && (
                        <span className="block" title={titleOf(m.targetId)}>
                          {'words' in m.alike
                            ? <>واژه‌های مشترک با «{markWords(titleOf(m.targetId), m.alike.words).map((w, i) => (w.shared ? <span key={i} className="font-medium text-text-default">{w.text}</span> : w.text))}»</>
                            : <>{formatNumber(m.alike.shared)} از {formatNumber(m.alike.of)} واژهٔ متن مشترک با «<span className="text-text-default">{titleOf(m.targetId)}</span>»</>}
                        </span>
                      )}
                      </p>}
                      {/* the sections the WORDS point at: one tap each, never picked for her (answerMapping.ts `hintNodeId`) */}
                      {c.action === 'new' && [m.hintNodeId, m.altNodeId].some((id) => id && id !== c.nodeId) && (
                        <div className="flex flex-wrap gap-inline-xs">
                          {[...new Set([m.hintNodeId, m.altNodeId])].filter((id): id is string => !!id && id !== c.nodeId).map((id) => (
                            <Button key={id} personal size="sm" variant="ghost" iconStart="FolderTree" aria-label={`انتخاب بخش ${labelOf(nodes, id, '')}`} onClick={() => setChoice((s) => ({ ...s, [b.id]: { ...c, nodeId: id } }))}>{m.altNodeId ? `انتخاب «${labelOf(nodes, id, '')}»` : 'انتخاب همین بخش'}</Button>
                          ))}
                        </div>
                      )}
                      </div>
                      {c.action === 'update' && <p className="body-sm text-text-subtle">متن فعلی عوض نمی‌شود تا پیش‌نویس را در «فکر» تأیید کنی.</p>}
                      {isContextKind(b.kind) && c.action === 'new' && m.thoughtId && openThought(m.thoughtId) && (
                        <Checkbox
                          label={`فکر «${thoughtText(m.thoughtId)}» با همین پیشنهاد بسته شود`}
                          hint="فکر از فکرهای باز بیرون می‌رود؛ پیشنهاد هنوز منتظر تأیید توست."
                          checked={!!c.closes}
                          onChange={(e) => setChoice((s) => ({ ...s, [b.id]: { ...c, closes: e.target.checked } }))}
                        />
                      )}
                      {!!m.rejected?.length && (
                        <div className="flex flex-col gap-stack-xs" data-testid="block-rejected">
                          <span className="body-sm text-text-default">گزینه‌های کنارگذاشته:</span>
                          <ul className="body-sm list-disc ps-inset-lg text-text-subtle">{m.rejected.map((r) => <li key={r.title}>{r.title}{r.reason ? ` — ${r.reason}` : ''}</li>)}</ul>
                        </div>
                      )}
                      </>)}
                    </div>
                  )}
                  <Markdown>{m?.body ?? b.markdown}</Markdown>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
};
