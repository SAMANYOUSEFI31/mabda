/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AppDialogs } from './shell/AppDialogs';
import { AppShell } from './shell/AppShell';
import { FaultBoundary } from './FaultBoundary';
import { AssetsPage } from './outputs/AssetsPage';
import { BootScreen } from './shell/BootScreen';
import { FirstRunScreen } from './shell/FirstRunScreen';
import { HomePage } from './home/HomePage';
import { KnowledgePage } from './knowledge/KnowledgePage';
import { LedgerPage } from './workspace/LedgerPage';
import { ReadingPage } from './reading/ReadingPage';
import { NotesPage } from './thinking/NotesPage';
import { SectionPage } from './section/SectionPage';
import { SessionPage } from './session/SessionPage';
import { ThinkingPage } from './thinking/ThinkingPage';
import { WorkstreamsPage } from './outputs/WorkstreamsPage';
import { Activity, useEffect, useState } from 'react';
import { ErrorState } from '../ui';
import { useAiStatus } from '../services/aiStatus';
import { flashScrollbar } from '../ui/scrollbars';
import { logUi, setActivitySpace } from '../services/activity';
import type { AppScope, ReadyScope } from './shared';

/**
 * The whole screen: it only picks what to draw. Before the workspace is loaded: the first-run or boot screen; after it: the shell
 * around the page of the active tab. Every page (and every group of dialogs) lives in the folder of its domain (src/app/<domain>/)
 * and asks for exactly the props it uses; every piece of state and every handler comes from the hooks.
 */
export function AppView(p: AppScope) {
  // the production workshop (workstreams, specs, generation) is not a place any more (docs/current/product/product-scope.md): only Mabda's own
  // rebuild, frozen behind MABDA_MANAGED_AI, still opens it; any other way there (an old link, a stored tab) lands on «خروجی‌ها»
  const { managedEnabled } = useAiStatus();
  // a page opened: its bar shows for a moment, so a long page says so (layout.md «اسکرول و نوار اسکرول», goal 2)
  const shown = p.data ? `${p.sectionPlace?.nodeId ?? p.sessionPlace ?? p.activeTab}:${p.currentWorkspace?.id}` : '';
  useEffect(() => { if (shown) flashScrollbar(); }, [shown]);
  // the user-test record: which screen, in which space, and which list of a section's page (src/services/activity.ts)
  // no space of their OWN yet (§۳۷، §۴۸): the first-run screen, even with the sample beside it; «دیدن نمونه» steps past it for this visit
  const [sampleFirst, setSampleFirst] = useState(false);
  const sample = p.liveWorkspaces.find((w) => w.isDemo);
  const firstRun = p.boot.status === 'ready' && (p.liveWorkspaces.length === 0 || (!sampleFirst && p.liveWorkspaces.every((w) => w.isDemo)));
  const screen = firstRun ? 'first-run' : p.data ? `${p.activeTab}|${p.currentWorkspace?.id ?? ''}|${p.sectionPlace ? `${p.sectionPlace.nodeId}:${p.sectionPlace.view}` : p.sessionPlace ?? ''}` : '';
  useEffect(() => {
    if (!screen) return;
    setActivitySpace(firstRun ? undefined : p.currentWorkspace?.id);
    logUi('view', { tab: firstRun ? 'first-run' : p.activeTab, section: !!p.sectionPlace, ...(p.sectionPlace ? { view: p.sectionPlace.view } : {}), sample: !!p.currentWorkspace?.isDemo });
  }, [screen]); // eslint-disable-line react-hooks/exhaustive-deps
  if (firstRun) return <FirstRunScreen {...p} onOpenSample={sample ? () => { setSampleFirst(true); p.setCurrentWorkspaceId(sample.id); } : undefined} />;
  if (p.boot.status !== 'ready' || !p.currentWorkspace || !p.data) return <BootScreen {...p} />;
  const ready: ReadyScope = { ...p, data: p.data, currentWorkspace: p.currentWorkspace };

  // patterns.md §5: while another space is coming, the page she was on stays (still, not dimmed, not clickable); a failure shows in its place
  const switching = ready.data.workspace.id !== ready.currentWorkspaceId;
  // what it still shows is the first space's, so it goes by that one's name
  const on: ReadyScope = switching ? { ...ready, currentWorkspace: ready.data.workspace } : ready;
  const page = (
    <>
      {on.reading && <ReadingPage {...on} scope={on.reading} />}
      {/* the page she came from waits as she left it (its filter, its open rows), without its effects */}
      <Activity mode={on.reading ? 'hidden' : 'visible'}>
      {/* a page that breaks leaves the way to the others (and an open form beside it) as they were */}
      <FaultBoundary place="page" resetKey={`${on.activeTab}|${on.sectionPlace?.nodeId ?? on.sessionPlace ?? ''}|${on.data.workspace.id}`}>
      {on.activeTab === 'home' && <HomePage {...on} />}
      {on.activeTab === 'context' && <KnowledgePage {...on} />}
      {on.activeTab === 'notes' && <NotesPage {...on} />}
      {on.sectionPlace && <SectionPage {...on} place={on.sectionPlace} />}
      {on.sessionPlace && <SessionPage key={on.sessionPlace} {...on} thoughtId={on.sessionPlace} />}
      {on.activeTab === 'thinking' && <ThinkingPage {...on} />}
      {on.activeTab === 'workstreams' && managedEnabled && <WorkstreamsPage {...on} />}
      {(on.activeTab === 'assets' || (on.activeTab === 'workstreams' && !managedEnabled)) && <AssetsPage {...on} />}
      {on.activeTab === 'ledger' && <LedgerPage {...on} />}
      </FaultBoundary>
      </Activity>
    </>
  );
  return (
    <AppShell {...ready} dialogs={<AppDialogs {...ready} />} onOwnSpace={sampleFirst && p.liveWorkspaces.every((w) => w.isDemo) ? () => setSampleFirst(false) : undefined}>
      {p.loadError ? (
        <ErrorState
          title="این فضا باز نشد"
          description="به سرور وصل نشد. چیزی از نوشته‌هایت پاک نشده است."
          onRetry={() => void p.reload(p.currentWorkspaceId)}
          details={p.loadError}
        />
      ) : switching ? (
        <div className="contents" inert aria-busy="true">
          <span role="status" className="sr-only">در حال آوردن {ready.currentWorkspace.name}</span>
          {page}
        </div>
      ) : page}
    </AppShell>
  );
}
