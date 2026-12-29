/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate, nowMs } from '../../core/clock';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatMessage, ChatSession, ContentBlock, ContextObject, GenerationResult, TreeNode } from '../../types';
import { EXCLUDE_REASON_FA, INCLUDE_REASON_FA, KIND_LABEL, REQUEST_KINDS } from '../../core/aiRequest';
import { readyLine, readyRequestById } from '../../core/readyRequests';
import { SectionChecklist } from '../structure/SectionChecklist';
import type { ReadyGroup } from '../../core/readyRequests';
import type { AiRequestResult, ExcludeReason, RequestKind } from '../../core/aiRequest';
import { labelsOf } from '../../core/labels';
import { labelOf } from '../../core/nodeTree';
import { SCOPE_LOST_FA, addableThoughts, coveredDescendants, pickedSaid, scopeLost, scopeSeeds, startState, togglePickedSection } from '../../core/packScope';
import type { StartOption } from '../../core/packScope';
import { MAX_TOKEN_BUDGET } from '../../core/aiRequest';
import { dataApi, DataApiError } from '../../services/dataApi';
import { track } from '../../services/usage';
import { asAiError, streamChat } from '../../services/apiClient';
import type { AiErrorInfo } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { useAiStatus } from '../../services/aiStatus';
import { AiErrorNotice } from '../shared/AiNotices';
import { ClosedSection } from '../shared/ClosedSection';
import { scopeMissing } from './ScopeExplain';
import { SavedPacksDialog } from './SavedPacksDialog';
import { BlockView } from '../shared/BlockView';
import { Alert, Badge, Button, Checkbox, Dialog, IconButton, Menu, Select, Spinner, Textarea, formatJalaliDate, formatNumber, useToast, wordCount } from '../../ui';
import { copyWhenReady } from '../../services/clipboard';
import { Facts } from '../shared/Facts';
import { listNames } from '../../core/said';
import { LIMITS } from '../../core/limits';
import { Names } from '../shared/Names';

type Result = AiRequestResult & { packId: string; recorded: boolean };
interface Props {
  open: boolean;
  workspaceId: string;
  nodes: TreeNode[];
  /** the node the work is about: the current node on a node page, empty on Home (the whole tree) */
  scopeNodeId?: string;
  /** opened with a kind and a text already written (e.g. «از AI نظر بخواه» on a decision's options): the person reads and edits it first */
  initialKind?: RequestKind;
  initialRequest?: string;
  /** «درخواست‌های آماده» of this space (core/readyRequests.ts): offered in «شروع از» beside her saved requests */
  ready?: ReadyGroup[];
  initialThoughtIds?: string[];
  /** «درخواست دوباره»: the sections, the sub-section switch and the hand-added items of the request the output came from */
  initialScopes?: string[];
  initialWithChildren?: boolean;
  /** a saved pack's dimensions («درخواست دوباره» of an output made from one) */
  initialFacets?: string[];
  /** «درخواست» on a saved pack: the request starts from it, the same as picking it in «شروع از درخواست ذخیره‌شده» */
  initialPackId?: string;
  initialExtraIds?: string[];
  /** taken off by hand (a truth she took off the output's basis since it was asked: core/rerequest.ts) */
  initialExcludeIds?: string[];
  /** «درخواست دوباره»: the truths the output rests on today («از چه ساخته شد»), shown ticked at the top: the same list, one source */
  basisIds?: string[];
  /** from a «نشست» (§۱۸۰): only what she put there goes, and `basisIds` are those items; she may open it to the sections again */
  initialOnly?: boolean;
  /** the space's knowledge, for the names of the basis rows */
  objects?: Array<Pick<ContextObject, 'id' | 'title' | 'nodeId' | 'status' | 'facets'>>;
  /** «درخواست دوباره» of an output: its id travels with the request, so the answer can update it instead of making a twin */
  replaces?: string;
  thoughts?: NoteThinkingItem[];
  onClose: () => void;
  /** the answer's way back; with the id of the request just copied, the import is bound to it (ImportAnswerDialog `initialPackId`) */
  onOpenImport: (packId?: string) => void;
  onCopied?: (packId: string) => void;
  /** earlier answers (the old chat sessions): they stay reachable here, nothing is lost */
  sessions: ChatSession[];
  onSaveSession: (s: ChatSession) => void;
  /** counts the question and records its real usage (the same accounting as the old chat) */
  onAnswered: (result: GenerationResult) => void;
  /** «به دانش اضافه کن»: opens the knowledge dialog with a draft made from the block */
  onAddKnowledge: (block: ContentBlock) => void;
  onSaveAsThought?: (parentIds: string[], nodeId: string, text: string) => Promise<boolean>;
  /** «این خط قرمز را ببین / ویرایش کن»: the rule opens where its reach is decided */
  onOpenObject?: (id: string) => void;
}

