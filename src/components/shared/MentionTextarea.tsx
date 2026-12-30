/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ContextObject } from '../../types';
import { activeMention, applyMention, mentionCandidates } from '../../core/mentions';
import { Button, IconButton, Markdown, Menu, Textarea } from '../../ui';
import type { IconName } from '../../ui';
import { reveal } from '../../ui/keyboard';
import { activeFormats, applyEdit, canIndent, doubleMarker, formatEdit, listEnter, pasteLink } from '../../ui/markdownEdit';
import type { PasteShape } from '../../ui/pasteShape';
import type { FormatOp, TextEdit } from '../../ui/markdownEdit';
import { kindWord } from '../../core/kinds';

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
   * a quiet structure bar under the box (docs/decisions §۶۱–۶۲). `full`: GitHub's comment box, refined — heading, bold,
   * quote, link, bullet, number in the row; table, code and a sub-item step under «⋯»; «پیش‌نمایش» at the end of the label row
   * (GitHub's Write / Preview); a URL pasted over words makes a link, a table copied from a spreadsheet arrives as a table, Tab /
   * Shift+Tab move a list item in and out. For a text that is READ as Markdown (a truth). `lists`: bullet and number only — for a
   * note, which is read line by line: only a list and a heading she wrote are shown as such (NoteLines, §۱۳۲). Either way Enter on a list item continues the list.
   * Left out: the plain box as before (quick boxes stay quick).
   */
  structure?: 'full' | 'lists';
  /** keep the shape of a pasted page (pasteShape.ts); a `full` box always does. A thought box does too: a thought that holds a
   *  list or a table is shown as one (ThinkingList), and a pasted answer's shape is what «افزودن» cuts it along */
  pasteShape?: PasteShape;
  /** a control about the whole text. What helps with writing (the bar, the hint) then stands in ONE row under the box, as high with the bar as
   *  without it, and this control under that row: a bar that comes and goes never moves it */
  under?: React.ReactNode;
  /** the box takes the free room of its window as the words need it (Textarea `autoGrow="room"`) */
  grow?: boolean;
  /** opens as it reads, not as it is written: a table brought here from elsewhere is a grid, not pipes and dashes. «نوشتن» is one tap away */
  readFirst?: boolean;
}

