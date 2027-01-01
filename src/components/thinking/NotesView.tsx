/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { startTransition, useEffect, useMemo, useState } from 'react';
import type { ContextObject, Note, StoredFile, TreeNode } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { filesInScope, notesInScope } from '../../core/thinkingSpace';
import { newestWritten } from '../../core/newestWritten';
import { firstWords } from '../../core/noteRecord';
import { isPendingNote } from '../../core/pendingNote';
import { requestAdd } from '../../core/addRequest';
import { labelOf } from '../../core/nodeTree';
import { Badge, Button, Card, EmptyState, Icon, PageEnd, cx, formatJalaliDate, formatNumber, useLeaving } from '../../ui';
import { Facts } from '../shared/Facts';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { NoteReader } from './NoteReader';
import type { NoteActs } from './NoteReader';
import { SectionScope } from './SectionScope';
import { scopeWords } from '../../core/place';

interface Props {
  /** the notes she wrote as notes (core/noteRecord.ts) */
  notes: Note[];
  /** a file is kept as a note is, as it stands (§۱۱۰): it stands among them, by its day */
  files: StoredFile[];
  onOpenFiles: () => void;
  nodes: TreeNode[];
  objects: ContextObject[];
  thoughts?: NoteThinkingItem[];
  nodeId?: string;
  own?: boolean;
  onNodeChange: (id: string | undefined) => void;
  onOwnChange: (own: boolean) => void;
  /** on a section's own page the section is the page, not a filter; this is the way to every note of the space */
  onWhole?: () => void;
  /** the note she came for: opened, and forgotten once it is */
  shown?: string;
  onShown: () => void;
  onOpenObject: (o: ContextObject) => void;
  acts: NoteActs;
}

type Row = { id: string; createdAt?: string; note?: Note; file?: StoredFile };

/** the rows the page comes with; the rest of a long list is built right after, so a press on «یادداشت» is answered at once */
const FIRST_ROWS = 12;

/**
 * «یادداشت»: «what did I keep, and where is it?» (decisions §۱۲۵, §۱۷۶). The only filter is the section, and it only takes rows away: a note has no kind and no label (§۱۰۵). One list with the
 * files, the newest first, each with its section and its day (§۱۴۶). A row is the text's first words; a press opens it whole.
 * It has no box of its own: writing one is «افزودن», which starts here with this kind and, on a section, that section (§۱۷۸).
 */
