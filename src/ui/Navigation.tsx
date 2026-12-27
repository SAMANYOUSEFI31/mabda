import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { Icon, useBecame } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import { Checkbox } from './Forms.tsx';
import { formatNumber } from './format.ts';
import { UI_WORDS, UiText } from './privacy.tsx';

const isRtl = (el: HTMLElement | null) => (el ? getComputedStyle(el).direction : document.documentElement.dir) === 'rtl';

/* ---------------- Tabs ---------------- */
export interface TabItem { id: string; label: ReactNode; disabled?: boolean }
export interface TabsProps {
  items: TabItem[]; value?: string; defaultValue?: string; onChange?: (id: string) => void;
  label?: string; fullWidth?: boolean; renderPanel?: (id: string) => ReactNode; className?: string;
  /** the tab labels can be a person's words (their sections): they stay masked in a session replay (privacy.tsx) */
  personal?: boolean;
}

export function Tabs({ items, value, defaultValue, onChange, label = 'بخش‌ها', fullWidth = false, className, renderPanel, personal = false }: TabsProps) {
  const [inner, setInner] = useState(defaultValue || items[0]?.id);
  const current = value !== undefined ? value : inner;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const list = useRef<HTMLDivElement>(null);
  const uid = useId();
  // the chosen tab's mark slides to the new one (motion.md «تب و کنترل تکه‌ای»); the panel itself changes without motion
  const tabGlide = useNavGlide<HTMLDivElement>(':scope > [aria-selected=true]', ['aria-selected'], 'mb-tab-glide');
  const listRef = useCallback((n: HTMLDivElement | null) => { list.current = n; tabGlide.ref(n); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string) => { setInner(id); onChange?.(id); };
  const onKey = (e: React.KeyboardEvent, index: number) => {
    const rtl = isRtl(list.current);
    const delta = ({ ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, Home: -Infinity, End: Infinity } as Record<string, number>)[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    const enabled = items.filter((i) => !i.disabled);
    let at = enabled.findIndex((i) => i.id === items[index].id);
    at = delta === -Infinity ? 0 : delta === Infinity ? enabled.length - 1 : (at + delta + enabled.length) % enabled.length;
    pick(enabled[at].id);
    refs.current[enabled[at].id]?.focus();
  };
  return (
    <div className={cx('mb-tabs-wrap', className)}>
      <div role="tablist" aria-label={label} ref={listRef} className={cx('mb-tabs', 'mb-tab-glided', fullWidth && 'mb-tabs--full')}>
        {tabGlide.glide}
        {items.map((it, i) => (
          <button
            key={it.id} ref={(n) => { refs.current[it.id] = n; }} role="tab" type="button" id={`${uid}-t-${it.id}`}
            aria-selected={current === it.id} aria-controls={renderPanel ? `${uid}-p-${it.id}` : undefined}
            tabIndex={current === it.id ? 0 : -1} disabled={it.disabled} className="mb-tab label"
            onClick={() => pick(it.id)} onKeyDown={(e) => onKey(e, i)} title={typeof it.label === 'string' ? it.label : undefined}
          ><span className="mb-tab__label"><UiText personal={personal}>{it.label}</UiText></span></button>
        ))}
      </div>
      {renderPanel && (
        <div role="tabpanel" id={`${uid}-p-${current}`} aria-labelledby={`${uid}-t-${current}`} className="mb-tabpanel body-sm" tabIndex={0}>
          {renderPanel(current as string)}
        </div>
      )}
    </div>
  );
}

/* ---------------- SegmentedControl ---------------- */
export interface SegmentItem { id: string; label: ReactNode; icon?: IconName; disabled?: boolean }
export interface SegmentedControlProps {
  items: SegmentItem[]; value?: string; defaultValue?: string; onChange?: (id: string) => void;
  label: string; fullWidth?: boolean | 'phone'; className?: string;
  /** the choices can be a person's words: they stay masked in a session replay (privacy.tsx) */
  personal?: boolean;
}

export function SegmentedControl({ items, value, defaultValue, onChange, label, fullWidth = false, className, personal = false }: SegmentedControlProps) {
  const [inner, setInner] = useState(defaultValue !== undefined ? defaultValue : items[0]?.id);
  // a controlled choice shows at once (the key starts its glide on the press), while what it changes may still be on its way
  // (a view built in a transition, src/ui/pageTransition.ts); once the value arrives, or anything else changes it, the value rules.
  // Local state: the press re-renders only this control, never the page under it
  const [asked, setAsked] = useState<{ id: string; from: string | undefined } | null>(null);
  const waiting = value !== undefined && !!asked && asked.from === value; // what was pressed has not arrived yet
  const current = waiting ? asked!.id : value !== undefined ? value : inner;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const root = useRef<HTMLDivElement>(null);
  // the raised key slides from the old choice to the new one (motion.md «تب و کنترل تکه‌ای»: base, ease-standard)
  const segGlide = useNavGlide<HTMLDivElement>(':scope > [aria-checked=true]', ['aria-checked'], 'mb-tab-glide');
  const rootRef = useCallback((n: HTMLDivElement | null) => { root.current = n; segGlide.ref(n); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string) => { setInner(id); if (value !== undefined && id !== value) setAsked({ id, from: value }); onChange?.(id); };
  const onKey = (e: React.KeyboardEvent, index: number) => {
    const rtl = isRtl(root.current);
    const step = ({ ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1, ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key];
    if (step === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const enabled = items.filter((i) => !i.disabled);
    let at = enabled.findIndex((i) => i.id === items[index].id);
    at = e.key === 'Home' ? 0 : e.key === 'End' ? enabled.length - 1 : (at + step + enabled.length) % enabled.length;
    pick(enabled[at].id);
    refs.current[enabled[at].id]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} ref={rootRef} data-pending={waiting || undefined} className={cx('mb-tabs', 'mb-seg', 'mb-tab-glided', fullWidth === 'phone' ? 'mb-tabs--full-phone' : fullWidth && 'mb-tabs--full', className)}>
      {segGlide.glide}
      {items.map((it, i) => (
        <button
          key={it.id} ref={(n) => { refs.current[it.id] = n; }} type="button" role="radio" aria-checked={current === it.id}
          tabIndex={current === it.id || (i === 0 && !items.some((x) => x.id === current)) ? 0 : -1} disabled={it.disabled} className="mb-tab label"
          onClick={() => pick(it.id)} onKeyDown={(e) => onKey(e, i)}
        >
          {it.icon && <Icon name={it.icon} size="sm" />}
          <span className="mb-tab__label"><UiText personal={personal}>{it.label}</UiText></span>
        </button>
      ))}
    </div>
  );
}

/* ---------------- Table ---------------- */
export interface TableColumn<Row> { key: string; label: ReactNode; numeric?: boolean; /** what a person reads in the row, its name and its text: these take their share of the width first, the one-word columns the rest. `state`: the one short value that must be read beside the name */ reads?: 'name' | 'text' | 'state'; render?: (row: Row) => ReactNode; /** the column can order the table: what it is ordered by */ sortBy?: (row: Row) => string | number }
export interface TableSort { key: string; down: boolean }
/** the rows in the order of one column; without one, as they were given */
export function orderRows<Row>(rows: Row[], columns: Array<Pick<TableColumn<Row>, 'key' | 'sortBy'>>, sort: TableSort | null): Row[] {
  const by = sort && columns.find((c) => c.key === sort.key)?.sortBy;
  if (!by) return rows;
  return [...rows].sort((a, b) => { const x = by(a), y = by(b); const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'fa', { numeric: true }); return sort.down ? -d : d; });
}
export interface TableProps<Row extends Record<string, unknown>> {
  caption?: string; columns: Array<TableColumn<Row>>; rows: Row[]; onRowClick?: (row: Row) => void; empty?: ReactNode; className?: string;
  /** rows that can be picked, to act on several at once: a box at the start of each, and one over them all */
  selection?: { picked: ReadonlySet<string>; onToggle: (id: string, on: boolean) => void; onAll: (on: boolean) => void; nameOf: (row: Row) => string; canPick?: (row: Row) => boolean };
}

export function Table<Row extends Record<string, unknown>>({ caption, columns: cols, rows: given, onRowClick, empty, className, selection }: TableProps<Row>) {
  // ordering is a way of looking: up, down, then back to the order the page gave. Nothing is stored
  const [sort, setSort] = useState<TableSort | null>(null);
  const rows = orderRows(given, cols, sort);
  const turn = (key: string) => setSort(sort?.key !== key ? { key, down: false } : sort.down ? null : { key, down: true });
  const pickable = selection ? given.filter((r) => selection.canPick?.(r) ?? true) : [];
  const pickedHere = pickable.filter((r) => selection!.picked.has(r.id as string)).length;
  const span = cols.length + (onRowClick ? 1 : 0) + (selection ? 1 : 0);
  const clickable = Boolean(onRowClick);
  const named = cols.some((c) => c.reads === 'name');
  // a table that fits its width is not a sideways scroller: then its column names can stick under the app's bars while a long
  // table scrolls by (layout.md «چه چیزی بالا می‌ماند»). One that scrolls sideways keeps its own scroller and its names scroll away.
  const wrap = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(false);
  // no room for its columns (54rem, the page head's own limit): the table keeps its shape and scrolls sideways, with the name held at the start
  // so every value still says whose it is, and the long text last, after the short columns people compare (decisions §۱۲۵)
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = wrap.current; if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const table = el.firstElementChild as HTMLElement | null;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const head = table?.querySelector('thead');
    const on = () => { el.style.setProperty('--table-block', `${table?.offsetHeight ?? 0}px`); el.style.setProperty('--table-head', `${head?.offsetHeight ?? 0}px`); setNarrow(named && el.clientWidth < 54 * rem); setFit((table?.offsetWidth ?? Infinity) <= el.clientWidth + 1); };
    const ro = new ResizeObserver(on); ro.observe(el); if (table) ro.observe(table); on();
    return () => ro.disconnect();
  }, [named]);
  const columns = narrow ? [...cols.filter((c) => c.reads !== 'text'), ...cols.filter((c) => c.reads === 'text')] : cols;
  const go = clickable && !narrow;
  return (
    <div ref={wrap} data-fit={(fit && !narrow) || undefined} data-narrow={narrow || undefined} data-picks={selection ? '' : undefined} className={cx('mb-table-wrap', className)} role="region" aria-label={caption} tabIndex={0}>
      <table className="mb-table">
        {caption && <caption className="mb-table__caption label">{caption}</caption>}
        <thead>
          <tr>{selection && <td className="is-pick"><Checkbox aria-label="انتخاب همه" checked={pickable.length > 0 && pickedHere === pickable.length} indeterminate={pickedHere > 0 && pickedHere < pickable.length} disabled={pickable.length === 0} onChange={(e) => selection.onAll(e.target.checked)} /></td>}{columns.map((c) => {
            const on = sort?.key === c.key;
            return (
              <th key={c.key} scope="col" aria-sort={c.sortBy ? (on ? (sort!.down ? 'descending' : 'ascending') : 'none') : undefined} className={cx('label-sm', c.numeric && 'is-num', c.reads && `is-${c.reads}`)}>
                {c.sortBy ? <button type="button" className="mb-table__sort" onClick={() => turn(c.key)}>{c.label}<Icon name={on ? (sort!.down ? 'ChevronDown' : 'ChevronUp') : 'ChevronsUpDown'} size="sm" className={on ? undefined : 'text-icon-subtle'} /></button> : c.label}
              </th>
            );
          })}{go && <td className="is-go" />}</tr>
        </thead>
        <tbody>
          {rows.length === 0 && empty && <tr><td colSpan={span} className="mb-table__empty">{empty}</td></tr>}
          {rows.map((row, i) => (
            <tr
              key={(row.id as string) || i}
              className={clickable ? 'is-clickable' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onClick={clickable ? () => onRowClick!(row) : undefined}
              onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRowClick!(row); } } : undefined}
            >
              {/* the box is its own target: a press on its cell never opens the row */}
              {selection && <td className="is-pick" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>{(selection.canPick?.(row) ?? true) && <Checkbox aria-label={`انتخاب «${selection.nameOf(row)}»`} checked={selection.picked.has(row.id as string)} onChange={(e) => selection.onToggle(row.id as string, e.target.checked)} />}</td>}
              {columns.map((c) => (
                <td key={c.key} className={cx('body-sm', c.numeric && 'is-num', c.reads && `is-${c.reads}`)}>{narrow && clickable && c.reads === 'name'
                  ? <span className="mb-table__name"><span className="min-w-space-0 flex-1">{c.render ? c.render(row) : (row[c.key] as ReactNode)}</span><Icon name="ChevronLeft" size="md" className="mb-li__chev mb-flip" /></span>
                  : c.render ? c.render(row) : (row[c.key] as ReactNode)}</td>
              ))}
              {/* a row that opens says so at rest, with the mark a list row and a card have */}
              {go && <td className="is-go"><Icon name="ChevronLeft" size="md" className="mb-li__chev mb-flip" /></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- List / ListItem ---------------- */
export function List({ children, label, className }: { children: ReactNode; label?: string; className?: string }) {
  return <ul role="list" aria-label={label} className={cx('mb-list', className)}>{children}</ul>;
}

export interface ListItemProps {
  title: ReactNode; description?: ReactNode; leading?: ReactNode; trailing?: ReactNode; chevron?: boolean;
  href?: string; onClick?: () => void; selected?: boolean; disabled?: boolean; className?: string;
  /** a row that opens what it names in place (a disclosure): aria-expanded, and the chevron points down when open */
  expanded?: boolean; controls?: string;
}

export function ListItem({ leading, title, description, trailing, chevron = false, href, onClick, selected, disabled = false, className, expanded, controls }: ListItemProps) {
  const inner = (
    <>
      {/* every sign and control of the row stands on the title's line (layout.md «تراز»), however long the line under it is */}
      {leading && <span className="mb-li__lead">{leading}</span>}
      <span className="mb-li__text">
        <span className="mb-li__title">{title}</span>
        {description && <span className="mb-li__desc body-sm">{description}</span>}
      </span>
      {trailing && <span className="mb-li__trail">{trailing}</span>}
      {(expanded !== undefined || chevron) && <span className="mb-lead"><Icon name={expanded === undefined ? 'ChevronLeft' : expanded ? 'ChevronUp' : 'ChevronDown'} size="md" className={cx('mb-li__chev', expanded === undefined && 'mb-flip')} /></span>}
    </>
  );
  let row: ReactNode;
  if (href && !disabled) row = <a href={href} className="mb-li__row body" aria-current={selected ? 'page' : undefined}>{inner}</a>;
  else if (onClick) row = <button type="button" className="mb-li__row body" disabled={disabled} aria-current={selected ? 'true' : undefined} aria-expanded={expanded} aria-controls={controls} onClick={onClick}>{inner}</button>;
  else row = <div className="mb-li__row body">{inner}</div>;
  return <li className={cx('mb-li', (href || onClick) && 'is-interactive', selected && 'is-selected', disabled && 'is-disabled', className)}>{row}</li>;
}

/* ---------------- BottomNav (mobile primary navigation) ---------------- */
/** action: an item that does something (opens a dialog) instead of being a destination; it is never «current» */
export interface BottomNavItem { id: string; label: ReactNode; icon: IconName; badge?: number; badgeLabel?: string; action?: boolean; testId?: string }
export interface BottomNavProps {
  items: BottomNavItem[]; value?: string; defaultValue?: string; onChange?: (id: string) => void;
  label?: string; fixed?: boolean; className?: string;
  /** content passes under the bar: «کاغذ کالک» (shape-elevation.md); opaque otherwise */
  under?: boolean;
}

export function BottomNav({ items, value, defaultValue, onChange, label = 'ناوبری اصلی', fixed = false, className, under = false }: BottomNavProps) {
  const [inner, setInner] = useState(defaultValue || items[0]?.id);
  const current = value !== undefined ? value : inner;
  return (
    <nav aria-label={label} data-under={under || undefined} data-sticky={fixed ? 'app-bottom' : undefined} className={cx('mb-bottomnav', 'mb-glass', fixed && 'is-fixed', className)}>
      {items.map((it) => <BottomNavButton key={it.id} it={it} current={!it.action && current === it.id} onPress={() => { if (!it.action) setInner(it.id); onChange?.(it.id); }} />)}
    </nav>
  );
}

/** one bar button: when it becomes the current place its icon's ink is written in once (motion.md «آیکن و نشان») */
function BottomNavButton({ it, current, onPress }: { it: BottomNavItem; current: boolean; onPress: () => void }) {
  const ink = useBecame(current);
  const { turn: badgeTurn, roll } = useCount(it.badge ?? 0);
  return (
    <button
      type="button" aria-current={current ? 'page' : undefined} data-ink={ink || undefined} data-testid={it.testId}
      className={cx('mb-bottomnav__item', current && 'is-active', it.action && 'is-action')}
      onClick={onPress}
    >
      <span className="mb-bottomnav__icon">
        <Icon name={it.icon} size="xl" className="mb-nav-ico" />
        {it.badge ? (
          <>
            {/* a count that changed while you look (motion.md «آیکن و نشان»): a badge that was not there comes in small and grows;
                a number that changes rolls like a counter, the new one from below when it grew and from above when it shrank, inside
                the badge's own box (nothing around it moves). The first one is just there */}
            <span key={roll === 'new' ? badgeTurn : 'badge'} className="mb-bottomnav__badge label-sm" data-changed={roll === 'new' || undefined} aria-hidden="true">
              <span key={badgeTurn} className="mb-bottomnav__num" data-roll={roll === 'up' || roll === 'down' ? roll : undefined}>{it.badge > 99 ? `${formatNumber(99)}+` : formatNumber(it.badge)}</span>
            </span>
            <span className="mb-sr">{formatNumber(it.badge)} {it.badgeLabel || 'مورد تازه'}</span>
          </>
        ) : null}
      </span>
      {/* the drawn label may carry a break point at a ZWNJ, which a screen reader would read as a gap: it hears the plain word */}
      {typeof it.label === 'string' && !it.action && it.label.includes('\u200c')
        ? <><span className="mb-bottomnav__label" data-label={it.label} aria-hidden="true" {...UI_WORDS}>{softBreaks(it.label)}</span><span className="mb-sr">{it.label}</span></>
        : <span className={it.action ? 'mb-sr' : 'mb-bottomnav__label'} data-label={typeof it.label === 'string' ? it.label : undefined}><UiText>{it.label}</UiText></span>}
    </button>
  );
}

/** how a count changed in the render it changed in (no frame late): `turn` counts the changes (a key that replays a one-time
 *  movement), `roll` says which way: 'new' from nothing, 'up' or 'down'; nothing on the first render */
function useCount(value: number): { turn: number; roll?: 'new' | 'up' | 'down' } {
  const s = useRef<{ value: number; turn: number; roll?: 'new' | 'up' | 'down' }>({ value, turn: 0 });
  if (s.current.value !== value) {
    s.current = { value, turn: s.current.turn + 1, roll: !s.current.value ? 'new' : value > s.current.value ? 'up' : 'down' };
  }
  return s.current;
}

/* ---------------- NavItem (sidebar / drawer row) ---------------- */
export interface NavItemProps {
  label: ReactNode;
  icon?: IconName;
  /** short metadata at the inline end (count, ratio) */
  trailing?: ReactNode;
  selected?: boolean;
  /** indented sub-item (second level) */
  nested?: boolean;
  /** accordion parent: true while its sub-menu is open */
  expanded?: boolean;
  onClick?: () => void;
  /** icon-only (the collapsed sidebar): the label stays as aria-label and tooltip */
  compact?: boolean;
  className?: string;
  /** the label can be a person's words (a section's name): it stays masked in a session replay (privacy.tsx) */
  personal?: boolean;
}

/** a narrow label (the phone bar at 200% text) may break where Persian joins a suffix with a ZWNJ («خروجی‌|ها»), never inside a letter run */
const softBreaks = (t: string): ReactNode => (t.includes('\u200c') ? t.split('\u200c').flatMap((part, i) => (i ? [<Fragment key={i}>{'\u200c'}<wbr /></Fragment>, part] : [part])) : t);

export function NavItem({ label, icon, trailing, selected, expanded, nested = false, compact = false, onClick, className, personal = false }: NavItemProps) {
  const ink = useBecame(Boolean(selected));
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'page' : undefined}
      data-ink={ink || undefined}
      aria-expanded={expanded}
      {...(compact ? { 'aria-label': trailing != null ? `${label}، ${trailing}` : String(label), title: String(label) } : {})}
      className={cx(
        'relative flex w-full min-h-touch items-center gap-inline-md rounded-control px-inset-md py-inset-xs text-start transition-colors',
        compact && 'justify-center px-inset-xs',
        nested ? 'body-sm' : 'label',
        selected
          ? 'mb-nav-current bg-bg-selected font-semibold text-text-default'
          : 'text-text-subtle hover:bg-interaction-hover hover:text-text-default active:bg-interaction-pressed',
        className,
      )}
    >
      {/* weight 1.75 → 2.25 when current (iconography.md), as a transition: the ink soaks in rather than snapping */}
      {icon && <Icon name={icon} size="lg" className={cx('mb-nav-ico', selected ? 'text-icon-default' : 'text-icon-subtle')} />}
      {compact ? (trailing != null && <span aria-hidden="true" className="absolute end-space-2 top-space-2 rounded-pill bg-bg-neutral-bold" style={{ inlineSize: 8, blockSize: 8 }} />) : (<>
        {/* the 600 copy reserves its width so the label never jumps when selected (navigation.md) */}
        <span className="mb-navlabel min-w-space-0 flex-1 break-words" data-label={typeof label === 'string' ? label : undefined}><UiText personal={personal}>{label}</UiText></span>
        {trailing != null && <span className="caption shrink-0 tabular-nums text-text-subtle">{trailing}</span>}
      </>)}
    </button>
  );
}

/* ---------------- Breadcrumb ---------------- */
export function Breadcrumb({ items, label = 'مسیر صفحه', className }: { items: Array<{ label: ReactNode; href?: string }>; label?: string; className?: string }) {
  return (
    <nav aria-label={label} className={cx('mb-crumbs', className)}>
      <ol>
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li key={i}>
              {last ? <span className="mb-crumbs__cur body-sm" aria-current="page">{it.label}</span>
                : it.href ? <a className="mb-crumbs__link body-sm" href={it.href}>{it.label}</a>
                : <span className="mb-crumbs__link body-sm">{it.label}</span>}
              {!last && <Icon name="ChevronLeft" size="sm" className="mb-crumbs__sep mb-flip" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * The sidebar's «you are here» glides from the old place to the new one (motion.md «نشانگر ناوبری»: the same rule as a tab's
 * indicator — base, ease-standard, transform only). One fill moves; the items do not. It follows the direct children of the nav
 * that carry aria-current (the top places) and the places of a group inside it (the sections of «حقیقت»): one «you are here», one
 * motion at every level, so a move from «حقیقت» to one of its sections, or between sections, glides like a move between top places.
 * Reduced motion: the duration tokens make it a short fade-free jump (components.css). Forced colours: hidden, the item's own
 * Highlight shows.
 */
export function useNavGlide<T extends HTMLElement>(
  /** which child is chosen: the top places of a nav by default; a tab bar or segmented control passes its own (motion.md «تب و کنترل تکه‌ای») */
  current = ':scope > [aria-current=page], :scope > [role=group] > [aria-current=page]', attrs: string[] = ['aria-current'], className = 'mb-nav-glide',
) {
  // callback refs: the sidebar and the rail mount and unmount as the width changes, so the glide is set up per element
  const [nav, ref] = useState<T | null>(null);
  const [g, glideRef] = useState<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    if (!nav || !g) return;
    const place = () => {
      const cur = nav.querySelector<HTMLElement>(current);
      if (!cur) { g.style.opacity = '0'; return; }
      // measured from the boxes (not offsetLeft): a scroll bar on the start or end side would otherwise shift it
      const rtl = getComputedStyle(nav).direction === 'rtl';
      const n = nav.getBoundingClientRect(); const c = cur.getBoundingClientRect();
      const edge = parseFloat(getComputedStyle(nav).borderInlineStartWidth) || 0;
      // boxes on screen include any scale on the way up (a dialog opens from 96%, `mb-pop`): measured then, the key rested short and
      // off its choice until the next change, since the end of a scale moves nothing an observer sees. Screen sizes are turned back
      // into layout sizes by the control's own ratio, so it rests on its choice whatever moves around it
      const css = getComputedStyle(nav); // used width, unrounded (offsetWidth rounds to whole pixels); border-box everywhere (preflight)
      const layout = css.boxSizing === 'border-box' ? parseFloat(css.width) : nav.offsetWidth;
      const k = layout > 0 ? n.width / layout : 1;
      const start = (rtl ? (n.x + n.width) - (c.x + c.width) : c.x - n.x) / k - edge;
      g.style.opacity = '1';
      g.style.inlineSize = `${c.width / k}px`;
      g.style.blockSize = `${c.height / k}px`;
      g.style.transform = `translate(${rtl ? -start : start}px, ${(c.top - n.top) / k - nav.clientTop + nav.scrollTop}px)`;
    };
    place();
    // the first place is set still; only a change of place moves
    const raf = requestAnimationFrame(() => { g.dataset.ready = 'true'; });
    const ro = new ResizeObserver(place); ro.observe(nav);
    const mo = new MutationObserver(place); mo.observe(nav, { subtree: true, childList: true, attributes: true, attributeFilter: attrs });
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); };
  }, [nav, g]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, glide: <span ref={glideRef} aria-hidden="true" className={className} /> };
}