// the row: what a text needs most often, in GitHub's order (text · block · lists), no more than fits a phone's width in one line
const OPS: { op: FormatOp; icon: IconName; label: string; only?: 'full'; toggle?: boolean }[] = [
  { op: 'heading', icon: 'Heading', label: 'تیتر', only: 'full', toggle: true },
  { op: 'bold', icon: 'Bold', label: 'پررنگ (⌘B)', only: 'full' },
  { op: 'quote', icon: 'TextQuote', label: 'نقل‌قول', only: 'full', toggle: true },
  { op: 'link', icon: 'Link2', label: 'پیوند', only: 'full' },
  { op: 'bullet', icon: 'List', label: 'فهرست', toggle: true },
  { op: 'number', icon: 'ListOrdered', label: 'فهرست شماره‌دار', toggle: true },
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
export const MentionTextarea: React.FC<Props> = ({ label, value, onValueChange, objects, selfId, rows, required, placeholder, hint, error, id, structure, pasteShape, under, grow = false, readFirst = false }) => {
  const uid = useId();
  const help = hint ?? (objects.length ? 'با @ از موردی نام ببر' : undefined);
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState(0);
  const [selEnd, setSelEnd] = useState(0);
  const [preview, setPreview] = useState(readFirst);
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
  // from «⋯»: in the same tap (the item says `focusAway`, so the menu does not take the focus back to its button). iOS raises the
  // keyboard only for a focus inside the gesture; a timer after the menu closed left the caret in the box with no keyboard
  const fromMenu = (op: FormatOp) => ({ focusAway: true, onSelect: () => format(op) });
  const pressed = useMemo(() => (structure ? activeFormats(value, caret, selEnd) : new Set<FormatOp>()), [structure, value, caret, selEnd]);
  const choose = (o: ContextObject) => {
    if (!act) return;
    const r = applyMention(value, act, caret, o);
    onValueChange(r.text);
    setPos(0);
    requestAnimationFrame(() => { ta.current?.focus(); ta.current?.setSelectionRange(r.caret, r.caret); setCaret(r.caret); });
  };

  /* a quiet row of the kinds of structure a text needs — no fonts, colours or alignment (§۶۱–۶۲). A press keeps the
     keyboard up: the box never loses focus (mouse-down is not let through; put() focuses it again anyway) */
  const bar = structure && (
    <div role="group" aria-label="ساختار متن" className="flex flex-wrap items-center gap-inline-md" onMouseDown={(e) => { if ((e.target as HTMLElement).closest('button:not([aria-haspopup])')) e.preventDefault(); }}>
      {OPS.filter((o) => !o.only || structure === o.only).map((o) => (
        <IconButton key={o.op} icon={o.icon} label={o.label} size="sm" disabled={preview}
          selected={o.toggle ? pressed.has(o.op) : undefined} onClick={() => format(o.op)} />
      ))}
      {structure === 'full' && (
        <Menu
          label="ساختار بیشتر" align="end"
          trigger={<IconButton icon="Ellipsis" label="ساختار بیشتر" size="sm" disabled={preview} />}
          items={[
            { label: 'زیرتیتر', icon: 'Heading', ...fromMenu('subheading') },
            { label: 'جدول', icon: 'Table', ...fromMenu('table') },
            { label: 'کد', icon: 'SquareCode', ...fromMenu('code') },
            { divider: true },
            // on a phone there is no Tab key: the same two steps are here
            { label: 'زیرمورد (Tab)', icon: 'ListIndentIncrease', disabled: !canIndent(value, caret, selEnd), ...fromMenu('indent') },
            { label: 'یک پله بیرون (⇧Tab)', icon: 'ListIndentDecrease', disabled: !canIndent(value, caret, selEnd), ...fromMenu('outdent') },
          ]}
        />
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-stack-xs">
      <Textarea
        autoGrow={grow ? 'room' : undefined} id={id} label={label} required={required} error={error} rows={rows} value={value} placeholder={placeholder} hint={under ? undefined : help}
        {...(under && help ? { 'aria-describedby': `${uid}-h` } : {})}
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
        // a copied page, document or spreadsheet keeps its headings, lists and tables (Textarea `pasteShape`, decisions §۶۵);
        // what has no shape and is a URL pasted over selected words makes them a link (GitHub)
        pasteShape={pasteShape ?? (structure === 'full' ? 'box' : undefined)}
        onPaste={(e) => {
          if (structure !== 'full') return;
          const el = e.currentTarget;
          const ed = pasteLink(el.value, el.selectionStart, el.selectionEnd, e.clipboardData.getData('text/plain'));
          if (!ed) return;
          e.preventDefault();
          put(el, ed, onValueChange); sync(el);
        }}
        onSelect={(e) => sync(e.currentTarget)}
        onKeyUp={(e) => sync(e.currentTarget)}
        onClick={(e) => sync(e.currentTarget)}
        onKeyDown={(e) => {
          // ⌘B / Ctrl+B is bold, as in every editor; by the key's place (KeyB), so it works on a Persian layout too
          if (structure === 'full' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.code === 'KeyB') { e.preventDefault(); format('bold'); return; }
          // Tab / Shift+Tab move a list item in and out — only on list lines, so everywhere else Tab still leaves the box (WCAG 2.1.2)
          if (!open && structure === 'full' && e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey && canIndent(e.currentTarget.value, e.currentTarget.selectionStart, e.currentTarget.selectionEnd)) {
            e.preventDefault(); format(e.shiftKey ? 'outdent' : 'indent'); return;
          }
          if (!open) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setPos((p) => (p + 1) % list.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setPos((p) => (p - 1 + list.length) % list.length); }
          else if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) { e.preventDefault(); choose(list[pos] ?? list[0]); }
          // Escape closes the list only: taken here, so the dialog around the box does not hear it and close too (Overlay.tsx)
          else if (e.key === 'Escape') { e.preventDefault(); setMuted(act!.start); }
        }}
        aria-autocomplete="list" aria-controls={open ? `${uid}-l` : undefined} aria-activedescendant={open ? optId(pos) : undefined}
        ref={ta} className={preview ? 'is-preview' : undefined}
        // «نوشتن / پیش‌نمایش» belongs to the whole field, like GitHub's Write / Preview: at the end of the label row, not in the bar
        labelEnd={structure === 'full' && (
          <Button type="button" size="sm" variant="ghost" iconStart={preview ? 'Pencil' : 'Eye'} aria-controls={preview ? `${uid}-p` : undefined}
            disabled={!preview && !value.trim()}
            onClick={() => { const back = preview; setPreview(!back); if (back) requestAnimationFrame(() => ta.current?.focus()); }}>
            {preview ? 'نوشتن' : 'پیش‌نمایش'}
          </Button>
        )}
        below={(under || structure) && (
          <>
            {structure && preview && (
              <div id={`${uid}-p`} role="region" aria-label="پیش‌نمایش متن" className="mb-md-preview rounded-control border border-border-default bg-surface-sunken px-inset-md py-inset-sm">
                <Markdown>{value}</Markdown>
              </div>
            )}
            {under ? (
              <div className="flex min-h-control-sm flex-wrap items-center justify-between gap-inline-md">
                <span id={`${uid}-h`} className="body-sm text-text-subtle">{help}</span>
                {bar}
              </div>
            ) : bar}
            {under}
          </>
        )}
      />
      {open && (
        <div id={`${uid}-l`} role="listbox" aria-label="موردهایی که می‌شود نام برد" className="flex flex-col rounded-control border border-border-default bg-surface-raised p-inset-xs">
          {list.map((o, i) => (
            <div
              key={o.id} id={optId(i)} role="option" aria-selected={i === pos} onMouseDown={(e) => e.preventDefault() /* keeps the caret in the box */} onClick={() => choose(o)} onMouseMove={() => setPos(i)}
              className={`flex min-h-touch cursor-pointer items-center justify-between gap-inline-sm rounded-control-sm px-inset-sm ${i === pos ? 'bg-bg-neutral-subtle' : ''}`}
            >
              <span className="body text-text-default">{o.title}</span>
              <span className="caption text-text-subtle">{kindWord(o.type)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
