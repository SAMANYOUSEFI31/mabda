/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { stateOf } from '../../core/contextStatus';
import type { CanvasBundle } from '../../services/dataApi';
import type { MovePayload } from '../../components/canvas/ContextCanvas';
import type { VersionBaseline } from '../../core/judgePolicy';
import { ContextDraft, ContextObject, ContextType, Contradiction } from '../../types';
import { JUDGE_SETTLE_MS, baselineOf, changedSince, pairsAfterChange } from '../../core/judgePolicy';
import { dataApi } from '../../services/dataApi';
import { pairKey } from '../../core/contradictionCandidates';
import { askConfirm, formatNumber } from '../../ui';
import { observationOfNote } from '../../core/noteDraft';
import { outputsUsing } from '../../core/acceptance';
import { livingRelations } from '../../core/openDecisions';
import { restsOn } from '../../core/relationPlan';
import { clipWords } from '../../core/said';
import { withTogether } from '../../core/sharedLists';
import type { CanvasAction } from '../../core/canvasHistory';
import { impactAhead } from '../../core/impactEngine';
import { togetherSteps, wouldAsk } from '../../core/decisionGraph';
import { useEffect, useRef, useState } from 'react';
import type { AppCoreScope } from '../shell/useAppCore';
import type { SearchAndFocusScope } from '../shell/useSearchAndFocus';
import type { UsageCountersScope } from '../shell/useUsageCounters';

export type BoardsScope = ReturnType<typeof useBoards>;

/** the one question before approved text gives way to another (a draft, or a suggestion that replaces a truth) */
export const replaceAsk = (title: string, reach: { items: string[]; outputs: number }, by?: string) => ({
  title: `جایگزین «${title}» شود؟`,
  description: `${by ? `«${by}» جای آن می‌نشیند` : 'متن تازه جای متن تأییدشده می‌نشیند'}. متن قبلی در تاریخچه می‌ماند ولی خودبه‌خود برنمی‌گردد. ${impactAhead(reach.items, reach.outputs)}`.trim(),
  confirmLabel: 'جایگزینی',
});

