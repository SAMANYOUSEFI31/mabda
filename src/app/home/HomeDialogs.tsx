/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of home: linking an old number to a truth, the numbers whose cadence came, and the decisions whose look-back came. Each lazy dialog loads the first time it is opened. */

import { useEffect, useMemo, useState } from 'react';
import { monitorsDue } from '../../core/metrics';
import { MX } from '../../core/metricsText';
import { Button, Dialog } from '../../ui';
import { MetricQuickEntry } from '../../components/metrics/MetricQuickEntry';
import { DueItems } from '../../components/home/DueItems';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const LinkMetricDialog = lazyNamed(() => import('../../components/metrics/LinkMetricDialog'), 'LinkMetricDialog');

export type HomeDialogsProps = Pick<ReadyScope, 'linkToTruth' | 'linkingMetricId' | 'newLinkedTruth' | 'measurements' | 'metricHandlers' | 'metrics' | 'monitorsOpen' | 'setLinkingMetricId' | 'setMonitorsOpen' | 'dueOpen' | 'setDueOpen' | 'dueProps' | 'workspaceContexts' | 'nodes'>;

export function HomeDialogs({ linkToTruth, linkingMetricId, newLinkedTruth, measurements, metricHandlers, metrics, monitorsOpen, setLinkingMetricId, setMonitorsOpen, dueOpen, setDueOpen, dueProps, workspaceContexts, nodes }: HomeDialogsProps) {
  // the last answer recorded closes it: an empty dialog would only say «done» with nothing in it
  useEffect(() => { if (dueOpen && dueProps.decisions.length === 0) setDueOpen(false); }, [dueOpen, dueProps.decisions.length, setDueOpen]);
  // the numbers Home's row counted, fixed when it opens (a field must not vanish under her while she types the one before it)
  const due = useMemo(() => (monitorsOpen ? monitorsDue(metrics, measurements, workspaceContexts, new Date()).map((d) => d.metric) : []), [monitorsOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => setMonitorsOpen(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!monitorsOpen) { setDirty(false); setBusy(false); } }, [monitorsOpen]);
  return (
    <>
    <Deferred when={!!linkingMetricId}><LinkMetricDialog
      metric={metrics.find((m) => m.id === linkingMetricId) ?? null}
      metrics={metrics}
      objects={workspaceContexts}
      nodes={nodes}
      onClose={() => setLinkingMetricId('')}
      onLink={linkToTruth}
      onNew={newLinkedTruth}
    /></Deferred>
    {/* «ثبت عددها»: the row «عدد N حقیقت پایش‌شده هنوز ثبت نشده» opens exactly those fields (decisions.md §۷۴: the batch entry of the
        removed weekly review, now where the need is said). Recorded, it closes; a pasted table with unread lines stays open */}
    <Dialog open={monitorsOpen} onClose={busy ? undefined : close} dirty={dirty} size="md" activityKey="numbers" title="ثبت عددها" description={MX.thisWeekHint} footer={<Button variant="ghost" disabled={busy} data-cancel onClick={close}>بستن</Button>}>
      {monitorsOpen && <MetricQuickEntry
        heading={false}
        metrics={due}
        measurements={measurements}
        objects={workspaceContexts}
        onDirtyChange={setDirty}
        onBusyChange={setBusy}
        onSubmit={async (entries) => { const ok = await metricHandlers.onRecord(entries); if (ok) close(); return ok; }}
        onCsv={async (text) => { const r = await metricHandlers.onCsv(text); if (r && r.errors.length === 0) close(); return r; }}
      />}
    </Dialog>
    {/* «نتیجه چه شد؟»: the «نگه‌داری» row «N تصمیم موعد بازبینی دارد» opens exactly those decisions, where it was tapped (as «ثبت عددها»
        does); they had waited at the end of the page inside «جزئیات بیشتر» (decisions.md §۷۹) */}
    <Dialog open={dueOpen} onClose={() => setDueOpen(false)} size="md" title="بازبینی تصمیم‌ها" footer={<Button variant="ghost" data-cancel onClick={() => setDueOpen(false)}>بستن</Button>}>
      {dueOpen && <DueItems {...dueProps} assumptions={[]} heading={false} />}
    </Dialog>
    </>
  );
}
