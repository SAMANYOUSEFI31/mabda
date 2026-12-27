/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { tehranDayPlus } from '../../core/tehranDate';
import { formatJalaliDate } from '../../ui';
import { labelOf } from '../../core/nodeTree';
import { lastLookAt, nextLookDays, tooEarlyWaitDays } from '../../core/assumptions';
import type { ExpectationVerdict } from '../../types';
import type { UpkeepItem } from '../../core/upkeep';
import { contradictionGroups } from '../../core/contradictionGroups';
import { dataApi } from '../../services/dataApi';
import { expectationRows, metricLabel, monitorsDue } from '../../core/metrics';
import { setPendingMonitorLink } from '../../components/metrics/Monitor';
import { markAddSwitchable } from '../../core/addRequest';
import { homeActions, homeSections } from '../../core/homeActions';
import { track } from '../../services/usage';
import { useEffect, useMemo, useState } from 'react';
import { visibleFeatures } from '../../core/visibleFeatures';
import type { AppCoreScope } from '../shell/useAppCore';
import type { UsageCountersScope } from '../shell/useUsageCounters';
import type { ThinkingItemsScope } from '../thinking/useThinkingItems';
import type { KnowledgeScope } from '../knowledge/useKnowledge';
import type { SearchAndFocusScope } from '../shell/useSearchAndFocus';

export type HomeScope = ReturnType<typeof useHome>;

