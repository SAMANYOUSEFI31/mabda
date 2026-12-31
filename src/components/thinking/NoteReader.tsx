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
import { ChangeSectionDialog } from '../shared/ChangeSectionDialog';
import { Facts } from '../shared/Facts';
import { itemMenu, notHere } from '../shared/itemMenu';
import { labelOf } from '../../core/nodeTree';
import { noteState, onlyLine } from '../../core/noteRecord';
import { Button, Dialog, FormScope, IconButton, Menu, formatJalaliDate } from '../../ui';
import { useNoteEdit } from './useNoteEdit';
import { useAiStatus } from '../../services/aiStatus';

/** what can be done to a note; the page has them (useNotes) */
export interface NoteActs {
  extractingId: string | null;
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
  onMove: (note: Note, nodeId: string) => Promise<boolean>;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  /** «نسخه‌های قبلی»: what it said before each edit (§۱۱۷) */
  onVersions: (noteId: string) => void;
  /** «ساخت بخش از تیترها»: a note with several ## headings → one child node per section (the note stays) */
  onSplit?: (noteId: string) => Promise<void>;
}

interface Props {
  note: Note;
  onClose: () => void;
  acts: NoteActs;
  nodes: TreeNode[];
  /** the thoughts her lines became: a line that only ends with «؟» is a thought when one of these is it (§۱۱۰) */
  thoughts?: Array<{ noteId: string; sourceLineKey?: string; sourceState?: string }>;
  /** for «@»: the knowledge a note can name (a note itself holds no relationship) */
  objects: ContextObject[];
  /** opens an item of «مبنا» (the one a line already became) */
  onOpenObject?: (o: ContextObject) => void;
}

/**
 * One note, whole, with everything that is done to it (decisions §۱۷۴). In the list a note is its first words, enough to know which one it is;
 * its text opens here at any length, so a long one never pushes the others or the thoughts beside it down the page.
 */
export const NoteReader: React.FC<Props> = ({ note: n, onClose, acts, nodes, thoughts, objects, onOpenObject }) => {
  const { managedEnabled } = useAiStatus(); // «استخراج» reads a note with the managed AI: with it off it is not offered
  const [moving, setMoving] = useState(false);
  const edit = useNoteEdit((e) => acts.onUpdate(e.id, e.text.trim(), e.base)), editing = edit.editing;
  const { onToBasis, onSplit } = acts;
  const state = noteState(n, thoughts ?? []);
  const line = onlyLine(n.content, !state.whole); // one line: its own «⋯» would stand right above the note's, for the same words
  const madeOf = (raw: string) => { const o = onOpenObject && madeFromLine(n.id, raw, objects); return o ? { open: () => onOpenObject!(o) } : undefined; };
  const [written, edited] = [formatJalaliDate(n.createdAt), formatJalaliDate(n.updatedAt)];
  return (
    <>
      <Dialog open onClose={onClose} dirty={!!editing && editing.text !== n.content} size="lg" title="یادداشت"
        footer={editing ? undefined : <div className="flex w-full flex-wrap items-center justify-between gap-inline-sm">
          {/* the list goes by the day a note was written, so that day is what it says; an edit on another day is said beside it (§۱۴۶) */}
          <Facts className="min-w-space-0 flex-1" sections={[labelOf(nodes, n.nodeId, '')].filter(Boolean)} rest={[written, edited !== written && `ویرایش ${edited}`]} />
          <div className="flex items-center gap-inline-xs">
            {!n.nodeId && <Button size="sm" variant="secondary" onClick={() => setMoving(true)}>تعیین بخش</Button>}
            {managedEnabled && <Button size="sm" variant="secondary" iconStart="ScanText" loading={acts.extractingId === n.id} onClick={() => void acts.onExtract(n.id)}>استخراج</Button>}
            <Button size="sm" variant="secondary" iconStart="Pencil" aria-label="ویرایش یادداشت" onClick={() => edit.start({ id: n.id, text: n.content, base: n.updatedAt })}>ویرایش</Button>
            <Menu label="کارهای یادداشت" align="end" trigger={<IconButton icon="Ellipsis" label="کارهای یادداشت" size="sm" />} items={itemMenu('note', state, {
              edit: notHere('the pencil beside this menu'), changeSection: () => setMoving(true), toBasis: onToBasis && line !== null && !madeOf(line) ? () => onToBasis(n, line) : notHere('each line has its own: a note is raw text, and one line of it settles something'),
              toThought: () => void acts.onToThought(n.id), versions: () => acts.onVersions(n.id), delete: () => void acts.onDelete(n.id),
            })} />
          </div>
        </div>}>
        <div data-testid="note-reader">
          {editing ? (
            <FormScope>
              <MentionTextarea label="ویرایش یادداشت" structure="lists" rows={8} value={editing.text} onValueChange={edit.write} objects={objects} />
              <div className="flex justify-end gap-inline-xs">
                <Button size="sm" variant="ghost" onClick={edit.cancel}>انصراف</Button>
                <Button size="sm" variant="secondary" loading={editing.saving} disabled={!editing.text.trim()} onClick={edit.save}>ذخیره</Button>
              </div>
            </FormScope>
          ) : (
            <div className="flex flex-col gap-stack-md">
              <NoteLines content={n.content} bare={line !== null} linked={(hash) => !!thoughts?.some((t) => t.noteId === n.id && !t.sourceState && t.sourceLineKey === hash)} onChange={async (c) => { await acts.onUpdate(n.id, c); }}
                onToBasis={onToBasis ? (raw) => onToBasis(n, raw) : undefined} made={madeOf} />
              {onSplit && canSplit(n.content) && (
                <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control-sm border border-border-subtle p-inset-sm">
                  <span className="body-sm text-text-subtle">این یادداشت چند تیتر دارد. هر تیتر می‌تواند یک بخش شود؛ متن یادداشت سر جایش می‌ماند.</span>
                  <Button size="sm" variant="secondary" iconStart="FolderPlus" onClick={() => void onSplit(n.id)}>ساخت بخش از تیترها</Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Dialog>
      {moving && <ChangeSectionDialog nodes={nodes} from={n.nodeId} onClose={() => setMoving(false)} onMove={(to) => acts.onMove(n, to)} onCreateSection={acts.onCreateSection} />}
    </>
  );
};
