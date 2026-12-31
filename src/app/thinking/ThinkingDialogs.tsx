/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of thinking: the thought dialog and the note-removal question. Each lazy dialog loads the first time it is opened. */

import { useEffect } from 'react';
import { thoughtItem } from '../../core/thinkingMarkers';
import { Button, Checkbox, Dialog, formatNumber } from '../../ui';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const ThoughtDialog = lazyNamed(() => import('../../components/thinking/ThoughtDialog'), 'ThoughtDialog', { warm: true });
const ThoughtReader = lazyNamed(() => import('../../components/thinking/ThoughtReader'), 'ThoughtReader');

export type ThinkingDialogsProps = Pick<ReadyScope, 'createSection' | 'data' | 'handleDeleteNote' | 'handleSaveThought' | 'handleSaveThoughts' | 'nodes' | 'noteDeleteAsk' | 'noteDeleteWithThoughts' | 'readingThought' | 'setReadingThought' | 'setNoteDeleteAsk' | 'setNoteDeleteWithThoughts' | 'setThoughtDialog' | 'thoughtActs' | 'thoughtDialog' | 'thoughtStartEdit' | 'workspaceContexts'>;

export function ThinkingDialogs({ createSection, data, handleDeleteNote, handleSaveThought, handleSaveThoughts, nodes, noteDeleteAsk, noteDeleteWithThoughts, readingThought, setReadingThought, setNoteDeleteAsk, setNoteDeleteWithThoughts, setThoughtDialog, thoughtActs, thoughtDialog, thoughtStartEdit, workspaceContexts }: ThinkingDialogsProps) {
  const held = readingThought ? (data.thoughts ?? []).find((t) => t.id === readingThought) : undefined;
  const openThought = held && held.status !== 'resolved' ? thoughtItem(held) : undefined;
  useEffect(() => { if (held?.status === 'resolved') setReadingThought(null); }, [held?.status, setReadingThought]);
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
    <Deferred when={!!openThought}>{openThought && <ThoughtReader item={openThought} acts={thoughtActs} startEdit={thoughtStartEdit} onClose={() => setReadingThought(null)} />}</Deferred>
    </>
  );
}
