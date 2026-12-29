/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The list of notes and files with everything it needs from the app: the same one on «یادداشت» and on a section's page. */

import { lineDraft } from '../../core/noteDraft';
import type { SectionPlace } from '../../core/place';
import { PageSuspense, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

const NotesView = lazyNamed(() => import('../../components/thinking/NotesView'), 'NotesView', { warm: true });

export type NotesListProps = Pick<ReadyScope, 'data' | 'myNotes' | 'nodes' | 'workspaceContexts' | 'thinking' | 'pageFilter' | 'setPageFilter' | 'setActiveTab' | 'landing' | 'setLanding' | 'setFilesOpen' | 'openContext' | 'handleAddNote' | 'extractingNoteId' | 'handleUpdateNote' | 'askDeleteNote' | 'handleExtractNote' | 'handleSplitNote' | 'handleNoteToThought' | 'openVersions' | 'handleMoveNote' | 'thoughtActs'> & {
  /** a section's page: its notes and no others */
  within?: SectionPlace;
};

export function NotesList({ within, data, myNotes, nodes, workspaceContexts, thinking, pageFilter, setPageFilter, setActiveTab, landing, setLanding, setFilesOpen, openContext, handleAddNote, extractingNoteId, handleUpdateNote, askDeleteNote, handleExtractNote, handleSplitNote, handleNoteToThought, openVersions, handleMoveNote, thoughtActs }: NotesListProps) {
  const at = within ?? pageFilter;
  return (
    <PageSuspense><NotesView
      wid={data.workspace.id}
      notes={myNotes}
      files={data.files}
      onOpenFiles={() => setFilesOpen(true)}
      nodes={nodes}
      objects={workspaceContexts}
      thoughts={thinking}
      nodeId={at.nodeId}
      own={at.own}
      onNodeChange={(nodeId) => setPageFilter({ nodeId })}
      onOwnChange={(own) => setPageFilter({ ...pageFilter, own })}
      onWhole={within && (() => setActiveTab('notes'))}
      shown={landing?.noteId}
      onShown={() => setLanding(undefined)}
      onOpenObject={(o) => openContext(o)}
      onAdd={handleAddNote}
      acts={{ extractingId: extractingNoteId, onUpdate: handleUpdateNote, onDelete: askDeleteNote, onExtract: handleExtractNote, onSplit: handleSplitNote, onToThought: handleNoteToThought, onVersions: (id) => openVersions('note', id), onMove: handleMoveNote, onCreateSection: thoughtActs.onCreateSection, onToBasis: (note, raw) => openContext(lineDraft(note, raw), note.nodeId) }}
    /></PageSuspense>
  );
}
