/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ContextObject } from '../../types';
import { activeMention, applyMention, mentionCandidates } from '../../core/mentions';
import { Button, IconButton, Markdown, TYPE_META, Textarea } from '../../ui';
import type { IconName } from '../../ui';
import { reveal } from '../../ui/keyboard';
import { activeFormats, applyEdit, doubleMarker, formatEdit, listEnter } from '../../ui/markdownEdit';
import type { FormatOp, TextEdit } from '../../ui/markdownEdit';

interface Props {
  label: string;
  value: string;
  onValueChange: (text: string) => void;
  /** the objects that can be named (the one being edited is left out via `selfId`) */
  objects: ContextObject[];
  selfId?: string;
  rows?: number;
  required?: boolean;
  /** a Persian message beside the field (aria-invalid + aria-describedby come from Textarea) */
  error?: React.ReactNode;
  id?: string;
  placeholder?: string;
  hint?: React.ReactNode;
  /**
   * a quiet structure bar under the box (docs/ux/decisions.md §۶۱). `full`: heading, bullet, number, bold and «پیش‌نمایش» — for a
   * text that is READ as Markdown (a truth). `lists`: bullet and number only — for a note, which is read line by line and never
   * formatted (NoteLines), so a heading or bold would show as raw signs there. Either way Enter on a list item continues the list.
   * Left out: the plain box as before (quick boxes stay quick).
   */
  structure?: 'full' | 'lists';
}

const OPS: { op: FormatOp; icon: IconName; label: string; only?: 'full' }[] = [
  { op: 'heading', icon: 'Heading', label: 'تیتر', only: 'full' },
  { op: 'bullet', icon: 'List', label: 'فهرست' },
  { op: 'number', icon: 'ListOrdered', label: 'فهرست شماره‌دار' },
  { op: 'bold', icon: 'Bold', label: 'پررنگ', only: 'full' },
];

/**
 * An edit put into the box by the browser's own editing, so ⌘Z / Ctrl+Z takes it back like typing and the keyboard (an IME on a
 * phone) sees an ordinary insertion. Where the browser cannot (none known today), the value is set and the selection restored.
 */
function put(el: HTMLTextAreaElement, ed: TextEdit, onValueChange: (t: string) => void) {
  const before = el.value;
  el.focus();
  el.setSelectionRange(ed.from, ed.to);
  let ok = false;
  try { ok = ed.insert ? document.execCommand('insertText', false, ed.insert) : ed.to > ed.from && document.execCommand('delete'); } catch { ok = false; }
  if (!ok || el.value === before) {
    onValueChange(applyEdit(before, ed));
    requestAnimationFrame(() => el.setSelectionRange(ed.selStart, ed.selEnd));
    return;
  }
  el.setSelectionRange(ed.selStart, ed.selEnd);
}

/**
 * A text box where `@` offers the names of objects. Choosing one writes `@«عنوان»` into the text — and nothing else:
 * no relationship is made here (the save step only SUGGESTS one; src/core/mentions.ts).
 * Keys while the list is open: ↑ ↓ move, Enter or Tab choose. The list closes when the caret leaves the `@word`.
 */
