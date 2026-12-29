/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, Note, StoredFile, TreeNode } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import type { TellHere } from '../../core/notStored';
import { filesInScope, notesInScope } from '../../core/thinkingSpace';
import { NOTES_BESIDE, newestWritten } from '../../core/thinkingParts';
import { firstWords } from '../../core/noteRecord';
import { isPendingNote } from '../../core/pendingNote';
import { requestAdd } from '../../core/addRequest';
import { labelOf } from '../../core/nodeTree';
import { sendAdd } from '../../services/unsentAdds';
import { Badge, Button, Card, EmptyState, Icon, cx, formatJalaliDate, formatNumber, useLeaving } from '../../ui';
import { Facts } from '../shared/Facts';
import { ActiveFilters, ListFilters } from '../shared/ListFilters';
import { MentionTextarea } from '../shared/MentionTextarea';
import { UnsentAdds } from '../shared/UnsentAdds';
import { NoteReader } from './NoteReader';
import type { NoteActs } from './NoteReader';
import { SectionScope, scopeWords } from './SectionScope';

interface Props {
  wid: string;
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
  /** it stands beside the thoughts: the filters are theirs, and only the newest are listed until the rest is asked for */
  beside: boolean;
  /** the rest of a long list was asked for */
  rest: boolean;
  onRest: () => void;
  /** chosen in the switch: the first rows come with the view, the rest right after it, so a long list never holds the last view on the screen */
  quick: boolean;
  /** «فیلترها» in the page's head is this view's to put there */
  filters: boolean;
  /** the note she came for: opened, and forgotten once it is */
  shown?: string;
  onShown: () => void;
  onOpenObject: (o: ContextObject) => void;
  onAdd: (nodeId: string, content: string, tell?: TellHere) => Promise<unknown>;
  acts: NoteActs;
}

type Row = { id: string; createdAt?: string; note?: Note; file?: StoredFile };

/** optimistic (useNotes.handleAddNote): the note is in the list on the press and the field is empty for the next one; if the server refuses it,
 *  the note leaves the list and stands by the field as not stored yet (§۱۷۱) */
const NewNote: React.FC<{ wid: string; nodeId: string; objects: ContextObject[]; onAdd: Props['onAdd'] }> = ({ wid, nodeId, objects, onAdd }) => {
  const [draft, setDraft] = useState('');
  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    await sendAdd({ wid, kind: 'note', nodeId, text }, async (tell) => (await onAdd(nodeId, text, tell)) !== false);
  };
  return (
    <div className="flex flex-col gap-stack-xs">
      <MentionTextarea label="یادداشت تازه" structure="lists" rows={2} value={draft} onValueChange={setDraft} objects={objects} placeholder="صورت‌جلسه، یک پیام، یا هر متنی که می‌خواهی نگه داری." hint="متن همان‌طور می‌ماند؛ هر خطش بعداً می‌تواند فکر شود یا به مبنا برود. با @ از یک مورد نام ببر." />
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" iconStart="Plus" disabled={!draft.trim()} onClick={add}>افزودن یادداشت</Button>
      </div>
      {/* no box here, no way back into it: then it is said with the way to «افزودن», which shows it (`useUnsentReminder`) */}
      <UnsentAdds wid={wid} kind="note" nodeId={nodeId} onEdit={draft.trim() ? undefined : setDraft} />
    </div>
  );
};

/**
 * «یادداشت‌ها» of «فکر»: «what did I keep, and where is it?» (decisions §۱۲۵, §۱۷۳). A view of its own, or the column beside the thoughts where the page
 * has room. The only filter is the section, and it only takes rows away: a note has no kind and no label (§۱۰۵). One list with the
 * files, the newest first, each with its section and its day (§۱۴۶). A row is the text's first words; a press opens it whole.
 */
