/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { track } from '../../services/usage';
import { logUi } from '../../services/activity';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MORE_STEP, SEARCH_GROUP_LABEL, groupOrder, pushRecent, recentHits, registeredCommand, searchIndex, shownCount, snippetFor } from '../../core/globalSearch';
import type { SearchCommand, SearchHit, SearchIndex, SearchKind } from '../../core/globalSearch';
import { Button, Dialog, Icon, Nuqta, formatNumber } from '../../ui';
import type { IconName } from '../../ui';
import { reveal } from '../../ui/keyboard';
import { listNames } from '../../core/said';

const ICON: Record<SearchHit['kind'], IconName> = { command: 'CornerDownLeft', node: 'FolderTree', object: 'BookOpen', asset: 'Package', note: 'StickyNote', thought: 'Thought', file: 'Paperclip' };

type Row = { type: 'hit'; hit: SearchHit } | { type: 'more'; kind: SearchKind; remaining: number };

interface Props {
  open: boolean;
  index: SearchIndex;
  onClose: () => void;
  onPick: (hit: SearchHit) => void;
  /** nothing found: keep the words as a thought instead of losing them */
  onAddThought?: (text: string) => void;
  /** the commands this app offers right now (default: all) */
  commands?: SearchCommand[];
}

/**
 * Ctrl/⌘+K: one box for «find» and «do». Keyboard: type, ↑↓ move (Home/End jump), Enter opens, Esc closes — the focus
 * stays in the input and the highlighted row is announced through `aria-activedescendant` (combobox + listbox).
 * Results are grouped by kind, the best first, and shown progressively: each group opens with its best few and a «نمایش بیشتر»
 * row (also reachable by keyboard) reveals more — there is no fixed ceiling. A command registered from outside runs its own action.
 * Notes are found here for DISPLAY only; nothing in this palette sends text to an AI.
 */
/** a long section path keeps its END — the section the hit is in, which is what tells two hits apart — and drops the middle:
 *  «کسب‌وکار ‹ محصول و خدمت ‹ اشتراک ماهانه» → «… ‹ محصول و خدمت ‹ اشتراک ماهانه» (the same rule as the «اکنون» line of the outline); the full path stays in the tooltip */
const shortPath = (subtitle: string) => subtitle.split('، ').map((part) => { const p = part.split(' ‹ '); return p.length > 2 ? `… ‹ ${p.slice(-2).join(' ‹ ')}` : part; }).join('، ');

export const CommandPalette: React.FC<Props> = (props) => (props.open ? <Palette {...props} /> : null);

const RECENT_KEY = 'mabda.recent';
const readRecent = (): Array<{ kind: SearchKind; id: string }> => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