export const MentionTextarea: React.FC<Props> = ({ label, value, onValueChange, objects, selfId, rows, required, placeholder, hint, error, id, structure }) => {
  const uid = useId();
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  const [selEnd, setSelEnd] = useState(0);
  const [preview, setPreview] = useState(false);
  const last = useRef<string | null>(null);
  const [pos, setPos] = useState(0);
  const [muted, setMuted] = useState<number | null>(null);
  const act = useMemo(() => activeMention(value, caret), [value, caret]);
  const list = useMemo(() => (act && act.start !== muted ? mentionCandidates(act.query, objects, selfId) : []), [act, muted, objects, selfId]);
  const open = list.length > 0;
  const optId = (i: number) => `${uid}-m${i}`;
  // the list opens under the box: on a phone with the keyboard up its first rows can be below the visible part. They are brought
  // in by the sheet's own scroll (never scrollIntoView, which moves a fixed sheet on iOS)
  useEffect(() => { if (open) requestAnimationFrame(() => reveal(document.getElementById(optId(0)))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const sync = (el: HTMLTextAreaElement) => { ta.current = el; setCaret(el.selectionStart ?? 0); setSelEnd(el.selectionEnd ?? 0); };
  const format = (op: FormatOp) => {
    const el = ta.current;
    if (!el) return;
    put(el, formatEdit(op, el.value, el.selectionStart, el.selectionEnd), onValueChange);
    sync(el);
  };
  const pressed = useMemo(() => (structure ? activeFormats(value, caret, selEnd) : new Set<FormatOp>()), [structure, value, caret, selEnd]);
  const choose = (o: ContextObject) => {
    if (!act) return;
    const r = applyMention(value, act, caret, o);
    onValueChange(r.text);
    setPos(0);
    requestAnimationFrame(() => { ta.current?.focus(); ta.current?.setSelectionRange(r.caret, r.caret); setCaret(r.caret); });
  };

  return (
    <div className="flex flex-col gap-stack-xs">
      <Textarea
        id={id} label={label} required={required} error={error} rows={rows} value={value} placeholder={placeholder} hint={hint ?? 'با @ از یک دانش نام ببر.'}
        onChange={(e) => {
          const el = e.target;
          // the text before THIS change, as the box last had it: the prop can be a render behind when keys come faster than frames
          const prev = last.current ?? value;
          last.current = el.value;
          onValueChange(el.value); sync(el); setPos(0); setMuted(null);
          // Enter on a list item: the next marker (or the end of the list) is put in once the keyboard has finished its own
          // insertion — never while a word is being composed, and only when the change was that one line break (listEnter)
          if (!structure || (e.nativeEvent as InputEvent).isComposing) return;
          const at = el.selectionStart ?? 0;
          const ed = listEnter(prev, el.value, at - 1) ?? (el.value.length === prev.length + 1 && el.value[at - 1] === ' ' ? doubleMarker(el.value, at) : null);
          if (!ed) return;
          const now = el.value;
          requestAnimationFrame(() => { if (el.value === now && document.activeElement === el) { put(el, ed, onValueChange); sync(el); } });
        }}
        onSelect={(e) => sync(e.currentTarget)}
        onKeyUp={(e) => sync(e.currentTarget)}
        onClick={(e) => sync(e.currentTarget)}
        onKeyDown={(e) => {
          // ⌘B / Ctrl+B is bold, as in every editor; by the key's place (KeyB), so it works on a Persian layout too
          if (structure === 'full' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === 'KeyB') { e.preventDefault(); format('bold'); return; }
          if (!open) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setPos((p) => (p + 1) % list.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setPos((p) => (p - 1 + list.length) % list.length); }
          else if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) { e.preventDefault(); choose(list[pos] ?? list[0]); }
          // Escape closes the list only: taken here, so the dialog around the box does not hear it and close too (Overlay.tsx)
          else if (e.key === 'Escape') { e.preventDefault(); setMuted(act!.start); }
        }}
        aria-autocomplete="list" aria-controls={open ? `${uid}-l` : undefined} aria-activedescendant={open ? optId(pos) : undefined}
        ref={ta} className={preview ? 'is-preview' : undefined}
        below={structure && (
          <>
            {preview && (
              <div id={`${uid}-p`} role="region" aria-label="پیش‌نمایش متن" className="mb-md-preview rounded-control border border-border-default bg-surface-sunken px-inset-md py-inset-sm">
                <Markdown>{value}</Markdown>
              </div>
            )}
            {/* a quiet row of the few kinds of structure a text needs — no fonts, colours or alignment (§۶۱). A press keeps the
                keyboard up: the box never loses focus (mouse-down is not let through; put() focuses it again anyway) */}
            <div role="group" aria-label="ساختار متن" className="flex items-center gap-inline-md" onMouseDown={(e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); }}>
              {OPS.filter((o) => !o.only || structure === o.only).map((o) => (
                <IconButton key={o.op} icon={o.icon} label={o.op === 'bold' ? 'پررنگ (⌘B)' : o.label} size="sm" disabled={preview}
                  selected={o.op === 'bold' ? undefined : pressed.has(o.op)} onClick={() => format(o.op)} />
              ))}
              {structure === 'full' && (
                <Button type="button" size="sm" variant="ghost" className="ms-auto" iconStart={preview ? 'Pencil' : 'Eye'} aria-controls={preview ? `${uid}-p` : undefined}
                  disabled={!preview && !value.trim()}
                  onClick={() => { const back = preview; setPreview(!back); if (back) requestAnimationFrame(() => ta.current?.focus()); }}>
                  {preview ? 'نوشتن' : 'پیش‌نمایش'}
                </Button>
              )}
            </div>
          </>
        )}
      />
      {open && (
        <div id={`${uid}-l`} role="listbox" aria-label="دانش‌هایی که می‌شود نام برد" className="flex flex-col rounded-control border border-border-default bg-surface-raised p-inset-xs">
          {list.map((o, i) => (
            <div
              key={o.id} id={optId(i)} role="option" aria-selected={i === pos} onMouseDown={(e) => e.preventDefault() /* keeps the caret in the box */} onClick={() => choose(o)} onMouseMove={() => setPos(i)}
              className={`flex min-h-touch cursor-pointer items-center justify-between gap-inline-sm rounded-control-sm px-inset-sm ${i === pos ? 'bg-bg-neutral-subtle' : ''}`}
            >
              <span className="body text-text-default">{o.title}</span>
              <span className="caption text-text-subtle">{TYPE_META[o.type].label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
