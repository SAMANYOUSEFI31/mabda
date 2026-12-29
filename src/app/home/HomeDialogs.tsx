/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of home: linking an old number to a truth, and the numbers whose cadence came. Each lazy dialog loads the first time it is opened. */

import { nowDate } from '../../core/clock';
import { useEffect, useMemo, useState } from 'react';
import { monitorsDue } from '../../core/metrics';
import { MX } from '../../core/metricsText';
import { Button, Dialog } from '../../ui';
import { MetricQuickEntry } from '../../components/metrics/MetricQuickEntry';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const LinkMetricDialog = lazyNamed(() => import('../../components/metrics/LinkMetricDialog'), 'LinkMetricDialog');

export type HomeDialogsProps = Pick<ReadyScope, 'linkToTruth' | 'linkingMetricId' | 'newLinkedTruth' | 'measurements' | 'metricHandlers' | 'metrics' | 'monitorsOpen' | 'setLinkingMetricId' | 'setMonitorsOpen' | 'workspaceContexts' | 'nodes'>;

export function HomeDialogs({ linkToTruth, linkingMetricId, newLinkedTruth, measurements, metricHandlers, metrics, monitorsOpen, setLinkingMetricId, setMonitorsOpen, workspaceContexts, nodes }: HomeDialogsProps) {
  const isOpen = monitorsOpen.length > 0;
  // the numbers Home's row counted, fixed when it opens (a field must not vanish under her while she types the one before it)
  const due = useMemo(() => (isOpen ? monitorsDue(metrics, measurements, workspaceContexts, nowDate()).filter((d) => monitorsOpen.includes(d.object.id)).map((d) => d.metric) : []), [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => setMonitorsOpen([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!isOpen) { setDirty(false); setBusy(false); } }, [isOpen]);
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
    {/* «ثبت عددها»: the row «عددهای ثبت‌نشده (N)» opens exactly those fields (decisions §۷۴: the batch entry of the
        removed weekly review, now where the need is said). Recorded, it closes; a pasted table with unread lines stays open */}
    <Dialog open={isOpen} onClose={busy ? undefined : close} dirty={dirty} size="md" activityKey="numbers" title="ثبت عددها" description={MX.thisWeekHint} footer={<Button variant="ghost" disabled={busy} data-cancel onClick={close}>بستن</Button>}>
      {isOpen && <MetricQuickEntry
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
    </>
  );
}
