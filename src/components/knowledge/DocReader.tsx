/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { copyText } from '../../services/clipboard';
import { track } from '../../services/usage';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OutlineItem } from '../../core/contextMarkdown';
import { Button, IconButton, Menu, Markdown, SegmentedControl, Switch, useToast } from '../../ui';
import { SectionScrubber, useReadingPosition } from './readingPosition';

interface DocReaderProps {
  markdown: string;
  /** the same document as it is read on the page, when that is more than its text (sections waiting to be filled) */
  page?: string;
  /** a step at the end of a heading's line, by its anchor id */
  headingEnd?: (id: string) => React.ReactNode;
  /** nothing is written yet: there is no text to look at, copy or download, so those controls are not there */
  unwritten?: boolean;
  /** file name (without extension) used by «دانلود» */
  fileName: string;
  /** shown when there is nothing to read */
  empty?: React.ReactNode;
  /** the headings of `markdown` with stable ids: gives the outline rail (desktop) / menu (phone), scroll-spy and permalinks */
  outline?: OutlineItem[];
  /** above the document: the tabs */
  header?: React.ReactNode;
  /** «با ارجاع‌ها»: the parent rebuilds `markdown` with the reference lines */
  refs?: { checked: boolean; onChange: (on: boolean) => void };
  /** the whole document when this one is a part of it (a tab): copy and download it from the same menu (DATA-03) */
  whole?: { markdown: () => string; fileName: string; /** what the shown part is, when it is not a section */ part?: string };
  /** one quiet line above the document (e.g. how many suggestions wait outside it) */
  notice?: React.ReactNode;
}

const sameId = (id: string) => id;
const indent = (level: number) => (level <= 1 ? '' : level === 2 ? 'ps-inset-md' : level === 3 ? 'ps-inset-xl' : 'ps-inset-2xl');

