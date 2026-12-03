/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Home: where to start — what needs you, this week, waiting decisions, the inbox, recent changes. */

import { AttentionPanel, hasDecisionOrder } from '../../components/home/AttentionPanel';
import { DueItems } from '../../components/home/DueItems';
import { HomeSections } from '../../components/home/HomeSections';
import { InheritNoticeList } from '../../components/home/InheritNoticeList';
import { requestAdd } from '../../core/addRequest';
import { gapAnswer, gapDraft } from '../../core/homeActions';
import { resolveNodeId } from '../../core/nodeTree';
import { CHANGE_KIND_FA } from '../../core/changeLog';
import { recentSince } from '../../core/changeDigest';
import { GapHaveDialog } from '../../components/home/GapHaveDialog';
import { useState } from 'react';
import { spaceTally } from '../../core/spaceTally';
import { contradictionGroups } from '../../core/contradictionGroups';
import { conflictPartners } from '../../core/displayState';
import { spaceCounter, thoughtTotal } from '../../core/thinkingSpace';
import { openQuickStartOnQuestions } from '../../core/quickStartSummary';
import { firstSteps } from '../../core/spaceTemplates';
import { Button, Card, EmptyState, IconButton, Menu, PageHead } from '../../ui';
import { prefersReducedMotion } from '../../ui/motion';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ChangesPanel = lazyNamed(() => import('../../components/knowledge/ChangesPanel'), 'ChangesPanel');

export type HomePageProps = Pick<ReadyScope, 'pendingExternalWorkspace' | 'setPendingExternalWorkspace' | 'attentionGaps' | 'attentionSpec' | 'changesOpen' | 'contradictions' | 'currentWorkspace' | 'data' | 'deliverables' | 'dueDecisions' | 'dueProps' |  'flips' | 'focusNodeId' | 'goFocus' | 'handleAcceptReview' | 'handleHomeAct' | 'handlePatchObject' | 'handleSaveContextObject' | 'homeAllOpen' | 'homePlan' | 'homeView' | 'openThinkingSpace' | 'inheritNotices' | 'markInheritSeen' | 'nodes' | 'openContext' | 'revealWhenThere' | 'reviewNeeds' | 'setActiveTab' | 'setAiRequest' | 'setChangesOpen' | 'setCompare' | 'setContextViewMode' | 'setFocusNotes' | 'setHomeAllOpen' | 'setIsImportOpen' | 'setIsMemoryOpen' | 'setIsOnboardingOpen' | 'setIsPacksOpen' | 'stale' | 'thinking' |  'vf' | 'waiting' | 'waitingOrdered' | 'wid' | 'workspaceContexts'>;

/** something of hers is already here: knowledge, a thought, a note or a to-do. Only with none of it is Home the empty page (UX-05). */
export const homeHasStarted = (p: { knowledge: number; actions: number; openThoughts: number; notes: number }): boolean => p.knowledge + p.actions + p.openThoughts + p.notes > 0;

