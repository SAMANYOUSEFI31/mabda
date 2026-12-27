/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject, Note } from '../../types';
import { MentionTextarea } from '../shared/MentionTextarea';
import { NoteLines } from './NoteLines';
import { canSplit } from '../../core/thinkingMarkers';
import { madeFromLine } from '../../core/noteDraft';
import { isPendingNote } from '../../core/pendingNote';
import { wholeNote } from '../../core/noteRecord';
import { WHOLE_LINES, textFits } from '../../core/outputText';
import { Button, IconButton, Menu, cx, formatJalaliDate, useLeaving } from '../../ui';
import { useAiStatus } from '../../services/aiStatus';

interface Props {
  nodeId: string;
  notes: Note[];
  /** the thoughts her lines became: a line that only ends with «؟» is a thought when one of these is it (§۱۱۰) */
  thoughts?: Array<{ noteId: string; sourceLineKey?: string; sourceState?: string }>;
  /** for «@»: the knowledge a note can name (a note itself holds no relationship) */
  objects: ContextObject[];
  extractingId: string | null;
  onAdd: (nodeId: string, content: string) => Promise<unknown>;
  /** `false` = it was not saved (a conflict, the network): the edit box stays open with what she typed */
  onUpdate: (noteId: string, content: string, base?: string) => Promise<boolean | void>;
  onDelete: (noteId: string) => Promise<void>;
  /** «استخراج»: the note becomes Proposed objects (never facts) */
  onExtract: (noteId: string) => Promise<void>;
  /** a line of the note to «مبنا»: opens its form with the line (§۸۴, §۱۱۰) */
  onToBasis?: (note: Note, raw: string) => void;
  /** the whole note is one thought (§۱۱۰) */
  onToThought?: (noteId: string) => Promise<void>;
  /** «نسخه‌های قبلی»: what it said before each edit (§۱۱۷) */
  onVersions?: (noteId: string) => void;
  /** opens an item of «مبنا» (the one a line already became) */
  onOpenObject?: (o: ContextObject) => void;
  /** «تبدیل به بخش»: a note with several ## headings → one child node per section (the note stays) */
  onSplit?: (noteId: string) => Promise<void>;
  /** the one section the view is on: the box for a new note stands under its notes. In the list of every section it is «افزودن یادداشت»
   *  beside each name, not a dozen empty boxes between the notes (§۱۲۵) */
  compose: boolean;
  /** the note she came for (a search, an item's source): open, however long */
  shown?: string;
}