export function useHome(p: AppCoreScope & UsageCountersScope & ThinkingItemsScope & KnowledgeScope & SearchAndFocusScope) {
  const { aiRequest, attentionGaps, attempt, contradictions, currentWorkspace, data, dueAssumptions, dueDecisions, handleAssumptionWork, handleReviewAssumption, handlePatchObject, isPacksOpen, nodes, openContext, patch, openReviews, openStale, savedPackCount, setSavedPackCount, thinking, toast, upkeep, waiting, wid, workspaceContexts } = p;
  // ── home: what is worth doing now (three things) and which level-2 features have something in them ──
  const savedPacksWid = currentWorkspace?.id;
  useEffect(() => {
    if (!savedPacksWid) return;
    dataApi.listSavedPacks(savedPacksWid).then((r) => setSavedPackCount(r.packs.length)).catch(() => setSavedPackCount(0));
  }, [savedPacksWid, isPacksOpen, aiRequest]);
  const vf = visibleFeatures({
    now: new Date(), changes: data?.changes ?? [], relationships: data?.relationships ?? [], contradictions: contradictionGroups(contradictions).length,
    metrics: (data?.metrics ?? []).filter((m) => !m.archived).length, savedPacks: savedPackCount, proposed: workspaceContexts.filter((o) => o.status === 'Proposed').length,
    confirmed: workspaceContexts.filter((o) => o.status === 'Confirmed').length,
  });
  const homeInput = useMemo(() => ({
    now: new Date(),
    stale: openStale.map((x) => ({ deliverableId: x.deliverableId, reasons: x.reasons })),
    deliverables: (data?.deliverables ?? []).map((d) => ({ id: d.id, title: d.title, createdAt: d.createdAt })),
    contradictions: contradictionGroups(contradictions).map((g) => ({ id: g.id, titles: g.members.map((o) => o.title) })),
    // THE «قدیمی» (decisionGraph.needsReview), the same list «فکر» shows and the margin counts; samples are never hers to review
    reviews: [...openReviews.entries()].filter(([id]) => workspaceContexts.some((o) => o.id === id && !o.sample)).map(([id, need]) => ({ id, title: workspaceContexts.find((o) => o.id === id)?.title ?? id, because: [...new Set(need.changedDependencies.map((d) => workspaceContexts.find((o) => o.id === d.id)?.title ?? d.id))], ...(need.marked?.reason ? { reason: need.marked.reason } : {}) })),
    proposedCount: workspaceContexts.filter((o) => o.status === 'Proposed' && !o.sample).length,
    expired: upkeep.filter((u) => u.kind === 'expired'),
    suggested: upkeep.filter((u) => u.kind === 'suggested').map((u) => ({ objectId: u.id, title: u.title })),
    ...(() => { const d = workspaceContexts.filter((o) => o.status === 'Confirmed' && !!o.draft); return { draftCount: d.length, draftOne: d.length === 1 ? { id: d[0].id, title: d[0].title } : undefined }; })(),
    dueDecisions: dueDecisions.length,
    dueAssumptions: dueAssumptions.length,
    // «پایش»: the calm upkeep of a monitored truth (its cadence passed), and numbers not on a truth yet (she links them)
    monitors: monitorsDue(data?.metrics ?? [], data?.measurements ?? [], workspaceContexts, new Date()).map((d) => ({ objectId: d.object.id, title: metricLabel(d.metric, workspaceContexts), cadence: d.metric.cadence!, never: !d.last })),
    unlinked: upkeep.filter((u) => u.kind === 'unlinked').map((u) => ({ id: u.id, name: u.title })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [openStale, data?.deliverables, contradictions.length, openReviews, waiting, dueAssumptions.length, dueDecisions.length, workspaceContexts, thinking, upkeep, data?.metrics, data?.measurements]);
  const homePlan = useMemo(() => homeActions(homeInput), [homeInput]);
  // patterns.md §۸: «منتظر تو» › «چه چیزی کم است»
  const homeView = useMemo(() => homeSections(homeInput, attentionGaps), [homeInput, attentionGaps]);
  const [linkingMetricId, setLinkingMetricId] = useState('');
  /** the truths whose numbers are asked for together (a section's own, when Home was opened on it); empty = closed */
  const [monitorsOpen, setMonitorsOpen] = useState<string[]>([]);
  /** a NEW truth named after the number, carrying its history; she writes what is true and saves (Mabda never writes it for her) */
  const newLinkedTruth = (metricId: string) => {
    const m = (data?.metrics ?? []).find((x) => x.id === metricId);
    setLinkingMetricId('');
    if (!m) return;
    const at = new Date().toISOString();
    markAddSwitchable(false);
    setPendingMonitorLink(m.id);
    openContext({ id: '', workspaceId: wid, type: 'Fact', status: 'Confirmed', provenance: 'User Input', title: m.name, content: '', nodeId: '', version: 1, createdAt: at, updatedAt: at });
  };
  /** onto a truth she already has: the number and its history move there, and the truth opens with its monitor */
  const linkToTruth = async (metricId: string, objectId: string) => {
    const r = await attempt(() => dataApi.updateMetric(wid, metricId, { objectId }));
    if (!r) return;
    patch((d) => ({ ...d, metrics: r.metrics, measurements: r.measurements, ...(r.stale ? { stale: r.stale } : {}) }));
    setLinkingMetricId('');
    toast.show({ intent: 'success', message: 'عددها روی این مورد آمدند.' });
    const o = workspaceContexts.find((x) => x.id === objectId);
    if (o) openContext(o);
  };
  /** a question whose answer is a form of its own: the truth (its date, its number), the numbers together, or the truth a loose number goes on */
  const openUpkeep = (items: UpkeepItem[]) => {
    track('action.home-todo');
    const one = items[0];
    if (!one) return;
    if (one.kind === 'unlinked') setLinkingMetricId(one.id);
    // several numbers whose cadence came: their fields together (MetricQuickEntry), not one truth after another
    else if (one.kind === 'numbers' && items.length > 1) setMonitorsOpen(items.map((x) => x.id));
    else { const o = workspaceContexts.find((x) => x.id === one.id); if (o) openContext(o); }
  };
  const plusDays = (n: number) => tehranDayPlus(n); // calendar days in Tehran (core/tehranDate.ts)
  const metrics = data?.metrics ?? [];
  const measurements = data?.measurements ?? [];
  const expRows = useMemo(() => expectationRows(data?.objects ?? [], metrics, measurements, data?.changes ?? [], new Date()), [data?.objects, data?.metrics, data?.measurements, data?.changes]);
  const dueProps = {
    assumptions: dueAssumptions, decisions: dueDecisions, titleOfNode: (id: string) => labelOf(nodes, id, id),
    // an assumption is a thought (decisions §۵۸): its review is the same three ways everywhere (components/thinking/AssumptionActions)
    assumption: { onWork: handleAssumptionWork, onReview: handleReviewAssumption },
    // «هنوز زود است»: the next look comes when there can be new evidence (core/assumptions.ts tooEarlyWaitDays)
    onTooEarly: async (id: string) => {
      const o = (data?.objects ?? []).find((x) => x.id === id); if (!o) return false;
      const m = metrics.find((x) => x.id === o.record?.metricExpectation?.metricId);
      const days = tooEarlyWaitDays({ cadence: m?.cadence, decidedAt: lastLookAt(o, data?.changes ?? []), reviewOn: o.record?.reviewOn });
      const prevRecord = o.record;
      const nextDate = plusDays(days);
      const ok = !!(await handlePatchObject(id, { record: { ...(prevRecord ?? {}), reviewOn: nextDate }, reason: 'نگاه به عقب: هنوز زود است' }));
      if (ok) {
        toast.show({
          intent: 'info',
          message: `هنوز زود است: بازبینی بعدی ${formatJalaliDate(nextDate)}.`,
          duration: 10000,
          action: { label: 'واگرد', onClick: () => void handlePatchObject(id, { record: prevRecord ?? {}, reason: 'واگرد: هنوز زود است' }) },
        });
      }
      return ok;
    },
    onOutcome: async (id: string, text: string, verdict?: ExpectationVerdict, asObservation = false) => {
      const r = await attempt(() => dataApi.noteOutcome(wid, id, text, verdict, asObservation));
      if (r) { patch((d) => ({ ...d, changes: r.changes, ...(r.object ? { objects: [r.object, ...d.objects], relationships: r.relationships ?? d.relationships } : {}) })); toast.show({ intent: 'success', message: r.object ? 'نتیجه ثبت شد و مشاهده‌ای در مبنا ماند.' : 'نتیجه ثبت شد.' }); }
      return !!r;
    },
    expectations: expRows,
  };
  return { vf, homePlan, homeView, openUpkeep, metrics, measurements, expRows, dueProps, linkingMetricId, setLinkingMetricId, monitorsOpen, setMonitorsOpen, newLinkedTruth, linkToTruth };
}
