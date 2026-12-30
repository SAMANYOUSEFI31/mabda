import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { SectionPath } from '../../ui/SectionPath';
import type { TreeNode } from '../../types';
import { ancestorIds, flatten, parentChain, placeOf , labelOf } from '../../core/nodeTree';
import { findsAll, persianFold } from '../../core/persianFold';
import { Alert, AnchoredPanel, Button, Dialog, FieldShell, Icon, Select, TextField, cx, formatNumber, useMedia } from '../../ui';
import { reveal } from '../../ui/keyboard';

/**
 * Choosing a section of the tree («کدام بخش؟»). The question is the same in every form, so it has one shape everywhere:
 * - Wide screen: a panel held against the field (GitHub's branch picker, Linear's property pickers). The dialog being edited
 *   stays in view and the answer appears next to the question (Gestalt proximity), instead of a 640px panel over half of it.
 * - Phone: a sheet (Dialog `side`), since a held panel on 390px would be a cramped dropdown with no room for a 34-section tree.
 * Not a native dropdown: the tree is long, its levels tell two sections apart, and past ~15 options a list with search beats a
 * dropdown (NN/g; Hick: search turns a scan into a type).
 * Each row is a full-width touch target with its real indent (main sections in the label weight). It is a tree for assistive
 * technology (role tree, aria-level, aria-selected): ↑↓ Home End move, Enter picks, typing goes to the search. A search
 * folds Persian keyboard variants (ي/ی، ك/ک، نیم‌فاصله) and shows each match with its path. A section that may not be
 * chosen looks it and says why. docs/archive/ux/research/headers-trees-persian-type.md «انتخاب‌گرها».
 */
export interface NodePickerOption { value: string; label: string }

export interface NodePickerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  nodes: TreeNode[];
  value: string;
  onPick: (value: string) => void;
  /** choices above the tree that are not a section («همهٔ بخش‌ها»، «بخش اصلی»، «همه‌جا») */
  extra?: NodePickerOption[];
  /** a section that may not be chosen (moving a section under itself) */
  disabledIds?: Set<string>;
  /** why those sections may not be chosen, shown beside each of them */
  disabledReason?: string;
  /** a small note under the title */
  description?: string;
  /** a word after a section's name, e.g. «الان» for where the thing lives now */
  marks?: Record<string, string>;
  /** the control that opened it: on a wide screen the panel is held against it */
  anchor?: React.RefObject<HTMLElement | null>;
  onCreate?: (label: string, parentId?: string) => Promise<string | null>;
}

const fold = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();
const WIDE = '(min-width: 768px)';

interface Row { value: string; label: string; depth: number; path: string[]; disabled: boolean; mark?: string; extra: boolean; kids: boolean; open: boolean }
/** a tree this short is shown whole: folding it would only add taps (every level fits on one screen) */
const FOLD_FROM = 16;