/** Free-form notes of one node. They are not injected automatically; «استخراج» reads one only on explicit click. */
export const NodeNotes: React.FC<Props> = ({ nodeId, notes, thoughts, objects, extractingId, onAdd, onUpdate, onDelete, onExtract, onSplit, onToBasis, onToThought, onVersions, onOpenObject, compose, shown }) => {
  const { managedEnabled } = useAiStatus(); // «استخراج» reads a note with the managed AI: with it off it is not offered
  const [draft, setDraft] = useState('');
  // a long note is its first lines and «بقیهٔ متن», as an output is (§۱۰۷): the view is a list to find a text in
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const [editing, setEditing] = useState<{ id: string; text: string; base: string } | null>(null);

  // optimistic (useNotes.handleAddNote): the note is in the list on the press and the field is empty for the next one; if the
  // server refuses it, the note leaves the list and her words come back into the field (unless she has started a new one)
  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    if ((await onAdd(nodeId, text)) === false) setDraft((d) => d || text);
  };

  // a note added comes in under the others; a deleted one fades and its gap closes (motion.md «حذف و بایگانی ردیف»)
  const { rows, rowRef } = useLeaving(notes, (n) => n.id);
  return (
    <div className="flex flex-col gap-stack-sm" data-notes-for={nodeId}>
      {rows.length > 0 && (
        <ul className="flex flex-col gap-stack-sm" aria-label="یادداشت‌های این بخش">
          {rows.map(({ item: n, key, entering }) => {
            const long = !textFits(n.content);
            const whole = !long || open.has(n.id) !== (n.id === shown);
            return (
            <li key={key} id={`note-${n.id}`} tabIndex={-1} ref={rowRef(key)} aria-busy={isPendingNote(n.id) || undefined} className={cx(entering && 'mb-appear', 'flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-raised p-inset-md')}>
              {editing?.id === n.id ? (
                <>
                  <MentionTextarea label="ویرایش یادداشت" structure="lists" rows={3} value={editing.text} onValueChange={(t) => setEditing({ ...editing, text: t })} objects={objects} />
                  <div className="flex justify-end gap-inline-xs">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>انصراف</Button>
                    <Button size="sm" variant="secondary" disabled={!editing.text.trim()} onClick={async () => { if ((await onUpdate(n.id, editing.text.trim(), editing.base)) !== false) setEditing(null); }}>ذخیره</Button>
                  </div>
                </>
              ) : (
                <>
                  <NoteLines content={n.content} first={whole ? undefined : WHOLE_LINES} linked={(hash) => !!thoughts?.some((t) => t.noteId === n.id && !t.sourceState && t.sourceLineKey === hash)} onChange={async (c) => { if (!isPendingNote(n.id)) await onUpdate(n.id, c); }}
                    onToBasis={onToBasis && !isPendingNote(n.id) ? (raw) => onToBasis(n, raw) : undefined}
                    made={(raw) => { const o = onOpenObject && madeFromLine(n.id, raw, objects); return o ? { open: () => onOpenObject!(o) } : undefined; }} />
                  {long && <div><Button size="sm" variant="ghost" iconEnd={whole ? 'ChevronUp' : 'ChevronDown'} aria-expanded={whole} onClick={() => toggle(n.id)}>{whole ? 'بستن متن' : 'بقیهٔ متن'}</Button></div>}
                  {onSplit && !isPendingNote(n.id) && canSplit(n.content) && (
                    <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-subtle p-inset-sm">
                      <span className="body-sm text-text-subtle">این تکه بزرگ شده؛ بخش جدایی شود؟ متن یادداشت سر جایش می‌ماند.</span>
                      <Button size="sm" variant="secondary" iconStart="FolderPlus" onClick={() => onSplit(n.id)}>تبدیل به بخش</Button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                    <span className="caption text-text-subtle">{formatJalaliDate(n.updatedAt)}</span>
                    {/* a note still on its way has no actions yet: they would reach the server with an id it never gave */}
                    {!isPendingNote(n.id) && <div className="flex items-center gap-inline-xs">
                      {managedEnabled && <Button size="sm" variant="secondary" iconStart="ScanText" loading={extractingId === n.id} onClick={() => onExtract(n.id)}>
                        استخراج
                      </Button>}
                      <IconButton icon="Pencil" label="ویرایش یادداشت" size="sm" onClick={() => setEditing({ id: n.id, text: n.content, base: n.updatedAt })} />
                      <Menu label="کارهای یادداشت" align="end" trigger={<IconButton icon="Ellipsis" label="کارهای یادداشت" size="sm" />} items={[
                        ...(onToThought && wholeNote(n.content, !!thoughts?.some((t) => t.noteId === n.id && !t.sourceState)) ? [{ label: 'تبدیل به فکر', icon: 'Thought' as const, onSelect: () => void onToThought(n.id) }] : []),
                        ...(onVersions && n.earlierTexts ? [{ label: 'نسخه‌های قبلی', icon: 'History' as const, onSelect: () => onVersions(n.id) }] : []),
                        { label: 'حذف یادداشت', icon: 'Trash2' as const, onSelect: () => void onDelete(n.id) },
                      ]} />
                    </div>}
                  </div>
                </>
              )}
            </li>
            );
          })}
        </ul>
      )}

      {compose && <>
      <MentionTextarea label="یادداشت تازه" structure="lists" rows={2} value={draft} onValueChange={setDraft} objects={objects} placeholder="صورت‌جلسه، یک پیام، یا هر متنی که می‌خواهی نگه داری." hint="متن همان‌طور می‌ماند؛ هر خطش بعداً می‌تواند فکر شود یا به مبنا برود. با @ از یک مورد نام ببر." />
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" iconStart="Plus" disabled={!draft.trim()} onClick={add}>افزودن یادداشت</Button>
      </div>
      </>}
    </div>
  );
};
