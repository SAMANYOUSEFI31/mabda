/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef } from 'react';
import { ACTS, actRow } from '../../core/itemActions';
import { THINKING_FA, displayLine, kindOfLine, markLine, parseThinking, continuationLines } from '../../core/thinkingMarkers';
import type { ThinkingKind } from '../../core/thinkingMarkers';
import { clipWords } from '../../core/said';
import { noteLineShape, strongRuns } from '../../core/noteLine';
import type { NoteLineShape } from '../../core/noteLine';
import { Button, IconButton, Menu, ThinkingBadge, cx, thinkingIcon } from '../../ui';

const KINDS: ThinkingKind[] = ['question', 'assumption', 'open_decision', 'idea'];

interface Props {
  content: string;
  /** the note text with a line marked / unmarked (the caller saves it) */
  onChange: (content: string) => void | Promise<void>;
  /** did this line (by its hash) become a thought? A «؟» at its end alone does not make it one (decisions §۱۱۰) */
  linked?: (hash: string) => boolean;
  /** a bare line → «مبنا», as any of its five kinds: opens the form with the line in it (decisions §۸۴, §۱۱۰) */
  onToBasis?: (raw: string) => void;
  /** the item this line already became, and the way to it */
  made?: (raw: string) => { open: () => void } | undefined;
  /** a long note, closed: only its first lines of text (NoteList); the lines keep their own numbers, so a mark lands on the right one */
  first?: number;
  /** the line is the whole note (noteRecord.onlyLine): the note's own «⋯» has its acts, so the line has none beside it */
  bare?: boolean;
}

const words = (text: string) => strongRuns(text).map((r, i) => (r.strong ? <strong key={i}>{r.text}</strong> : <React.Fragment key={i}>{r.text}</React.Fragment>));
const DEPTH = ['', 'ps-inset-lg', 'ps-inset-2xl'];
const plain = (shape: NoteLineShape) => strongRuns(shape.text).map((r) => r.text).join('');

/** a line as it reads: a heading as a heading, a list item with its mark hanging beside its words (§۱۳۲). `lead` and `tail` are the line's own badge and way to «مبنا» */
const Line: React.FC<{ shape: NoteLineShape; className?: string | false; lead?: React.ReactNode; tail?: React.ReactNode; line?: number }> = ({ shape, className, lead, tail, line }) => {
  if (shape.kind === 'item') {
    return (
      <p data-line={line} dir={shape.dir} className={cx('body flex min-w-space-0 flex-1 gap-inline-xs text-text-default', DEPTH[shape.depth])}>
        <span className="shrink-0 text-text-subtle">{shape.marker}</span>
        {lead && <span className="shrink-0">{lead}</span>}
        <span className={cx('min-w-space-0 flex-1 whitespace-pre-wrap', className)}>{words(shape.text)}{tail}</span>
      </p>
    );
  }
  // the note stands under the view's name (h2): its headings are below that
  const heading = shape.kind === 'heading' ? { role: 'heading', 'aria-level': Math.min(6, shape.level + 2) } : {};
  // the weight goes on a span, as in MarkdownImpl: `body` sets its own on the element
  const look = shape.kind === 'heading' && shape.level > 2 ? 'body text-text-subtle' : 'body text-text-default';
  return <p {...heading} data-line={line} className={cx(look, 'min-w-space-0 flex-1 whitespace-pre-wrap', className)}>{lead}{shape.kind === 'heading' ? <span className="font-bold">{words(shape.text)}</span> : words(shape.text)}{tail}</p>;
};

/**
 * A note shown line by line. A line she marked as a thought carries its badge; the «⋯» at its end (or holding the line on a phone) opens a small menu «علامت‌گذاری» that writes the marker for the user.
 * It is there at rest: seen only under a pointer, nobody knew a line could be more than text (decisions §۱۰۷).
 * Nobody has to learn a bracket, and the note text is never changed except by choosing from this menu.
 */
