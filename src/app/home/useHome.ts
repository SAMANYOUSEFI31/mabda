/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { tehranDayPlus } from '../../core/tehranDate';
import { formatJalaliDate } from '../../ui';
import { isExpired } from '../../core/validity';
import { labelOf } from '../../core/nodeTree';
import { lastLookAt, nextLookDays, tooEarlyWaitDays } from '../../core/assumptions';
import type { ExpectationVerdict } from '../../types';
import type { HomeAction } from '../../core/homeActions';
import { contradictionGroups } from '../../core/contradictionGroups';
import { conflictPartners, reviewsOutsideConflict } from '../../core/displayState';
import { spaceCounter } from '../../core/thinkingSpace';
import { dataApi } from '../../services/dataApi';
import { expectationRows, metricLabel, monitorsDue, unlinkedMetrics } from '../../core/metrics';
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
  const { aiRequest, attentionGaps, attempt, contradictions, currentWorkspace, data, dueAssumptions, dueDecisions, handleAssumptionWork, handleReviewAssumption, handlePatchObject, isPacksOpen, nodes, openContext, openThinkingSpace, patch, revealWhenThere, reviewNeeds, savedPackCount, setActiveTab, setFocusAsset, setHomeAllOpen, setSavedPackCount, stale, thinking, toast, waiting, wid, workspaceContexts } = p;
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
    stale: stale.map((x) => ({ deliverableId: x.deliverableId, reasons: x.reasons })),
    deliverables: (data?.deliverables ?? []).map((d) => ({ id: d.id, title: d.title, createdAt: d.createdAt })),
    contradictions: contradictionGroups(contradictions).map((g) => ({ id: g.id, titles: g.members.map((o) => o.title) })),
    // THE «قدیمی» (decisionGraph.needsReview), the same list «فکر» shows and the margin counts; samples are never hers to review
    reviews: [...reviewsOutsideConflict(reviewNeeds, conflictPartners(workspaceContexts, contradictions)).entries()].filter(([id]) => workspaceContexts.some((o) => o.id === id && !o.sample)).map(([id, need]) => ({ id, title: workspaceContexts.find((o) => o.id === id)?.title ?? id, because: [...new Set(need.changedDependencies.map((d) => workspaceContexts.find((o) => o.id === d.id)?.title ?? d.id))], ...(need.marked?.reason ? { reason: need.marked.reason } : {}) })),
    proposedCount: workspaceContexts.filter((o) => o.status === 'Proposed' && !o.sample).length,
    // every truth whose «معتبر تا» has passed, whatever mark it carried: one stored «Needs Review» is «گذشته» too (displayState) and
    // `needsReview` skips it, so read as Confirmed only it vanished from Home with no word
    expired: workspaceContexts.filter((o) => (o.status === 'Confirmed' || o.status === 'Needs Review') && !o.sample && isExpired(o, new Date())).map((o) => ({ id: o.id, title: o.title })),
    ...(() => { const d = workspaceContexts.filter((o) => o.status === 'Confirmed' && !!o.draft); return { draftCount: d.length, draftOne: d.length === 1 ? { id: d[0].id, title: d[0].title } : undefined }; })(),
    dueDecisions: dueDecisions.length,
    dueAssumptions: dueAssumptions.length,
    // the thinking space's own count, so the line says what «باز کردن» lists (it counted resolved ones too: `thinking` holds all)
    openThinking: (() => { const c = spaceCounter({ objects: workspaceContexts, notes: data?.notes ?? [], thoughts: thinking, nodes, reviews: reviewNeeds })(); return c.question + c.open_decision; })(),
    // «پایش»: the calm upkeep of a monitored truth (its cadence passed), and numbers not on a truth yet (she links them)
    monitors: monitorsDue(data?.metrics ?? [], data?.measurements ?? [], workspaceContexts, new Date()).map((d) => ({ objectId: d.object.id, title: metricLabel(d.metric, workspaceContexts), cadence: d.metric.cadence!, never: !d.last })),
    unlinked: unlinkedMetrics(data?.metrics ?? []).map((m) => ({ id: m.id, name: m.name })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [stale, data?.deliverables, contradictions.length, reviewNeeds, waiting, dueAssumptions.length, dueDecisions.length, workspaceContexts, thinking, data?.metrics, data?.measurements]);
  const homePlan = useMemo(() => homeActions(homeInput), [homeInput]);
  // patterns.md §۸: «منتظر تو» › «چه چیزی کم است» › «قدیمی‌شده‌ها»
  const homeView = useMemo(() => homeSections(homeInput, attentionGaps), [homeInput, attentionGaps]);
  const [linkingMetricId, setLinkingMetricId] = useState('');
  const [monitorsOpen, setMonitorsOpen] = useState(false);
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
    toast.show({ intent: 'success', message: 'عددها روی این حقیقت آمدند.' });
    const o = workspaceContexts.find((x) => x.id === objectId);
    if (o) openContext(o);
  };
  const handleHomeAct = (a: HomeAction) => {
    track('action.home-todo');
    const reveal = (id: string) => { setHomeAllOpen(true); revealWhenThere(id); };
    const t = a.target;
    if (t.type === 'asset') { setActiveTab('assets'); setFocusAsset({ id: t.id, n: Date.now() }); }
    else if (t.type === 'object') { const o = workspaceContexts.find((x) => x.id === t.id); if (o) openContext(o); }
    // «وصل کردن»: a truth she already has first, or a new one with the number's name (LinkMetricDialog)
    else if (t.type === 'link-metric') setLinkingMetricId(t.id);
    // several numbers whose cadence came: their fields together (MetricQuickEntry), not one truth after another
    else if (t.type === 'monitors') setMonitorsOpen(true);
    // a proposal, a contradiction and a due assumption are decided in «فکر» («منتظر تو»): Home points there, it does not hold a
    // second, thinner copy of them (one thing, one place; the copy had no options, no selection and no assumption review)
    // a line about one group of «منتظر تو» lands on that group (the page holds the others too, above or below it)
    else if (t.type === 'contradictions') openThinkingSpace(undefined, ['waiting']);
    else if (t.type === 'reviews') { openThinkingSpace(undefined, ['waiting']); revealWhenThere('thinking-reviews'); }
    else if (t.type === 'proposals') { openThinkingSpace(undefined, ['waiting']); revealWhenThere('thinking-proposals'); }
    // the list she lands on holds what the line counted: «N سؤال یا تصمیم باز» opens those two kinds; «N تغییر» and «N فرض
    // موعد بازبینی دارد» what waits for her (a due assumption is reviewed in «منتظر تو»)
    else if (t.type === 'thinking') { openThinkingSpace(undefined, a.kind === 'drafts' || a.kind === 'due-assumptions' ? ['waiting'] : ['question', 'open_decision']); if (a.kind === 'drafts') revealWhenThere('thinking-drafts'); else if (a.kind === 'due-assumptions') revealWhenThere('thinking-due'); }
    // «N تصمیم موعد بازبینی دارد»: a decision's «نتیجه چه شد؟» is only on Home (DueItems)
    else reveal('due-items');
  };
  const plusDays = (n: number) => tehranDayPlus(n); // calendar days in Tehran (core/tehranDate.ts)
  const metrics = data?.metrics ?? [];
  const measurements = data?.measurements ?? [];
  const expRows = useMemo(() => expectationRows(data?.objects ?? [], metrics, measurements, data?.changes ?? [], new Date()), [data?.objects, data?.metrics, data?.measurements, data?.changes]);
  const dueProps = {
    assumptions: dueAssumptions, decisions: dueDecisions, titleOfNode: (id: string) => labelOf(nodes, id, id),
    // an assumption is a thought (decisions.md §۵۸): its review is the same three ways everywhere (components/thinking/AssumptionActions)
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
    onOutcome: async (id: string, text: string, verdict?: ExpectationVerdict) => {
      const r = await attempt(() => dataApi.noteOutcome(wid, id, text, verdict));
      if (r) { patch((d) => ({ ...d, changes: r.changes })); toast.show({ intent: 'success', message: 'نتیجه ثبت شد.' }); }
      return !!r;
    },
    expectations: expRows,
  };
  return { vf, homePlan, homeView, handleHomeAct, metrics, measurements, expRows, dueProps, linkingMetricId, setLinkingMetricId, monitorsOpen, setMonitorsOpen, newLinkedTruth, linkToTruth };
}