export const NotesView: React.FC<Props> = ({ wid, notes, files, onOpenFiles, nodes, objects, thoughts, nodeId, own, onNodeChange, onOwnChange, beside, rest, onRest, quick, filters, shown, onShown, onOpenObject, onAdd, acts }) => {
  const mine = useMemo(() => notesInScope(notes, nodes, nodeId, own), [notes, nodes, nodeId, own]);
  const kept = useMemo(() => filesInScope(files, nodes, nodeId, own), [files, nodes, nodeId, own]);
  const all = useMemo(() => newestWritten<Row>([...mine.map((note) => ({ id: note.id, createdAt: isPendingNote(note.id) ? undefined : note.createdAt, note })), ...kept.map((file) => ({ id: file.id, createdAt: file.createdAt, file }))]), [mine, kept]);
  const capped = beside && !rest && all.length > NOTES_BESIDE;
  const [ahead, setAhead] = useState(quick);
  // two frames: the first rows are painted before the rest is built
  useEffect(() => { if (ahead) requestAnimationFrame(() => requestAnimationFrame(() => startTransition(() => setAhead(false)))); }, [ahead]);
  const { rows, rowRef } = useLeaving(capped || ahead ? all.slice(0, NOTES_BESIDE) : all, (r) => r.id);
  const [reading, setReading] = useState<string | null>(null);
  const read = reading ? notes.find((n) => n.id === reading) : undefined; // deleted, or made a thought: there is nothing left to read
  const list = useRef<HTMLUListElement>(null);
  const focusRow = (id: string) => { const row = document.getElementById(`note-${id}`); row?.scrollIntoView({ block: 'center' }); (row?.querySelector<HTMLElement>('[role=button],button') ?? row)?.focus({ preventScroll: true }); };
  // a search or an item's source came for one note: its row first, so closing the text leaves her on it
  useEffect(() => {
    if (!shown || ahead) return;
    if (capped && all.findIndex((r) => r.id === shown) >= NOTES_BESIDE) { onRest(); return; }
    if (all.some((r) => r.id === shown)) { focusRow(shown); setReading(shown); }
    onShown();
  }, [shown, capped, ahead, all]); // eslint-disable-line react-hooks/exhaustive-deps
  const showRest = () => { const next = all[NOTES_BESIDE]; onRest(); requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[id="note-${next.id}"] [role=button]`)?.focus({ preventScroll: true })); };
  const clear = () => onNodeChange(undefined);
  const counts = [(mine.length > 0 || !kept.length) && `یادداشت‌ها (${formatNumber(mine.length)})`, kept.length > 0 && `فایل‌ها (${formatNumber(kept.length)})`].filter(Boolean).join('، ');
  return (
    <div className="flex flex-col gap-stack-lg" data-testid="thinking-notes">
      {filters && (notes.length + files.length > 0 || nodeId) && (
        <ListFilters slotId="thinking-filter-slot" title="فیلتر یادداشت‌ها" active={nodeId ? 1 : 0} shown={all.length} onClear={clear} testId="thinking">
          <div className="flex flex-col gap-stack-lg"><SectionScope nodes={nodes} nodeId={nodeId} own={own} onNodeChange={onNodeChange} onOwnChange={onOwnChange} /></div>
        </ListFilters>
      )}
      <ActiveFilters chips={nodeId ? [{ id: 'node', label: scopeWords(nodes, nodeId, own), onRemove: clear }] : []} onClear={clear} testId="thinking-notes" />
      {all.length === 0 && !nodeId
        ? <EmptyState title="یادداشتی این‌جا نیست" description="صورت‌جلسه، یک پیام یا هر متنی که می‌خواهی همان‌طور که هست بماند." action={<Button variant="secondary" iconStart="Plus" onClick={() => requestAdd({ kind: 'note' })}>افزودن یادداشت</Button>} />
        : <section className="flex flex-col gap-stack-sm" aria-label={kept.length ? 'یادداشت‌ها و فایل‌ها' : 'یادداشت‌ها'}>
            <div className="flex min-h-control-sm items-center"><h2 className="title-3 text-text-default">{counts}</h2></div>
            <div><Badge intent="neutral" icon="EyeOff">فقط برای خودت؛ جایی فرستاده نمی‌شود</Badge></div>
            {nodeId && <NewNote key={nodeId} wid={wid} nodeId={nodeId} objects={objects} onAdd={onAdd} />}
            {rows.length > 0 && <ul ref={list} className="flex flex-col gap-stack-sm" aria-label="یادداشت‌ها">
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
            {capped && <div><Button size="sm" variant="ghost" iconEnd="ChevronDown" data-testid="notes-rest" onClick={showRest}>{`نمایش ${formatNumber(all.length - NOTES_BESIDE)} مورد دیگر`}</Button></div>}
          </section>}
      {read && <NoteReader key={read.id} note={read} onClose={() => setReading(null)} acts={acts} nodes={nodes} thoughts={thoughts} objects={objects} onOpenObject={onOpenObject} />}
    </div>
  );
};
