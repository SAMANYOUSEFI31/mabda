/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject, Note, TreeNode } from '../../types';
import { MentionTextarea } from '../shared/MentionTextarea';
import { NoteLines } from './NoteLines';
import { canSplit } from '../../core/thinkingMarkers';
import { madeFromLine } from '../../core/noteDraft';
import { isPendingNote } from '../../core/pendingNote';
import { ChangeSectionDialog } from '../shared/ChangeSectionDialog';
import { Facts } from '../shared/Facts';
import { itemMenu, notHere } from '../shared/itemMenu';
import { labelOf } from '../../core/nodeTree';
import { noteState, onlyLine } from '../../core/noteRecord';
import { WHOLE_LINES, textFits } from '../../core/outputText';
import { Button, FormScope, IconButton, Menu, cx, formatJalaliDate, useLeaving } from '../../ui';
import { UnsentAdds } from '../shared/UnsentAdds';
import { sendAdd } from '../../services/unsentAdds';
import type { TellHere } from '../../core/notStored';
import { useNoteEdit } from './useNoteEdit';
import { useAiStatus } from '../../services/aiStatus';

interface Props {
  wid: string;
  /** in the order they are shown */
  notes: Note[];
  /** the thoughts her lines became: a line that only ends with «؟» is a thought when one of these is it (§۱۱۰) */
  thoughts?: Array<{ noteId: string; sourceLineKey?: string; sourceState?: string }>;
  /** for «@»: the knowledge a note can name (a note itself holds no relationship) */
  objects: ContextObject[];
  extractingId: string | null;
  onAdd: (nodeId: string, content: string, tell?: TellHere) => Promise<unknown>;
  /** `false` = it was not saved (a conflict, the network): the edit box stays open with what she typed */
  onUpdate: (noteId: string, content: string, base?: string) => Promise<boolean>;
  onDelete: (noteId: string) => Promise<void>;
  /** «استخراج»: the note becomes Proposed objects (never facts) */
  onExtract: (noteId: string) => Promise<void>;
  /** a line of the note to «مبنا»: opens its form with the line (§۸۴, §۱۱۰) */
  onToBasis?: (note: Note, raw: string) => void;
  /** the whole note is one thought (§۱۱۰) */
  onToThought: (noteId: string) => Promise<void>;
  /** «تغییر بخش…» (§۱۲۶) */
  nodes: TreeNode[];
  onMove: (note: Note, nodeId: string) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  /** «نسخه‌های قبلی»: what it said before each edit (§۱۱۷) */
  onVersions: (noteId: string) => void;
  /** opens an item of «مبنا» (the one a line already became) */
  onOpenObject?: (o: ContextObject) => void;
  /** «ساخت بخش از تیترها»: a note with several ## headings → one child node per section (the note stays) */
  onSplit?: (noteId: string) => Promise<void>;
  /** the one section the view is on: the box for a new note stands above its notes, where the new one lands (§۱۴۶) */
  composeIn?: string;
  /** the note she came for (a search, an item's source): open, however long */
  shown?: string;
}

