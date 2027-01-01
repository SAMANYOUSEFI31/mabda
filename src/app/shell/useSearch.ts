/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dialogOpen } from '../../core/addRequest';
import { useEffect, useMemo, useState } from 'react';
import type { CompareMode } from '../../components/knowledge/TruthCompareDialog';
import { buildInheritNotices } from '../../core/inheritNotice';
import { buildSearchIndex } from '../../core/globalSearch';
import { unresolvedContradictions } from '../../core/contradictionCandidates';
import { withAssumptions } from '../../core/assumptions';
import { askedReviews, flipFlops, needsReview, planDecisions, waitingDecisions } from '../../core/decisionGraph';
import { conflictPartners, reviewsOutsideConflict } from '../../core/displayState';
import { askedOutputs } from '../../core/impactEngine';
import { orderWaitingByStructure } from '../../core/decisionOrder';
import { openDecisionNodes } from '../../core/openDecisions';
import { thoughtItem } from '../../core/thinkingMarkers';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { AppCoreScope } from './useAppCore';
import { letterKeysOn } from '../../core/shortcuts';

export type SearchScope = ReturnType<typeof useSearch>;

export function useSearch(p: AppCoreScope) {
  const { data, remember, myNotes, nodes, openNotes, workspaceContexts, toast } = p;
  // ── global search (Ctrl/⌘+K): the index is built once per data change; notes are for DISPLAY here, never for an AI ──
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [canvasReveal, setCanvasReveal] = useState<{ id: string; n: number } | null>(null);
  const [savedPackCount, setSavedPackCount] = useState(0);
  const [focusAsset, showAsset] = useState<{ id: string; n: number } | null>(null);
  /** one output, among all, open */
  const setFocusAsset = (to: { id: string; n: number }) => { remember({ kind: 'asset', id: to.id }); showAsset(to); };
  /** it was shown: coming back to the list later is coming back to the list, not to that output */
  const assetShown = () => showAsset(null);
  // UX-04: one list of unresolved contradictions for the whole app (home counter, panel, tree, table, detail, search)
  // a working assumption of «فکر» is checked against the red lines and facts too (decisions §۵۸): the engines see it flagged
  const contradictions = useMemo(() => unresolvedContradictions(withAssumptions(workspaceContexts, data?.thoughts), data?.pairJudgments ?? [], { nodes, relationships: data?.relationships ?? [] }), [workspaceContexts, data?.thoughts, data?.pairJudgments, nodes, data?.relationships]);
  // THE «قدیمی» (decisionGraph.needsReview): a changed dependency or a stored «Needs Review»; every count, list and marker reads this
  const reviewNeeds = useMemo(() => needsReview(data?.objects ?? [], data?.relationships ?? [], data?.changes ?? []), [data?.objects, data?.relationships, data?.changes]);
  // what is ASKED of her (Home's «منتظر تو», a section's «N منتظر تو», the canvas button: one set, so one number): a «قدیمی» in a
  // contradiction is decided there, and one change is asked once, at the first item it reaches (decisions §۱۰۹)
  const decidableReviews = useMemo(() => reviewsOutsideConflict(reviewNeeds, conflictPartners(workspaceContexts, contradictions)), [reviewNeeds, workspaceContexts, contradictions]);
  const openReviews = useMemo(() => askedReviews(decidableReviews), [decidableReviews]);
  const openStale = useMemo(() => askedOutputs(data?.stale ?? [], decidableReviews), [data?.stale, decidableReviews]);
  const reviewIdSet = useMemo(() => new Set(reviewNeeds.keys()), [reviewNeeds]);
  const searchIdx = useMemo(() => buildSearchIndex({ nodes, objects: workspaceContexts, conflicts: contradictions, reviews: reviewIdSet, deliverables: (data?.deliverables ?? []).filter((d) => !d.archivedAt).map((d) => ({ ...d, facets: d.facets ?? d.madeFrom?.facets })), notes: data?.notes ?? [], thoughts: data?.thoughts ?? [], files: data?.files ?? [] }), [nodes, workspaceContexts, contradictions, reviewIdSet, data?.deliverables, data?.notes, data?.thoughts, data?.files]);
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
  const revealWhenThere = (id: string) => { let tries = 0; const t = setInterval(() => { const el = document.getElementById(id); if (el || ++tries > 20) { clearInterval(t); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); } }, 60); };
  const deliverables = (data?.deliverables ?? []).filter((d) => !d.archivedAt); // archived outputs are out of every list and count (the archive shows them)
  const ledgerEntries = data?.ledger ?? [];
  const stale = data?.stale ?? [];
  const staleIdSet = useMemo(() => new Set((data?.stale ?? []).map((s) => s.deliverableId)), [data?.stale]);
  // the order of waiting decisions, said where they are decided (Home's «پیشنهادها», decisions §۱۰۹): dependencies first (decisionGraph), then — only among equals — the upper section's item before its sub-sections'
  const waiting = useMemo(() => {
    const objs = data?.objects ?? [];
    const rels = data?.relationships ?? [];
    // one graph with the open decisions of «فکر» (§۱۱۴): what waits for one of them says so, wherever it is decided
    const thoughts = (data?.thoughts ?? []).map(thoughtItem).filter((t): t is NoteThinkingItem => !!t);
    const all = [...objs, ...openDecisionNodes(objs, thoughts, rels)];
    return orderWaitingByStructure(waitingDecisions(planDecisions(all, rels)), all, nodes).waiting;
  }, [data?.objects, data?.relationships, data?.thoughts, nodes]);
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
  const [compare, setCompare] = useState<{ mode: CompareMode; scopeNodeId?: string; from?: string; returned?: boolean; ofChanges?: boolean } | null>(null);
  /** «تغییرهای مبنا», the list Home's «آخرین تغییرهای مبنا» begins */
  const [allChangesOpen, setAllChangesOpen] = useState<boolean | 'returned'>(false);
  const [readingThought, setReadingThought] = useState<{ id: string; mode: 'read' | 'edit' | 'closed' } | null>(null);
  const [readingNote, setReadingNote] = useState<string | null>(null);
  /** one note, as itself, over the page she is on: search does not take her to the notes list */
  const openNote = (id: string) => {
    remember({ kind: 'note', id });
    setReadingNote(id);
  };
  /** one thought, as itself: the same record from Home, search, the list or a section */
  const openThought = (id: string, opts?: { edit?: boolean; readClosed?: boolean }) => {
    const paired = myNotes.find((n) => n.id === id);
    if (paired) { openNotes(paired.nodeId, id); return; }
    remember({ kind: 'thought', id });
    const closed = opts?.readClosed && data?.thoughts?.some((t) => t.id === id && t.status === 'resolved');
    setReadingThought({ id, mode: closed ? 'closed' : opts?.edit ? 'edit' : 'read' });
  };
  /** the row an item came from: a note among the notes, a thought (also one that was a note) as itself */
  const openNoteRow = (noteId: string, nodeId: string) => {
    const t = (data?.thoughts ?? []).find((x) => x.id === noteId || (x.sourceNoteId === noteId && !x.sourceState));
    if (myNotes.some((n) => n.id === noteId) || !t) { openNotes(nodeId, noteId); return; }
    openThought(t.id);
  };
  return { allChangesOpen, setAllChangesOpen, openNote, openNoteRow, openThought, readingNote, setReadingNote, readingThought, setReadingThought, openReviews, openStale, contradictions, paletteOpen, setPaletteOpen, usageOpen, setUsageOpen, canvasReveal, setCanvasReveal, savedPackCount, setSavedPackCount, focusAsset, setFocusAsset, assetShown, searchIdx, revealWhenThere, deliverables, ledgerEntries, stale, reviewNeeds, reviewIdSet, staleIdSet, waiting, markInheritSeen, inheritNotices, flips, compare, setCompare };
}