function PickerBody({ title, nodes, value, onPick, extra = [], disabledIds, disabledReason, marks, description, inPanel, onStartCreate }: Omit<NodePickerProps, 'open' | 'onClose' | 'anchor'> & { inPanel: boolean; onStartCreate?: (label: string) => void }) {
  const id = useId();
  const [q, setQ] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const search = { get current() { return document.getElementById(`${id}-q`) as HTMLInputElement | null; } };
  const flat = useMemo(() => flatten(nodes), [nodes]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  // both walks go through parentChain: it stops at a node it has seen, so a tree with a loop (a bad import, a hand-edited file) can
  // never hang the picker (nodeTree.test.ts «parentChain»)
  const pathOf = (n: TreeNode) => parentChain(byId, n).reverse().map((p) => p.label);
  const needle = fold(q);
  const parents = useMemo(() => new Set(nodes.map((n) => n.parentId).filter(Boolean) as string[]), [nodes]);
  // a long tree opens folded to its main sections, with only the way to the current one unfolded (Finder, VS Code «reveal»):
  // the main sections fit one screen, the current answer is in view with its context, and a search still reaches every level
  const folds = flat.length >= FOLD_FROM;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(value ? ancestorIds(nodes, value) : []));
  // what she just unfolded is brought into view: its last sub-section first, then the section itself, so as many of its
  // children as fit show under it and the section she tapped never leaves the screen (Finder, VS Code reveal)
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const toggle = (v: string, to?: boolean) => {
    const opening = to ?? !expanded.has(v);
    setExpanded((e) => { const n = new Set(e); if (opening) n.add(v); else n.delete(v); return n; });
    setUnfolded(opening ? v : null);
  };
  const visible = (n: TreeNode) => parentChain(byId, n).every((p) => expanded.has(p.id));
  // the way to the current section stays unfolded when the current section (or where it stands) changes while the picker is open;
  // keyed by its place, not by `nodes`, so a parent that re-renders with a new array never re-opens what she folded
  const place = value ? placeOf(nodes, value) : '';
  useEffect(() => {
    if (!value) return;
    setExpanded((e) => { const need = ancestorIds(nodes, value).filter((i) => !e.has(i)); return need.length ? new Set([...e, ...need]) : e; });
  }, [value, place]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows: Row[] = [
    ...(needle ? [] : extra.map((o) => ({ value: o.value, label: o.label, depth: 0, path: [], disabled: false, extra: true, kids: false, open: false }))),
    ...flat
      .filter(({ node }) => needle ? findsAll(`${pathOf(node).join(' ')} ${node.label} ${node.description ?? ''}`, q) : !folds || visible(node))
      .map(({ node, depth }) => {
        const disabled = !!disabledIds?.has(node.id);
        return { value: node.id, label: node.label, depth, path: needle ? pathOf(node) : [], disabled, mark: disabled ? disabledReason ?? marks?.[node.id] : marks?.[node.id], extra: false, kids: !needle && folds && parents.has(node.id), open: expanded.has(node.id) };
      }),
  ];
  const hasSearch = flat.length > 7;
  const current = Math.max(0, rows.findIndex((r) => r.value === value));
  // the row the keys act on is kept by what it IS (its value), not by its place in the list: the list changes under a search, a fold
  // and a refreshed tree, and a position would then point at some other section
  const [activeValue, setActiveValue] = useState(value);
  const at = rows.findIndex((r) => r.value === activeValue);
  const active = at >= 0 ? at : needle ? 0 : current;
  useEffect(() => { setActiveValue(needle ? rows[0]?.value ?? '' : value); }, [needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const optionId = (i: number) => `${id}-o${i}`;
  /** scrolls the row into the part of its scroller she can see: below the search when that is pinned at the panel's top */
  const bring = (el: HTMLElement | null) => {
    if (!el) return;
    let box: HTMLElement | null = el.parentElement;
    while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
    if (!box || box === document.body || box === document.documentElement) { el.scrollIntoView({ block: 'nearest' }); return; }
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    const pin = box.querySelector<HTMLElement>('.mb-nodepicker__search');
    const top = pin && getComputedStyle(pin).position === 'sticky' ? Math.max(b.top, pin.getBoundingClientRect().bottom) : b.top;
    if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
    else if (r.top < top) box.scrollTop -= top - r.top;
  };
  useEffect(() => {
    if (!unfolded) return;
    // two frames: the held panel grows to its new height first (AnchoredPanel follows its content), then the rows are measured
    let t = requestAnimationFrame(() => { t = requestAnimationFrame(() => {
      const at = rows.findIndex((r) => r.value === unfolded);
      let last = at;
      while (last + 1 < rows.length && !rows[last + 1].extra && rows[last + 1].depth > rows[at].depth) last += 1;
      if (last > at) bring(document.getElementById(optionId(last)));
      bring(document.getElementById(optionId(at)));
      setUnfolded(null);
    }); });
    return () => cancelAnimationFrame(t);
  }, [unfolded]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusRow = (i: number) => { const n = Math.max(0, Math.min(rows.length - 1, i)); if (rows[n]) setActiveValue(rows[n].value); document.getElementById(optionId(n))?.focus(); };

  // on open: the search (typing is the fastest way to a section in a long tree), else the current section; the current one is
  // brought into view either way. After the dialog's own first focus, which runs after this child's effect.
  useEffect(() => {
    const t = requestAnimationFrame(() => {
      reveal(document.getElementById(optionId(current)));
      // on a touch screen the search waits for her tap: focusing it would raise the keyboard over half of the tree she came to see
      const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
      if (hasSearch && !touch) search.current?.focus(); else document.getElementById(optionId(current))?.focus();
    });
    return () => cancelAnimationFrame(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (r: Row) => { if (!r.disabled) onPick(r.value); };
  const onListKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (k === 'ArrowDown') { e.preventDefault(); focusRow(active + 1); }
    else if (k === 'ArrowUp') { e.preventDefault(); if (active === 0 && hasSearch) search.current?.focus(); else focusRow(active - 1); }
    else if (k === 'Home') { e.preventDefault(); focusRow(0); }
    else if (k === 'End') { e.preventDefault(); focusRow(rows.length - 1); }
    else if ((k === 'ArrowLeft' || k === 'ArrowRight') && rows[active]?.kids) {
      // the tree pattern's open/close, mirrored for RTL: the key that points «forward» (left in Persian) opens
      e.preventDefault();
      const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
      toggle(rows[active].value, (k === 'ArrowLeft') === rtl);
    }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); const r = rows[active]; if (r) choose(r); }
    else if (hasSearch && k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { search.current?.focus(); }
  };
  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' && rows.length) { e.preventDefault(); focusRow(needle ? 0 : current); }
    else if (e.key === 'Enter') { e.preventDefault(); const lit = rows[active]; const r = lit && !lit.disabled ? lit : rows.find((x) => !x.disabled); if (needle && r) choose(r); }
  };

  return (
    <div className={cx('flex flex-col gap-stack-sm', inPanel ? 'mb-nodepicker--panel' : 'mb-nodepicker--sheet', hasSearch && 'has-search')}>
      {inPanel && description && <p className="body-sm text-text-subtle">{description}</p>}
      {hasSearch && (
        <div className={cx(inPanel && 'mb-nodepicker__search')}>
          <TextField id={`${id}-q`} label="جستجوی بخش" iconStart="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} placeholder="نام بخش" autoComplete="off"
            aria-controls={`${id}-tree`} />
        </div>
      )}
      <div id={`${id}-tree`} ref={list} role="tree" aria-label={title} className="mb-nodepicker__tree" onKeyDown={onListKey}>
        {rows.map((r, i) => {
          const on = r.value === value;
          const divider = !needle && r.extra && !rows[i + 1]?.extra;
          return (
            <React.Fragment key={`${r.extra ? 'x' : 'n'}-${r.value}`}>
              <div id={optionId(i)} role="treeitem" aria-level={r.extra || needle ? 1 : r.depth + 1} aria-selected={on} aria-disabled={r.disabled || undefined} aria-expanded={r.kids ? r.open : undefined}
                tabIndex={i === active ? 0 : -1} data-value={r.value} onClick={() => choose(r)} onFocus={() => setActiveValue(r.value)}
                className={cx('mb-nodepicker__row', r.path.length > 0 && 'has-path', r.disabled && 'is-disabled', on && 'is-current')}
                style={needle || r.extra ? undefined : { paddingInlineStart: `calc(var(--inset-sm) + ${Math.min(r.depth, 4)} * var(--nodepicker-step))` }}>
                {folds && !needle && !r.extra && (r.kids
                  ? <span className="mb-nodepicker__twisty" aria-hidden="true" onClick={(e) => { e.stopPropagation(); toggle(r.value); }}><Icon name={r.open ? 'ChevronDown' : 'ChevronLeft'} size="md" /></span>
                  : <span className="mb-nodepicker__twisty" aria-hidden="true" />)}
                <span className="flex min-w-space-0 flex-1 flex-col">
                  <span className={cx(!needle && r.depth === 0 ? 'label-lg' : 'body', r.disabled ? 'text-text-disabled' : 'text-text-default')}>
                    {r.label}{r.mark && <span className={cx('body-sm font-normal', r.disabled ? 'text-text-disabled' : 'text-text-subtle')}> ({r.mark})</span>}
                  </span>
                  {r.path.length > 0 && <SectionPath wrap className="body-sm text-text-subtle" path={r.path} />}
                </span>
                {on && <Icon name="Check" size="md" className="text-icon-default" />}
              </div>
              {divider && <div role="none" aria-hidden="true" className="my-stack-xs border-b border-border-subtle" />}
            </React.Fragment>
          );
        })}
        {needle && rows.length === 0 && <p className="body px-inset-sm py-stack-sm text-text-subtle">بخشی با «{q.trim()}» نیست.</p>}
      </div>
      {needle && <p className="body-sm text-text-subtle" aria-live="polite">{formatNumber(rows.length)} بخش</p>}
      {onStartCreate && <Button variant="ghost" iconStart="FolderPlus" className="self-start" onClick={() => onStartCreate(q.trim())}>بخش تازه…</Button>}
    </div>
  );
}

export function NodePicker({ open, onClose, anchor, title, description, onCreate, ...body }: NodePickerProps) {
  // follows the window while open (a phone turned on its side, a window dragged narrower): the held panel and the sheet swap
  const wide = useMedia(WIDE);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (!open) { setCreating(false); setError(''); } }, [open]);
  const pick = (v: string) => { body.onPick(v); onClose(); anchor?.current?.focus(); };
  const start = onCreate ? (label: string) => { setCreating(true); setName(label); setParent(body.nodes.some((n) => n.id === body.value) ? body.value : ''); setError(''); } : undefined;
  const create = async () => {
    if (!onCreate || !name.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const id = await onCreate(name.trim(), parent || undefined);
      if (!id) { setError('بخش ساخته نشد؛ نام را نگه داشتیم. دوباره امتحان کن.'); return; }
      setCreating(false); setName(''); pick(id);
    } catch (e) { setError(e instanceof Error ? e.message : 'بخش ساخته نشد؛ دوباره امتحان کن.'); }
    finally { setBusy(false); }
  };
  const content = (inPanel: boolean) => creating ? (
    <div className="flex flex-col gap-stack-sm" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); void create(); } }}>
      <TextField personal label="نام بخش تازه" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
      <Select personal label="زیر کدام بخش؟" value={parent} disabled={busy} onChange={(e) => setParent(e.target.value)} options={[{ value: '', label: 'بخش اصلی تازه' }, ...flatten(body.nodes).map(({ node, depth }) => ({ value: node.id, label: `${'— '.repeat(depth)}${node.label}` }))]} />
      {error && <Alert intent="danger">{error}</Alert>}
      <div className="flex flex-wrap gap-inline-sm">
        <Button type="button" variant="secondary" iconStart="FolderPlus" loading={busy} disabled={!name.trim()} onClick={() => void create()}>ساخت و انتخاب</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setCreating(false)}>برگشت به بخش‌ها</Button>
      </div>
    </div>
  ) : <PickerBody {...body} title={title} description={description} onPick={pick} inPanel={inPanel} onStartCreate={start} />;
  if (anchor && wide) {
    return (
      <AnchoredPanel anchor={anchor} open={open} onClose={() => { if (!busy) onClose(); }} label={title} className="mb-nodepicker">
        {open && content(true)}
      </AnchoredPanel>
    );
  }
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} side size="md" personal activityKey="node" title={creating ? 'بخش یا زیربخش تازه' : title} description={description}>
      {open && content(false)}
    </Dialog>
  );
}