/** A Markdown document the way people want to read it: typeset by default, raw source one click away, copy and download. With an outline: where you are, and a stable link to every section. */
export const DocReader: React.FC<DocReaderProps> = ({ markdown, page, headingEnd, unwritten, fileName, empty, outline, header, refs, whole, notice }) => {
  const toast = useToast();
  const [view, setView] = useState<'read' | 'source'>('read');
  const items = useMemo(() => outline ?? [], [outline]);
  const reading = useMemo(() => items.map((i) => ({ id: i.id, label: i.text, level: i.level })), [items]);
  const { active, goTo: reach } = useReadingPosition(reading, sameId, view === 'read');
  // the scrubber's parts are the document's main headings only (§۵۴ ۱۳, the same rule as the structure); «اکنون» still names the
  // exact heading being read
  const top = useMemo(() => Math.min(...reading.map((r) => r.level)), [reading]);
  const parts = useMemo(() => reading.filter((r) => r.level === top), [reading, top]);
  const partOf = (id?: string) => { const at = Math.max(0, reading.findIndex((r) => r.id === id)); return [...reading.slice(0, at + 1)].reverse().find((r) => r.level === top)?.id ?? parts[0]?.id; };
  // a long outline follows the reading: the «اکنون» line is kept inside the outline's own box (scrolling the outline, never the page)
  const outlineRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = outlineRef.current; const a = nav?.querySelector<HTMLElement>('[aria-current=location]');
    if (!nav || !a || nav.scrollHeight <= nav.clientHeight) return;
    const n = nav.getBoundingClientRect(), r = a.getBoundingClientRect();
    if (r.top < n.top) nav.scrollTop -= n.top - r.top + 8; else if (r.bottom > n.bottom) nav.scrollTop += r.bottom - n.bottom + 8;
  }, [active]);

  const copy = async (text = markdown, what = 'متن Markdown') => {
    if (await copyText(text)) toast.show({ intent: 'success', message: `${what} کپی شد.` });
    else toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن.' });
  };
  const download = (text = markdown, name = fileName) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${name}.md`; a.click();
    track('action.doc-download');
    URL.revokeObjectURL(url);
  };

  /** the reading position, plus a permalink in the address (DATA-03) */
  const goTo = useCallback((id: string, setHash = true) => {
    if (!reach(id)) return false;
    if (setHash) window.history.replaceState(window.history.state, '', `#${id}`);
    return true;
  }, [reach]);
  const copyLink = async () => {
    if (!active) return;
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#${active}`;
    if (await copyText(url)) toast.show({ intent: 'success', message: 'پیوند این بخش کپی شد.' });
    else toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد.' });
  };

  // a new document (another tab): go where the address says, else to the top
  useEffect(() => {
    const want = window.location.hash.slice(1);
    if (want && items.some((i) => i.id === want)) { const t = setTimeout(() => goTo(want, false), 30); return () => clearTimeout(t); }
    return undefined;
  }, [items, goTo]);

  const activeItem = items.find((i) => i.id === active);
  // «اکنون» names the heading with the headings above it, the same form as «ساختار» (the last two, the whole path on hover)
  const path = useMemo(() => {
    const at = items.findIndex((i) => i.id === active);
    if (at < 0) return [];
    const out = [items[at].text];
    let level = items[at].level;
    for (let k = at - 1; k >= 0 && level > top; k--) if (items[k].level < level) { out.unshift(items[k].text); level = items[k].level; }
    return out;
  }, [items, active, top]);
  const now = path.length > 2 ? `… › ${path.slice(-2).join(' › ')}` : path.join(' › ');
  const withOutline = items.length > 0 && view === 'read';

  const doc = markdown.trim().length === 0 ? (empty ?? null) : view === 'read' ? (
    <article id="doc-body" className="w-full min-w-space-0 max-w-reading" aria-label="سند">
      <Markdown variant="document" anchors={items.map(({ id, text }) => ({ id, text }))} headingEnd={headingEnd}>{page ?? markdown}</Markdown>
    </article>
  ) : (
    // the source of a Persian document: every line takes its own direction (plaintext bidi), so «#» and «>» stay at the start of a
    // Persian line and its full stop at its end; and the text face, not a monospace one — no monospace face has Persian letters,
    // and the fallback drew them apart. Copy and download still give the exact source.
    <pre dir="auto" style={{ unicodeBidi: 'plaintext' }} className="body overflow-auto whitespace-pre-wrap rounded-control border border-border-default bg-surface-sunken p-inset-lg text-start">{markdown}</pre>
  );

  return (
    <div className={`mx-auto flex w-full flex-col gap-stack-md ${items.length ? '' : 'max-w-reading'}`}>
      {header}
      {/* everything here acts on the one document, so it is one group at its start: spread over the frame, «با ارجاع‌ها» stood 615px from the
          view it changes (proximity; layout.md «گروه کنترل‌ها»). Only a page's head spreads, title at one edge and controls at the other */}
      {!unwritten && <div className="flex flex-wrap items-center gap-inline-md">
        <SegmentedControl
          label="شیوهٔ نمایش سند"
          value={view}
          onChange={(id) => setView(id as 'read' | 'source')}
          items={[{ id: 'read', label: 'خوانا', icon: 'BookOpenText' }, { id: 'source', label: 'Markdown', icon: 'Code' }]}
        />
        <div className="flex flex-wrap items-center gap-inline-xs">
          {refs && <Switch label="با ارجاع‌ها" checked={refs.checked} onChange={(e) => refs.onChange(e.target.checked)} />}
          <Menu
            label="بیشتر دربارهٔ سند"
            align="end"
            trigger={<IconButton icon="Ellipsis" label="بیشتر دربارهٔ سند" size="sm" />}
            items={[
              // with a whole document behind the part she reads, the same two steps are for «این بخش» or «کل سند»: two groups with a
              // line and a heading, so the rows are the step alone (it was «کپی این بخش (Markdown)» and «کپی کل سند (Markdown)»)
              ...(whole ? [{ divider: true, heading: whole.part ?? 'این بخش' } as const] : []),
              { label: 'کپی Markdown', icon: 'Copy', onSelect: () => { void copy(); } },
              { label: 'دانلود .md', icon: 'Download', onSelect: () => download() },
              ...(withOutline ? [{ label: 'کپی پیوند', icon: 'Link2' as const, disabled: !active, onSelect: () => { void copyLink(); } }] : []),
              ...(whole ? [
                { divider: true, heading: 'کل سند' } as const,
                { label: 'کپی Markdown', icon: 'Copy' as const, onSelect: () => { void copy(whole.markdown(), 'کل سند'); } },
                { label: 'دانلود .md', icon: 'Download' as const, onSelect: () => download(whole.markdown(), whole.fileName) },
              ] : []),
            ]}
          />
        </div>
      </div>}
      {notice}
      {withOutline && (
        <div data-sticky="secondary" className="doc-bar flex items-center gap-inline-sm lg:hidden">
          <Menu
            label="فهرست سند"
            align="start"
            filter={{ label: 'جست‌وجوی بخش', over: 7 }}
            trigger={<Button size="sm" variant="secondary" iconStart="ListChecks">فهرست</Button>}
            items={items.map((i) => ({
              label: (
                <span
                  className={`${i.level <= 1 ? 'label' : 'body-sm'} ${i.id === active ? 'font-bold text-text-default' : 'text-text-default'}`}
                  style={i.level > 1 ? { paddingInlineStart: `calc(var(--space-4) * ${Math.min(i.level - 1, 4)})` } : undefined}
                >{i.text}</span>
              ),
              text: i.text,
              onSelect: () => { setTimeout(() => goTo(i.id), 60); },
            }))}
          />
          {activeItem && <SectionScrubber items={parts} active={partOf(active)} now={now} nowFull={path.join(' › ')} anchorOf={sameId} endId="doc-body" onGo={(id, o) => { reach(id, o); if (o.focus !== false) window.history.replaceState(window.history.state, '', `#${id}`); }} label="جای خواندن در سند" />}
        </div>
      )}
      {withOutline && markdown.trim().length > 0 ? (
        <div className="flex flex-col gap-stack-md lg:flex-row lg:items-start lg:gap-inline-xl">
          <nav ref={outlineRef} className="doc-outline hidden shrink-0 lg:block lg:w-overlay-xs" aria-label="فهرست سند">
            <ul className="flex flex-col gap-stack-xs">
              {items.map((i) => (
                <li key={i.id} className={indent(i.level)}>
                  <a
                    href={`#${i.id}`}
                    aria-current={i.id === active ? 'location' : undefined}
                    onClick={(e) => { e.preventDefault(); goTo(i.id); }}
                    className={`flex min-h-touch items-center rounded-control-sm border-s-2 px-inset-sm ${i.level <= 1 ? 'label' : 'body-sm'} ${i.id === active ? 'border-border-bold bg-bg-neutral-subtle font-bold text-text-default' : 'border-transparent text-text-subtle'}`}
                  >{i.text}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="min-w-space-0 flex-1">{doc}</div>
        </div>
      ) : doc}
    </div>
  );
};
