/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import type { ContextObject, Note, TreeNode } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { notesInScope } from '../../core/thinkingSpace';
import { requestAdd } from '../../core/addRequest';
import { labelOf } from '../../core/nodeTree';
import { Badge, Button, EmptyState, formatNumber } from '../../ui';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { NoteList } from './NoteList';
import { SectionScope, scopeWords } from './SectionScope';

interface Props {
  /** the notes she wrote as notes (core/noteRecord.ts) */
  notes: Note[];
  nodes: TreeNode[];
  objects: ContextObject[];
  thoughts?: NoteThinkingItem[];
  nodeId?: string;
  own?: boolean;
  onNodeChange: (id: string | undefined) => void;
  onOwnChange: (own: boolean) => void;
  /** the note she came for */
  shown?: string;
  /** a file is kept as a note is, as it stands (§۱۱۰): the way to the files is here */
  files: { count: number; onOpen: () => void };
  onOpenObject: (o: ContextObject) => void;
  handlers: Pick<React.ComponentProps<typeof NoteList>, 'wid' | 'extractingId' | 'onAdd' | 'onUpdate' | 'onDelete' | 'onExtract' | 'onSplit' | 'onToBasis' | 'onToThought' | 'onVersions' | 'onMove' | 'onCreateSection'>;
}

/**
 * «یادداشت‌ها», a view of «فکر» (decisions §۱۲۵): «what did I keep, and where is it?». It was a choice in the filter of the thoughts, which
 * showed something the unfiltered list never had. Here the only filter is the section, and it only takes notes away. A note has no kind and
 * no label (§۱۰۵), so there is nothing else to narrow by. One list, the newest first, each with its
 * section's name: one section's notes together are the filter's to show (§۱۴۶).
 */
export const NotesView: React.FC<Props> = ({ notes, nodes, objects, thoughts, nodeId, own, onNodeChange, onOwnChange, shown, files, onOpenObject, handlers }) => {
  const shownNotes = useMemo(() => notesInScope(notes, nodes, nodeId, own), [notes, nodes, nodeId, own]);
  const count = shownNotes.length;
  const clear = () => onNodeChange(undefined);
  return (
    <div className="flex flex-col gap-stack-lg" data-testid="thinking-notes">
      {(notes.length > 0 || nodeId) && <>
        <ListFilters slotId="thinking-filter-slot" title="فیلتر یادداشت‌ها" active={nodeId ? 1 : 0} shown={count} onClear={clear} testId="thinking">
          <div className="flex flex-col gap-stack-lg"><SectionScope nodes={nodes} nodeId={nodeId} own={own} onNodeChange={onNodeChange} onOwnChange={onOwnChange} /></div>
        </ListFilters>
        <ActiveFilters chips={nodeId ? [{ id: 'node', label: scopeWords(nodes, nodeId, own), onRemove: clear }] : []} onClear={clear} testId="thinking" />
      </>}
      {/* the list of files is the space's, so its count is not offered while one section is chosen */}
      {files.count > 0 && !nodeId && <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconStart="Paperclip" data-testid="thinking-files-link" onClick={files.onOpen}>{`${formatNumber(files.count)} فایل`}</Button></div>}
      {count === 0 && !nodeId
        ? <EmptyState title="یادداشتی این‌جا نیست" description="صورت‌جلسه، یک پیام یا هر متنی که می‌خواهی همان‌طور که هست بماند." action={<Button variant="secondary" iconStart="Plus" onClick={() => requestAdd({ kind: 'note' })}>افزودن یادداشت</Button>} />
        : <section className="flex flex-col gap-stack-lg" aria-label="یادداشت‌ها">
            <div className="flex flex-wrap items-center gap-x-inline-md gap-y-stack-xs">
              <h2 className="title-3 text-text-default">یادداشت‌ها ({formatNumber(count)})</h2>
              <Badge intent="neutral" icon="EyeOff">فقط برای خودت؛ جایی فرستاده نمی‌شود</Badge>
            </div>
            <NoteList nodes={nodes} notes={shownNotes} thoughts={thoughts} objects={objects} onOpenObject={onOpenObject} composeIn={nodeId} shown={shown} {...handlers} />
          </section>}
    </div>
  );
};
