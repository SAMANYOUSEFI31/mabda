/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { upkeepOf } from '../../core/upkeep';
import type { AboutTarget } from '../../core/thoughtAbout';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { ContextObject, Note, Thought, ThoughtKind } from '../../types';
import { thoughtsDue, decisionsDue } from '../../core/assumptions';
import { dataApi } from '../../services/dataApi';
import { formatJalaliDate, formatNumber } from '../../ui';
import { labelOf } from '../../core/nodeTree';
import { livingRelations } from '../../core/openDecisions';
import { observationOfThought } from '../../core/noteDraft';
import { thinkingSpace } from '../../core/thinkingSpace';
import { thoughtItem } from '../../core/thinkingMarkers';
import { useMemo } from 'react';
import type { AppCoreScope } from '../shell/useAppCore';
import type { KnowledgeScope } from '../knowledge/useKnowledge';

export type ThinkingItemsScope = ReturnType<typeof useThinkingItems>;

export function useThinkingItems(p: AppCoreScope & Pick<KnowledgeScope, 'sayWentToTruth'>) {
  const { attempt, data, nodes, openContext, patch, sayWentToTruth, setAiRequest, toast, wid, workspaceContexts } = p;
  // ── thinking items (derived from note lines; src/core/thinkingMarkers.ts) ──
  const thinking = useMemo(() => (data?.thoughts ?? []).map(thoughtItem).filter((t): t is NoteThinkingItem => !!t), [data?.thoughts]);
  const handleConvertItem = async (item: NoteThinkingItem, type: ContextObject['type']) => {
    if (!item.id) return;
    // an observation claims a day, and the thought may be about another one («دیروز دیدم…»): its form opens, filled in (§۹۸)
    const thought = type === 'Observation' ? (data?.thoughts ?? []).find((t) => t.id === item.id) : undefined;
    if (thought) { openContext(observationOfThought(thought), thought.nodeId); return; }
    const r = await attempt(() => dataApi.convertThinkingItem(wid, item.id!, type));
    if (!r) return;
    patch((d) => ({ ...d, objects: r.objects, relationships: r.relationships, thoughts: r.thoughts }));
    sayWentToTruth(r.object);
  };
  /** a changed thought, with the row it is kept in: its section follows the thought (§۱۰۶) */
  const taken = (r: { thought: Thought; note?: Note }) => <D extends { thoughts: Thought[]; notes: Note[] }>(d: D): D => ({ ...d, thoughts: d.thoughts.map((t) => (t.id === r.thought.id ? r.thought : t)), ...(r.note ? { notes: d.notes.map((n) => (n.id === r.note!.id ? r.note! : n)) } : {}) });
  const handleReviseThought = async (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[], reviewBy?: string | null): Promise<boolean> => {
    if (!item.id) return false;
    // «دربارهٔ» after the fact (§۵۳ ۱۱): the durable link (thought_about), not the text, so the words she wrote stay hers
    let seen = (data?.thoughts ?? []).find((t) => t.id === item.id)?.updatedAt; // the thought as she saw it (409 if another tab changed it)
    const had = new Set([...(item.aboutObjectIds ?? []).map((id) => `object:${id}`), ...(item.aboutNodeIds ?? []).map((id) => `node:${id}`)]);
    if (about && (about.length !== had.size || about.some((t) => !had.has(`${t.kind}:${t.id}`)))) {
      const r = await attempt(() => dataApi.updateThoughtAbout(wid, item.id!, about.map((t) => ({ kind: t.kind, id: t.id }))));
      if (!r) return false;
      seen = r.thought.updatedAt;
      patch((d) => ({ ...d, thoughts: d.thoughts.map((t) => t.id === item.id ? r.thought : t) }));
    }
    const prevNodeId = item.nodeId;
    const aboutEdited = Boolean(about && (about.length !== had.size || about.some((t) => !had.has(`${t.kind}:${t.id}`))));
    const nodeChanged = Boolean(nodeId) && nodeId !== prevNodeId;
    if (text !== item.text || nodeChanged || facets) {
      const r = await attempt(() => dataApi.reviseThought(wid, item.id!, text, seen, nodeChanged ? nodeId : undefined, facets));
      if (!r) return false;
      seen = r.thought.updatedAt;
      patch(taken(r));
    }
    if (kind !== item.kind) {
      const r = await attempt(() => dataApi.reclassifyThought(wid, item.id!, kind));
      if (!r) return false;
      patch(taken(r));
    }
    if (reviewBy !== undefined) {
      const r = await attempt(() => dataApi.setAssumptionWork(wid, item.id!, { reviewBy }));
      if (!r) return false;
      patch((d) => ({ ...d, thoughts: r.thoughts, stale: r.stale }));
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
                patch(taken(u));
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
    patch((d) => ({ ...d, relationships: r.relationships }));
    return true;
  };
  const handleDeriveThought = async (item: NoteThinkingItem, text: string, kind: ThoughtKind | null): Promise<boolean> => {
    if (!item.id) return false;
    const r = await attempt(() => dataApi.deriveThought(wid, { parentIds: [item.id!], nodeId: item.nodeId, kind, text }));
    if (!r) return false;
    patch((d) => ({ ...d, thoughts: [...d.thoughts, r.thought] }));
    toast.show({ intent: 'success', message: 'فکر تازه ساخته شد؛ فکر قبلی دست نخورد.' });
    return true;
  };
  const handleSynthesizeThought = async (parentIds: string[], nodeId: string, kind: ThoughtKind | null, text: string): Promise<boolean> => {
    const r = await attempt(() => dataApi.deriveThought(wid, { parentIds, nodeId, kind, text }));
    if (!r) return false;
    patch((d) => ({ ...d, thoughts: [...d.thoughts, r.thought] }));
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
  /** «کنار گذاشتن»: an open thought leaves «فکر» without becoming anything; kept in history, back with «واگرد» */
  const handleSetAsideThought = async (item: NoteThinkingItem) => {
    if (!item.id) return;
    const id = item.id;
    const r = await attempt(() => dataApi.setAsideThought(wid, id));
    if (!r) return;
    patch((d) => ({ ...d, relationships: r.relationships, thoughts: r.thoughts }));
    toast.show({ intent: 'success', message: 'کنار گذاشته شد؛ در «فکرهای بسته» می‌ماند.', duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.reopenThought(wid, id)).then((u) => { if (u) patch((d) => ({ ...d, relationships: u.relationships, thoughts: u.thoughts })); }); } } });
  };
  /** «نگه داشتن به‌عنوان یادداشت»: its words stay as a note of the same section and the thought closes; «واگرد» takes both back (§۱۱۰) */
  const handleKeepAsNote = async (item: NoteThinkingItem) => {
    if (!item.id) return;
    const id = item.id;
    const r = await attempt(() => dataApi.keepThoughtAsNote(wid, id));
    if (!r) return;
    patch((d) => ({ ...d, notes: [r.note, ...d.notes], thoughts: r.thoughts }));
    toast.show({ intent: 'success', message: 'حالا در «یادداشت‌ها» است.', duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(async () => { const back = await dataApi.reopenThought(wid, id); await dataApi.deleteNote(wid, r.note.id); return back; }).then((u) => { if (u) patch((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== r.note.id), relationships: u.relationships, thoughts: u.thoughts })); }); } } });
  };
  /** a closed thought she wants back (from «فکرهای بسته»): open again, as it was */
  const handleReopenThought = async (item: NoteThinkingItem) => {
    if (!item.id) return;
    const r = await attempt(() => dataApi.reopenThought(wid, item.id!));
    if (!r) return;
    patch((d) => ({ ...d, relationships: r.relationships, thoughts: r.thoughts }));
    toast.show({ intent: 'success', message: 'دوباره باز شد و در «فکرهای باز» است.' });
  };
  const handleSplitNote = async (noteId: string) => {
    const r = await attempt(() => dataApi.splitNote(wid, noteId));
    if (!r) return;
    patch((d) => ({ ...d, nodes: r.nodes, notes: r.notes, thoughts: r.thoughts }));
    toast.show({ intent: 'success', message: `${formatNumber(r.created.length)} بخش ساخته شد؛ یادداشت اصلی همان‌جا ماند.` });
  };
  // ── an assumption: two states and a three-way review, all in «فکر» (decisions §۵۸) ──
  const handleAssumptionWork = async (thoughtId: string, input: { working?: boolean; reviewBy?: string | null }): Promise<boolean> => {
    const r = await attempt(() => dataApi.setAssumptionWork(wid, thoughtId, input));
    if (!r) return false;
    patch((d) => ({ ...d, thoughts: r.thoughts, stale: r.stale }));
    toast.show({ intent: 'success', message: input.working === true
      ? 'رویش کار می‌کنی؛ در «فکر» می‌ماند و در درخواست‌ها به‌عنوان فرض می‌رود.'
      : input.working === false ? 'دوباره یک فرض ساده است و در درخواست‌ها نمی‌رود.' : input.reviewBy ? 'تاریخ بازبینی ثبت شد.' : 'تاریخ بازبینی برداشته شد.' });
    return true;
  };
  const handleReviewAssumption = async (thoughtId: string, verdict: 'right' | 'wrong' | 'later', note?: string): Promise<boolean> => {
    const prevReviewBy = (data?.thoughts ?? []).find((t) => t.id === thoughtId)?.reviewBy ?? null;
    const r = await attempt(() => dataApi.reviewAssumption(wid, thoughtId, { verdict, ...(note?.trim() ? { note: note.trim() } : {}) }));
    if (!r) return false;
    patch((d) => ({ ...d, objects: r.objects, relationships: r.relationships, thoughts: r.thoughts, changes: r.changes, stale: r.stale }));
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
  const dueThoughts = useMemo(() => thoughtsDue(data?.thoughts ?? [], new Date()), [data?.thoughts]);
  const dueDecisions = useMemo(() => decisionsDue(data?.objects ?? [], data?.changes ?? [], new Date()), [data?.objects, data?.changes]);
  /** what a date or a loose number asks: one list for Home and for every «منتظر تو (N)» (§۱۱۴) */
  const upkeep = useMemo(() => upkeepOf({ objects: workspaceContexts, dueDecisions, metrics: data?.metrics ?? [], measurements: data?.measurements ?? [], now: new Date() }), [workspaceContexts, dueDecisions, data?.metrics, data?.measurements]);
  return { thinking, handleSetAsideThought, handleKeepAsNote, handleReopenThought, handleAssumptionWork, handleReviewAssumption, handleConvertItem, handleSetThoughtRest, handleReviseThought, handleDeriveThought, handleSynthesizeThought, startThoughtAi, handleSplitNote, dueThoughts, dueDecisions, upkeep };
}