/** the field that opens it: looks like a Select, and its name says both the question and the answer («کجا برود؟، کار») */
export function NodePickerField({ label, hint, nodes, value, onChange, extra = [], disabledIds, disabledReason, placeholder = 'انتخاب بخش', className, marks, disabled, onCreate }: {
  label: string; hint?: string; nodes: TreeNode[]; value: string; onChange: (value: string) => void; extra?: NodePickerOption[]; disabledIds?: Set<string>; disabledReason?: string; placeholder?: string; className?: string; marks?: Record<string, string>; disabled?: boolean; onCreate?: NodePickerProps['onCreate'];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const current = extra.find((o) => o.value === value)?.label ?? (labelOf(nodes, value) || undefined);
  return (
    <FieldShell id={id} label={label} hint={hint} className={className} disabled={disabled}>
      <span className="mb-select">
        <button ref={btn} id={id} type="button" aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
          aria-label={`${label}، ${current ?? placeholder}`} aria-describedby={hint ? `${id}-hint` : undefined}
          className={cx('mb-field__input mb-select__input body text-start', !current && 'text-text-subtlest')} onClick={() => setOpen((o) => !o)}>
          {current ?? placeholder}
        </button>
        <Icon name="ChevronDown" size="md" className="mb-select__chev" />
      </span>
      <NodePicker open={open} onClose={() => setOpen(false)} anchor={btn} title={label} nodes={nodes} value={value} onPick={onChange} extra={extra} disabledIds={disabledIds} disabledReason={disabledReason} marks={marks} onCreate={onCreate} />
    </FieldShell>
  );
}

/**
 * The place of ONE row in a list that already has a «کجا بروند؟» for all (several thoughts or truths at once): a small button that
 * says where this row goes and opens the same picker. A full field under every row made the list twice as long on a phone; the
 * shared field does the main work and a row is changed only when it differs (the user and Gemini, 2026-12-01).
 */
export function NodePlaceChip({ nodes, value, onChange, extra = [], label = 'کجا برود؟', onCreate, prefix = '', marks, shown }: {
  /** said in place of one section, when what it is for stands in several */ shown?: string;
  /** «در: …», where the chip stands alone */ prefix?: string; marks?: Record<string, string>;
  nodes: TreeNode[]; value: string; onChange: (value: string) => void; extra?: NodePickerOption[]; label?: string; onCreate?: NodePickerProps['onCreate'];
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const current = shown ?? extra.find((o) => o.value === value)?.label ?? (labelOf(nodes, value) || 'بدون بخش');
  return (
    <span className="self-start">
      <Button ref={btn} type="button" size="sm" variant="ghost" iconStart="FolderTree" personal aria-haspopup="dialog" aria-expanded={open} aria-label={prefix ? `${prefix}${current}، ${label}` : `${label}، ${current}`} onClick={() => setOpen((o) => !o)}>{`${prefix}${current}`}</Button>
      <NodePicker open={open} onClose={() => setOpen(false)} anchor={btn} title={label} nodes={nodes} value={value} onPick={onChange} extra={extra} marks={marks} onCreate={onCreate} />
    </span>
  );
}