/** Free-form notes, of one section or of all. They are not injected automatically; «استخراج» reads one only on explicit click. */
export const NoteList: React.FC<Props> = ({ wid, nodes, onMove, onCreateSection, notes, thoughts, objects, extractingId, onAdd, onUpdate, onDelete, onExtract, onSplit, onToBasis, onToThought, onVersions, onOpenObject, composeIn, shown }) => {
  const { managedEnabled } = useAiStatus(); // «استخراج» reads a note with the managed AI: with it off it is not offered
  const [draft, setDraft] = useState('');
  // a long note is its first lines and «بقیهٔ متن», as an output is (§۱۰۷): the view is a list to find a text in
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const [moving, setMoving] = useState<Note | null>(null);
  const noteEdit = useNoteEdit((e) => onUpdate(e.id, e.text.trim(), e.base)), editing = noteEdit.editing;

  // optimistic (useNotes.handleAddNote): the note is in the list on the press and the field is empty for the next one; if the
  // server refuses it, the note leaves the list and stands by the field as not stored yet (§۱۷۱)
  const add = async () => {
    const text = draft.trim();
    if (!text || !composeIn) return;
    setDraft('');
    await sendAdd({ wid, kind: 'note', nodeId: composeIn, text }, async (tell) => (await onAdd(composeIn, text, tell)) !== false);
  };

  // a note added comes in above the others; a deleted one fades and its gap closes (motion.md «حذف و بایگانی ردیف»)
  const { rows, rowRef } = useLeaving(notes, (n) => n.id);
  return (
    <div className="flex flex-col gap-stack-sm">
      {composeIn && <div className="flex flex-col gap-stack-xs">
        <MentionTextarea label="یادداشت تازه" structure="lists" rows={2} value={draft} onValueChange={setDraft} objects={objects} placeholder="صورت‌جلسه، یک پیام، یا هر متنی که می‌خواهی نگه داری." hint="متن همان‌طور می‌ماند؛ هر خطش بعداً می‌تواند فکر شود یا به مبنا برود. با @ از یک مورد نام ببر." />
        <div className="flex justify-end">
          <Button size="sm" variant="secondary" iconStart="Plus" disabled={!draft.trim()} onClick={add}>افزودن یادداشت</Button>
        </div>
        {/* no box here, no way back into it: then it is said with the way to «افزودن», which shows it (`useUnsentReminder`) */}
        <UnsentAdds wid={wid} kind="note" nodeId={composeIn} onEdit={draft.trim() ? undefined : setDraft} />
      </div>}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-stack-sm" aria-label="یادداشت‌ها">
          {rows.map(({ item: n, key, entering }) => {
            const long = !textFits(n.content);
            const whole = !long || open.has(n.id) !== (n.id === shown);
            const state = noteState(n, thoughts ?? []);
            const line = onlyLine(n.content, !state.whole); // one line: its own «⋯» would stand right above the note's, for the same words
            const madeOf = (raw: string) => { const o = onOpenObject && madeFromLine(n.id, raw, objects); return o ? { open: () => onOpenObject!(o) } : undefined; };
            const [written, edited] = [formatJalaliDate(n.createdAt), formatJalaliDate(n.updatedAt)];
            return (
            <li key={key} id={`note-${n.id}`} tabIndex={-1} ref={rowRef(key)} aria-busy={isPendingNote(n.id) || undefined} className={cx(entering && 'mb-appear', 'flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-raised p-inset-md')}>
              {editing?.id === n.id ? (
                <FormScope>
                  <MentionTextarea label="ویرایش یادداشت" structure="lists" rows={3} value={editing.text} onValueChange={noteEdit.write} objects={objects} />
                  <div className="flex justify-end gap-inline-xs">
                    <Button size="sm" variant="ghost" onClick={noteEdit.cancel}>انصراف</Button>
                    <Button size="sm" variant="secondary" loading={editing.saving} disabled={!editing.text.trim()} onClick={noteEdit.save}>ذخیره</Button>
                  </div>
                </FormScope>
              ) : (
                <>
                  <NoteLines content={n.content} bare={line !== null} first={whole ? undefined : WHOLE_LINES} linked={(hash) => !!thoughts?.some((t) => t.noteId === n.id && !t.sourceState && t.sourceLineKey === hash)} onChange={async (c) => { if (!isPendingNote(n.id)) await onUpdate(n.id, c); }}
                    onToBasis={onToBasis && !isPendingNote(n.id) ? (raw) => onToBasis(n, raw) : undefined}
                    made={madeOf} />
                  {long && <div><Button size="sm" variant="ghost" iconEnd={whole ? 'ChevronUp' : 'ChevronDown'} aria-expanded={whole} onClick={() => toggle(n.id)}>{whole ? 'بستن متن' : 'بقیهٔ متن'}</Button></div>}
                  {onSplit && !isPendingNote(n.id) && canSplit(n.content) && (
                    <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-subtle p-inset-sm">
                      <span className="body-sm text-text-subtle">این یادداشت چند تیتر دارد. هر تیتر می‌تواند یک بخش شود؛ متن یادداشت سر جایش می‌ماند.</span>
                      <Button size="sm" variant="secondary" iconStart="FolderPlus" onClick={() => onSplit(n.id)}>ساخت بخش از تیترها</Button>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-inline-sm">
                    {/* the list goes by the day a note was written, so that day is what it says; an edit on another day is said beside it (§۱۴۶) */}
                    <Facts className="min-w-space-0 flex-1" sections={n.nodeId === composeIn ? [] : [labelOf(nodes, n.nodeId, '')].filter(Boolean)} rest={[written, edited !== written && `ویرایش ${edited}`]} />
                    {/* a note still on its way has no actions yet: they would reach the server with an id it never gave */}
                    {!isPendingNote(n.id) && <div className="flex items-center gap-inline-xs">
                      {managedEnabled && <Button size="sm" variant="secondary" iconStart="ScanText" loading={extractingId === n.id} onClick={() => onExtract(n.id)}>
                        استخراج
                      </Button>}
                      <IconButton icon="Pencil" label="ویرایش یادداشت" size="sm" onClick={() => noteEdit.start({ id: n.id, text: n.content, base: n.updatedAt })} />
                      <Menu label="کارهای یادداشت" align="end" trigger={<IconButton icon="Ellipsis" label="کارهای یادداشت" size="sm" />} items={itemMenu('note', state, {
                        edit: notHere('the pencil beside this menu'), changeSection: () => setMoving(n), toBasis: onToBasis && line !== null && !madeOf(line) ? () => onToBasis(n, line) : notHere('each line has its own: a note is raw text, and one line of it settles something'),
                        toThought: () => void onToThought(n.id), versions: () => onVersions(n.id), delete: () => void onDelete(n.id),
                      })} />
                    </div>}
                  </div>
                </>
              )}
            </li>
            );
          })}
        </ul>
      )}
      {moving && <ChangeSectionDialog nodes={nodes} from={moving.nodeId} onClose={() => setMoving(null)} onMove={(to) => onMove(moving, to)} onCreateSection={onCreateSection} />}
    </div>
  );
};
