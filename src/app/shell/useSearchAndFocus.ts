/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dialogOpen } from '../../core/addRequest';
import React, { useEffect, useMemo, useState } from 'react';
import type { CompareMode } from '../../components/knowledge/TruthCompareDialog';
import { buildInheritNotices } from '../../core/inheritNotice';
import { buildSearchIndex } from '../../core/globalSearch';
import { unresolvedContradictions } from '../../core/contradictionCandidates';
import { withAssumptions } from '../../core/assumptions';
import { buildWeeklyReview, reviewDue } from '../../core/weeklyReview';
import { flipFlops, needsReview, planDecisions, waitingDecisions } from '../../core/decisionGraph';
import { orderWaitingByStructure } from '../../core/decisionOrder';
import { pathTo } from '../../core/nodeFocus';
import { subtreeIds } from '../../core/nodeTree';
import type { AppCoreScope } from './useAppCore';
import { letterKeysOn } from '../../core/shortcuts';

export type SearchAndFocusScope = ReturnType<typeof useSearchAndFocus>;

export function useSearchAndFocus(p: AppCoreScope) {
  const { data, nodes, setSpaceNode, setSpaceOwn, workspaceContexts, toast } = p;
  // ── global search (Ctrl/⌘+K): the index is built once per data change; notes are for DISPLAY here, never for an AI ──
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [homeAllOpen, setHomeAllOpen] = useState(false);
  const [canvasReveal, setCanvasReveal] = useState<{ id: string; n: number } | null>(null);
  const [savedPackCount, setSavedPackCount] = useState(0);
  const [focusNotes, setFocusNotes] = useState<{ nodeId: string; n: number } | null>(null);
  const [focusAsset, setFocusAsset] = useState<{ id: string; n: number } | null>(null);
  // UX-04: one list of unresolved contradictions for the whole app (home counter, panel, tree, table, detail, search)
  // a working assumption of «فکر» is checked against the red lines and facts too (decisions.md §۵۸): the engines see it flagged
  const contradictions = useMemo(() => unresolvedContradictions(withAssumptions(workspaceContexts, data?.thoughts), data?.pairJudgments ?? [], { nodes, relationships: data?.relationships ?? [] }), [workspaceContexts, data?.thoughts, data?.pairJudgments, nodes, data?.relationships]);
  // THE «قدیمی» (decisionGraph.needsReview): a changed dependency or a stored «Needs Review»; every count, list and marker reads this
  const reviewNeeds = useMemo(() => needsReview(data?.objects ?? [], data?.relationships ?? [], data?.changes ?? []), [data?.objects, data?.relationships, data?.changes]);
  const reviewIdSet = useMemo(() => new Set(reviewNeeds.keys()), [reviewNeeds]);
  const searchIdx = useMemo(() => buildSearchIndex({ nodes, objects: workspaceContexts, conflicts: contradictions, reviews: reviewIdSet, deliverables: (data?.deliverables ?? []).filter((d) => !d.archivedAt), notes: data?.notes ?? [], thoughts: data?.thoughts ?? [], files: data?.files ?? [] }), [nodes, workspaceContexts, contradictions, reviewIdSet, data?.deliverables, data?.notes, data?.thoughts, data?.files]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); setPaletteOpen((o) => !o); return; }
      // «/» opens search when no field is being typed in (navigation.md «میان‌برها»; the physical key, so a Persian layout works too)
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.code === 'Slash' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !typing && !dialogOpen() && letterKeysOn()) { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  /** scroll to an element that appears after a tab / view change (it may take a moment to mount) */
  // «واردِ یک بخش شدن»: the focused section lives in history (#node=…), so the browser / phone back button, a direct link and reload all work
  // the address says it (#node=…); a document permalink (#o-… / #n-…) replaces the address but keeps the entry's state, so the
  // section is read from the state then (reload, back and forward keep the place; history.state survives a reload)
  const nodeFromUrl = () => {
    try {
      const m = /#node=([^&]+)/.exec(window.location.hash);
      if (m) return decodeURIComponent(m[1]);
      const st = window.history.state as { node?: unknown } | null;
      return typeof st?.node === 'string' ? st.node : null;
    } catch { return null; }
  };
  const [focusNodeId, setFocusNodeId] = useState<string | null>(nodeFromUrl);
  const urlOf = (id: string | null) => (id ? `#node=${encodeURIComponent(id)}` : window.location.pathname + window.location.search);
  /** every state remembers where it came FROM, so «برگشت» (the arrow, the phone's back, the browser's back) climbs one level instead of leaving */
  const pushFocus = (id: string | null, prev: string | null) => { try { window.history.pushState({ node: id, prev, tab: (window.history.state as { tab?: string } | null)?.tab }, '', urlOf(id)); } catch { /* optional */ } };
  const goFocus = (id: string | null) => {
    const cur = focusNodeId;
    if (id === cur) return;
    const st = window.history.state as { node?: string | null; prev?: string | null } | null;
    // «برگشت» to the place we just came from IS the browser's back (so the history stays a clean path, no loop)
    if (st && st.node === cur && (st.prev ?? null) === id) { try { window.history.back(); return; } catch { /* fall through */ } }
    setFocusNodeId(id);
    if (!id) pushFocus(null, cur);
    else if ((nodes.find((n) => n.id === id)?.parentId ?? null) === (cur ?? null)) pushFocus(id, cur); // one level in
    else {
      // a jump (search, a link, a far breadcrumb): the levels in between go into the history, so back climbs one level at a time
      const path = pathTo(nodes, id).map((c) => c.id);
      let prev: string | null = cur && path.includes(cur) ? cur : null;
      for (const step of path.slice(prev ? path.indexOf(prev) + 1 : 0)) { pushFocus(step, prev); prev = step; }
    }
    window.scrollTo({ top: 0 });
  };
  // a direct link to a deep section: rebuild the path under it once the tree is known, so «back» climbs instead of leaving the app
  const climbedRef = React.useRef(false);
  useEffect(() => {
    if (climbedRef.current || !nodes.length || !focusNodeId) return;
    const path = pathTo(nodes, focusNodeId).map((c) => c.id);
    if (!path.length) return; // the section is not in this workspace's tree (yet): wait
    climbedRef.current = true;
    if (path.length < 2) return;
    try { window.history.replaceState({ node: null, prev: null, tab: (window.history.state as { tab?: string } | null)?.tab }, '', window.location.pathname + window.location.search); } catch { return; }
    let prev: string | null = null;
    for (const step of path) { pushFocus(step, prev); prev = step; }
  }, [nodes, focusNodeId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const on = () => setFocusNodeId(nodeFromUrl()); window.addEventListener('popstate', on); return () => window.removeEventListener('popstate', on); }, []);
  // while we are INSIDE a section, the thinking space and the canvases show only that section and what is under it (one tap on the chip shows all again)
  const focusSection = focusNodeId ? nodes.find((n) => n.id === focusNodeId) : undefined;
  const focusScope = useMemo(() => (focusSection ? new Set(subtreeIds(nodes, focusSection.id)) : null), [focusSection, nodes]);
  const [spaceNodeSeen, setSpaceNodeSeen] = useState<string | null>(null);
  useEffect(() => { if (focusNodeId !== spaceNodeSeen) { setSpaceNodeSeen(focusNodeId); setSpaceNode(focusNodeId ?? undefined); setSpaceOwn(false); } }, [focusNodeId, spaceNodeSeen]);
  const revealWhenThere = (id: string) => { let tries = 0; const t = setInterval(() => { const el = document.getElementById(id); if (el || ++tries > 20) { clearInterval(t); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); } }, 60); };
  const deliverables = (data?.deliverables ?? []).filter((d) => !d.archivedAt); // archived outputs are out of every list and count (the archive shows them)
  const ledgerEntries = data?.ledger ?? [];
  const stale = data?.stale ?? [];
  const staleIdSet = useMemo(() => new Set((data?.stale ?? []).map((s) => s.deliverableId)), [data?.stale]);
  // the order of waiting decisions: dependencies first (decisionGraph), then — only among equals — the upper section's item before its sub-sections'
  const waitingOrdered = useMemo(() => {
    const objs = data?.objects ?? [];
    const plan = planDecisions(objs, data?.relationships ?? []);
    const o = orderWaitingByStructure(waitingDecisions(plan), plan, objs, nodes);
    return { waiting: o.waiting, structure: Object.fromEntries([...o.below].map(([id, b]) => [id, b.length])) as Record<string, number> };
  }, [data?.objects, data?.relationships, nodes]);
  const waiting = waitingOrdered.waiting;
  // «دیدم» for the calm inheritance news is remembered on this device only
  const [inheritSeen, setInheritSeen] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('mabda.inherit.seen') ?? '[]') as string[]; } catch { return []; } });
  const saveSeen = (next: string[]) => { try { localStorage.setItem('mabda.inherit.seen', JSON.stringify(next)); } catch { /* optional */ } return next; };
  // the row leaves at once, so the press says what happened and gives a way back (the same «واگرد» as every other removal)
  const markInheritSeen = (key: string) => {
    setInheritSeen((cur) => saveSeen([...cur, key].slice(-200)));
    toast.show({ intent: 'success', message: 'از خانه برداشته شد.', duration: 8000, action: { label: 'واگرد', onClick: () => setInheritSeen((cur) => saveSeen(cur.filter((k) => k !== key))) } });
  };
  const inheritNotices = useMemo(() => buildInheritNotices({ changes: data?.changes ?? [], objects: data?.objects ?? [], nodes, relationships: data?.relationships ?? [], seen: inheritSeen }), [data?.changes, data?.objects, data?.relationships, nodes, inheritSeen]);
  const flips = useMemo(() => flipFlops(data?.objects ?? [], data?.changes ?? []), [data?.objects, data?.changes]);
  const weekly = useMemo(() => buildWeeklyReview({ objects: data?.objects ?? [], thoughts: data?.thoughts ?? [], relationships: data?.relationships ?? [], changes: data?.changes ?? [], deliverables: data?.deliverables ?? [], nodes, lastReviewAt: data?.weeklyReviewAt, since: data?.workspace.createdAt }), [data?.objects, data?.thoughts, data?.relationships, data?.changes, data?.deliverables, nodes, data?.weeklyReviewAt, data?.workspace.createdAt]);
  const weeklyDue = reviewDue(data?.weeklyReviewAt, weekly, new Date(), data?.workspace.createdAt);
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [compare, setCompare] = useState<{ mode: CompareMode; scopeNodeId?: string } | null>(null);
  return { contradictions, paletteOpen, setPaletteOpen, usageOpen, setUsageOpen, homeAllOpen, setHomeAllOpen, canvasReveal, setCanvasReveal, savedPackCount, setSavedPackCount, focusNotes, setFocusNotes, focusAsset, setFocusAsset, searchIdx, focusNodeId, goFocus, focusSection, focusScope, revealWhenThere, deliverables, ledgerEntries, stale, reviewNeeds, reviewIdSet, staleIdSet, waitingOrdered, waiting, markInheritSeen, inheritNotices, flips, weekly, weeklyDue, weeklyOpen, setWeeklyOpen, compare, setCompare };
}
