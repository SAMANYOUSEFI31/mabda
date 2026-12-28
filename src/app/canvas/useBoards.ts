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
  const { ai, attempt, data, deliverables, openContext, patch, reload, showImpact, showNow, toast, wid, workspaceContexts } = p;
  /** what a new text for this item would leave behind, for the question asked before it */
  const reachOfChange = (id: string) => ({
    items: wouldAsk(id, data?.objects ?? [], data?.relationships ?? [], data?.changes ?? []).map((x) => data!.objects.find((o) => o.id === x)!.title),
    outputs: outputsUsing(id, deliverables),
  });
  // ── boards: every action returns the pieces of state it touched ──
  const applyBundle = (r: CanvasBundle) => patch((d) => ({ ...d, objects: r.objects, relationships: r.relationships, changes: r.changes, notes: r.notes, thoughts: r.thoughts, stale: r.stale, canvas: r.canvas }));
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
  const handleFreeNoteMove = (id: string, x: number, y: number) => {
    patch((d) => ({ ...d, canvas: { ...d.canvas, free: d.canvas.free.map((i) => (i.itemRef === `note:${id}` ? { ...i, x, y } : i)) } }));
    void attempt(() => dataApi.freeNoteMove(wid, id, x, y));
  };
  const handlePlaceObject = async (id: string, x: number, y: number) => {
    patch((d) => ({ ...d, canvas: { ...d.canvas, free: d.canvas.free.some((i) => i.itemRef === `obj:${id}`) ? d.canvas.free.map((i) => (i.itemRef === `obj:${id}` ? { ...i, x, y } : i)) : [...d.canvas.free, { itemRef: `obj:${id}`, x, y }] } }));
    const r = await attempt(() => dataApi.freeObjectPlace(wid, id, x, y));
    // only THIS card's entry from the answer: the whole board in it is a snapshot from before the other moves still on their way
    // (a section moved or tidied sends many at once), and laying it over them put those cards back where they were
    const mine = r?.canvas.free.find((i) => i.itemRef === `obj:${id}`);
    if (mine) patch((d) => ({ ...d, canvas: { ...d.canvas, free: d.canvas.free.map((i) => (i.itemRef === mine.itemRef ? mine : i)) } }));
    return !!r;
  };
  const handleUnplaceObject = async (id: string) => {
    const r = await attempt(() => dataApi.freeObjectRemove(wid, id));
    if (r) patch((d) => ({ ...d, canvas: r.canvas }));
    return !!r;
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
    toast.show({ intent: 'success', message: `«${made.title}» به مبنا رفت.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.undoCreate(wid, made.id)).then((u) => { if (u) { patch((d) => ({ ...d, objects: u.objects, relationships: u.relationships, thoughts: u.thoughts, changes: u.changes, stale: u.stale, canvas: { ...d.canvas, free: d.canvas.free.filter((i) => i.itemRef !== `obj:${made.id}`) } })); toast.show({ intent: 'success', message: 'برگشت.' }); } }); } } });
  };
  const handleAutoLayout = async () => {
    const a = await attempt(() => dataApi.canvasReset(wid));
    const b = a && await attempt(() => dataApi.freeReset(wid));
    if (b) applyBundle(b);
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
  const handleSetDependencies = async (objectId: string, dependsOn: string[]) => {
    // what she saw is sent with it: a link added on another device since makes this a 409, never a silent drop
    const seen = livingRelations(data?.relationships ?? [], data?.thoughts ?? []).filter((x) => x.type === 'depends_on' && x.sourceId === objectId).map((x) => x.targetId);
    const r = await attempt(() => dataApi.setDependencies(wid, objectId, dependsOn, seen));
    if (r) patch((d) => ({ ...d, relationships: r.relationships, changes: r.changes, stale: r.stale }));
    return !!r;
  };
  /** «پذیرفتن بدون تغییر» / «هنوز درست است» — writes a review_accepted Change (and puts a stored «Needs Review» back to Confirmed):
   *  the one «قدیمی» state (decisionGraph.needsReview) disappears everywhere at once */
  const handleAcceptReview = async (objectId: string, quiet = false, seen = workspaceContexts.find((o) => o.id === objectId)?.updatedAt) => {
    const r = await attempt(() => dataApi.acceptReview(wid, objectId, seen));
    if (!r) return;
    patch((d) => ({ ...d, changes: r.changes, stale: r.stale, ...(r.object ? { objects: d.objects.map((o) => (o.id === r.object!.id ? r.object! : o)) } : {}) }));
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

  /**
   * «تأیید با هم» (ConcurrentDecisionDialog): one act for a concurrent unit. First the texts she rewrote there, then every member that
   * is not truth yet becomes truth (a proposal is confirmed, a stored «قدیمی» is accepted), and a confirmed member that was read
   * again beside the others' new text counts as looked at (else the edit would mark it «قدیمی» a moment after she read it). Each
   * step uses the copy it just got (no stale-version 409 between its own steps); the first failure stops and throws, the dialog
   * stays open, and pressing again finishes what is left (what was done stays done).
   */
  const handleDecideTogether = async (ids: string[], edits: Array<{ id: string; title: string; content: string }>) => {
    const fresh = new Map(workspaceContexts.map((o) => [o.id, o]));
    const statusBefore = new Map(workspaceContexts.map((o) => [o.id, stateOf(o)]));
    const put = (o: ContextObject) => { fresh.set(o.id, o); patch((d) => ({ ...d, objects: d.objects.map((x) => (x.id === o.id ? o : x)) })); };
    const must = async <T,>(fn: () => Promise<T>): Promise<T> => { const r = await attempt(fn); if (r === undefined) throw new Error('step failed'); return r; };
    // what really changes, in the order it is saved (the steps after it depend on that order: decisionGraph.togetherSteps)
    const edited = edits.filter((e) => { const o = fresh.get(e.id); return o && (o.title !== e.title || o.content !== e.content); }).map((e) => e.id);
    for (const e of edits) {
      const before = fresh.get(e.id);
      if (!before || !edited.includes(e.id)) continue;
      const r = await must(() => dataApi.updateObject(wid, e.id, { title: e.title, content: e.content, expectedUpdatedAt: before.updatedAt }));
      put(r.object);
      patch((d) => ({ ...d, stale: r.stale }));
    }
    // every member ends with a baseline after the last edit, whatever their order (decisionGraph.togetherSteps, tested)
    let confirmed = 0;
    for (const { id, step } of togetherSteps(ids, (x) => statusBefore.get(x), edited)) {
      if (step === 'edit') continue; // done above, in this same order
      const o = fresh.get(id);
      if (!o) continue;
      if (step === 'confirm') {
        const r = await must(() => dataApi.updateObject(wid, id, { status: 'Confirmed', expectedUpdatedAt: o.updatedAt }));
        put(r.object); confirmed++;
        patch((d) => ({ ...d, stale: r.stale, ...(r.thoughts ? { thoughts: r.thoughts } : {}) }));
      } else {
        const r = await must(() => dataApi.acceptReview(wid, id));
        if (r.object) put(r.object);
        if (statusBefore.get(id) === 'Needs Review') confirmed++;
        patch((d) => ({ ...d, changes: r.changes, stale: r.stale }));
      }
    }
    // the server's change log now holds every step (the edits' «نسخه‌ها», the confirmations): one quiet reload brings it whole
    void reload(wid);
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
    const undoIds: Array<{ c: Contradiction; undoId: string }> = [];
    let last: Awaited<ReturnType<typeof dataApi.resolveContradiction>> | null = null;
    for (const c of pairs) {
      const r = await attempt(() => dataApi.resolveContradiction(wid, { aId: c.itemA.id, bId: c.itemB.id, action: 'keep', keepId }));
      if (!r) break;
      last = r;
      if (r.undoId) undoIds.push({ c, undoId: r.undoId });
    }
    if (!last) return;
    const r = last;
    patch((d) => ({ ...d, objects: r.objects, thoughts: r.thoughts ?? d.thoughts, relationships: r.relationships, pairJudgments: r.pairJudgments, stale: r.stale }));
    showImpact(r.impact);
    const done = pairs.slice(0, Math.max(undoIds.length, 1));
    // one side may be an assumption of «فکر» (decisions §۵۸): kept = «درست بود» (a fact), not kept = «غلط بود» (always one pair)
    const c = done[0];
    const lost = keepId === c.itemA.id ? c.itemB : c.itemA, kept = keepId === c.itemA.id ? c.itemA : c.itemB;
    // two truths: one tap, «واگرد» puts both back and opens the pair again (patterns.md §۴). With an assumption it is the assumption's
    // review, asked first in the panel like «درست بود» / «غلط بود» everywhere
    toast.show({ intent: 'success', message: lost.assumption ? 'تناقض حل شد؛ فرض «غلط بود» و در تاریخچه می‌ماند.' : kept.assumption ? 'تناقض حل شد؛ فرض «درست بود» و حالا در مبناست و جای آن یکی را گرفت.' : done.length > 1 ? `«${kept.title}» ماند؛ ${formatNumber(done.length)} مورد دیگر در تاریخچه است.` : `«${kept.title}» ماند؛ آن یکی در تاریخچه است.`,
      ...(undoIds.length ? { action: { label: 'واگرد', onClick: () => {
        void (async () => {
          for (const { c: p, undoId } of [...undoIds].reverse()) {
            const u = await attempt(() => dataApi.resolveContradiction(wid, { aId: p.itemA.id, bId: p.itemB.id, action: 'unkeep', undoId }));
            if (!u) return;
            patch((d) => ({ ...d, objects: u.objects, thoughts: u.thoughts ?? d.thoughts, relationships: u.relationships, pairJudgments: u.pairJudgments, stale: u.stale }));
            showImpact(u.impact);
          }
        })();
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
    patch((d) => ({ ...d, objects: r.objects, thoughts: r.thoughts ?? d.thoughts, relationships: r.relationships, changes: r.changes, pairJudgments: r.pairJudgments, stale: r.stale }));
    showImpact(r.impact);
    toast.show({ intent: 'success', message: r.exception ? 'خط قرمز در این بخش و زیربخش‌هایش اعمال نمی‌شود؛ در بخش‌های دیگر می‌ماند.' : 'بخش‌ها جدا شد؛ دامنهٔ هر مورد از جای تازه‌اش پیروی می‌کند.', duration: 10000, action: { label: 'واگرد', onClick: () => {
      void attempt(() => dataApi.resolveContradiction(wid, { aId: c.itemA.id, bId: c.itemB.id, action: 'unseparate', moveId, nodeId: from, ...(r.exception?.added ? { removeException: true } : {}), ...(had ? { previous: { conflict: had.conflict, reason: had.reason } } : {}) })).then((u) => {
        if (u) patch((d) => ({ ...d, objects: u.objects, thoughts: u.thoughts ?? d.thoughts, relationships: u.relationships, changes: u.changes, pairJudgments: u.pairJudgments, stale: u.stale }));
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
  return { reachOfChange, handleCanvasMove, handleCanvasConnect, handleFreeNoteCreate, handleFreeNoteMove, handlePlaceObject, handleUnplaceObject, handleNoteToKnowledge, handleAutoLayout, handleApproveDraft, handleRejectDraft, handleSetDependencies, handleAcceptReview, handleDecideTogether, setStatus, handleArchiveContext, handleKeepContradiction, handleSeparateContradiction, judging, judgedToday, canJudge, handleCheckContradictions };
}