export function useBoards(p: AppCoreScope & SearchAndFocusScope & UsageCountersScope) {
  const { ai, attempt, together, data, deliverables, openContext, patch, reload, showImpact, showNow, toast, wid, workspaceContexts } = p;
  /** what a new text for this item would leave behind, for the question asked before it */
  const reachOfChange = (id: string) => ({
    items: wouldAsk(id, data?.objects ?? [], data?.relationships ?? [], data?.changes ?? []).map((x) => data!.objects.find((o) => o.id === x)!.title),
    outputs: outputsUsing(id, deliverables),
  });
  // ── boards: every action returns the pieces of state it touched ──
  const applyBundle = (r: CanvasBundle) => patch((d) => ({ ...d, objects: r.objects, relationships: r.relationships, notes: r.notes, thoughts: r.thoughts, stale: r.stale, canvas: r.canvas }));
  const handleCanvasMove = async (m: MovePayload) => {
    const before = data?.objects.find((o) => o.id === m.objectId);
    const r = await attempt(() => dataApi.canvasMove(wid, m));
    if (!r) return false;
    applyBundle(r);
    const after = r.objects.find((o) => o.id === m.objectId);
    if (before?.status === 'Proposed' && after?.status === 'Confirmed') {
      const used = deliverables.filter((d) => d.usedContext?.some((u) => u.id === m.objectId)).length;
      toast.show({ intent: 'success', message: used ? `«${after.title}» تأیید شد؛ ${formatNumber(used)} خروجی تو از آن استفاده می‌کنند.` : `«${after.title}» تأیید شد و حالا در مبناست.` });
    }
    return true;
  };
  const handleCanvasConnect = async (c: Parameters<typeof dataApi.canvasConnect>[1]) => {
    const r = await attempt(() => dataApi.canvasConnect(wid, c));
    if (r) applyBundle(r);
    return !!r;
  };
  const handleFreeNoteCreate = async (n: { content: string; x: number; y: number; nodeId?: string }): Promise<boolean> => {
    const r = await attempt(() => dataApi.freeNoteCreate(wid, n));
    if (r) applyBundle(r);
    return !!r;
  };
  /** several notes put on the board at once (a canvas file): all of them or none */
  const handleFreeNotesCreate = async (list: Array<{ content: string; x: number; y: number }>): Promise<boolean> =>
    !!(await together((add) => { for (const n of list) add(clipWords(n.content, 60), () => dataApi.freeNoteCreate(wid, n)); }));
  /**
   * What a gesture on a board does, its «واگرد» and its redo: one act however many cards it moves (a section, a tidied board), so the
   * board is never half moved. The cards go to their places on the press; what could not be stored goes back to where it was.
   */
  const handleCanvasActions = async (actions: CanvasAction[]): Promise<boolean> => {
    type Free = NonNullable<typeof data>['canvas']['free'];
    const refOf = (a: CanvasAction) => (a.type === 'moveNote' ? `note:${a.noteId}` : a.type === 'placeObject' || a.type === 'unplaceObject' ? `obj:${a.objectId}` : undefined);
    const refs = new Set(actions.map(refOf).filter(Boolean));
    // only THESE cards' entries: the whole board in an answer is older than the other moves still on their way
    const only = (from: Free) => patch((d) => ({ ...d, canvas: { ...d.canvas, free: [...d.canvas.free.filter((i) => !refs.has(i.itemRef)), ...from.filter((i) => refs.has(i.itemRef))] } }));
    const before = data?.canvas.free ?? [];
    only(actions.flatMap((a) => (a.type === 'moveNote' || a.type === 'placeObject' ? [{ ...before.find((i) => i.itemRef === refOf(a)), itemRef: refOf(a)!, x: a.x, y: a.y }] : [])));
    const living = livingRelations(data?.relationships ?? [], data?.thoughts ?? []);
    const nameOf = (a: CanvasAction) => ('objectId' in a ? workspaceContexts.find((o) => o.id === a.objectId)?.title : clipWords(data?.notes.find((n) => n.id === a.noteId)?.content ?? '', 60)) || 'کارت';
    const send = (a: CanvasAction): Promise<unknown> => {
      switch (a.type) {
        case 'move': return dataApi.canvasMove(wid, { objectId: a.objectId, lane: a.lane, nodeId: a.nodeId, beforeId: a.beforeId, afterId: a.afterId, confirmBackward: true });
        case 'setDependencies': return dataApi.setDependencies(wid, a.objectId, a.targetIds, restsOn(a.objectId, living));
        case 'moveNoteNode': return dataApi.noteMoveNode(wid, a.noteId, a.nodeId);
        case 'removeOverride': return dataApi.removeOverride(wid, a.objectId, a.targetId);
        case 'addOverride': return dataApi.setOverride(wid, a.objectId, a.targetId, a.reason);
        case 'moveNote': return dataApi.freeNoteMove(wid, a.noteId, a.x, a.y);
        case 'placeObject': return dataApi.freeObjectPlace(wid, a.objectId, a.x, a.y);
        case 'unplaceObject': return dataApi.freeObjectRemove(wid, a.objectId);
      }
    };
    const r = await attempt(() => dataApi.together(wid, (add) => { for (const a of actions) add(nameOf(a), () => send(a)); }));
    if (!r) { only(before); return false; }
    const { canvas, ...rest } = r;
    patch((d) => { const n = withTogether(d, rest); return canvas ? { ...n, canvas: { ...n.canvas, decisions: canvas.decisions } } : n; });
    if (canvas) only(canvas.free);
    return true;
  };
  const handleNoteToKnowledge = async (id: string, type: ContextType) => {
    // an observation's day is hers to say: the form opens, filled in (§۹۸)
    const note = type === 'Observation' ? (data?.notes ?? []).find((n) => n.id === id) : undefined;
    if (note) { openContext(observationOfNote(note), note.nodeId); return; }
    const r = await attempt(() => dataApi.freeNoteToKnowledge(wid, id, type));
    if (!r) return;
    applyBundle(r);
    // her own act on one note is the confirmation itself (decisions §۶۴); «واگرد» takes it back as if never made
    const made = r.object;
    toast.show({ intent: 'success', message: `«${made.title}» به مبنا رفت.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.undoCreate(wid, made.id)).then((u) => { if (u) { patch((d) => ({ ...d, objects: u.objects, relationships: u.relationships, thoughts: u.thoughts, stale: u.stale, canvas: { ...d.canvas, free: d.canvas.free.filter((i) => i.itemRef !== `obj:${made.id}`) } })); toast.show({ intent: 'success', message: 'برگشت.' }); } }); } } });
  };
  const handleAutoLayout = async () => {
    await together((add) => { add('ستون‌ها', () => dataApi.canvasReset(wid)); add('یادداشت‌ها', () => dataApi.freeReset(wid)); });
  };

  /** «جایگزینی» / «رد» for the unapproved rewrite of a confirmed knowledge */
  /** resolves true once the server took it; a 409 (another tab changed it first) or a dropped line leaves the dialog where it was */
  /** both take the item as it was on her screen: an open dialog keeps its text while the state behind it is read again, so the newest version is not proof that she read it */
  const handleApproveDraft = async (shown: ContextObject): Promise<boolean> => {
    const objectId = shown.id;
    // the approved text gives way to the new one: it stays in the history but no «واگرد» puts it back, so ask first (patterns.md §۴)
    // and say what leans on it (what will need a look: items and outputs)
    if (!(await askConfirm(replaceAsk(shown.title, reachOfChange(objectId))))) return false;
    const r = await attempt(() => dataApi.approveDraft(wid, objectId, shown.updatedAt), showNow(objectId));
    if (!r) return false;
    patch((d) => ({ ...d, objects: d.objects.map((o) => (o.id === r.object.id ? r.object : o)), stale: r.stale }));
    showImpact(r.impact);
    void reload(wid);
    return true;
  };
  const handleRejectDraft = async (shown: ContextObject): Promise<boolean> => {
    const objectId = shown.id;
    // the draft she saw: one saved since in another tab is not thrown away in silence (409)
    const r = await attempt(() => dataApi.rejectDraft(wid, objectId, shown.updatedAt), showNow(objectId));
    if (!r) return false;
    patch((d) => ({ ...d, objects: d.objects.map((o) => (o.id === r.object.id ? r.object : o)) }));
    // «رد» like a proposal's: at once, and «واگرد» puts the same text back as the same waiting rewrite (patterns.md §۴). Rejecting
    // used to throw the text away with no way back, one tap from «جایگزینی»
    const draft = shown.draft;
    toast.show({ intent: 'info', message: 'پیش‌نویس رد شد؛ متن تأییدشده همان ماند.', ...(draft ? { duration: 10000, action: { label: 'واگرد', onClick: () => {
      void attempt(() => dataApi.updateObject(wid, objectId, { title: draft.title, content: draft.content, ...(draft.examples ? { examples: draft.examples } : {}), ...(draft.reason ? { reason: draft.reason } : {}), asDraft: true, expectedUpdatedAt: r.object.updatedAt })).then((u) => {
        if (u) patch((d) => ({ ...d, objects: d.objects.map((o) => (o.id === objectId ? u.object : o)), stale: u.stale }));
      });
    } } } : {}) });
    return true;
  };
  /** «پذیرفتن بدون تغییر» / «هنوز درست است» — writes a review_accepted Change (and puts a stored «Needs Review» back to Confirmed):
   *  the one «قدیمی» state (decisionGraph.needsReview) disappears everywhere at once */
  const handleAcceptReview = async (objectId: string, quiet = false, seen = workspaceContexts.find((o) => o.id === objectId)?.updatedAt) => {
    const r = await attempt(() => dataApi.acceptReview(wid, objectId, seen));
    if (!r) return;
    patch((d) => ({ ...d, stale: r.stale, ...(r.object ? { objects: d.objects.map((o) => (o.id === r.object!.id ? r.object! : o)) } : {}) }));
    if (!quiet) toast.show({ intent: 'success', message: 'بی‌تغییر تأیید شد.' });
  };


  // the status changes on the version she saw: confirming a proposal another tab rewrote meanwhile is a 409, never a silent «yes»
  // to a text she did not read (the same rule as edit / replace / supersede, decisions §۵۳ ۲)
  // Optimistic (motion.md «علت پیش از نتیجه»: the answer to a press within 100ms): the new status shows on the press, the server's
  // copy replaces it when it arrives, and a failure puts the item back as it was (the error says why, «دوباره» is the same press).
  // On a slow mobile network the press used to show nothing for a whole round trip (236ms at 150ms RTT, audit round 4)
  /** `shownAt`: the version on her screen, when she decided in a dialog (else the row itself is the live one) */
  const setStatus = async (id: string, status: ContextObject['status'], reason?: string, shownAt?: string) => {
    const before = workspaceContexts.find((o) => o.id === id);
    const seen = shownAt ?? before?.updatedAt;
    const here = (d: { workspace: { id: string } }) => d.workspace.id === wid;
    if (before) patch((d) => (here(d) ? { ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, status } : o)) } : d));
    const r = await attempt(() => dataApi.updateObject(wid, id, { status, ...(reason ? { reason } : {}), ...(seen ? { expectedUpdatedAt: seen } : {}) }), showNow(id));
    if (!r) {
      // only what this press changed goes back (a reload after a conflict already holds the stored copy)
      if (before) patch((d) => (here(d) ? { ...d, objects: d.objects.map((o) => (o.id === id && o.status === status && o.updatedAt === before.updatedAt ? before : o)) } : d));
      return undefined;
    }
    patch((d) => (here(d) ? { ...d, objects: d.objects.map((o) => (o.id === id ? r.object : o)), stale: r.stale, ...(r.thoughts ? { thoughts: r.thoughts } : {}) } : d));
    return r.impact;
  };

  /** several suggestions confirmed under one press, each on the version she saw */
  const confirmMany = async (ids: string[]): Promise<boolean> => {
    const of = ids.map((id) => workspaceContexts.find((o) => o.id === id)).filter((o): o is ContextObject => !!o && o.status !== 'Confirmed');
    return !!(await together((add) => { for (const o of of) add(o.title, () => dataApi.updateObject(wid, o.id, { status: 'Confirmed', expectedUpdatedAt: o.updatedAt })); }));
  };

  /**
   * «تأیید با هم» (ConcurrentDecisionDialog): one act for a concurrent unit. First the texts she rewrote there, then every member that
   * is not truth yet becomes truth (a proposal is confirmed, a stored «قدیمی» is accepted), and a confirmed member that was read
   * again beside the others' new text counts as looked at (else the edit would mark it «قدیمی» a moment after she read it). All of it
   * is stored or none (§۱۵۴): the unit is never half decided. A failure throws, so the dialog stays open with her texts.
   */
  const handleDecideTogether = async (ids: string[], edits: Array<{ id: string; title: string; content: string }>) => {
    const was = new Map(workspaceContexts.map((o) => [o.id, o]));
    const stateWas = (id: string) => { const o = was.get(id); return o && stateOf(o); };
    // what really changes, in the order it is saved (the steps after it depend on that order: decisionGraph.togetherSteps)
    const edited = edits.filter((e) => { const o = was.get(e.id); return o && (o.title !== e.title || o.content !== e.content); });
    // every member ends with a baseline after the last edit, whatever their order (decisionGraph.togetherSteps, tested)
    const steps = togetherSteps(ids, stateWas, edited.map((e) => e.id)).filter((x) => was.has(x.id));
    const r = await together((add) => {
      // the first step on an item says which version she read; the ones after it follow this act's own step
      const touched = new Set<string>();
      for (const { id, step } of steps) {
        const e = edited.find((x) => x.id === id), o = was.get(id)!;
        const expectedUpdatedAt = touched.has(id) ? undefined : o.updatedAt;
        touched.add(id);
        add(o.title, () => (step === 'edit' ? dataApi.updateObject(wid, id, { title: e!.title, content: e!.content, expectedUpdatedAt })
          : step === 'confirm' ? dataApi.updateObject(wid, id, { status: 'Confirmed', expectedUpdatedAt }) : dataApi.acceptReview(wid, id, expectedUpdatedAt)));
      }
    });
    if (!r) throw new Error('not stored');
    const confirmed = steps.some((x) => x.step === 'confirm' || (x.step === 'accept' && stateWas(x.id) === 'Needs Review'));
    toast.show({ intent: 'success', message: confirmed ? 'تصمیم همزمان تأیید شد.' : 'ذخیره شد.' });
    return true;
  };

  /** «بایگانی» is the default way to take knowledge away: history, versions and sources stay; «واگرد» puts it back as it was */
  const handleArchiveContext = async (id: string) => {
    const o0 = workspaceContexts.find((x) => x.id === id);
    const impact = await setStatus(id, 'Archived');
    if (!impact) return; // not stored: `setStatus` said why, and «بایگانی شد» would be false
    showImpact(impact);
    if (o0) toast.show({ intent: 'success', message: `«${o0.title}» بایگانی شد؛ تاریخچه‌اش می‌ماند.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.restoreObject(wid, id)).then((r) => { if (r) patch((d) => ({ ...d, objects: d.objects.map((x) => (x.id === id ? r.object : x)), stale: r.stale, ...(r.thoughts ? { thoughts: r.thoughts } : {}) })); }); } } });
  };

  /** conflict: keep one (the other becomes Superseded) */
  /** keep one claim: each pair that sets it against another is settled in its favour (one pair, or a group of three rents: the two others
   *  step aside together), with ONE «واگرد» that puts every one back in reverse order */
  const handleKeepContradiction = async (pairs: Contradiction[], keepId: string) => {
    const settle = (list: Array<{ c: Contradiction; undoId?: string }>) => together((add) => {
      for (const { c, undoId } of list) add(`${c.itemA.title}» و «${c.itemB.title}`, () => dataApi.resolveContradiction(wid, { aId: c.itemA.id, bId: c.itemB.id, ...(undoId ? { action: 'unkeep', undoId } : { action: 'keep', keepId }) }));
    });
    const r = await settle(pairs.map((c) => ({ c })));
    if (!r || !pairs.length) return;
    showImpact(r.impact);
    const done = pairs;
    const undoIds = pairs.flatMap((c, i) => (r.acts[i].undoId ? [{ c, undoId: r.acts[i].undoId }] : []));
    // one side may be an assumption of «فکر» (decisions §۵۸): kept = «درست بود» (a fact), not kept = «غلط بود» (always one pair)
    const c = done[0];
    const lost = keepId === c.itemA.id ? c.itemB : c.itemA, kept = keepId === c.itemA.id ? c.itemA : c.itemB;
    // two truths: one tap, «واگرد» puts both back and opens the pair again (patterns.md §۴). With an assumption it is the assumption's
    // review, asked first in the panel like «درست بود» / «غلط بود» everywhere
    toast.show({ intent: 'success', message: lost.assumption ? 'تناقض حل شد؛ فرض «غلط بود» و در تاریخچه می‌ماند.' : kept.assumption ? 'تناقض حل شد؛ فرض «درست بود» و حالا در مبناست و جای آن یکی را گرفت.' : done.length > 1 ? `«${kept.title}» ماند؛ ${formatNumber(done.length)} مورد دیگر در تاریخچه است.` : `«${kept.title}» ماند؛ آن یکی در تاریخچه است.`,
      ...(undoIds.length ? { action: { label: 'واگرد', onClick: () => {
        void settle([...undoIds].reverse()).then((u) => { if (u) showImpact(u.impact); });
      } } } : {}) });
  };
  /** both claims hold: move one claim to another node */
  // a move, so it is undone by moving back (patterns.md §۴): «واگرد» puts the claim in its section and opens the pair again
  const handleSeparateContradiction = async (c: Contradiction, moveId: string, nodeId: string) => {
    const from = (moveId === c.itemA.id ? c.itemA : c.itemB).nodeId;
    const key = pairKey(c.itemA.id, c.itemB.id);
    const had = (data?.pairJudgments ?? []).find((j) => j.key === key && !j.resolution);
    const r = await attempt(() => dataApi.resolveContradiction(wid, { aId: c.itemA.id, bId: c.itemB.id, action: 'separate', moveId, nodeId }));
    if (!r) return;
    patch((d) => ({ ...d, objects: r.objects, thoughts: r.thoughts ?? d.thoughts, relationships: r.relationships, pairJudgments: r.pairJudgments, stale: r.stale }));
    showImpact(r.impact);
    toast.show({ intent: 'success', message: r.exception ? 'خط قرمز در این بخش و زیربخش‌هایش اعمال نمی‌شود؛ در بخش‌های دیگر می‌ماند.' : 'بخش‌ها جدا شد؛ دامنهٔ هر مورد از جای تازه‌اش پیروی می‌کند.', duration: 10000, action: { label: 'واگرد', onClick: () => {
      void attempt(() => dataApi.resolveContradiction(wid, { aId: c.itemA.id, bId: c.itemB.id, action: 'unseparate', moveId, nodeId: from, ...(r.exception?.added ? { removeException: true } : {}), ...(had ? { previous: { conflict: had.conflict, reason: had.reason } } : {}) })).then((u) => {
        if (u) patch((d) => ({ ...d, objects: u.objects, thoughts: u.thoughts ?? d.thoughts, relationships: u.relationships, pairJudgments: u.pairJudgments, stale: u.stale }));
      });
    } } });
  };

  // semantic contradictions (needs the platform's judge model). The judge NEVER runs because a workspace was opened, built or
  // reset: only (a) after an object of a candidate pair changed in this session and has no fresh judgement (settle first),
  // or (b) from the «بررسی تناقض» button. Policy and the pure rules: src/core/judgePolicy.ts
  const baselineRef = useRef<{ wid: string; versions: VersionBaseline } | null>(null);
  const [judging, setJudging] = useState(false);
  const [judgedToday, setJudgedToday] = useState<number | null>(null);
  const canJudge = !!data && ai.judgmentsAvailable;
  const refreshJudged = () => { dataApi.usage(wid).then((u) => setJudgedToday(u.judgmentsToday)).catch(() => { /* the meter is optional */ }); };
  const runJudge = async (objectIds?: string[]) => {
    setJudging(true);
    try {
      const r = await dataApi.judgeContradictions(wid, objectIds);
      patch((d) => ({ ...d, pairJudgments: r.pairJudgments, ledger: r.ledger }));
      refreshJudged();
      return r;
    } finally { setJudging(false); }
  };
  const handleCheckContradictions = async () => {
    try {
      const r = await runJudge();
      toast.show({ intent: 'success', message: r.judged ? `${formatNumber(r.judged)} جفت بررسی شد.${r.limited ? ' به سقف امروز رسیدی؛ بقیه فردا.' : ''}` : 'جفت تازه‌ای برای بررسی نبود.' });
    } catch (e) { toast.show({ intent: 'danger', message: e instanceof Error ? e.message : 'بررسی تناقض انجام نشد. دوباره امتحان کن.' }); }
  };
  const changedSig = (() => {
    if (!data || !canJudge) return '';
    if (!baselineRef.current || baselineRef.current.wid !== data.workspace.id) return '';
    return pairsAfterChange(data.objects, data.pairJudgments, baselineRef.current.versions, data.relationships, data.nodes).map((p) => `${p.key}@${p.a.version}.${p.b.version}`).join(',');
  })();
  useEffect(() => {
    if (!data) { baselineRef.current = null; return; }
    if (!baselineRef.current || baselineRef.current.wid !== data.workspace.id) baselineRef.current = { wid: data.workspace.id, versions: baselineOf(data.objects) };
  }, [data]);
  useEffect(() => {
    if (!changedSig || !baselineRef.current) return;
    const ids = [...changedSince(data!.objects, baselineRef.current.versions)];
    const timer = setTimeout(() => { void runJudge(ids).catch(() => { /* optional: the rule-based checks still run */ }); }, JUDGE_SETTLE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changedSig]);
  useEffect(() => { if (canJudge) refreshJudged(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [canJudge, wid]);
  return { reachOfChange, handleCanvasMove, handleCanvasConnect, handleFreeNoteCreate, handleFreeNotesCreate, handleCanvasActions, confirmMany, handleNoteToKnowledge, handleAutoLayout, handleApproveDraft, handleRejectDraft, handleAcceptReview, handleDecideTogether, setStatus, handleArchiveContext, handleKeepContradiction, handleSeparateContradiction, judging, judgedToday, canJudge, handleCheckContradictions };
}
