/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { withoutMarkers } from '../../core/thinkingMarkers';
import { dataApi, DataApiError, isNewerElsewhere } from '../../services/dataApi';
import { clipWords } from '../../core/said';
import { formatNumber } from '../../ui';
import { optionsOf, recordOfChoice } from '../../core/decisionOptions';
import { sectionNameFromThought } from '../../core/thoughts';
import { useMemo, useRef, useState } from 'react';
import { labelOf } from '../../core/nodeTree';
import { labelsOf } from '../../core/labels';
import type { ThoughtActs } from '../../components/thinking/useThoughtMenu';
import type { ContextObject, Note } from '../../types';
import { PENDING_NOTE } from '../../core/pendingNote';
import { sayTextUndo } from '../shell/textUndo';
import type { AppCoreScope } from '../shell/useAppCore';
import type { SearchAndFocusScope } from '../shell/useSearchAndFocus';
import type { ThinkingItemsScope } from './useThinkingItems';

export type NotesScope = ReturnType<typeof useNotes>;

export function useNotes(p: AppCoreScope & SearchAndFocusScope & ThinkingItemsScope) {
  const { activeTab, together, attempt, createSection, data, handleDeriveThought, handleKeepAsNote, handleReviseThought, handleSetAsideThought, handleSetThoughtRest, nodes, openContext, openNotes, startThoughtAi, goFocus, myNotes, openThinkingSpace, patch, reload, revealWhenThere, setActiveTab, setContextViewMode, setExtractingNoteId, setNodeDialog, setPreviewNonce, setThoughtDialog, thinking, thinkingView, toast, wid, workspaceContexts } = p;
  const previewTruth = () => { setPreviewNonce((n) => n + 1); setActiveTab('context'); setContextViewMode('canvas'); };
  /** a thought becomes a SECTION: she names it and picks the parent (or the top level); the thought's line is then done */
  const startSectionFromThought = (t: NoteThinkingItem) => {
    if (!t.id) return;
    setNodeDialog({ kind: 'create', parentId: t.nodeId, label: sectionNameFromThought(t.text), chooseParent: true, thought: { id: t.id } });
  };
  const handleThoughtSectioned = async (t: { id: string }, label: string, nodeId: string) => {
    const r = await attempt(() => dataApi.resolveThought(wid, t.id, { nodeId }));
    if (!r) return;
    patch((d) => ({ ...d, thoughts: d.thoughts.map((x) => x.id === t.id ? r.thought : x) }));
    toast.show({ intent: 'success', message: `بخش «${label}» ساخته شد؛ فکر بسته شد و متنش در «فکرهای بسته» است.`, ...(activeTab !== 'context' && nodeId ? { duration: 10000, action: { label: 'دیدن بخش', onClick: () => { goFocus(nodeId); setContextViewMode('doc'); setActiveTab('context'); revealWhenThere(`node-${nodeId}`); } } } : {}) });
  };
  /** returns false when saving failed (the error toast is already shown): a caller that keeps a draft must not clear it. `quiet`: the caller shows its own confirmation (ثبت سریع) */
  const handleSaveThought = async (nodeId: string, content: string, quiet = false): Promise<boolean> => {
    if (!(await addRow(nodeId, content))) return false;
    if (!quiet) toast.show({ intent: 'success', message: 'فکر ثبت شد.', ...seeThoughts() });
    return true;
  };
  /** the way to what was just written; not offered on «فکر» itself, where it is already in sight (§۹۸) */
  const seeThoughts = () => (activeTab === 'thinking' && thinkingView !== 'notes' ? {} : { action: { label: 'دیدن', onClick: () => openThinkingSpace() } });
  const handleSaveAiThought = async (parentIds: string[], nodeId: string, text: string): Promise<boolean> => {
    if (!(await handleDeriveFrom(parentIds, nodeId, 'idea', text))) return false;
    toast.show({ intent: 'success', message: 'جواب به‌عنوان فکری تازه ذخیره شد؛ فکرهای قبلی دست نخوردند.' });
    return true;
  };
  /** a thought that continues others (an answer to a request made from them): derived, the sources stay as they are. Quiet: the caller confirms */
  const handleDeriveFrom = async (parentIds: string[], nodeId: string, kind: import('../../types').ThoughtKind | null, text: string): Promise<boolean> => {
    if (!text.trim() || !parentIds.length) return false;
    const r = await attempt(() => dataApi.deriveThought(wid, { parentIds, nodeId, kind, text: text.trim() }));
    if (!r) return false;
    patch((d) => ({ ...d, thoughts: [...d.thoughts, r.thought] }));
    return true;
  };
  const handleSaveThoughts = async (notes: Array<{ nodeId: string; content: string }>, count: number, quiet = false): Promise<boolean> => {
    if (!(await together((add) => { for (const n of notes) add(labelOf(nodes, n.nodeId, 'فکرها'), () => dataApi.createNote(wid, n.nodeId, n.content)); }))) return false;
    if (quiet) return true;
    toast.show({ intent: 'success', message: `${formatNumber(count)} فکر ثبت شد.`, ...seeThoughts() });
    return true;
  };
  /** the options of an open decision, read from the lines under it in its note */
  const optionsOfThought = (item: NoteThinkingItem) => optionsOf((data?.notes ?? []).find((n) => n.id === item.noteId)?.content ?? '', item.endLine ?? item.line, workspaceContexts, nodes);
  // «گزینه‌های تصمیم باز»: the options are lines under the decision in its note; choosing makes a PROPOSED decision, the others stay in its record
  const [optionsItemKey, setOptionsItemKey] = useState<string | null>(null);
  const optionsItem = optionsItemKey ? thinking.find((t) => t.key === optionsItemKey) ?? null : null;
  const optionsNote = optionsItem ? (data?.notes ?? []).find((n) => n.id === optionsItem.noteId) : undefined;
  /** «گزینه‌ها»: a decision with no line of its own (a derived or combined one, or its note gone) gets one first, then the options open */
  const openDecisionOptions = async (item: NoteThinkingItem) => {
    const note = (data?.notes ?? []).find((n) => n.id === item.noteId);
    if (item.id && (!note || item.sourceState || item.line < 0)) {
      const r = await attempt(() => dataApi.anchorDecisionNote(wid, item.id!));
      if (!r) return;
      patch((d) => ({ ...d, notes: r.notes, thoughts: r.thoughts }));
    }
    setOptionsItemKey(item.key);
  };
  const handleChooseOption = async (p: { question: string; chosen: { title: string; text: string }; others: Array<{ title: string; reason: string }> }) => {
    if (!optionsItem?.id) return false;
    const r = await attempt(() => dataApi.createObject(wid, {
      type: 'Decision', status: 'Proposed', provenance: 'User Input', title: clipWords(p.chosen.title, 80), content: p.chosen.text, nodeId: optionsItem.nodeId,
      record: recordOfChoice(p.question, p.chosen.title, p.others),
      source: { kind: 'note', thoughtId: optionsItem.id, noteId: optionsItem.noteId, lineKey: optionsItem.sourceLineKey ?? optionsItem.hash, quote: optionsItem.text, at: nowDate().toISOString() },
    }));
    if (!r) return false;
    patch((d) => ({ ...d, objects: [r.object, ...d.objects], relationships: r.relationships, thoughts: r.thoughts }));
    toast.show({ intent: 'success', message: `تصمیم ثبت شد؛ ${formatNumber(p.others.length)} گزینهٔ دیگر با دلیل ماندند. در «خانه» منتظر تأیید توست.`, ...(activeTab !== 'home' ? { duration: 10000, action: { label: 'مرور', onClick: () => openThinkingSpace(optionsItem.nodeId, ['waiting']) } } : {}) });
    return true;
  };
  /** optimistic: the note shows on the press (marked pending until the server has it); a failure takes it away again and
   * returns false, so the writer keeps her text (NodeNotes puts it back in the field) */
  const handleAddNote = (nodeId: string, content: string): Promise<boolean> => addRow(nodeId, content, 'note').then(Boolean);
  /** «افزودن ← یادداشت»: the same save, and where it went («quiet»: the box stays open and says it itself) */
  const handleSaveNote = async (nodeId: string, content: string, quiet = false): Promise<boolean> => {
    if (!(await handleAddNote(nodeId, content))) return false;
    if (!quiet) toast.show({ intent: 'success', message: 'یادداشت ثبت شد.', action: { label: 'دیدن', onClick: () => openNotes(nodeId) } });
    return true;
  };
  /** one row, for a note or for the thought(s) it only holds; `as` says which when the text alone could be read either way (§۱۱۰). Gives the id it was stored under, or nothing */
  const addRow = async (nodeId: string, content: string, as?: 'note'): Promise<string | undefined> => {
    const now = nowDate().toISOString();
    const temp: Note = { id: `${PENDING_NOTE}${now}-${Math.random().toString(36).slice(2, 8)}`, workspaceId: wid, nodeId, content, ...(as ? { asThought: false } : {}), createdAt: now, updatedAt: now };
    const here = (d: { workspace: { id: string } }) => d.workspace.id === wid;
    patch((d) => (here(d) ? { ...d, notes: [temp, ...d.notes] } : d));
    const r = await attempt(() => dataApi.createNote(wid, nodeId, content, as));
    if (r) patch((d) => (here(d) ? { ...d, notes: [r.note, ...d.notes.filter((n) => n.id !== temp.id)], thoughts: r.thoughts } : d));
    else patch((d) => (here(d) ? { ...d, notes: d.notes.filter((n) => n.id !== temp.id) } : d));
    return r?.note.id;
  };
  /** «تبدیل به فکر»: the whole note is one thought; «واگرد» brings the note back as it was (§۱۱۰) */
  const handleNoteToThought = async (id: string) => {
    const r = await attempt(() => dataApi.noteToThought(wid, id));
    if (!r) return;
    const put = (note: Note, thoughts: typeof r.thoughts) => patch((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? note : n)), thoughts }));
    put(r.note, r.thoughts);
    toast.show({ intent: 'success', message: 'حالا در «فکرهای باز» است.', duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.undoNoteToThought(wid, r.was, r.thought.id)).then((u) => { if (u) put(u.note, u.thoughts); }); } } });
  };
  /** a note to another section, with the thoughts written in it (they are its lines) */
  const putNoteIn = async (id: string, nodeId: string) => {
    const r = await attempt(() => dataApi.noteMoveNode(wid, id, nodeId));
    if (r) patch((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? r.note : n)), thoughts: r.thoughts }));
    return !!r;
  };
  const handleMoveNote = async (note: Note, nodeId: string) => {
    if (!(await putNoteIn(note.id, nodeId))) return false;
    const name = nodes.find((n) => n.id === nodeId)?.label;
    toast.show({ intent: 'success', message: `یادداشت به ${name ? `«${name}»` : 'بخش تازه'} رفت.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void putNoteIn(note.id, note.nodeId).then((ok) => { if (ok) toast.show({ intent: 'success', message: 'برگشت.' }); }); } } });
    return true;
  };
  /**
   * `base` = the note's `updatedAt` as it was when she began editing (the edit is of THAT text). If the stored note changed since
   * (another tab, another device: 409) it is never overwritten: the screen takes the stored one and her text stays as a new note
   * in the same section, the way a confirmed knowledge keeps an edit as a draft (decisions §۵۳ ۲, §۵۶ ۷). Nothing is lost, nothing silent.
   */
  const handleUpdateNote = async (id: string, content: string, base?: string): Promise<boolean> => {
    const cur = data?.notes.find((n) => n.id === id);
    let r: Awaited<ReturnType<typeof dataApi.updateNote>> | undefined;
    try { r = await dataApi.updateNote(wid, id, content, base ?? cur?.updatedAt); } catch (e) {
      if (isNewerElsewhere(e) && cur) {
        const kept = await handleAddNote(cur.nodeId, content);
        await reload(wid);
        if (kept) toast.show({ intent: 'warning', message: 'این یادداشت جای دیگری هم عوض شده بود؛ هر دو متن ماندند و متن تو کنارش آمد.', duration: 10000 });
        return kept;
      }
      await attempt(() => Promise.reject(e));
      return e instanceof DataApiError && e.outcome === 'stored'; // her text is there, saved the first time
    }
    const put = (x: NonNullable<typeof r>) => patch((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? x.note : n)), thoughts: x.thoughts }));
    put(r);
    // an edit of a note's own words says so with a way back (§۱۱۷); marking a line, and the row a thought is kept in, stay quiet
    const saved = r.note;
    if (cur && withoutMarkers(cur.content) !== withoutMarkers(content) && myNotes.some((n) => n.id === id)) {
      sayTextUndo(toast, 'یادداشت ذخیره شد.', () => { void attempt(() => dataApi.updateNote(wid, id, cur.content, saved.updatedAt)).then((u) => { if (u) put(u); }); });
    }
    return true;
  };
  /**
   * A small, throwaway removal: it happens at once and offers «واگرد» (the note comes back with its text, its section and its place).
   * Only when the note holds OPEN thoughts does a short dialog ask first: they stay by default («یادداشت حذف شد» on each), and the user
   * can send them away with the note — the one choice that cannot be undone by the toast.
   */
  const handleDeleteNote = async (id: string, removeThoughts = false) => {
    const r = await attempt(() => dataApi.deleteNote(wid, id, removeThoughts));
    if (!r) return;
    patch((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id), thoughts: r.thoughts }));
    const note = r.note;
    if (!note) return;
    const msg = r.removedThoughts ? `یادداشت و ${formatNumber(r.removedThoughts)} فکر باز آن حذف شد.` : r.keptThoughts ? `یادداشت حذف شد؛ ${formatNumber(r.keptThoughts)} فکر باز مانده است.` : 'یادداشت حذف شد.';
    toast.show({ intent: 'success', message: msg, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.restoreNote(wid, note, r.position)).then((x) => { if (x) patch((d) => ({ ...d, notes: [x.note, ...d.notes], thoughts: x.thoughts, canvas: r.position ? { ...d.canvas, free: [...d.canvas.free.filter((i) => i.itemRef !== `note:${note.id}`), { itemRef: `note:${note.id}`, ...r.position }] } : d.canvas })); }); } } });
  };
  const [noteDeleteAsk, setNoteDeleteAsk] = useState<{ id: string; open: number } | null>(null);
  const [noteDeleteWithThoughts, setNoteDeleteWithThoughts] = useState(false);
  const askDeleteNote = async (id: string) => {
    const open = (data?.thoughts ?? []).filter((t) => t.sourceNoteId === id && t.status === 'open').length;
    if (open === 0) { await handleDeleteNote(id); return; }
    setNoteDeleteWithThoughts(false); setNoteDeleteAsk({ id, open });
  };
  const handleExtractNote = async (id: string) => {
    setExtractingNoteId(id);
    try {
      const r = await attempt(() => dataApi.extractNote(wid, id));
      if (!r) return;
      patch((d) => ({ ...d, objects: [...r.created, ...d.objects], ledger: [r.ledger, ...d.ledger] }));
      const noteNodeId = data?.notes.find((n) => n.id === id)?.nodeId;
      toast.show({ intent: r.created.length ? 'success' : 'info', message: r.created.length ? `${formatNumber(r.created.length)} پیشنهاد ساخته شد و در «خانه» منتظر تأیید توست.` : 'در این یادداشت چیزی پیدا نشد.', ...(r.created.length > 0 && activeTab !== 'home' ? { duration: 10000, action: { label: 'مرور', onClick: () => openThinkingSpace(noteNodeId, ['waiting']) } } : {}) });
    } finally { setExtractingNoteId(null); }
  };
  /** «فکر دربارهٔ این» on an item of «مبنا»: a question tied to it, in its section */
  const thinkAboutObject = (o: ContextObject) => setThoughtDialog({ nodeId: o.nodeId, initialKind: 'question', initialAbout: [{ kind: 'object', id: o.id, label: o.title }] });
  const knownLabels = useMemo(() => labelsOf(data?.objects ?? [], data?.thoughts ?? [], data?.deliverables ?? []), [data?.objects, data?.thoughts, data?.deliverables]);
  /** what the «⋯» of a thought does, for every place that shows one: the list, Home and the canvas (core/itemActions.ts, §۱۲۶) */
  const thoughtActs: ThoughtActs = {
    workspaceId: wid, objects: workspaceContexts, nodes, thoughts: thinking, relationships: data?.relationships ?? [], knownLabels,
    optionCount: (item) => optionsOfThought(item).length,
    onRevise: handleReviseThought, onSetRest: handleSetThoughtRest, onCreateSection: createSection, onDerive: handleDeriveThought,
    onToSection: startSectionFromThought, onKeepAsNote: (item) => void handleKeepAsNote(item), onSetAside: (item) => void handleSetAsideThought(item),
    // into that section of the truth (the «بخش» control shows where she is and the way out), in the structure view
    onGoToNode: (nodeId) => { goFocus(nodeId); setContextViewMode('doc'); setActiveTab('context'); revealWhenThere(`node-${nodeId}`); },
    onThinkWithAi: startThoughtAi, onOpenObject: (o) => openContext(o),
  };
  return { putNoteIn, handleMoveNote, previewTruth, thinkAboutObject, thoughtActs, optionsOfThought, handleThoughtSectioned, handleSaveThought, handleSaveAiThought, handleDeriveFrom, handleSaveThoughts, handleSaveNote, handleNoteToThought, setOptionsItemKey, openDecisionOptions, optionsItem, optionsNote, handleChooseOption, handleAddNote, handleUpdateNote, handleDeleteNote, noteDeleteAsk, setNoteDeleteAsk, noteDeleteWithThoughts, setNoteDeleteWithThoughts, askDeleteNote, handleExtractNote };
}
