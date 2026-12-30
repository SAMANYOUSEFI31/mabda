/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The frame of every page: the navigation, the top status bar and the main area; the dialogs sit beside it. */

import { AiStatusBanner } from '../../components/shared/AiNotices';
import { AppNavigation } from '../../components/shell/AppNavigation';
import type { ReactNode } from 'react';
import type { ReadyScope } from '../shared';
import { destinationOf } from '../../components/shell/destinations';
import { Shortcuts } from '../../components/shell/Shortcuts';
import { useOwnsSamples } from './SessionGate';
import { WelcomeTour } from '../../components/shell/WelcomeTour';
import { RenameSpaceDialog } from '../../components/workspace/RenameSpaceDialog';
import { useEffect, useState } from 'react';
import { warmChunks } from '../lazy';
import { Button } from '../../ui';
import { cx } from '../../ui/cx';
import { pageEnterClass } from '../../ui/pageTransition';

export type AppShellProps = Pick<ReadyScope, 'activeTab' | 'openSection' | 'sectionPlace' | 'sessionPlace' | 'nodes' | 'contextViewMode' | 'currentWorkspace' | 'deliverables' | 'handleResetDemo' | 'liveWorkspaces' | 'openSpecEditor' | 'pageAction' | 'selectedSpecId' | 'setActiveTab' | 'setArchiveOpen' | 'setChatScope' | 'setContextViewMode' | 'setCurrentWorkspaceId' | 'setDemoConfirm' | 'setDemoDelete' | 'setIsAccountModalOpen' | 'setIsNewWorkspaceModalOpen' | 'setIsOnboardingOpen' | 'setIsSpecLibraryOpen' | 'setPaletteOpen' | 'setSelectedSpecId' | 'setUsageOpen' | 'specs' | 'updateWorkspace' | 'workspaceContexts' | 'workspaces'> & { children: ReactNode } & { dialogs: ReactNode } & {
  /** she stepped into the sample before making a space of her own: the way back to making it, on the sample's own line */
  onOwnSpace?: () => void;
};