export function HomePage({ pendingExternalWorkspace, setPendingExternalWorkspace, attentionGaps, attentionSpec, changesOpen, contradictions, currentWorkspace, data, deliverables, dueDecisions, dueProps,  flips, focusNodeId, goFocus, handleAcceptReview, handleHomeAct, handlePatchObject, handleSaveContextObject, homeAllOpen, homePlan, homeView, openThinkingSpace, inheritNotices, markInheritSeen, nodes, openContext, revealWhenThere, reviewNeeds, setActiveTab, setAiRequest, setChangesOpen, setCompare, setContextViewMode, setFocusNotes, setHomeAllOpen, setIsImportOpen, setIsMemoryOpen, setIsOnboardingOpen, setIsPacksOpen, stale, thinking,  vf, waiting, waitingOrdered, wid, workspaceContexts }: HomePageProps) {
  const openThoughts = (data?.thoughts ?? []).filter((t) => t.status === 'open' && !!t.kind); // the latest few, for the margin
  // «فکر باز» is counted by the thinking space's own rule (spaceCounter), so the row says what tapping it lists
  const thoughtCount = thoughtTotal(spaceCounter({ objects: workspaceContexts, notes: data?.notes ?? [], thoughts: thinking, nodes, reviews: reviewNeeds })());
  // the census by the rule that draws each item's nuqta (spaceTally.ts): «قدیمی» is THE one (needsReview), «تناقض» is counted the
  // way «فکر» and «منتظر تو» count it (one per thing to decide), and a truth is counted once, under the state the tree shows it in
  const count = spaceTally(workspaceContexts, thoughtCount, { reviews: reviewNeeds, partners: conflictPartners(workspaceContexts, contradictions), conflictGroups: contradictionGroups(contradictions).length });
  // «در این فضا»: each state once, with the word «منبع حقیقت» and «فکر» use for it, and a way to where those things are; a row other
  // than «حقیقت» shows only when there is one (no «۰ تناقض»: silence is not a promise that there is none, gate 2)
  const stateRows = [
    { state: 'truth' as const, count: count.truth, label: 'حقیقت', always: true, onSelect: () => { setActiveTab('context'); setContextViewMode('doc'); } },
    // a state that is one group of «منتظر تو» lands on that group
    { state: 'conflict' as const, count: count.conflict, label: 'تناقض', onSelect: () => openThinkingSpace(undefined, ['waiting']) },
    { state: 'stale' as const, count: count.stale, label: 'قدیمی', onSelect: () => { openThinkingSpace(undefined, ['waiting']); revealWhenThere('thinking-reviews'); } },
    { state: 'proposed' as const, count: count.proposed, label: 'پیشنهاد منتظر تأیید', onSelect: () => { openThinkingSpace(undefined, ['waiting']); revealWhenThere('thinking-proposals'); } },
    { state: 'thought' as const, count: count.thoughts, label: 'فکر باز', onSelect: () => openThinkingSpace(undefined, ['idea', 'question', 'assumption', 'open_decision']) },
    { icon: 'Package' as const, count: deliverables.length, label: 'خروجی', onSelect: () => setActiveTab('assets') },
  ];
  const started = homeHasStarted({ knowledge: workspaceContexts.length, actions: homePlan.total, openThoughts: openThoughts.length, notes: data?.notes?.length ?? 0 });
  const inheritNotice = inheritNotices.length > 0 ? <InheritNoticeList notices={inheritNotices} max={3} onSeen={markInheritSeen} onOpenSection={(id) => { setActiveTab('context'); setContextViewMode('doc'); goFocus(id); }} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} /> : null;
  // «جزئیات بیشتر» opens right under itself, at the page's width (proximity, decisions.md §۴۴); before the first step there is no to-do
  // «جزئیات بیشتر» exists only when it holds something no other place shows: the order of decisions, a decision's «نتیجه چه شد؟», or
  // the last week's changes. It opened onto an empty box («سؤال باز یا خروجیِ نیازمند نگاه نداری») whenever all was in order
  const [haveGap, setHaveGap] = useState<{ key: string; label: string; nodeId: string } | null>(null);
  const weekFrom = recentSince();
  const hasRecentChanges = (data?.changes ?? []).some((c) => c.at >= weekFrom);
  const hasDetails = (vf.waitingDecisions && hasDecisionOrder(waiting, flips)) || dueDecisions.length > 0 || hasRecentChanges;
  const homeAll = homeAllOpen && hasDetails && (
            <div id="home-all" className="mb-appear flex flex-col gap-stack-lg">
          {/* the order of what waits (what rests on what): the one thing in the details no other place shows */}
          {vf.waitingDecisions && <AttentionPanel waiting={waiting} structure={waitingOrdered.structure} flips={flips} titleOf={(id) => workspaceContexts.find((o) => o.id === id)?.title ?? id} onOpenObject={(id) => { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }} />}
          {hasRecentChanges && <div><Button variant="ghost" size="sm" className="-ms-inset-md" iconStart="History" aria-expanded={changesOpen} onClick={() => { const opening = !changesOpen; setChangesOpen(opening); if (opening) setTimeout(() => document.getElementById('changes')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }}>تغییرهای ۷ روز اخیر</Button></div>}

          {/* «انتظار در برابر نتیجه» is not counted on Home (owner decision, docs/ux/decisions.md §۴۲): a verdict that is due waits in
              «منتظر تو» (the due items below), and each expectation is read on its monitored truth */}

          {/* «نتیجه چه شد؟»: a decision whose look-back date has come has no other place than here (a due ASSUMPTION waits in «فکر»,
              with the proposals, the contradictions and the open questions: one thing, one place; Home only points there) */}
          {dueDecisions.length > 0 && (
            <Card panel className="flex flex-col gap-stack-md" aria-label="سررسیدها">
              <DueItems {...dueProps} assumptions={[]} />
            </Card>
          )}

          {changesOpen && <Deferred when={changesOpen}><ChangesPanel onCompare={() => setCompare({ mode: 'week' })} open={changesOpen} onToggle={() => setChangesOpen((v) => !v)} changes={data?.changes ?? []} objects={workspaceContexts} relationships={data?.relationships ?? []} deliverables={deliverables} nodes={nodes} onOpenAssets={() => setActiveTab('assets')} /></Deferred>}

            </div>
          );
  return (
        <div className="mb-page-frame space-y-stack-lg">
          <GapHaveDialog gap={haveGap} objects={workspaceContexts} nodes={nodes} onClose={() => setHaveGap(null)} onPick={(o) => handlePatchObject(o.id, { slotKey: haveGap!.key, expectedUpdatedAt: o.updatedAt })} />
          {/* «خانه» answers «what needs me now» (patterns.md §۸): no main button of its own; «افزودن» is the top bar's (and the phone
              bar's). The one outward step of the loop (truth → another tool) is visible where there is room; the rest are occasional
              (decisions.md §۴, §۲۶: grouped by job). PageHead puts all of it in the title's «⋯» on a phone */}
          <PageHead
            title="خانه" context={currentWorkspace.name}
            moreLabel="بیشتر"
            actions={started ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen', onSelect: () => setAiRequest({ scopeNodeId: '' }) }] : []}
            more={[
              { label: 'وارد کردن متن', icon: 'FolderInput', onSelect: () => setIsImportOpen(true) },
              ...(workspaceContexts.length > 0 ? [
                { label: 'بسته‌های دانش', icon: 'Bookmark' as const, onSelect: () => setIsPacksOpen(true) },
                { divider: true as const },
                { label: 'مقایسهٔ حقیقت', icon: 'GitCompareArrows' as const, onSelect: () => setCompare({ mode: 'week', scopeNodeId: focusNodeId ?? undefined }) },
              ] : []),
            ]}
          />
          {pendingExternalWorkspace === wid && <div role="status" className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-default p-inset-md">
            <p className="body-sm text-text-subtle">درخواست را کپی کردی؛ اگر جوابش آماده است، متن را اینجا وارد کن.</p>
            <span className="flex flex-wrap gap-inline-xs">
              <Button variant="secondary" iconStart="FolderInput" onClick={() => { setPendingExternalWorkspace(null); setIsImportOpen(true); }}>وارد کردن متن</Button>
              <Button variant="ghost" onClick={() => setPendingExternalWorkspace(null)}>فعلاً نه</Button>
            </span>
          </div>}
          {!started && (() => {
            // §۳۷، §۴۸: the shortest way to the first real thing is writing it, not a wizard: «شروع سریع» waits in the account menu.
            // §۵۹: the example and the places fit the template the space was made from (a shop is not asked about allergies)
            const first = firstSteps(data?.workspace.purpose, data?.workspace.startTemplate, new Map(nodes.map((n) => [n.id, n.label])));
            return (
              <EmptyState
                title="اولین چیزی را که می‌دانی بنویس"
                description={`مثلاً ${first.example}. اول «فکر» می‌شود؛ جا و نوعش را بعد هم می‌شود عوض کرد.`}
                action={(
                  <span className="flex flex-col items-center gap-stack-md">
                    <span className="flex flex-wrap items-center justify-center gap-inline-sm">
                      <Button variant="primary" iconStart="Plus" onClick={() => requestAdd({ kind: 'thought' })}>نوشتن اولین فکر</Button>
                      {/* the same name as the page menus' entry for the same box (one thing, one name): «چسباندن متن» promised her text would become
                          thoughts, the line above says «اول فکر می‌شود», but this box keeps a document as notes. Short lists go in «نوشتن
                          اولین فکر» (several lines become several thoughts); a whole document comes here */}
                      <Button variant="ghost" iconStart="FolderInput" onClick={() => setIsMemoryOpen(true)}>سند به یادداشت‌ها</Button>
                      {/* a blank page asks her to recall what to write; a few questions fitted to the space let her recognise it
                          instead (Nielsen 6). They work with no AI and leave confirmed truths, so they belong where she starts */}
                      <Button variant="ghost" onClick={() => { openQuickStartOnQuestions(true); setIsOnboardingOpen(true); }}>چند سؤال</Button>
                    </span>
                    {first.sections.length > 0 && (
                      <span className="flex flex-col items-center gap-stack-xs" role="group" aria-label="یا از یک بخش شروع کن">
                        <span className="body-sm text-text-subtle">یا از یک بخش شروع کن:</span>
                        <span className="flex flex-wrap justify-center gap-inline-xs">
                          {first.sections.map((s) => <Button personal key={s.id} size="sm" variant="secondary" onClick={() => requestAdd({ kind: 'thought', nodeId: s.id })}>{s.label}</Button>)}
                        </span>
                      </span>
                    )}
                  </span>
                )}
              />
            );
          })()}
          {started && (
            <HomeSections
              sections={homeView}
              onAct={handleHomeAct}
              onHaveGap={(g) => setHaveGap({ ...g, nodeId: resolveNodeId(nodes, g.nodeId) })}
              onAnswerGap={(g) => { const at = { ...g, nodeId: resolveNodeId(nodes, g.nodeId) }; openContext(gapDraft(at, wid), at.nodeId); }}
              truthCount={count.truth}
              tally={stateRows}
              thoughts={openThoughts.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3).map((t) => ({ id: t.id, text: t.text, at: t.createdAt }))}
              openThoughtCount={thoughtCount}
              notes={(() => {
                // the newest note's section, opened with its notes shown (the same way search opens a note)
                const list = data?.notes ?? [];
                const newest = list.reduce<typeof list[number] | undefined>((a, n) => (!a || n.createdAt > a.createdAt ? n : a), undefined);
                return newest ? { count: list.length, onOpen: () => { setActiveTab('context'); setContextViewMode('doc'); setFocusNotes({ nodeId: newest.nodeId, n: Date.now() }); revealWhenThere(`node-${newest.nodeId}`); } } : undefined;
              })()}
              onOpenThinking={() => openThinkingSpace()}
              // the latest three CHANGED ITEMS, newest first, whenever they were (not «today»: a day away must not empty it; the date says
              // how old each is), one line per item, so three edits of one truth do not fill all three lines (decisions.md §۴۹)
              recent={(data?.changes ?? []).slice().sort((a, b) => b.at.localeCompare(a.at)).filter((c, i, all) => workspaceContexts.some((o) => o.id === c.objectId) && all.findIndex((x) => x.objectId === c.objectId) === i).slice(0, 3).map((c) => ({ id: c.id, text: `«${workspaceContexts.find((o) => o.id === c.objectId)!.title}» ${CHANGE_KIND_FA[c.kind]}`, at: c.at }))}
              allOpen={homeAllOpen}
              // the details are wide, so they open after the list AND its margin; when the margin runs longer, bring their top into
              // view so opening never looks like nothing happened (§۴۴). Reduced motion: an instant jump
              onToggleAll={() => setHomeAllOpen((v) => { if (!v) setTimeout(() => document.getElementById('home-all')?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }), 60); return !v; })}
              more={homeAll || undefined}
              hasMore={hasDetails}
              notice={inheritNotice}
            />
          )}
          {/* calm news, below the to-do and OUTSIDE it: it is not a task, so it is not counted in «همه (N)»; three at a time, the rest open in place */}
          {!started && inheritNotice}
          {!started && homeAll}
        </div>
  );
}
