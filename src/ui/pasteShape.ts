/**
 * A paste keeps the shape of what was copied (docs/ux/decisions.md §۶۵). A browser pastes a copied page, a Google Doc, a Word
 * paragraph or a chat answer into a text box as plain text: headings and list markers vanish and a table becomes tab-separated
 * lines. Where the box's text is SHOWN as Markdown (a truth, a thought, the text importer, a document), the clipboard's HTML is read
 * instead (src/core/htmlMarkdown.ts) and the box receives the same Markdown its own bar would write. Only when the copy carries a
 * shape the plain text loses (a heading, a list, a table, a quote, code, a link); otherwise the browser pastes as always.
 * The insertion goes through the browser's own editing, so ⌘Z / Ctrl+Z takes it back like any paste.
 */
import type React from 'react';
import { carriesStructure, htmlToMarkdown } from '../core/htmlMarkdown.ts';
import type { HtmlNode } from '../core/htmlMarkdown.ts';
import { insertBlock } from './markdownEdit.ts';

export type PasteShape = 'box' | 'keep';

/** the Markdown of the clipboard's HTML when it carries a shape, else null (then the plain text is pasted as usual) */
export function shapedPaste(data: DataTransfer, headings: PasteShape): string | null {
  const html = data.getData('text/html');
  if (!html || typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const md = htmlToMarkdown(doc.body as unknown as HtmlNode, { headings });
  return md && carriesStructure(md) ? md : null;
}

/** put the shaped text in the box at the selection, on lines of its own; false = nothing to shape (let the browser paste) */
export function pasteShaped(e: React.ClipboardEvent<HTMLTextAreaElement>, headings: PasteShape): boolean {
  const md = shapedPaste(e.clipboardData, headings);
  if (!md) return false;
  e.preventDefault();
  const el = e.currentTarget;
  const ed = insertBlock(el.value, el.selectionStart, el.selectionEnd, md);
  el.focus();
  el.setSelectionRange(ed.from, ed.to);
  let ok = false;
  try { ok = document.execCommand('insertText', false, ed.insert); } catch { ok = false; }
  if (!ok) {
    // no editing command (none known today): set the value the way React hears it, as an input
    const next = el.value.slice(0, ed.from) + ed.insert + el.value.slice(ed.to);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.setSelectionRange(ed.selStart, ed.selEnd);
  return true;
}