export function AppShell({ activeTab, openSection, sectionPlace, sessionPlace, nodes, contextViewMode, currentWorkspace, deliverables, handleResetDemo, liveWorkspaces, openSpecEditor, pageAction, selectedSpecId, setActiveTab, setArchiveOpen, setChatScope, setContextViewMode, setCurrentWorkspaceId, setDemoConfirm, setDemoDelete, setIsAccountModalOpen, setIsNewWorkspaceModalOpen, setIsOnboardingOpen, setIsSpecLibraryOpen, setPaletteOpen, setSelectedSpecId, setUsageOpen, specs, updateWorkspace, workspaceContexts, workspaces, children, dialogs, onOwnSpace }: AppShellProps) {
  const [tourAgain, setTourAgain] = useState(0);
  const [renaming, setRenaming] = useState(false);
  // the pages' and views' code loads while the app is idle, so a view she opens for the first time is there at once (src/app/lazy.tsx)
  const ownsSamples = useOwnsSamples();
  useEffect(() => { warmChunks(); }, []);
  return (
    // one frame for the bar and the page (layout.md «قاب برنامه»): on a wide screen they are centred together, the bar never alone at the window's edge
    <div data-swatch={currentWorkspace.color} className="mb-shell flex min-h-screen flex-col bg-surface-page text-text-default md:flex-row pb-space-40 md:pb-space-0">
      {/* WCAG 2.4.1: the first Tab offers to skip the bars and lands in the page itself */}
      <a href="#main" className="mb-skip" onClick={(e) => { e.preventDefault(); const m = document.getElementById('main'); m?.focus(); m?.scrollIntoView({ block: 'start' }); }}>پرش به محتوا</a>
      {/* Sleek Right Sidebar Navigation & Mobile Drawer */}
      <AppNavigation
        currentWorkspace={currentWorkspace}
        allWorkspaces={liveWorkspaces}
        onSelectWorkspace={(ws) => { setChatScope(undefined); setCurrentWorkspaceId(ws.id); }}
        onOpenNewWorkspace={() => setIsNewWorkspaceModalOpen(true)}
        onRenameSpace={() => setRenaming(true)}
        onSetSpaceColor={(color) => void updateWorkspace((w) => ({ ...w, color }))}
        onOpenSearch={() => setPaletteOpen(true)}
        onOpenUsage={() => setUsageOpen(true)}
        onOpenOnboarding={() => setIsOnboardingOpen(true)}
        onOpenTour={() => setTourAgain((n) => n + 1)}
        onOpenArchive={() => setArchiveOpen(true)}
        onDeleteDemo={workspaces.some((w) => w.isDemo && !w.archivedAt) ? () => setDemoDelete(true) : undefined}
        onResetDemo={() => { if (workspaces.some((w) => w.isDemo)) setDemoConfirm(true); else void handleResetDemo(); }}
        onOpenAccountModal={() => setIsAccountModalOpen(true)}
        onOpenLedger={() => setActiveTab('ledger')}
        activeTab={activeTab}
        onTabChange={(tab) => setActiveTab(tab, { restore: true })}
        nodes={nodes}
        sectionId={sectionPlace?.nodeId}
        onOpenSection={(id) => openSection(id)}
        contextCount={workspaceContexts.length}
        deliverablesCount={deliverables.length}
        addAction={pageAction}
      />

      <RenameSpaceDialog open={renaming} name={currentWorkspace.name} onClose={() => setRenaming(false)} onRename={(name) => updateWorkspace((w) => ({ ...w, name, slug: name.toLowerCase().replace(/\s+/g, '-') }))} />
      <WelcomeTour request={tourAgain} />
      <Shortcuts onGoTab={(tab) => setActiveTab(tab, { restore: true })} onGoSpace={(i) => { const ws = liveWorkspaces[i]; if (ws) { setChatScope(undefined); setCurrentWorkspaceId(ws.id); } }} />
      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-space-0">

        {/* Main Canvas */}
        <main id="main" tabIndex={-1} className="w-full overflow-x-clip px-inset-lg sm:px-inset-2xl py-inset-xl flex-1 space-y-stack-lg">
          {(activeTab === 'workstreams' || activeTab === 'chat') && <AiStatusBanner />}
          {/* §۳۷: the sample says what it is, once, quietly — a line of text, not a warning box («متن و حاشیه»); its one action sits at the
              end of that line, not on a row of its own (user, 2026-11-28: no purposeless height) */}
          {currentWorkspace.isDemo && (
            // in the page frame, like every page's header (§۵۳ ۹): its first word starts where the title under it starts
            // with two actions a phone keeps the sentence whole on its own line and the actions under it, where its next line starts
            <p className={cx('mb-page-frame body-sm flex gap-inline-sm text-text-subtle', onOwnSpace ? 'flex-col items-start gap-stack-xs sm:flex-row sm:items-center sm:justify-between sm:gap-inline-sm' : 'items-center justify-between')} data-testid="sample-note">
              <span className="min-w-space-0">این فضای نمونهٔ یک آدم فرضی است؛ راحت دست ببر، فقط همین‌جا عوض می‌شود.</span>
              <span className="flex shrink-0 items-center gap-inline-xs">
                {/* the first-run screen offered the sample as a look before starting; with no space of her own yet, the way back to
                    starting is on this line, not only in the space switcher (a new user on a phone does not know the title opens it) */}
                {onOwnSpace && <Button size="sm" variant="secondary" iconStart="Plus" onClick={onOwnSpace}>فضای خودم</Button>}
                {/* resetting is the owner's tool (the server refuses a tester): a leftover sample offers a tester no button that fails */}
                {ownsSamples && <Button size="sm" variant="ghost" iconStart="RotateCcw" onClick={() => setDemoConfirm(true)}>بازنشانی</Button>}
              </span>
            </p>
          )}
          {/* keyed by the page: a new page fades in place (motion.md «رفتن بین صفحه‌ها») */}
          <div key={sectionPlace ? `section:${sectionPlace.nodeId}` : sessionPlace ? `session:${sessionPlace}` : destinationOf(activeTab)} className={cx('mb-page', pageEnterClass, 'space-y-stack-lg')}>{children}</div>
        </main>
      </div>

      {dialogs}
    </div>
  );
}