export const NoteLines: React.FC<Props> = ({ content, onChange, linked, onToBasis, made, first, bare }) => {
  const press = useRef<number | undefined>(undefined);
  const lines = content.split('\n');
  const items = new Map(parseThinking(content).filter((i) => !i.inferred || linked?.(i.hash)).map((i) => [i.line, i]));
  const continued = continuationLines(content);
  const written = lines.flatMap((l, i) => (l.trim() ? [i] : []));
  const end = first !== undefined && written.length > first ? written[first] : lines.length;
  const clip = first !== undefined && 'line-clamp-3';
  return (
    <div className="flex flex-col" data-testid="note-lines">
      {lines.slice(0, end).map((raw, i) => {
        if (!raw.trim()) return <div key={i} className="h-stack-sm" aria-hidden="true" />;
        // the 2nd, 3rd… line of ONE thought: it is part of the thought above, so no badge and no marker menu of its own
        if (continued.has(i)) return <div key={i} className="flex ps-inset-lg"><Line line={i} shape={noteLineShape(raw.replace(/\\\s*$/, ''))} className={clip} /></div>;
        const kind = items.has(i) ? kindOfLine(raw) : null;
        // a line that is a thought carries its badge, a thought with no kind too («فکر», §۸۴): a bare line is not a thought yet
        const isThought = items.has(i);
        const explicit = isThought && !items.get(i)!.inferred;
        const shown = (explicit ? displayLine(raw) : raw).replace(/\\\s*$/, '');
        const shape = noteLineShape(shown);
        // a line that is a thought goes to «مبنا» as that thought (its own «به مبنا», which also closes it), never as a second copy
        const there = isThought ? undefined : made?.(raw);
        return (
          <div
            key={i}
            className="note-line group relative flex items-start justify-between gap-inline-sm rounded-control-sm"
            data-line={i}
            onPointerDown={(e) => { if (e.pointerType !== 'touch') return; const el = e.currentTarget; window.clearTimeout(press.current); press.current = window.setTimeout(() => el.querySelector<HTMLButtonElement>('.note-mark')?.click(), 520); }}
            onPointerUp={() => window.clearTimeout(press.current)}
            onPointerMove={() => window.clearTimeout(press.current)}
            onPointerCancel={() => window.clearTimeout(press.current)}
          >
            <Line
              shape={shape}
              className={clip}
              lead={isThought && <ThinkingBadge kind={kind} className="me-inline-xs align-middle" />}
              tail={there && <Button size="sm" variant="ghost" className="ms-inline-xs align-middle" onClick={there.open}>در مبنا</Button>}
            />
            {!bare && <Menu
              label="علامت‌گذاری"
              align="end"
              trigger={<IconButton icon="Ellipsis" size="sm" label={`علامت‌گذاری: ${clipWords(plain(shape), 80)}`} className="note-mark shrink-0" />}
              items={[
                // «فکر»: a thought, no kind chosen (the default of free writing, §۸۴); a kind is one tap more
                { label: `فکر${isThought && !kind ? ' ✓' : ''}`, icon: thinkingIcon(null), onSelect: () => void onChange(markLine(content, i, 'untyped')) },
                ...KINDS.map((k) => ({ label: `${THINKING_FA[k]}${kind === k ? ' ✓' : ''}`, icon: thinkingIcon(k), onSelect: () => void onChange(markLine(content, i, k)) })),
                ...(explicit ? [{ divider: true } as const, { label: 'بدون علامت', icon: 'X' as const, onSelect: () => void onChange(markLine(content, i, null)) }] : []),
                // a line she stands behind is no kind of thought: the form asks which of the five it is, and its day if it is an observation
                ...(onToBasis && !isThought && !there ? [{ divider: true } as const, { label: actRow('toBasis'), icon: ACTS.toBasis.icon, onSelect: () => onToBasis(raw) }] : []),
              ]}
            />}
          </div>
        );
      })}
    </div>
  );
};