export const NotesView: React.FC<Props> = ({ notes, files, onOpenFiles, nodes, objects, thoughts, nodeId, own, onNodeChange, onOwnChange, onWhole, shown, onShown, onOpenObject, acts }) => {
  const mine = useMemo(() => notesInScope(notes, nodes, nodeId, own), [notes, nodes, nodeId, own]);
  const kept = useMemo(() => filesInScope(files, nodes, nodeId, own), [files, nodes, nodeId, own]);
  const all = useMemo(() => newestWritten<Row>([...mine.map((note) => ({ id: note.id, createdAt: isPendingNote(note.id) ? undefined : note.createdAt, note })), ...kept.map((file) => ({ id: file.id, createdAt: file.createdAt, file }))]), [mine, kept]);
  const [ahead, setAhead] = useState(true);
  // two frames: the first rows are painted before the rest is built
  useEffect(() => { if (ahead) requestAnimationFrame(() => requestAnimationFrame(() => startTransition(() => setAhead(false)))); }, [ahead]);
  const { rows, rowRef } = useLeaving(ahead ? all.slice(0, FIRST_ROWS) : all, (r) => r.id);
  const [reading, setReading] = useState<string | null>(null);
  const read = reading ? notes.find((n) => n.id === reading) : undefined; // deleted, or made a thought: there is nothing left to read
  // the id must not stay: when that note comes back, the list would open it again with no press
  useEffect(() => { if (reading && !notes.some((n) => n.id === reading)) setReading(null); }, [reading, notes]);
  const focusRow = (id: string) => { const row = document.getElementById(`note-${id}`); row?.scrollIntoView({ block: 'center' }); (row?.querySelector<HTMLElement>('[role=button],button') ?? row)?.focus({ preventScroll: true }); };
  // a search or an item's source came for one note: its row first, so closing the text leaves her on it
  useEffect(() => {
    if (!shown || ahead) return;
    if (all.some((r) => r.id === shown)) { focusRow(shown); setReading(shown); }
    onShown();
  }, [shown, ahead, all]); // eslint-disable-line react-hooks/exhaustive-deps
  const clear = () => onNodeChange(undefined);
  const counts = [(mine.length > 0 || !kept.length) && `یادداشت‌ها (${formatNumber(mine.length)})`, kept.length > 0 && `فایل‌ها (${formatNumber(kept.length)})`].filter(Boolean).join('، ');
  return (
    <div className="flex flex-col gap-stack-lg" data-testid="notes-list">
      {!onWhole && (notes.length + files.length > 0 || nodeId) && (
        <ListFilters slotId="notes-filter-slot" title="فیلتر یادداشت‌ها" active={nodeId !== undefined ? 1 : 0} shown={all.length} onClear={clear} testId="notes">
          <div className="flex flex-col gap-stack-lg"><SectionScope nodes={nodes} nodeId={nodeId} own={own} unsectioned={notes.some((n) => !n.nodeId)} onNodeChange={onNodeChange} onOwnChange={onOwnChange} /></div>
        </ListFilters>
      )}
      {!onWhole && <ActiveFilters chips={nodeId !== undefined ? [{ id: 'node', label: nodeId ? scopeWords(nodes, nodeId, own) : 'بی‌بخش', onRemove: clear }] : []} onClear={clear} testId="notes" />}
      {all.length === 0 && nodeId === undefined
        ? <EmptyState figure="notes" title="یادداشتی این‌جا نیست" description="صورت‌جلسه، یک پیام یا هر متنی که می‌خواهی همان‌طور که هست بماند." action={<Button variant="secondary" iconStart="Plus" onClick={() => requestAdd({ kind: 'note' })}>افزودن یادداشت</Button>} />
        : <section className="flex flex-col gap-stack-sm" aria-label={kept.length ? 'یادداشت‌ها و فایل‌ها' : 'یادداشت‌ها'}>
            <div className="flex min-h-control-sm items-center"><h2 className="title-3 text-text-default">{counts}</h2></div>
            <div><Badge intent="neutral" icon="EyeOff">فقط برای خودت؛ جایی فرستاده نمی‌شود</Badge></div>
            {rows.length > 0 && <ul className="flex flex-col gap-stack-sm" aria-label="یادداشت‌ها">
              {rows.map(({ item: r, key, entering }) => {
                const row = { id: `note-${r.id}`, tabIndex: -1, ref: rowRef(key), className: cx(entering && 'mb-appear') };
                const section = (id?: string) => (id && id !== nodeId ? [labelOf(nodes, id, '')].filter(Boolean) : []);
                if (r.file) return (
                  <li key={key} {...row} data-row="file"><Card padding="md" onClick={onOpenFiles} className="flex flex-col gap-stack-xs">
                    <span className="body flex items-start gap-inline-sm text-text-default"><span className="mb-lead text-icon-subtle"><Icon name="Paperclip" size="sm" /></span><bdi className="line-clamp-2 min-w-space-0 break-words">{r.file.name}</bdi></span>
                    <Facts sections={section(r.file.nodeId)} rest={[formatJalaliDate(r.file.createdAt)]} />
                  </Card></li>
                );
                const n = r.note!, words = firstWords(n.content), waiting = isPendingNote(n.id), [written, edited] = [formatJalaliDate(n.createdAt), formatJalaliDate(n.updatedAt)];
                return (
                  // a note still on its way does not open yet: its actions would reach the server with an id it never gave
                  <li key={key} {...row} data-row="note" aria-busy={waiting || undefined}><Card padding="md" onClick={waiting ? undefined : () => setReading(n.id)} className="flex flex-col gap-stack-xs">
                    <span className="body flex items-start gap-inline-sm text-text-default"><span className="mb-lead text-icon-subtle"><Icon name="StickyNote" size="sm" /></span><span className={cx('min-w-space-0', words.rest ? 'line-clamp-1 font-bold' : 'line-clamp-3')}>{words.first}</span></span>
                    {words.rest && <span className="body-sm line-clamp-2 text-text-subtle">{words.rest}</span>}
                    <Facts sections={section(n.nodeId)} rest={[written, edited !== written && `ویرایش ${edited}`]} />
                  </Card></li>
                );
              })}
            </ul>}
            {rows.length === 0 && nodeId !== undefined && <EmptyState title={nodeId ? 'در این بخش یادداشتی نیست' : 'یادداشت بی‌بخشی نیست'} action={(
              <span className="flex flex-wrap items-center gap-inline-sm">
                <Button variant="secondary" iconStart="Plus" onClick={() => requestAdd({ kind: 'note', nodeId })}>افزودن یادداشت</Button>
                {notes.length + files.length > 0 && <Button variant="ghost" onClick={onWhole ?? clear}>یادداشت‌های کل فضا</Button>}
              </span>
            )} />}
          </section>}
      <PageEnd figure="notes" whole={nodeId === undefined && !ahead} />
      {read && <NoteReader key={read.id} note={read} onClose={() => setReading(null)} acts={acts} nodes={nodes} thoughts={thoughts} objects={objects} onOpenObject={onOpenObject} />}
    </div>
  );
};