const LEFT_ORDER: ExcludeReason[] = ['removed', 'unchosen', 'budget', 'unranked', 'child', 'scope', 'facet', 'kind', 'overridden', 'expired', 'unconfirmed', 'sample'];
/** the ticked list at the top: what an output rests on, or what stands beside a thought in its «نشست» */
const BASIS_OF = (replaces?: string) => (replaces ? 'بر پایهٔ همین خروجی' : 'منبع‌های این نشست');
const newPackId = () => `rq_${nowMs().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/**
 * «درخواست برای ابزار دیگر» (was «درخواست برای AI»): pick the kind of work (default: سؤال), write one line, copy. Mabda assembles the prompt
 * (src/core/aiRequest.ts); the preview is the exact text that is copied. Nothing is generated here — no AI is called.
 */
export const AiRequestDialog: React.FC<Props> = (props) => (props.open ? <Inner {...props} /> : null);

const MODE_OF: Record<RequestKind, 'discovery' | 'audit' | 'advisor'> = { question: 'discovery', audit: 'audit', draft: 'discovery', decision: 'advisor', change_review: 'audit', free: 'discovery' };

const Inner: React.FC<Props> = ({ workspaceId, nodes, scopeNodeId, initialKind, initialRequest, initialThoughtIds, initialScopes, initialWithChildren, initialFacets, initialPackId, initialExtraIds, initialExcludeIds, initialOnly = false, basisIds = [], objects = [], replaces, thoughts = [], ready: readyGroups = [], onClose, onOpenImport, onCopied, sessions, onSaveSession, onAnswered, onAddKnowledge, onSaveAsThought, onOpenObject }) => {
  const toast = useToast();
  const ai = useAiStatus();
  const [answer, setAnswer] = useState<{ blocks: ContentBlock[]; text: string; streaming: boolean } | null>(null);
  const [answerError, setAnswerError] = useState<AiErrorInfo | null>(null);
  const [past, setPast] = useState<string | null>(null);
  const [kind, setKind] = useState<RequestKind>(initialKind ?? 'question');
  const [request, setRequest] = useState(initialRequest ?? '');
  /** «درباره کجا؟»: one or more sections (none = the whole space). A saved pack is this same selection with a name (decisions §۲۴) */
  const [scopes, setScopes] = useState<string[]>(() => initialScopes?.length ? initialScopes : scopeNodeId ? [scopeNodeId] : []);
  const [scopesExpanded, setScopesExpanded] = useState<boolean>(() => Boolean(initialScopes?.length || initialPackId));
  /** the same switch as a saved pack's: the sub-sections of the section are read too (src/core/packScope.ts) */
  const [withChildren, setWithChildren] = useState(initialWithChildren ?? !initialThoughtIds?.length);
  const [extraIds, setExtraIdsRaw] = useState<string[]>(initialExtraIds ?? []);
  /** what she took off by hand; a change of sections, kind or dimension clears what she added, never what the output rests on */
  const [excludeIds, setExcludeIds] = useState<string[]>(initialExcludeIds ?? []);
  const setExtraIds = (next: string[] | ((x: string[]) => string[])) => setExtraIdsRaw((x) => {
    const v = typeof next === 'function' ? next(x) : next;
    return v.length === 0 && basisIds.length ? x.filter((id) => basisIds.includes(id) && !excludeIds.includes(id)) : v;
  });
  /** «افزودن» / «برداشتن»: one pair for every row (basis, «شامل شد», «چه نیامد و چرا») */
  const addItem = (id: string) => { setExcludeIds((x) => x.filter((e) => e !== id)); setExtraIdsRaw((x) => [...new Set([...x, id])]); };
  const dropItem = (id: string) => { setExtraIdsRaw((x) => x.filter((e) => e !== id)); setExcludeIds((x) => [...new Set([...x, id])]); };
  /** «برچسب», hers or a saved pack's: only knowledge with these dimensions (red lines always come); shown, and one tap removes it */
  const [facets, setFacets] = useState<string[]>(initialFacets ?? []);
  /** open thoughts that go along, labelled «تأییدنشده»: the ones she ticked in «فکر», and any she adds here (at most 12, server/db/aiRequests.ts) */
  const [thoughtIds, setThoughtIds] = useState(initialThoughtIds ?? []);
  const [only, setOnly] = useState(initialOnly);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'copy' | 'save' | 'answer' | null>(null);
  const [copied, setCopied] = useState(false);
  const [savingThought, setSavingThought] = useState(false);
  const [savedAsThought, setSavedAsThought] = useState(false);
  /** the id of the NEXT copy, already in the preview's text. Every copy is its own request with its own record (§۱۳۴), so once copied the
   *  next change of the choices takes a new one: the answer of the first copy may still be on its way */
  const packId = useRef(newPackId());
  const packUsed = useRef(false);
  /** the request that is on the clipboard: the answer brought back from here is its answer */
  const [copiedPack, setCopiedPack] = useState('');
  /** the sections as they are today; the ones that are gone are said, and with none left the request waits for her choice (core/packScope.ts) */
  const scope = useMemo(() => scopeSeeds(nodes, scopes, false), [nodes, scopes]);
  const lost = scopeLost(scope);
  const meta = REQUEST_KINDS.find((k) => k.kind === kind)!;
  const hasKids = scopes.some((id) => nodes.some((n) => n.parentId === id));
  const selectedThoughts = thoughts.filter((t) => t.id && thoughtIds.includes(t.id));
  // opened from selected thoughts: their sections are the starting selection (once known); a thought added here does not move the sections
  const thoughtScopeNodeIds = [...new Set(thoughts.filter((t) => t.id && initialThoughtIds?.includes(t.id)).map((t) => t.nodeId))];
  const hasMissingThoughts = selectedThoughts.length !== thoughtIds.length;
  useEffect(() => { if (thoughtScopeNodeIds.length) setScopes((s) => (s.length ? s : thoughtScopeNodeIds)); }, [thoughtScopeNodeIds.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const labelNames = useMemo(() => labelsOf(objects), [objects]);
  const scopeKey = scopes.join();
  /** open thoughts she can add: those of the chosen sections (all of them for the whole space), and the ones already going */
  const openThoughts = addableThoughts(thoughts, nodes, scopes, withChildren, thoughtIds);
  const toggleThought = (id: string, on: boolean) => setThoughtIds((ids) => (on ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter((x) => x !== id)));
  const requestScope = { scopeNodeIds: scopes, withChildren, ...(facets.length ? { facets } : {}) };
  const coveredScopes = useMemo(() => coveredDescendants(nodes, scopes, withChildren), [nodes, scopes, withChildren]);
  const toggleScope = (id: string, on: boolean) => { setScopes((s) => togglePickedSection(nodes, s, id, on, withChildren)); setExtraIds([]); };
  /** a saved request is a starting point: it fills the kind, the line and the sections, all still editable */
  const [packs, setPacks] = useState<Array<{ id: string; name: string; kind?: RequestKind; template?: string; instruction?: string; selection: { nodeIds: string[]; withChildren?: boolean; facets?: string[] } }>>([]);
  /** «درخواست‌های ذخیره‌شده» over this request: what she wrote here waits under it, and the list is read again when it closes */
  const [savedOpen, setSavedOpen] = useState(false);
  const [savedAt, setSavedAt] = useState(0);
  const [packsFailed, setPacksFailed] = useState(false);
  useEffect(() => { let live = true; dataApi.listSavedPacks(workspaceId).then((r) => { if (live) { setPacks(r.packs); setPacksFailed(false); } }).catch(() => { if (live) setPacksFailed(true); /* only matters when it was opened from one of them */ }); return () => { live = false; }; }, [workspaceId, savedAt]);
  /** the line in the field that she did not type (a starting point's, or the one the dialog opened with): the next choice clears it */
  const appliedTemplate = useRef<string | null>(initialRequest?.trim() ? initialRequest : null);
  /** what «شروع از» shows: the ready request it was opened with (its line is the one in the field), or the one she picked here */
  const [startedFrom, setStartedFrom] = useState(() => readyGroups.flatMap((g) => g.items).find((x) => initialRequest && readyLine(x) === initialRequest)?.id ?? '');
  /** where «از صفر» goes back to: how the dialog opened, minus a ready request it was opened with (that was a starting point too) */
  const openedAt = useMemo(() => (startedFrom && initialRequest ? { kind: 'question' as const, scopes: [] } : { kind: initialKind ?? 'question', scopes: scopeNodeId ? [scopeNodeId] : [] }), []); // eslint-disable-line react-hooks/exhaustive-deps
  /** every choice, «از صفر» included, sets the whole starting state through one rule (core/packScope.startState) */
  const startFrom = (id: string) => {
    const rd = readyRequestById(readyGroups, id);
    const pk = rd ? undefined : packs.find((x) => x.id === id);
    if (id && !rd && !pk) return;
    setStartedFrom(id);
    const option: StartOption | null = rd ? { kind: rd.kind, line: readyLine(rd), scopes: rd.scopeNodeIds }
      // a saved pack's line: its request line, else its instruction (a pack made in «درخواست‌های ذخیره‌شده» has only that)
      : pk ? { kind: pk.kind, line: pk.template?.trim() ? pk.template : pk.instruction?.trim() ? pk.instruction : undefined, scopes: pk.selection.nodeIds, withChildren: pk.selection.withChildren, facets: pk.selection.facets }
      : null;
    const next = startState(option, request, appliedTemplate.current, openedAt);
    setKind(next.kind); setRequest(next.request); setScopes(next.scopes); setWithChildren(next.withChildren); setFacets(next.facets); setExtraIds([]);
    appliedTemplate.current = next.applied;
  };
  // opened from «درخواست» on a saved pack: start from it once the list is here
  const [started, setStarted] = useState(!initialPackId);
  useEffect(() => { if (!started && packs.some((x) => x.id === initialPackId)) { setStarted(true); startFrom(initialPackId!); } }, [packs]); // eslint-disable-line react-hooks/exhaustive-deps

  // the preview follows the choices; typing waits a moment so every key does not ask the server
  useEffect(() => {
    let live = true;
    setCopied(false);
    if (packUsed.current) { packId.current = newPackId(); packUsed.current = false; }
    const t = setTimeout(() => {
      dataApi.aiRequest(workspaceId, { kind, request, ...requestScope, tokenBudget: MAX_TOKEN_BUDGET, extraIds, excludeIds, only, thoughtIds, packId: packId.current })
        .then((r) => { if (live) { setResult(r); setError(null); } })
        .catch((e) => { if (live) setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); });
    }, result ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, kind, request, scopeKey, withChildren, facets.join(), extraIds, excludeIds, only, thoughtIds]);

  // the line is optional (decisions §۲۴): many people ask in the other tool itself; the text then keeps a «درخواست من» place for it
  // opened from a saved request that is not read yet: it is not a request about the whole space meanwhile (§۱۳۴)
  const ready = !hasMissingThoughts && !lost && started;
  const copy = async () => {
    setBusy('copy');
    try {
      // the clipboard is asked inside the tap, with the text to come (iPhone Safari refuses a copy after the request: copyWhenReady)
      let r: Awaited<ReturnType<typeof dataApi.aiRequest>> | undefined;
      const { ok } = await copyWhenReady(async () => { r = await dataApi.aiRequest(workspaceId, { kind, request, ...requestScope, tokenBudget: MAX_TOKEN_BUDGET, extraIds, excludeIds, only, thoughtIds, packId: packId.current, record: true, ...(replaces ? { replaces } : {}) }); return r.markdown; });
      if (r) { setResult(r); setCopiedPack(r.packId); packUsed.current = true; }
      if (!ok) { toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن، یا دوباره بزن.' }); return; }
      setCopied(true); track('action.ai-copy');
      if (r) onCopied?.(r.packId);
      toast.show({ intent: 'success', message: 'کپی شد؛ در ابزار دیگر بچسبان و جوابش را با «وارد کردن متن» برگردان.' });
    } catch (e) { toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'کپی نشد؛ دوباره.' }); } finally { setBusy(null); }
  };
  /** «پاسخ همین‌جا» uses Mabda's platform AI route; failures stay explicit and retryable. */
  const answerHere = async () => {
    if (!ready || !request.trim()) return;
    if (!ai.available) { setAnswerError({ kind: 'disabled', message: 'هوش مصنوعی فعلاً در دسترس نیست. بعداً دوباره امتحان کن.', retryable: false } as AiErrorInfo); setAnswer(null); return; }
    setAnswerError(null); setSavedAsThought(false); setAnswer({ blocks: [], text: '', streaming: true }); setBusy('answer');
    let live: ContentBlock[] = [];
    try {
      const res = await streamChat(
        { message: request.trim(), workspaceId, scopeNodeId: scope.picked.length === 1 ? scope.picked[0] : undefined, scopeNodeIds: scope.picked.length > 1 ? scope.picked : undefined, focusNodeIds: scope.picked.length > 1 ? scope.picked : [], chatMode: MODE_OF[kind], thoughtIds, deep: false },
        { onBlock: (b) => { live = [...live, b]; setAnswer({ blocks: live, text: '', streaming: true }); } },
      );
      setAnswer({ blocks: res.blocks, text: res.markdown, streaming: false });
      const now = nowDate().toISOString();
      const user: ChatMessage = { id: `msg_u_${nowMs()}`, role: 'user', content: request.trim(), timestamp: now, executionMode: 'auto' };
      const asst: ChatMessage = { id: `msg_a_${nowMs()}`, role: 'assistant', content: res.markdown, timestamp: now, executionMode: 'auto', blocks: res.blocks, plan: res.plan, usage: res.usage, usedContext: res.usedContext };
      onSaveSession({ id: `sess_${nowMs()}`, workspaceId, title: request.trim().slice(0, 30), createdAt: now, updatedAt: now, chatMode: MODE_OF[kind], selectedNodeIds: scopes.length > 1 ? scopes : [], ...(scopes.length === 1 ? { scopeNodeId: scopes[0] } : {}), messages: [user, asst] });
      onAnswered(res); track('action.ai-answer');
    } catch (e) { setAnswer(null); setAnswerError(asAiError(e)); } finally { setBusy(null); }
  };
  const saveAsThought = async () => {
    if (!answer?.text || !thoughtIds.length || !onSaveAsThought) return;
    const nodeId = selectedThoughts[0]?.nodeId ?? (scopes[0] || nodes[0]?.id);
    if (!nodeId) return;
    setSavingThought(true);
    try { if (await onSaveAsThought(thoughtIds, nodeId, answer.text)) setSavedAsThought(true); }
    finally { setSavingThought(false); }
  };
  const save = async () => {
    setBusy('save');
    try {
      await dataApi.createSavedPack(workspaceId, { name: request.trim() ? `${KIND_LABEL[kind]} — ${request.trim().slice(0, 40)}` : `${KIND_LABEL[kind]} — ${scope.picked.length ? listNames(scope.picked.map((id) => labelOf(nodes, id, ''))).slice(0, 40) : 'کل فضا'}`, instruction: '', selection: { nodeIds: scope.picked, facets, statuses: [], includeAssumptions: true, withChildren, assumptionsByLabel: true }, kind, template: request.trim() });
      setSavedAt((n) => n + 1);
      toast.show({ intent: 'success', message: 'ذخیره شد؛ در «درخواست‌های ذخیره‌شده» هست و هر بار با مبنای همان روز ساخته می‌شود.' });
    } catch (e) { toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'ذخیره نشد؛ دوباره.' }); } finally { setBusy(null); }
  };

  const left = useMemo(() => {
    const groups = new Map<ExcludeReason, AiRequestResult['excluded']>();
    for (const e of result?.excluded ?? []) groups.set(e.reason, [...(groups.get(e.reason) ?? []), e]);
    // what she can still add comes first (it is why the list is here); what never comes (unconfirmed, samples, …) after it
    return [...groups.entries()].sort(([a], [b]) => LEFT_ORDER.indexOf(a) - LEFT_ORDER.indexOf(b));
  }, [result]);

  return (
    <>
    <Dialog activityKey="request"
      open onClose={onClose} size="xl" title="درخواست برای ابزار دیگر" description={thoughtIds.length ? 'مبنا جدا می‌آید؛ فکرهایی که انتخاب کنی با نشان «تأییدنشده» می‌آیند.' : 'از مبنایت متنی آماده می‌شود که در هر ابزار هوش مصنوعی بچسبانی.'}
      footer={
        <>
          <Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>
          <Menu
            label="بیشتر"
            align="start"
            side="top"
            trigger={<IconButton icon="Ellipsis" label="بیشتر" variant="ghost" />}
            items={[
              { label: 'ذخیرهٔ درخواست', icon: 'Bookmark', disabled: !ready || thoughtIds.length > 0, onSelect: () => { void save(); } },
              // after the copy the way back is its own button beside it (the next step of the loop), not a second time in here
              // before the copy there is no request yet for an answer to belong to: this is the plain way in (an answer of an earlier copy
              // carries its own marker). For a «درخواست دوباره» it is not offered: its answer must land on its output, and only the
              // copy makes the request that carries it (else the answer became a silent second output)
              ...(copied || replaces ? [] : [{ label: 'وارد کردن متن', icon: 'FolderInput' as const, onSelect: () => { onClose(); onOpenImport(); } }]),
            ]}
          />
          {/* internal AI is frozen (MABDA_MANAGED_AI): «پاسخ همین‌جا» exists only with the flag on; otherwise the copy is the only action */}
          {/* it reads the sections, not her picks: from a «نشست» only the copy is offered */}
          {ai.managedEnabled && !only && <Button variant={ai.available ? 'primary' : 'ghost'} iconStart="Send" disabled={!ready} loading={busy === 'answer'} onClick={answerHere}>پاسخ همین‌جا</Button>}
          {/* once copied, the next step of the loop is bringing the answer back: it becomes the main button, the copy stays beside it */}
          <Button variant={copied || (ai.managedEnabled && ai.available && !only) ? 'secondary' : 'primary'} iconStart={copied ? 'Check' : 'Copy'} disabled={!ready || !result} loading={busy === 'copy'} onClick={copy}>{copied ? 'کپی شد' : 'کپی'}</Button>
          {copied && <Button variant={ai.managedEnabled && ai.available && !only ? 'secondary' : 'primary'} iconStart="FolderInput" onClick={() => { onClose(); onOpenImport(copiedPack); }}>وارد کردن متن</Button>}
        </>
      }
    >
      <div className="flex flex-col gap-stack-md">
        {/* a fresh request starts from nothing, one of hers, or one of ours; a «درخواست دوباره» and a request from thoughts already have theirs */}
        {(packs.length > 0 || readyGroups.length > 0) && !basisIds.length && !initialThoughtIds?.length && (
          <div className="flex flex-col items-start gap-stack-xs">
          <Select label="شروع از (اختیاری)" value={startedFrom} onChange={(e) => { setStarted(true); startFrom(e.target.value); }} options={[
            { value: '', label: 'از صفر' },
            ...packs.map((x) => ({ value: x.id, label: x.name, group: 'ذخیره‌شده‌های تو' })),
            ...readyGroups.flatMap((g) => g.items.map((x) => ({ value: x.id, label: x.title, group: `آماده ${g.title}` }))),
          ]} />
          {/* the list lives where a request is made, so every way into a request (Home, «خروجی‌ها», a section) is a way to it (§۱۲۷) */}
          {packs.length > 0 && <Button size="sm" variant="ghost" className="-ms-inset-md" iconStart="Bookmark" onClick={() => setSavedOpen(true)}>درخواست‌های ذخیره‌شده ({formatNumber(packs.length)})</Button>}
          </div>
        )}
        <div role="radiogroup" aria-label="نوع کار" className="grid grid-cols-2 gap-inline-sm sm:grid-cols-3">
          {REQUEST_KINDS.map((k) => (
            <Button key={k.kind} size="md" className={`w-full ${k.kind === kind ? '' : 'border border-border-default'}`} variant={k.kind === kind ? 'secondary' : 'ghost'} iconStart={k.kind === kind ? 'Check' : undefined} role="radio" aria-checked={k.kind === kind} onClick={() => { setKind(k.kind); setExtraIds([]); }}>{k.label}</Button>
          ))}
        </div>
        <p className="body-sm text-text-subtle">{meta.hint}</p>
        {basisIds.length > 0 && (
          // «درخواست دوباره»: the truths this output rests on, ticked, before anything else: the SAME list «از چه ساخته شد» shows and
          // «وصل کردن» edits (one source, core/rerequest.ts), each as it is today; a tick off leaves it out of this request only
          <fieldset className="flex flex-col gap-stack-xs" data-testid="request-basis">
            <legend className="label text-text-default">{BASIS_OF(replaces)} ({formatNumber(basisIds.filter((id) => result?.included.some((i) => i.id === id)).length)} از {formatNumber(basisIds.length)})</legend>
            <p className="body-sm text-text-subtle">{replaces ? 'همان موردهای «از چه ساخته شد»، با نسخهٔ امروزشان.' : 'از مبنا، با متن امروزشان. یادداشت و خروجی در درخواست نمی‌آیند.'}</p>
            <ul className="flex flex-col rounded-control border border-border-default px-inset-md" aria-label={BASIS_OF(replaces)}>
              {basisIds.map((id) => {
                const inc = result?.included.find((i) => i.id === id);
                const left = result?.excluded.find((e) => e.id === id);
                const o = objects.find((x) => x.id === id);
                const title = inc?.title ?? left?.title ?? o?.title ?? 'موردی که دیگر نیست';
                // gone from the space (deleted, archived): not a choice any more, said in place
                const fixed = !!result && !inc && !left?.canAdd;
                return (
                  <li key={id} className="border-b border-border-subtle py-stack-xs last:border-b-0">
                    <Checkbox label={title} checked={!!inc} disabled={!result || fixed}
                      hint={inc ? inc.nodeLabel : left ? left.why : o?.status === 'Archived' ? 'بایگانی شده؛ نمی‌آید' : result ? 'دیگر در مبنایت نیست؛ نمی‌آید' : undefined}
                      onChange={(e) => (e.target.checked ? addItem(id) : dropItem(id))} />
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        {initialOnly && (
          <Checkbox label="فقط همین‌هایی که انتخاب کرده‌ام" checked={only} onChange={(e) => setOnly(e.target.checked)}
            hint={only ? 'خط قرمزها و موردهای «همه‌جا» هم می‌آیند. بقیهٔ بخش نمی‌آید.' : 'از بقیهٔ بخش هم هر چه به درخواست مربوط باشد می‌آید.'} />
        )}
        {thoughtIds.length > 0 && (
          <section className="flex flex-col gap-stack-sm rounded-control border border-border-default bg-surface-sunken p-inset-md" aria-label="فکرهای باز انتخاب‌شده">
            <div className="flex flex-col gap-stack-xs">
              <h3 className="label text-text-default">فکرهای باز انتخاب‌شده ({formatNumber(thoughtIds.length)})</h3>
              <p className="body-sm text-text-subtle">این فکرها با نشان «تأییدنشده» می‌روند، نه به‌عنوان مبنا. فقط همین‌هایی که انتخاب کردی می‌روند.</p>
            </div>
            {hasMissingThoughts ? <Alert intent="warning">یکی از فکرهای انتخاب‌شده دیگر باز نیست؛ فهرست را تازه کن و دوباره انتخاب کن.</Alert> : (
              <ul className="flex flex-col gap-stack-xs">{selectedThoughts.map((t) => (
                <li key={t.id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-sm">
                  <Facts thought={t.kind} sections={[labelOf(nodes, t.nodeId, t.nodeId)]} labels={t.facets} />
                  <p className="body-sm whitespace-pre-wrap text-text-default">{t.text}</p>
                </li>
              ))}</ul>
            )}
            {thoughtIds.length > 0 && <p className="caption text-text-subtle">با فکرهای انتخاب‌شده نمی‌شود درخواست را ذخیره کرد، چون آن فکرها ممکن است عوض شوند.</p>}
          </section>
        )}
        {openThoughts.length > 0 && (
          // the truth stays the base (sections or a saved request); open thoughts of today can go along, kept apart as «تأییدنشده»
          <ClosedSection title={initialThoughtIds?.length ? 'افزودن یا برداشتن فکر باز' : 'افزودن فکرهای باز (تأییدنشده)'} count={thoughtIds.length}>
            <fieldset className="flex flex-col gap-stack-xs" aria-describedby="ai-thoughts-hint">
              <legend className="sr-only">فکرهای باز</legend>
              <p id="ai-thoughts-hint" className="body-sm text-text-subtle">{!scopes.length ? 'فکرهای باز کل فضا.' : withChildren && hasKids ? 'فکرهای باز همین بخش‌ها و زیربخش‌هایشان.' : 'فکرهای باز همین بخش‌ها.'} جدا و با نشان «تأییدنشده» می‌روند؛ تا {formatNumber(12)} فکر.</p>
              <div className="flex max-h-overlay-xs flex-col gap-stack-xs overflow-y-auto rounded-control border border-border-default p-inset-sm">
                {openThoughts.map((t) => (
                  <Checkbox key={t.id} checked={thoughtIds.includes(t.id!)} disabled={!thoughtIds.includes(t.id!) && thoughtIds.length >= LIMITS.thoughtsPerRequest} onChange={(e) => toggleThought(t.id!, e.target.checked)}
                    label={<span className="flex flex-col"><Facts thought={t.kind} sections={[labelOf(nodes, t.nodeId, t.nodeId)]} labels={t.facets} /><span className="body-sm text-text-default">{t.text.length > 140 ? `${t.text.slice(0, 140)}…` : t.text}</span></span>} />
                ))}
              </div>
            </fieldset>
          </ClosedSection>
        )}
        {/* a few lines tall: a ready request (§۸۰) or a saved one is several sentences, and all of what goes must be readable before
            the copy (a one-line field showed its first words only) */}
        <Textarea
          id="ai-request-line" label="درخواستت (اختیاری)" rows={3} autoGrow value={request} onChange={(e) => setRequest(e.target.value)}
          placeholder={`مثلاً: ${meta.example}`} maxLength={500}
        />
        <fieldset className="flex flex-col gap-stack-xs" aria-describedby="ai-scope-hint">
          <legend className="sr-only">دربارهٔ کجا؟</legend>
          <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-default bg-surface-sunken px-inset-md py-inset-xs">
            <span className="flex min-w-space-0 flex-wrap items-center gap-inline-xs">
              <span className="label text-text-default">دربارهٔ کجا؟</span>
              <span id="ai-scope-hint" className="body-sm text-text-subtle">
                {pickedSaid(scope, nodes)}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-inline-xs">
              {scopes.length > 0 && <Button size="sm" variant="ghost" onClick={() => { setScopes([]); setExtraIds([]); }}>کل فضا</Button>}
              <Button size="sm" variant="ghost" iconEnd={scopesExpanded ? 'ChevronUp' : 'ChevronDown'} aria-expanded={scopesExpanded} onClick={() => setScopesExpanded((v) => !v)}>{scopesExpanded ? 'بستن' : labelNames.length ? 'تغییر بخش یا برچسب' : 'تغییر بخش‌ها'}</Button>
            </span>
          </div>
          {scopesExpanded && (
            <>
              <SectionChecklist nodes={nodes} picked={scopes} covered={coveredScopes} onToggle={toggleScope} testId="ai-scope-list" />
              {/* «برچسب» crosses the sections, so it is chosen where they are (§۱۱۳): a saved pack was the only way to ask about one */}
              {labelNames.length > 0 && (
                <fieldset className="mt-stack-sm flex flex-col gap-stack-xs" data-testid="request-labels"><legend className="label text-text-default">فقط این برچسب‌ها (هیچ‌کدام = همه)</legend>
                  <div className="flex flex-wrap gap-x-inline-md">{labelNames.map((l) => <Checkbox key={l} label={l} checked={facets.includes(l)} onChange={(e) => { const on = e.target.checked; setFacets((x) => (on ? [...x, l] : x.filter((y) => y !== l))); setExtraIds([]); }} />)}</div>
                </fieldset>
              )}
            </>
          )}
        </fieldset>
        {lost && <Alert intent="warning">{SCOPE_LOST_FA}</Alert>}
        {!lost && scope.missing.length > 0 && <p className="body-sm text-text-default" data-testid="request-scope-missing">{scopeMissing(scope.missing.length)}</p>}
        {hasKids && <Checkbox label="زیربخش‌هایشان هم بیایند" checked={withChildren} onChange={(e) => { setWithChildren(e.target.checked); setExtraIds([]); }} />}
        {/* a section she picked that holds nothing (§۱۲۹): said where she picks it, before the copy, and only as what it is */}
        {scopes.length > 0 && !!result?.empty.length && (
          <p className="body-sm text-text-subtle" aria-live="polite" data-testid="request-empty">
            {hasKids && !withChildren ? 'در مبنا، خودِ ' : 'در مبنا، '}<Names names={result.empty} noun="بخش" /> خالی است.
          </p>
        )}
        {/* a «برچسب» is on (hers, or a saved pack's): said, with the one way to drop it (never a hidden filter) */}
        {facets.length > 0 && (
          <p className="body-sm flex flex-wrap items-center gap-inline-xs text-text-subtle" data-testid="request-facets">
            <span>فقط برچسب: {listNames(facets)}</span>
            <Button type="button" size="sm" variant="ghost" iconStart="X" onClick={() => { setFacets([]); setExtraIds([]); }}>همهٔ برچسب‌ها</Button>
          </p>
        )}

        {ai.managedEnabled && answerError && <AiErrorNotice error={answerError} onRetry={answerHere} retrying={busy === 'answer'} />}
        {ai.managedEnabled && answer && (
          <section className="flex flex-col gap-stack-sm rounded-control border border-border-default bg-surface-sunken p-inset-lg" aria-label="پاسخ" aria-live="polite">
            <h3 className="label text-text-default">پاسخ</h3>
            {answer.blocks.length === 0 && answer.streaming && <div className="body-sm flex items-center gap-inline-sm text-text-subtle"><Spinner size="sm" label="در حال نوشتن" />در حال نوشتن…</div>}
            {answer.blocks.map((b) => <BlockView key={b.id} block={b} onAddToContext={answer.streaming ? undefined : onAddKnowledge} />)}
            {answer.blocks.length === 0 && !answer.streaming && answer.text && <p className="body whitespace-pre-line text-text-default">{answer.text}</p>}
            {thoughtIds.length > 0 && !answer.streaming && answer.text && onSaveAsThought && (
              <Button size="sm" variant="secondary" iconStart={savedAsThought ? 'Check' : 'Thought'} loading={savingThought} disabled={savedAsThought} onClick={() => void saveAsThought()}>
                {savedAsThought ? 'در «فکر» ماند' : 'نگه داشتن در «فکر»'}
              </Button>
            )}
          </section>
        )}
        {!started && packsFailed && <Alert intent="danger" action={<Button size="sm" variant="secondary" onClick={() => setSavedAt((n) => n + 1)}>دوباره</Button>}>درخواست ذخیره‌شده خوانده نشد.</Alert>}
        {error && <Alert intent="danger">{error}</Alert>}
        {!result && !error && <div className="flex items-center gap-inline-sm text-text-subtle"><Spinner label="در حال ساخت" /><span className="body">در حال ساخت…</span></div>}
        {/* nothing is read until she chooses: a zero would only compete with the warning */}
        {result && !lost && (
          <ClosedSection keepMounted title={<>با {formatNumber(result.included.length)} مورد از مبنایت — جزئیات</>}>
          <div className="mt-stack-md flex flex-col gap-stack-md">
            <div className="flex flex-wrap items-center gap-inline-sm" aria-live="polite">
              <Badge intent="neutral" icon="Hash">{formatNumber(wordCount(result.markdown))} واژه</Badge>
              <Badge icon={false}>شامل شد ({formatNumber(result.included.length)})</Badge>
              <Badge intent="neutral" icon={false}>نیامد ({formatNumber(result.excluded.length)})</Badge>
              {result.counts.assumptions > 0 && <Badge intent="neutral" icon={false}>{formatNumber(result.counts.assumptions)} فرض (جدا)</Badge>}
              {result.counts.rejected > 0 && <Badge intent="neutral" icon={false}>{formatNumber(result.counts.rejected)} گزینهٔ ردشده</Badge>}
            </div>
            {result.longText && <p className="body-sm text-text-subtle">متن بلند است؛ از ابزار خواسته شده اول تکه‌های مرتبط را نقل کند.</p>}
            {result.counts.thoughts > 0 && <Badge intent="neutral" icon="Thought">{formatNumber(result.counts.thoughts)} فکرِ انتخاب‌شده (تأییدنشده)</Badge>}
            <ClosedSection title="شامل شد" count={result.included.length}>
              <ul className="mt-stack-sm flex flex-col gap-stack-xs" aria-label="شامل‌شده‌ها">
                {result.included.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-inline-sm">
                    <span className="body-sm text-text-default">{i.title}<span className="caption text-text-subtle">، {i.nodeLabel}</span></span>
                    <span className="flex items-center gap-inline-xs">
                      <span className="caption text-text-subtle" data-testid="included-from">{i.from}، {INCLUDE_REASON_FA[i.reason]}</span>
                      {i.type === 'Constraint' && onOpenObject && <Button size="sm" variant="ghost" iconStart="Pencil" aria-label={`دیدن و ویرایش خط قرمز «${i.title}»`} onClick={() => onOpenObject(i.id)}>دیدن و ویرایش</Button>}
                      {/* any row she may leave out (red lines and «همه‌جا» decisions and principles always go): it moves to «چه نیامد و چرا» as «برداشتی» */}
                      {i.reason !== 'constraint' && i.reason !== 'global_decision' && i.reason !== 'global_principle' && <Button size="sm" variant="ghost" aria-label={`برداشتن «${i.title}»`} onClick={() => dropItem(i.id)}>برداشتن</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </ClosedSection>
            {left.length > 0 && (
              // everything that did not come, grouped by why (the same title as a saved pack's, ScopeExplain): «جا نشد» is ONE of the
              // reasons, not the name of the list, and «+ افزودن» is on the rows that can be added, so the title promises nothing more
              <ClosedSection title="چه نیامد و چرا" count={result.excluded.length}>
                <div className="mt-stack-sm flex flex-col gap-stack-md">
                  {left.map(([reason, items]) => (
                    <section key={reason} aria-label={EXCLUDE_REASON_FA[reason]}>
                      <h4 className="label text-text-default">{EXCLUDE_REASON_FA[reason]} ({formatNumber(items.length)})</h4>
                      <ul className="flex flex-col gap-stack-xs">
                        {items.map((e) => (
                          <li key={e.id} className="flex flex-wrap items-center justify-between gap-inline-sm">
                            <span className="flex min-w-space-0 flex-1 flex-col"><span className="body-sm text-text-default">{e.title}<span className="caption text-text-subtle">، {e.nodeLabel}</span></span><span className="caption text-text-subtle">{e.why}</span></span>
                            {e.canAdd && <Button size="sm" variant="ghost" iconStart="Plus" aria-label={`افزودن «${e.title}»`} onClick={() => addItem(e.id)}>افزودن</Button>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              </ClosedSection>
            )}
            {/* what came and what did not is hers to judge, so it reads first; the text itself is written for the other tool (its
                headings and ids are how the answer finds its place here again), one tap away and exactly what is copied (§۹۳) */}
            <ClosedSection title="متن کامل">
              <Textarea className="code bidi-plain" label="دقیقاً همین متن کپی می‌شود" hint="تیترها و شناسه‌ها برای این است که مبدأ جواب را بشناسد." rows={10} readOnly value={result.markdown} />
            </ClosedSection>
          </div>
          </ClosedSection>
        )}
        {ai.managedEnabled && sessions.length > 0 && (
          <ClosedSection title="پاسخ‌های قبلی" count={sessions.length}>
            <ul className="mt-stack-sm flex flex-col gap-stack-xs" aria-label="پاسخ‌های قبلی">
              {[...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((sess) => (
                <li key={sess.id} className="flex flex-col gap-stack-xs">
                  <Button personal size="sm" variant="ghost" aria-expanded={past === sess.id} onClick={() => setPast(past === sess.id ? null : sess.id)}>{sess.title || 'گفتگو'}، {formatJalaliDate(sess.updatedAt)}</Button>
                  {past === sess.id && (
                    <div className="flex flex-col gap-stack-sm rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
                      {sess.messages.map((m) => (
                        <div key={m.id} className="flex flex-col gap-stack-xs">
                          {m.role === 'user' ? <p className="body text-text-default"><span className="label-sm text-text-subtle">پرسش: </span>{m.content}</p>
                            : m.blocks?.length ? m.blocks.map((b) => <BlockView key={b.id} block={b} onAddToContext={onAddKnowledge} />)
                            : m.content ? <p className="body whitespace-pre-line text-text-default">{m.content}</p> : null}
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </ClosedSection>
        )}
        <p className="body-sm text-text-subtle">پیشنهادها و نمونه‌ها هیچ‌وقت به‌عنوان مبنا نمی‌روند.</p>
      </div>
    </Dialog>
    <SavedPacksDialog open={savedOpen} workspaceId={workspaceId} nodes={nodes} objects={objects} onOpenObject={onOpenObject}
      onClose={() => { setSavedOpen(false); setSavedAt((n) => n + 1); }} onRequest={(id) => { setSavedOpen(false); startFrom(id); }} />
    </>
  );
};