const Palette: React.FC<Props> = ({ index, onClose, onPick, onAddThought, commands }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const uid = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // the dialog places focus on its own after mounting; the search box takes it right after
  useEffect(() => { input.current?.focus(); const t = setTimeout(() => input.current?.focus(), 60); return () => clearTimeout(t); }, []);
  const [expanded, setExpanded] = useState<Partial<Record<SearchKind, number>>>({});
  const groups = useMemo(() => searchIndex(index, query, { commands }), [index, query, commands]);
  // an empty box shows the latest opened as their own group, never a blank list
  const recent = useMemo(() => (query.trim() ? [] : recentHits(index, readRecent())), [index, query]);
  // the rows in the order they are shown: the visible hits of each group, then its «نمایش بیشتر» row while hits remain
  const rows = useMemo(() => {
    const out: Row[] = recent.map((hit) => ({ type: 'hit', hit }));
    for (const k of groupOrder(groups)) {
      const shown = k === 'command' ? groups[k].length : shownCount(expanded[k]);
      for (const hit of groups[k].slice(0, shown)) out.push({ type: 'hit', hit });
      if (groups[k].length > shown) out.push({ type: 'more', kind: k, remaining: groups[k].length - shown });
    }
    return out;
  }, [groups, expanded, recent]);
  const optionId = (i: number) => `${uid}-o${i}`;

  useEffect(() => { setActive(0); setExpanded({}); }, [query]);
  useEffect(() => { reveal(listRef.current?.querySelector<HTMLElement>(`[id="${optionId(active)}"]`)); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const more = (kind: SearchKind) => setExpanded((e) => ({ ...e, [kind]: (e[kind] ?? 0) + 1 }));
  const pick = (r?: Row) => {
    if (!r) return;
    if (r.type === 'more') { more(r.kind); return; } // the focus stays on the row; the next hits appear above it
    const own = r.hit.kind === 'command' ? registeredCommand(r.hit.id) : undefined;
    if (own?.run) own.run(); else onPick(r.hit);
    track('action.palette-pick');
    logUi('search', { picked: true, kind: r.hit.kind, rank: active });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(readRecent(), r.hit))); } catch { /* optional */ }
    onClose();
  };
  const flat = rows;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (flat.length ? (i + 1) % flat.length : 0)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0)); }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); setActive(Math.max(0, flat.length - 1)); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); pick(rows[active]); }
  };

  let n = 0;
  const option = (h: SearchHit) => {
    const i = n++;
    const snippet = snippetOf(h);
    return (
      <div
        key={`${h.kind}:${h.id}`} id={optionId(i)} role="option" aria-selected={i === active} data-kind={h.kind}
        onMouseMove={() => setActive(i)} onClick={() => pick(rows[i])}
        className={`flex min-h-touch cursor-pointer items-start gap-inline-sm rounded-control-sm px-inset-sm py-inset-xs ${i === active ? 'bg-bg-neutral-subtle' : ''}`}
      >
        <span className="mb-lead body text-text-subtle">{h.state ? <Nuqta state={h.state} /> : <Icon name={ICON[h.kind]} size="md" />}</span>
        <span className="flex min-w-space-0 flex-1 flex-col">
          <span className="body text-text-default">{h.title}</span>
          {snippet && <span className="body-sm text-text-subtle">{snippet}</span>}
          {h.labels && <span className="body-sm text-text-subtle" data-testid="hit-label">{`برچسب: ${listNames(h.labels)}`}</span>}
          {h.subtitle && <span className="body-sm truncate text-text-subtle" title={h.subtitle}>{shortPath(h.subtitle)}</span>}
        </span>
      </div>
    );
  };
  const snippetOf = (h: SearchHit) => h.snippet ?? (h.wantsSnippet ? snippetFor(index, query, h) : undefined);
  // no standing description above the field (root-cause audit: the field and what it finds are the page): the hint is the
  // field's placeholder and, before anything is typed and nothing was opened yet, the one line in the empty list
  return (
    <Dialog open top onClose={onClose} size="lg" activityKey="search" title="جستجو و فرمان‌ها">
      <div className="flex flex-col gap-stack-md" onKeyDown={onKey}>
        <div className="flex items-center gap-inline-sm rounded-control border border-border-default bg-surface-sunken px-inset-md focus-within:focus-ring">
          <Icon name="Search" size="md" />
          <input
            id={`${uid}-q`} ref={input} autoFocus type="search" role="combobox" aria-expanded="true" aria-controls={`${uid}-l`} aria-autocomplete="list"
            aria-activedescendant={flat.length ? optionId(active) : undefined} aria-label="جستجو" autoComplete="off"
            value={query} onChange={(e) => setQuery(e.target.value)} placeholder="مثلاً: بودجه، سفر، افزودن…"
            className="body min-h-touch-comfortable w-full min-w-space-0 bg-transparent text-text-default outline-none"
          />
        </div>
        {flat.length === 0 && (
            <div className="flex flex-col items-start gap-stack-sm" role="status">
              <p className="body text-text-subtle">{query.trim() ? `چیزی با «${query.trim()}» پیدا نشد.` : 'با چند حرف هر چیزی را پیدا کن یا یک کار را انجام بده.'}</p>
              {query.trim() && onAddThought && <Button size="sm" variant="secondary" iconStart="Thought" onClick={() => { onAddThought(query.trim()); onClose(); }}>افزودن به‌عنوان فکر</Button>}
            </div>
          )}
        {/* the number of results is announced as she types (accessibility.md «اعلام‌های زنده») */}
        <span className="sr-only" role="status">{query.trim() && flat.length ? `${formatNumber(flat.length)} نتیجه` : ''}</span>
        <div ref={listRef} id={`${uid}-l`} role="listbox" aria-label="نتیجه‌ها" className="palette-list flex flex-col gap-stack-md">
          {recent.length > 0 && (
            <div role="group" aria-label="آخرین‌ها" className="flex flex-col gap-stack-xs">
              <div role="presentation" aria-hidden="true" className="label-sm text-text-subtle">آخرین‌ها</div>
              {recent.map(option)}
            </div>
          )}
          {groupOrder(groups).map((k) => {
            const shown = k === 'command' ? groups[k].length : shownCount(expanded[k]);
            const remaining = groups[k].length - shown;
            return (
              <div key={k} role="group" aria-label={SEARCH_GROUP_LABEL[k]} className="flex flex-col gap-stack-xs">
                <div role="presentation" aria-hidden="true" className="label-sm text-text-subtle">{SEARCH_GROUP_LABEL[k]} ({formatNumber(groups[k].length)})</div>
                {groups[k].slice(0, shown).map(option)}
                {remaining > 0 && (() => {
                  const i = n++;
                  return (
                    <div
                      key={`more:${k}`} id={optionId(i)} role="option" aria-selected={i === active} data-kind="more" data-group={k}
                      onMouseMove={() => setActive(i)} onClick={() => pick(rows[i])}
                      className={`body-sm flex min-h-touch cursor-pointer items-center gap-inline-sm rounded-control-sm px-inset-sm py-inset-xs text-text-subtle ${i === active ? 'bg-bg-neutral-subtle' : ''}`}
                    >
                      <Icon name="ChevronDown" size="md" />
                      <span>نمایش بیشتر در «{SEARCH_GROUP_LABEL[k]}» ({formatNumber(Math.min(MORE_STEP, remaining))} از {formatNumber(remaining)} مورد دیگر)</span>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
        <p className="kbd-hint body-sm text-text-subtle">↑ ↓ برای حرکت، Enter برای باز کردن (یا نمایش بیشتر)، Esc برای بستن</p>
      </div>
    </Dialog>
  );
};
