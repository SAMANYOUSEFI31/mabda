/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TellHere } from '../../core/notStored';
import { clipWords } from '../../core/said';
import { nowDate } from '../../core/clock';
import { upkeepOf } from '../../core/upkeep';
import type { AboutTarget } from '../../core/thoughtAbout';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { ContextObject, ThoughtKind } from '../../types';
import { thoughtsDue, decisionsDue } from '../../core/assumptions';
import { dataApi } from '../../services/dataApi';
import { formatJalaliDate, formatNumber } from '../../ui';
import { labelOf } from '../../core/nodeTree';
import { livingRelations } from '../../core/openDecisions';
import { needsAnswer } from '../../core/answering';
import { answerToThought, asksFirst, observationOfThought } from '../../core/noteDraft';
import { thoughtItem } from '../../core/thinkingMarkers';
import { useMemo } from 'react';
import type { VerdictSaid } from '../../components/thinking/AssumptionActions';
import type { AppCoreScope } from '../shell/useAppCore';
import type { KnowledgeScope } from '../knowledge/useKnowledge';

export type ThinkingItemsScope = ReturnType<typeof useThinkingItems>;

export function useThinkingItems(p: AppCoreScope & Pick<KnowledgeScope, 'sayWentToTruth'>) {
  const { attempt, remember, together, data, nodes, openContext, sayWentToTruth, setAiRequest, toast, wid, workspaceContexts } = p;
  // ── thinking items (derived from note lines; src/core/thinkingMarkers.ts) ──
  const thinking = useMemo(() => (data?.thoughts ?? []).map(thoughtItem).filter((t): t is NoteThinkingItem => !!t), [data?.thoughts]);
  const handleConvertItem = async (item: NoteThinkingItem, type: ContextObject['type'], here?: TellHere) => {
    if (!item.id) return;
    const thought = (data?.thoughts ?? []).find((t) => t.id === item.id);
    if (thought && !needsAnswer(thought.kind) && asksFirst(type, thought)) { openContext({ ...observationOfThought(thought), type }, thought.nodeId); return; }
    // a question goes there by its answer, so the form opens on it, from every screen (§۱۷۲)
    if (thought && needsAnswer(thought.kind)) { openContext(answerToThought(thought), thought.nodeId); return; }
    const r = await attempt(() => dataApi.convertThinkingItem(wid, item.id!, type), undefined, here);
    if (!r) return;
    sayWentToTruth(r.object);
  };
  const handleReviseThought = async (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[], reviewBy?: string | null): Promise<boolean> => {
    if (!item.id) return false;
    // «دربارهٔ» after the fact (§۵۳ ۱۱): the durable link (thought_about), not the text, so the words she wrote stay hers
    let seen = (data?.thoughts ?? []).find((t) => t.id === item.id)?.updatedAt; // the thought as she saw it (409 if another tab changed it)
    const had = new Set([...(item.aboutObjectIds ?? []).map((id) => `object:${id}`), ...(item.aboutNodeIds ?? []).map((id) => `node:${id}`)]);
    if (about && (about.length !== had.size || about.some((t) => !had.has(`${t.kind}:${t.id}`)))) {
      const r = await attempt(() => dataApi.updateThoughtAbout(wid, item.id!, about.map((t) => ({ kind: t.kind, id: t.id }))));
      if (!r) return false;
      seen = r.thought.updatedAt;
    }
    remember({ kind: 'thought', id: item.id! });
    const prevNodeId = item.nodeId;
    const aboutEdited = Boolean(about && (about.length !== had.size || about.some((t) => !had.has(`${t.kind}:${t.id}`))));
    const nodeChanged = Boolean(nodeId) && nodeId !== prevNodeId;
    if (text !== item.text || nodeChanged || facets) {
      const r = await attempt(() => dataApi.reviseThought(wid, item.id!, text, seen, nodeChanged ? nodeId : undefined, facets));
      if (!r) return false;
      seen = r.thought.updatedAt;
    }
    if (kind !== item.kind) {
      const r = await attempt(() => dataApi.reclassifyThought(wid, item.id!, kind));
      if (!r) return false;
    }
    if (reviewBy !== undefined) {
      const r = await attempt(() => dataApi.setAssumptionWork(wid, item.id!, { reviewBy }));
      if (!r) return false;
    }
    if (nodeChanged && nodeId) {
      const id = item.id!;
      const dest = labelOf(nodes, nodeId, 'بخش دیگر');
      const otherEdited = text !== item.text || kind !== item.kind || aboutEdited || !!facets || reviewBy !== undefined;
      toast.show({
        intent: 'success',
        message: otherEdited ? `فکر به‌روز شد و به «${dest}» رفت.` : `فکر به «${dest}» رفت.`,
        duration: 10000,
        action: {
          label: 'واگرد',
          onClick: () => {
            void attempt(() => dataApi.reviseThought(wid, id, text, undefined, prevNodeId)).then((u) => {
              if (u) {
                toast.show({ intent: 'success', message: `برگشت به «${labelOf(nodes, prevNodeId, 'بخش قبلی')}».` });
              }
            });
          },
        },
      });
    } else {
      toast.show({ intent: 'success', message: 'فکر به‌روز شد.' });
    }
    return true;
  };
  /** what an open decision rests on (§۱۱۴); what she saw is sent with it, so a relation added elsewhere since is never dropped in silence */
  const handleSetThoughtRest = async (item: NoteThinkingItem, dependsOn: string[]): Promise<boolean> => {
    if (!item.id) return false;
    const seen = livingRelations(data?.relationships ?? [], data?.thoughts ?? []).filter((r) => r.type === 'depends_on' && r.sourceId === item.id).map((r) => r.targetId);
    const r = await attempt(() => dataApi.setThoughtDependencies(wid, item.id!, dependsOn, seen));
    if (!r) return false;
    return true;
  };
  const handleDeriveThought = async (item: NoteThinkingItem, text: string, kind: ThoughtKind | null): Promise<boolean> => {
    if (!item.id) return false;
    const r = await attempt(() => dataApi.deriveThought(wid, { parentIds: [item.id!], nodeId: item.nodeId, kind, text }));
    if (!r) return false;
    toast.show({ intent: 'success', message: 'فکر تازه ساخته شد؛ فکر قبلی دست نخورد.' });
    return true;
  };
  const handleSynthesizeThought = async (parentIds: string[], nodeId: string, kind: ThoughtKind | null, text: string): Promise<boolean> => {
    const r = await attempt(() => dataApi.deriveThought(wid, { parentIds, nodeId, kind, text }));
    if (!r) return false;
    toast.show({ intent: 'success', message: `از ${formatNumber(parentIds.length)} فکر، یک فکر تازه ساخته شد؛ فکرهای قبلی دست نخوردند.` });
    return true;
  };
  const startThoughtAi = (ids: string[]) => {
    const selected = thinking.filter((t) => t.id && ids.includes(t.id));
    if (!selected.length) return;
    setAiRequest({
      scopeNodeId: '',
      kind: 'audit',
      request: selected.some((t) => t.kind === 'assumption')
        ? 'این فکرهای تأییدنشده را با دانش تأییدشدهٔ مرتبط بسنج و فرض‌هایشان را به چالش بکش؛ چه چیزی پشتوانه یا خلافشان است؟'
        : 'این فکرهای تأییدنشده را با دانش تأییدشدهٔ مرتبط بررسی و مقایسه کن؛ چه ابهام یا ناسازگاری‌ای دارند؟',
      thoughtIds: selected.flatMap((t) => t.id ? [t.id] : []),
    });
  };
  /** «کنار گذاشتن»: open thoughts leave «فکر» without becoming anything; kept in history, back with «واگرد». Several at once are one act, there and back (§۱۵۴) */
  const handleSetAsideThoughts = async (items: NoteThinkingItem[]): Promise<boolean> => {
    const gone = items.flatMap((t) => (t.id ? [{ id: t.id, name: clipWords(t.text, 60) }] : []));
    if (!gone.length || !(await together((add) => { for (const t of gone) add(t.name, () => dataApi.setAsideThought(wid, t.id)); }))) return false;
    toast.show({
      intent: 'success', duration: 10000,
      message: gone.length === 1 ? 'کنار گذاشته شد؛ در «فکرهای بسته» می‌ماند.' : `${formatNumber(gone.length)} فکر کنار گذاشته شد؛ در «فکرهای بسته» می‌مانند.`,
      action: { label: 'واگرد', onClick: () => { void together((add) => { for (const t of gone) add(t.name, () => dataApi.reopenThought(wid, t.id)); }); } },
    });
    return true;
  };
  /** «نگه داشتن به‌عنوان یادداشت»: its words stay as a note of the same section and the thought closes; «واگرد» takes both back (§۱۱۰) */
  const handleKeepAsNote = async (item: NoteThinkingItem) => {
    if (!item.id) return;
    const id = item.id;
    const r = await attempt(() => dataApi.keepThoughtAsNote(wid, id));
    if (!r) return;
    toast.show({ intent: 'success', message: 'حالا در «یادداشت‌ها» است.', duration: 10000, action: { label: 'واگرد', onClick: () => {
      if (r.note.id === id) void attempt(() => dataApi.reopenThought(wid, id));
      else void together((add) => { add('فکر', () => dataApi.reopenThought(wid, id)); add('یادداشت', () => dataApi.deleteNote(wid, r.note.id)); });
    } } });
  };
  /** a closed thought she wants back (from «فکرهای بسته»): open again, as it was */
  const handleReopenThought = async (item: NoteThinkingItem) => {
    if (!item.id) return;
    const r = await attempt(() => dataApi.reopenThought(wid, item.id!));
    if (!r) return;
    toast.show({ intent: 'success', message: 'دوباره باز شد و در «فکرهای باز» است.' });
  };
  const handleSplitNote = async (noteId: string) => {
    const r = await attempt(() => dataApi.splitNote(wid, noteId));
    if (!r) return;
    toast.show({ intent: 'success', message: `${formatNumber(r.created.length)} بخش ساخته شد؛ یادداشت اصلی همان‌جا ماند.` });
  };
  // ── an assumption: two states and a three-way review, all in «فکر» (decisions §۵۸) ──
  const handleAssumptionWork = async (thoughtId: string, input: { working?: boolean; reviewBy?: string | null }): Promise<boolean> => {
    const r = await attempt(() => dataApi.setAssumptionWork(wid, thoughtId, input));
    if (!r) return false;
    toast.show({ intent: 'success', message: input.working === true
      ? 'رویش کار می‌کنی؛ در «فکر» می‌ماند و در درخواست‌ها به‌عنوان فرض می‌رود.'
      : input.working === false ? 'دوباره یک فرض ساده است و در درخواست‌ها نمی‌رود.' : input.reviewBy ? 'تاریخ بازبینی ثبت شد.' : 'تاریخ بازبینی برداشته شد.' });
    return true;
  };
  const handleReviewAssumption = async (thoughtId: string, verdict: 'right' | 'wrong' | 'later', said: VerdictSaid = {}, here?: TellHere): Promise<boolean> => {
    const prevReviewBy = (data?.thoughts ?? []).find((t) => t.id === thoughtId)?.reviewBy ?? null;
    const r = await attempt(() => dataApi.reviewAssumption(wid, thoughtId, { verdict, ...(said.note?.trim() ? { note: said.note.trim() } : {}), ...(said.nodeId ? { nodeId: said.nodeId } : {}) }), undefined, here);
    if (!r) return false;
    if (verdict === 'later') {
      toast.show({
        intent: 'info',
        message: `هنوز زود است: بازبینی بعدی ${r.thought.reviewBy ? formatJalaliDate(r.thought.reviewBy) : 'بعداً'}.`,
        duration: 10000,
        action: { label: 'واگرد', onClick: () => void handleAssumptionWork(thoughtId, { reviewBy: prevReviewBy }) },
      });
    } else {
      toast.show({ intent: 'success', message: verdict === 'right' ? 'درست بود: حالا در «مبنا» است.' : 'غلط بود: فرض بسته شد و در تاریخچه می‌ماند.' });
    }
    return true;
  };
  // due: thoughts whose day has come, of any kind (core/assumptions.ts; decisions §۱۲۴), and decisions that ask «نتیجه چه شد؟»
  const dueThoughts = useMemo(() => thoughtsDue(data?.thoughts ?? [], nowDate()), [data?.thoughts]);
  const dueDecisions = useMemo(() => decisionsDue(data?.objects ?? [], data?.changes ?? [], nowDate()), [data?.objects, data?.changes]);
  /** what a date or a loose number asks: one list for Home and for every «منتظر تو (N)» (§۱۱۴) */
  const upkeep = useMemo(() => upkeepOf({ objects: workspaceContexts, dueDecisions, metrics: data?.metrics ?? [], measurements: data?.measurements ?? [], now: nowDate() }), [workspaceContexts, dueDecisions, data?.metrics, data?.measurements]);
  return { thinking, handleSetAsideThoughts, handleKeepAsNote, handleReopenThought, handleAssumptionWork, handleReviewAssumption, handleConvertItem, handleSetThoughtRest, handleReviseThought, handleDeriveThought, handleSynthesizeThought, startThoughtAi, handleSplitNote, dueThoughts, dueDecisions, upkeep };
}
