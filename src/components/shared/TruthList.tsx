/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PATH_SEP } from '../../core/pathForms';
import { SectionPath } from '../../ui/SectionPath';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { findsAll, persianFold } from '../../core/persianFold';
import { ancestorIds, flatten, labelOf } from '../../core/nodeTree';
import { Checkbox, Icon, TextField, cx, formatNumber } from '../../ui';

/**
 * Choosing pieces of knowledge (not a section): ONE shape everywhere (decisions §۷۸, «انتخابگرها»).
 * - Role decides the shape. Choosing a SECTION is choosing a scope that its sub-sections inherit, so it is a tree (NodePicker, the
 *   request's «دربارهٔ کجا؟»). Choosing a TRUTH is finding a thing: the search finds it by name, and when she does not remember
 *   the name she finds it by where it lives, so the list is grouped by section, in the tree's order, each group headed by its
 *   path. One level of groups, never a nested tree of truths (on a phone that indents the names away; the path says the depth).
 * - Nothing is hidden behind «با جستجو پیدایش کن»: every item is reachable by looking. A long list starts with its groups folded
 *   (the ones that hold a choice, or the `lead`, open) and each group is one tap; a short one is open whole. Under a search every
 *   match shows, its group open.
 * - The search stays at the top while the list scrolls (sticky), with how many are chosen beside it.
 * - Each row says what the thing says (its first line), because a title alone is often not enough to recognise it.
 */
export interface TruthListProps {
  items: Pick<ContextObject, 'id' | 'title' | 'content' | 'nodeId'>[];
  nodes: TreeNode[];
  /** what the list is, for assistive technology and the empty sentence */
  label: string;
  /** multi: tick several; single: one radio (the choice is confirmed elsewhere); action: a button on each row picks at once */
  mode: 'multi' | 'single' | 'action';
  selected?: string[];
  onToggle?: (id: string) => void;
  /** mode action: the row's button */
  action?: (item: TruthListProps['items'][number]) => React.ReactNode;
  /** a group shown first and open (e.g. «در همین بخش»): the rows that most likely answer, named by why */
  lead?: { label: string; ids: string[] };
  /** inside a form: its own bounded scroller (the sticky search pins to it); in a dialog that is only this list, the dialog scrolls */
  bounded?: boolean;
  /** the dialog's first field: focused on open (not on a touch screen: the keyboard would cover the list she came to see) */
  autoFocus?: boolean;
  empty: string;
  /** the names are a person's own lines (notes), of any length: two lines of each, like the notes list */
  ownLines?: boolean;
}

