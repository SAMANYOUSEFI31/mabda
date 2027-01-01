/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TellHere } from '../../core/notStored';
import { nowMs } from '../../core/clock';
import { useRef } from 'react';
import type { Arrange } from '../../components/knowledge/ArrangeBar';
import { requestAdd } from '../../core/addRequest';
import { livingKind } from '../../core/noteRecord';
import type { SearchHit } from '../../core/globalSearch';
import { ContextDraft, ContextObject } from '../../types';
import { dataApi } from '../../services/dataApi';
import type { SaveItemOptions } from '../../components/knowledge/ContextDetailModal';
import { livingRelations } from '../../core/openDecisions';
import { affectPlan, restsOn } from '../../core/relationPlan';
import { monitorActs } from '../metrics/monitorActs';
import { track } from '../../services/usage';
import type { AppCoreScope } from '../shell/useAppCore';
import type { SearchScope } from '../shell/useSearch';
import type { UsageCountersScope } from '../shell/useUsageCounters';
import { NO_TRUTH_FILTER } from '../../core/truthFilter';
import { impactMessage } from '../../core/impactEngine';
import { effectStaySaid, movedKeepEffect } from '../../core/recordMove';

export type KnowledgeScope = ReturnType<typeof useKnowledge>;

export function useKnowledge(p: AppCoreScope & SearchScope & UsageCountersScope) {
  const { activeTab, remember, attempt, together, contextViewMode, data, hereNode, narrow, nodes, openContext, openNote, openSection, openSession, openThinkingSpace, openThought, setAllChangesOpen, revealWhenThere, setActiveTab, setAiRequest, setArchiveOpen, setCanvasReveal, setCompare, setContextViewMode, setFocusAsset, openNotes, openAnswer, setIsPacksOpen, setIsStarterOpen, setFilesOpen, setThinkingView, setThoughtDialog, showImpact, toast, wid, workspaceContexts } = p;
  // ── Context objects ────────────────────────────────────────────────────────────────────────────
  /** create (no id / unknown id) or edit in place (known id: title/content/type edits bump the version) */
  /** what Enter does on a palette row */
  const handlePick = (hit: SearchHit) => {
    const n = nowMs();
    // looking at the truth canvas: Ctrl/⌘K to an item SHOWS it there (the inspector has «باز کردن»); anywhere else it opens
    if (hit.kind === 'object' || hit.kind === 'file') remember({ kind: hit.kind, id: hit.id });
    if (hit.kind === 'object' && activeTab === 'context' && contextViewMode === 'canvas') { narrow(NO_TRUTH_FILTER); setCanvasReveal({ id: hit.id, n }); return; } // what she came for is never hidden behind a filter
    if (hit.kind === 'object') { const o = workspaceContexts.find((x) => x.id === hit.id); if (o) openContext(o); return; }
    if (hit.kind === 'node') { openSection(hit.id, hit.section); return; }
    if (hit.kind === 'note') {
      const note = data?.notes.find((x) => x.id === hit.id);
      if (livingKind(hit.id, data?.notes ?? [], data?.thoughts ?? []) === 'thought') { openThought(hit.id); return; }
      if (note) openNote(hit.id);
      return;
    }
    if (hit.kind === 'asset') { setActiveTab('assets'); setFocusAsset({ id: hit.id, n }); return; }
    if (hit.session) { openSession(hit.id); return; }
    if (hit.kind === 'thought') { openThought(hit.id, { readClosed: true }); return; }
    if (hit.kind === 'file') { const nodeId = (data?.files ?? []).find((x) => x.id === hit.id)?.nodeId; if (nodeId) openSection(nodeId, { view: 'notes', own: true }); else setFilesOpen(true); return; }
    switch (hit.id) {
      case 'record': openContext(null, hereNode); break;
      // the same «افزودن» as the top bar (فکر · حقیقت · فایل), after the palette has closed
      case 'thought': setTimeout(() => requestAdd({ kind: 'thought' }), 120); break;
      case 'note': setTimeout(() => requestAdd({ kind: 'note' }), 120); break;
      case 'output': setTimeout(() => requestAdd({ kind: 'output' }), 120); break;
      case 'changes': setAllChangesOpen(true); break;
      case 'compare': setCompare({ mode: 'week', scopeNodeId: hereNode }); break;
      case 'go-notes': openNotes(); break;
      case 'go-thinking': openThinkingSpace(); break;
      case 'go-archive': setArchiveOpen(true); break;
      case 'go-thinking-canvas': setThinkingView('canvas'); setActiveTab('thinking'); break;
      case 'ai-request': setAiRequest({ scopeNodeId: hereNode ?? '' }); break;
      case 'go-home': setActiveTab('home'); break;
      case 'go-context': setActiveTab('context'); setContextViewMode('doc'); break;
      case 'go-doc': setActiveTab('context'); setContextViewMode('read'); break;
      case 'go-canvas': setActiveTab('context'); setContextViewMode('canvas'); break;
      case 'go-assets': setActiveTab('assets'); break;
      case 'packs': setIsPacksOpen(true); break;
      case 'import': setTimeout(() => requestAdd({}), 120); break;
      case 'answer': openAnswer(); break;
      case 'templates': setIsStarterOpen(true); break;
      case 'files': setFilesOpen(true); break;
      default: break;
    }
  };

  // her own act on one thought or note is the confirmation itself (decisions §۶۴); «واگرد» takes it back as if never made
  const sayWentToTruth = (made: ContextObject, linked?: string[]) => {
    toast.show({ intent: 'success', message: `«${made.title}» به مبنا رفت.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.undoCreate(wid, made.id, linked)).then((u) => {
      if (!u) return;
      // what she wrote in the form is not in the thought: the form comes back with it, so taking back an answer never loses it (§۱۷۲)
      const wrote = !!made.source?.thoughtId && made.content.trim() !== made.source.quote?.trim();
      toast.show({ intent: 'success', message: wrote ? 'برگشت؛ دوباره فکر است و متنی که نوشتی در فرم مانده.' : made.source?.thoughtId ? 'برگشت؛ دوباره فکر است.' : 'برگشت.' });
      if (wrote) openContext({ ...made, id: '' }, made.nodeId);
    }); } } });
  };

  const toldNewer = useRef(new Set<string>());
  const handleSaveContextObject = async (draft: ContextDraft, opts?: SaveItemOptions): Promise<ContextObject | undefined> => {
    /** the item and everything its form says beside it: one act, so a link or a monitor that could not be stored is never lost in silence */
    const store = async (item: () => Promise<unknown>, existingId?: string, onConflict?: () => void) => {
      let monitorSaid: string | undefined;
      const r = await together((add) => {
        const made = add(draft.title, item);
        const id = existingId ?? made('object');
        if (existingId) {
          const living = livingRelations(data?.relationships ?? [], data?.thoughts ?? []);
          // what she saw is sent with each list: a link added on another device since makes this a 409, never a silent drop
          const steps = [...(opts?.dependsOn ? [{ objectId: id, dependsOn: opts.dependsOn }] : []), ...(opts?.affects ? affectPlan(id, opts.affects, living) : [])];
          for (const x of steps) add('پیوندها', () => dataApi.setDependencies(wid, x.objectId, x.dependsOn, restsOn(x.objectId, living)));
        }
        if (opts?.monitor) monitorSaid = monitorActs(add, wid, id, opts.monitor.draft, opts.monitor.current);
      }, onConflict);
      if (r && monitorSaid) toast.show({ intent: 'success', message: monitorSaid });
      return r && { object: r.acts[0].object!, impact: r.impact };
    };
    const ties = { dependsOn: opts?.dependsOn ?? [], affects: opts?.affects ?? [] };
    const existing = draft.id ? workspaceContexts.find((o) => o.id === draft.id) : undefined;
    if (existing) {
      // the form was opened on this version; a newer one stored meanwhile is told once (409), her text stays, and the next press is
      // her answer to that: it goes over the newest one, whose text stays in the history
      const opened = `${existing.id}@${opts?.shownAt}`;
      const seen = opts?.shownAt && !toldNewer.current.has(opened) ? opts.shownAt : existing.updatedAt;
      const r = await store(() => dataApi.updateObject(wid, existing.id, { type: draft.type, title: draft.title, content: draft.content, nodeId: draft.nodeId, status: draft.status, provenance: draft.provenance, slotKey: draft.slotKey, reach: draft.reach ?? null, validUntil: draft.validUntil ?? null, record: draft.record ?? null, facets: draft.facets ?? null, ...(draft.alsoIn !== undefined ? { alsoIn: draft.alsoIn.length ? draft.alsoIn : null } : {}), examples: draft.examples ?? null, ...(draft.type === 'Observation' ? { observedOn: draft.observedOn ?? null } : {}), expectedUpdatedAt: seen, ...(opts?.reason ? { reason: opts.reason } : {}), ...(opts?.asDraft ? { asDraft: true } : {}) }), existing.id, () => { toldNewer.current.add(opened); });
      if (!r) return undefined;
      // one line that says what the save DID (decisions §۶۰): a draft kept aside, the text replaced, or just saved. The button
      // named the choice before the press; this names the result after it, with the outputs it touched in the same line
      const sameDraft = !!existing.draft && !!r.object.draft && r.object.draft.content === existing.draft.content && r.object.draft.title === existing.draft.title;
      const replaced = !opts?.asDraft && existing.status === 'Confirmed' && (r.object.content !== existing.content || r.object.title !== existing.title);
      const said = opts?.asDraft
        ? r.object.draft
          ? sameDraft ? 'ذخیره شد؛ پیش‌نویس هنوز منتظر تأیید توست.' : 'پیش‌نویس ذخیره شد؛ تا تأییدش نکنی، همه‌جا متن فعلی به کار می‌رود.'
          : existing.draft ? 'پیش‌نویس برداشته شد؛ متن تأییدشده همان است.' : 'ذخیره شد؛ متن عوض نشده بود، پس پیش‌نویسی ساخته نشد.'
        : replaced ? 'جایگزین شد؛ متن قبلی در «تاریخچه» می‌ماند.' : 'ذخیره شد.';
      const effect = opts?.asDraft ? '' : impactMessage(r.impact);
      const moved = existing.nodeId !== r.object.nodeId;
      const place = moved ? movedKeepEffect(`«${nodes.find((n) => n.id === r.object.nodeId)?.label ?? 'بخش تازه'}»`, effectStaySaid(r.object, nodes)) : said;
      toast.show(effect ? { intent: 'warning', message: `${place} ${effect}`, duration: 7000 } : { intent: 'success', message: place });
      return r.object;
    }
    // the form of a thought on its way to «مبنا»: the same act as «به مبنا», so it closes the thought and has the same «واگرد»
    const thoughtId = draft.status === 'Confirmed' ? draft.source?.thoughtId : undefined;
    if (thoughtId) {
      const gone = await store(() => dataApi.convertThinkingItem(wid, thoughtId, draft.type, draft, ties));
      if (!gone) return undefined;
      sayWentToTruth(gone.object, [...ties.dependsOn, ...ties.affects]);
      return gone.object;
    }
    const r = await store(() => dataApi.createObject(wid, { type: draft.type, status: draft.status, provenance: draft.provenance, title: draft.title, content: draft.content, nodeId: draft.nodeId, source: draft.source, slotKey: draft.slotKey, reach: draft.reach, effectNodeIds: draft.effectNodeIds, validUntil: draft.validUntil, ...(draft.observedOn ? { observedOn: draft.observedOn } : {}), record: draft.record, facets: draft.facets, examples: draft.examples, ...ties }));
    if (!r) return undefined;
    track('action.record');
    // from her note or her output, by the same «به مبنا»: the same words and the same «واگرد» as every other way there; what it was
    // taken from stays as it is
    if (r.object.status === 'Confirmed' && (draft.source?.kind === 'note' || draft.source?.outputId)) { sayWentToTruth(r.object, [...ties.dependsOn, ...ties.affects]); return r.object; }
    // what was made and where it is, the same sentence a new thought gets (a proposal is named as one: it is not a truth yet)
    // quiet while «ثبت پشت‌سرهم» keeps the box open: its footer counts what was saved (the same as «افزودن ← فکر», §۴۸)
    if (!opts?.quiet) {
      const confirmed = r.object.status === 'Confirmed';
      toast.show({
        intent: 'success',
        message: confirmed ? 'در مبنا ثبت شد.' : 'پیشنهاد ثبت شد؛ در «خانه» منتظر تأیید توست.',
        duration: confirmed ? 7000 : 10000,
        action: confirmed
          ? { label: 'یکی دیگر', onClick: () => openContext(null, draft.nodeId) }
          : activeTab !== 'home'
            ? { label: 'مرور', onClick: () => openThinkingSpace(r.object.nodeId, ['waiting']) }
            : { label: 'یکی دیگر', onClick: () => openContext(null, draft.nodeId) },
      });
    }
    return r.object;
  };

  /** one targeted edit with an optional reason (a Change): promote, assumption review, … */
  const handlePatchObject = async (id: string, p: Parameters<typeof dataApi.updateObject>[2], here?: TellHere) => {
    const r = await attempt(() => dataApi.updateObject(wid, id, p), undefined, here);
    if (!r) return undefined;
    showImpact(r.impact);
    return r.object;
  };
  /** several items labelled or moved at once: done, said, and taken back by one press (their places and labels as they were) */
  const arrange: Arrange = async (items, done) => {
    const before = new Map(workspaceContexts.map((o) => [o.id, o]));
    const send = async (list: typeof items) => {
      const res = await attempt(() => dataApi.arrangeObjects(wid, list));
      if (!res) return undefined;
      return res.objects;
    };
    const made = await send(items);
    if (!made) return false;
    const one = items.length === 1 ? made.find((o) => o.id === items[0].id) : undefined;
    const moved = one && items[0].nodeId && before.get(one.id)?.nodeId !== one.nodeId;
    const said = moved && one ? movedKeepEffect(`«${nodes.find((n) => n.id === one.nodeId)?.label ?? 'بخش تازه'}»`, effectStaySaid(one, nodes)) : done;
    toast.show({ intent: 'success', message: said, duration: 10000, action: { label: 'واگرد', onClick: () => {
      void send(made.map((o) => { const was = before.get(o.id)!; return { id: o.id, nodeId: was.nodeId, alsoIn: was.alsoIn ?? null, facets: was.facets ?? null, expectedUpdatedAt: o.updatedAt }; }))
        .then((back) => { if (back) toast.show({ intent: 'success', message: 'برگشت.' }); });
    } } });
    return true;
  };
  return { arrange, handlePick, sayWentToTruth, handleSaveContextObject, handlePatchObject };
}
