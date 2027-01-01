/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of thinking: the thought dialog and the note-removal question. Each lazy dialog loads the first time it is opened. */

import { useEffect } from 'react';
import { lineDraft } from '../../core/noteDraft';
import { thoughtItem } from '../../core/thinkingMarkers';
import { Button, Checkbox, Dialog, formatNumber } from '../../ui';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ThoughtDialog = lazyNamed(() => import('../../components/thinking/ThoughtDialog'), 'ThoughtDialog', { warm: true });
const ThoughtReader = lazyNamed(() => import('../../components/thinking/ThoughtReader'), 'ThoughtReader');
const NoteReader = lazyNamed(() => import('../../components/thinking/NoteReader'), 'NoteReader');

export type ThinkingDialogsProps = Pick<ReadyScope, 'askDeleteNote' | 'createSection' | 'data' | 'extractingNoteId' | 'handleDeleteNote' | 'handleExtractNote' | 'handleMoveNote' | 'handleNoteToThought' | 'handleSaveThought' | 'handleSaveThoughts' | 'handleSplitNote' | 'handleUpdateNote' | 'myNotes' | 'nodes' | 'noteDeleteAsk' | 'noteDeleteWithThoughts' | 'openContext' | 'openVersions' | 'readingNote' | 'readingThought' | 'setReadingNote' | 'setReadingThought' | 'setNoteDeleteAsk' | 'setNoteDeleteWithThoughts' | 'setThoughtDialog' | 'thinking' | 'thoughtActs' | 'thoughtDialog' | 'workspaceContexts'>;

export function ThinkingDialogs({ askDeleteNote, createSection, data, extractingNoteId, handleDeleteNote, handleExtractNote, handleMoveNote, handleNoteToThought, handleSaveThought, handleSaveThoughts, handleSplitNote, handleUpdateNote, myNotes, nodes, noteDeleteAsk, noteDeleteWithThoughts, openContext, openVersions, readingNote, readingThought, setReadingNote, setReadingThought, setNoteDeleteAsk, setNoteDeleteWithThoughts, setThoughtDialog, thinking, thoughtActs, thoughtDialog, workspaceContexts }: ThinkingDialogsProps) {
  const held = readingThought ? (data.thoughts ?? []).find((t) => t.id === readingThought.id) : undefined;
  // A search can open a thought that was already closed, but closing or converting a thought being read still dismisses it.
  const readClosed = readingThought?.mode === 'closed';
  const stillReadable = held && (held.status === 'resolved') === readClosed && (!readClosed || !myNotes.some((n) => n.id === held.id));
  const thought = stillReadable ? thoughtItem(held) : undefined;
  const note = readingNote ? myNotes.find((n) => n.id === readingNote) : undefined;
  useEffect(() => { if (readingThought && !stillReadable) setReadingThought(null); }, [readingThought, stillReadable, setReadingThought]);
  useEffect(() => { if (readingNote && !note) setReadingNote(null); }, [readingNote, note, setReadingNote]);
  return (
    <>
    {/* Context Object Add/Edit Modal */}
    <Dialog
      open={!!noteDeleteAsk} onClose={() => setNoteDeleteAsk(null)} size="sm" title="حذف یادداشت"
      description={noteDeleteAsk ? `این یادداشت ${formatNumber(noteDeleteAsk.open)} فکر باز دارد. فکرها مال خودت‌اند؛ اگر چیزی نگویی می‌مانند و روی هر کدام نوشته می‌شود «یادداشت حذف شد».` : undefined}
      footer={<><Button variant="ghost" data-cancel onClick={() => setNoteDeleteAsk(null)}>انصراف</Button><Button variant="danger" iconStart="Trash2" onClick={() => { const ask = noteDeleteAsk; setNoteDeleteAsk(null); if (ask) void handleDeleteNote(ask.id, noteDeleteWithThoughts); }}>حذف یادداشت</Button></>}
    >
      <div className="flex flex-col gap-stack-xs">
        <Checkbox label={`فکرهای باز هم بروند (${formatNumber(noteDeleteAsk?.open ?? 0)} فکر)`} checked={noteDeleteWithThoughts} onChange={(e) => setNoteDeleteWithThoughts(e.target.checked)} />
        <p className="body-sm text-text-subtle">با «واگرد» متن یادداشت برمی‌گردد و فکرهایش دوباره ساخته می‌شوند، ولی بی تاریخچهٔ قبلی.</p>
      </div>
    </Dialog>
    <Deferred when={!!thoughtDialog}><ThoughtDialog wid={data.workspace.id} open={!!thoughtDialog} onClose={() => setThoughtDialog(null)} nodes={nodes} objects={workspaceContexts} thoughts={data.thoughts ?? []} nodeId={thoughtDialog?.nodeId} initialKind={thoughtDialog?.initialKind} initialAbout={thoughtDialog?.initialAbout} initialText={thoughtDialog?.initialText} onSave={handleSaveThought} onSaveMany={handleSaveThoughts} onCreateSection={createSection} /></Deferred>
    <Deferred when={!!thought}>{thought && <ThoughtReader item={thought} acts={thoughtActs} startEdit={readingThought?.mode === 'edit'} onClose={() => setReadingThought(null)} />}</Deferred>
    <Deferred when={!!note}>{note && <NoteReader note={note} onClose={() => setReadingNote(null)} nodes={nodes} thoughts={thinking} objects={workspaceContexts} onOpenObject={(o) => openContext(o)} acts={{ extractingId: extractingNoteId, onUpdate: handleUpdateNote, onDelete: askDeleteNote, onExtract: handleExtractNote, onSplit: handleSplitNote, onToThought: handleNoteToThought, onVersions: (id) => openVersions('note', id), onMove: handleMoveNote, onCreateSection: thoughtActs.onCreateSection, onToBasis: (n, raw) => openContext(lineDraft(n, raw), n.nodeId) }} />}</Deferred>
    </>
  );
}