/** a list this short is open whole: folding it would only add taps */
const OPEN_UP_TO = 40;
/** by name as a person reads it: «حقیقت ۸» before «حقیقت ۳۳» (numbers by value, Persian or Latin digits) */
export const byName = (a: string, b: string) => persianFold(a).localeCompare(persianFold(b), 'fa', { numeric: true });
const fold = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();
const firstLine = (s: string) => s.replace(/[#>*_`|-]+/g, ' ').split('\n').map((l) => l.trim()).find(Boolean) ?? '';

export const TruthList: React.FC<TruthListProps> = ({ items, nodes, label, mode, selected = [], onToggle, action, lead, bounded, autoFocus, empty, ownLines }) => {
  const id = useId();
  const [q, setQ] = useState('');
  const needle = fold(q);
  const order = useMemo(() => new Map(flatten(nodes).map(({ node }, i) => [node.id, i])), [nodes]);
  const namesOf = (nodeId: string) => ancestorIds(nodes, nodeId).reverse().map((n) => labelOf(nodes, n, '')).filter(Boolean);
  const pathOf = (nodeId: string) => namesOf(nodeId).join(` ${PATH_SEP} `);
  const matches = useMemo(() => {
    if (!needle) return items;
    // the row's whole section path, as its group head shows it: a parent's name finds every truth under it (persianFold.findsAll)
    return items.filter((o) => findsAll(`${o.title} ${o.content} ${pathOf(o.nodeId)}`, q));
  }, [items, nodes, needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => {
    const leadIds = new Set(lead?.ids ?? []);
    const by = new Map<string, typeof matches>();
    for (const o of matches) {
      const key = !needle && leadIds.has(o.id) ? '\u0000lead' : order.has(o.nodeId) ? o.nodeId : '';
      by.set(key, [...(by.get(key) ?? []), o]);
    }
    const sorted = [...by.entries()].sort(([a], [b]) => (a === '\u0000lead' ? -1 : b === '\u0000lead' ? 1 : a === '' ? 1 : b === '' ? -1 : (order.get(a) ?? 0) - (order.get(b) ?? 0)));
    return sorted.map(([key, list]) => ({ key, title: key === '\u0000lead' ? lead!.label : key ? pathOf(key) : 'بی‌بخش', path: key && key !== '\u0000lead' ? namesOf(key) : undefined, list: [...list].sort((x, y) => byName(x.title, y.title)) }));
  }, [matches, needle, lead, order]); // eslint-disable-line react-hooks/exhaustive-deps
  const folds = !needle && items.length > OPEN_UP_TO && groups.length > 1;
  // a group with a choice in it stays open while the list is open, even once that choice is taken off (it must not fold under her
  // finger); the choices that arrive a moment after the list (a dialog seeds them in an effect) count the same
  const ever = useRef(new Set<string>());
  for (const s of selected) ever.current.add(s);
  const startsOpen = (g: (typeof groups)[number]) => g.key === '\u0000lead' || g.list.some((o) => ever.current.has(o.id));
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const isOpen = (g: (typeof groups)[number]) => !folds || (!closed.has(g.key) && (startsOpen(g) || opened.has(g.key)));
  const flip = (g: (typeof groups)[number]) => {
    const was = isOpen(g);
    const edit = (set: Set<string>, on: boolean) => { const n = new Set(set); if (on) n.add(g.key); else n.delete(g.key); return n; };
    setClosed((c) => edit(c, was)); setOpened((o) => edit(o, !was));
  };
  // the group heads stick under the search, so the rows always say which section they are in: the search's height is measured
  const box = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = searchBox.current; const host = box.current;
    if (!el || !host || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => host.style.setProperty('--picklist-search-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  const row = (o: TruthListProps['items'][number]) => {
    const line = firstLine(o.content);
    const said = line && fold(line) !== fold(o.title) ? line : '';
    if (mode === 'multi') return <Checkbox label={ownLines ? <span className="line-clamp-2">{o.title}</span> : o.title} hint={said ? <span className="line-clamp-1">{said}</span> : undefined} checked={selected.includes(o.id)} onChange={() => onToggle?.(o.id)} />;
    if (mode === 'single') {
      return (
        <label className="mb-radio mb-picklist__radio">
          <input type="radio" className="mb-radio__input" name={`${id}-pick`} checked={selected.includes(o.id)} onChange={() => onToggle?.(o.id)} />
          <span className="mb-radio__dot" aria-hidden="true" />
          <span className="flex min-w-space-0 flex-col"><span className="mb-radio__label body">{o.title}</span>{said && <span className="body-sm line-clamp-1 text-text-subtle">{said}</span>}</span>
        </label>
      );
    }
    return (
      <div className="flex items-start justify-between gap-inline-md">
        <span className="flex min-w-space-0 flex-col gap-stack-xs"><span className="body text-text-default">{o.title}</span>{said && <span className="body-sm line-clamp-1 text-text-subtle">{said}</span>}</span>
        <span className="shrink-0">{action?.(o)}</span>
      </div>
    );
  };

  return (
    <div ref={box} className={cx('mb-picklist', bounded && 'mb-picklist--bounded')}>
      <div ref={searchBox} className="mb-picklist__search">
        <TextField aria-label={`جستجو در ${label}`} placeholder="جستجو" value={q} onChange={(e) => setQ(e.target.value)} iconStart="Search" enterKeyHint="search" autoFocus={autoFocus && !touch} />
        {(mode === 'multi' && selected.length > 0) || needle ? (
          <p className="caption text-text-subtle" aria-live="polite">
            {needle ? `${formatNumber(matches.length)} مورد` : ''}{needle && mode === 'multi' && selected.length ? '، ' : ''}{mode === 'multi' && selected.length ? `${formatNumber(selected.length)} انتخاب‌شده` : ''}
          </p>
        ) : null}
      </div>
      {groups.length === 0 ? <p className="body py-stack-sm text-text-subtle">{needle ? 'چیزی با این واژه‌ها نیست.' : empty}</p> : (
        <div className="flex flex-col" role="group" aria-label={label}>
          {groups.map((g) => {
            const open = isOpen(g);
            const chosen = g.list.filter((o) => selected.includes(o.id)).length;
            return (
              <section key={g.key || 'none'} className="mb-picklist__group" aria-label={g.title}>
                {folds ? (
                  <button type="button" className="mb-picklist__head" aria-expanded={open} onClick={() => flip(g)}>
                    <Icon name={open ? 'ChevronDown' : 'ChevronLeft'} size="sm" className="text-icon-subtle" />
                    <span className="label min-w-space-0 flex-1 text-start text-text-default">{g.path ? <SectionPath wrap path={g.path} /> : g.title}</span>
                    <span className="caption shrink-0 text-text-subtle">{mode === 'multi' && chosen ? `${formatNumber(chosen)} از ` : ''}{formatNumber(g.list.length)}</span>
                  </button>
                ) : <h3 className="mb-picklist__head label text-text-subtle">{g.path ? <SectionPath wrap path={g.path} /> : g.title}</h3>}
                {open && (
                  <ul className="flex flex-col">
                    {g.list.map((o) => <li key={o.id} className="mb-picklist__row">{row(o)}</li>)}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};

