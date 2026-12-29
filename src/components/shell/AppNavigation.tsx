/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Workspace } from '../../types';
import { BottomNav, SpaceMark, Button, Dialog, Icon, IconButton, Menu, MenuChoiceRow, NavItem, useNavGlide, useTheme, useHints, useMedia, THEME_LABEL, THEME_ORDER } from '../../ui';
import { SPACE_COLORS, SPACE_COLOR_FA } from '../../core/spaceColor';
import { PURPOSE_LABEL } from '../../core/specs';
import type { IconName, MenuItem, ThemePref } from '../../ui';
import { useAiStatus } from '../../services/aiStatus';
import { useOwnsSamples, useSession } from '../../app/shell/SessionGate';
import { NodePicker } from '../structure/NodePicker';
import { DESTINATIONS, DESTINATION_FA, destinationOf } from './destinations';
import { SectionTree } from './SectionTree';
import type { TreeNode } from '../../types';
import { PeopleDialog } from '../workspace/PeopleDialog';
import { prefersReducedMotion } from '../../ui/motion';


interface AppNavigationProps {
  currentWorkspace: Workspace;
  allWorkspaces: Workspace[];
  onSelectWorkspace: (ws: Workspace) => void;
  onOpenNewWorkspace: () => void;
  /** the current space's own colour (color.md «رنگ فضا») */
  onSetSpaceColor: (color: number) => void;
  /** «تغییر نام این فضا» */
  onRenameSpace: () => void;
  onOpenOnboarding: () => void;
  /** the short guided walk again (WelcomeTour) */
  onOpenTour?: () => void;
  /** builds (or rebuilds from nothing) the showcase workspace */
  onResetDemo: () => void;
  /** the showcase can be wiped with one confirm (absent when there is none) */
  onDeleteDemo?: () => void;
  onOpenArchive: () => void;
  onOpenAccountModal: () => void;
  /** Ctrl/⌘+K: the global search and commands */
  onOpenSearch: () => void;
  /** admin only: how often each feature is used on this install */
  onOpenUsage?: () => void;
  onOpenLedger: () => void;
  activeTab: string;
  onTabChange: (tab: string) => void;
  contextCount: number;
  deliverablesCount: number;
  /** what waits in «فکر»: suggestions, drafts, open thoughts */
  nodes: TreeNode[];
  /** the section whose page she is on: no destination of the bars is current there (decisions §۱۷۷) */
  sectionId?: string;
  onOpenSection: (id: string) => void;
  /** «افزودن»: the one global entry (patterns.md §۳), at the head of the sidebar on a computer, the round ink button above the phone's bar */
  addAction?: { label: string; onClick: () => void };
}


/** the shortcut as each platform writes it: «⌘K» on Apple (HIG), «Ctrl+K» elsewhere (Microsoft Style Guide: keys joined by +) */
const SEARCH_KEYS = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Ctrl+K';
/**
 * Shell navigation: five destinations, each the whole space (خانه، یادداشت، فکر، مبنا، خروجی‌ها; decisions §۱۷۶). The sidebar lists PLACES, never views or
 * actions: the five, then the sections of the space, each with a page of its own (§۱۷۷); views switch on the page itself. Everything that is not daily work lives in the one «حساب کاربری» menu,
 * which is also the only place the plan is shown.
 */
/** each space says what kind it is in the picker (navigation.md «انتخابگر فضا») */
// the kind a row names is what the space is FOR (PURPOSE_LABEL, the word the new-space form used); «دیگر» is no kind, so its row names none
const kindOf = (w: Workspace): string => (w.isDemo ? 'نمونه' : (w.purpose ?? 'work') !== 'other' ? PURPOSE_LABEL[w.purpose ?? 'work'] : '');


export const AppNavigation: React.FC<AppNavigationProps> = (p) => {
  const { currentWorkspace, allWorkspaces } = p;
  // the place she asked for shows as chosen at once (the indicator starts its glide on the same frame as the press), while the page
  // itself is still on its way (src/ui/pageTransition.ts); once the page arrives, or anything else changes the page, the real one rules.
  // Kept here, not in the app state, so the press re-renders only the bars, never the page being left
  const [asked, setAsked] = useState<{ tab: string; from: string } | null>(null);
  // the ask lasts only until the page moves: once the page is anywhere other than where she was, the real page rules. Kept only by
  // `from`, a stale ask came back to life when another way (Truth's «روی این بخش فکر کنیم», a Home link, search) led back to the
  // page she had pressed away from, and the bars marked the page she was no longer on
  useEffect(() => { if (asked && asked.from !== p.activeTab) setAsked(null); }, [asked, p.activeTab]);
  const activeTab = asked && asked.from === p.activeTab ? asked.tab : p.activeTab;
  const onTabChange = (tab: string) => { setAsked({ tab, from: p.activeTab }); p.onTabChange(tab); };
  const [drawer, setDrawer] = useState(false);
  // navigation.md «رفتار در هر پهنا»: ≥1280 open, 1024–1279 narrow (icons only) unless the person opened it, 768–1023 always narrow
  // and «open» means a drawer OVER the page with a scrim (closes on a destination or Esc). The person's choice wins; remembered per device.
  const wide = useMedia('(min-width: 1280px)');
  const roomy = useMedia('(min-width: 1024px)');
  const [pref, setPref] = useState<'docked' | 'hidden' | null>(() => { try { const v = localStorage.getItem('mabda.sidebar'); return v === 'docked' || v === 'hidden' ? v : null; } catch { return null; } });
  const docked = roomy && (pref ? pref === 'docked' : wide);
  const [overlay, setOverlay] = useState(false);
  // «کاغذ کالک» only while content passes under a bar: the top bar once scrolled, the bottom bar until the end (navigation.md)
  // titleGone: the page's own title («خانه: فضا») has scrolled out of view; in the rail nothing else names the space (decisions §۳۳)
  const [under, setUnder] = useState({ top: false, bottom: true, titleGone: false });
  // the phone's top bar is partly persistent (layout.md «چه چیزی بالا می‌ماند»): it steps aside while she reads DOWN and comes back
  // on the first move UP, at the top of the page, and whenever focus is in it. What it holds (the space, search, the account) is
  // not needed mid-read; the reading height is (a 667-tall phone lost 27% of it to three pinned bars). The bottom bar stays.
  const [topAway, setTopAway] = useState(false);
  const lastY = useRef(0);
  useEffect(() => {
    const on = () => {
      const d = document.documentElement;
      const max = d.scrollHeight - window.innerHeight;
      const y = Math.max(0, Math.min(window.scrollY, max)); // the rubber band past either end is not a direction
      const h1 = document.querySelector('#main h1');
      const next = { top: y > 0, bottom: max - y > 1, titleGone: !!h1 && h1.getBoundingClientRect().bottom < 0 };
      setUnder((u) => (u.top === next.top && u.bottom === next.bottom && u.titleGone === next.titleGone ? u : next));
      const dy = y - lastY.current;
      const bar = document.querySelector<HTMLElement>('header[data-sticky=app]');
      const barH = bar?.offsetHeight ?? 0;
      if (y <= barH || (bar && bar.contains(document.activeElement))) { setTopAway(false); lastY.current = y; }
      else if (dy > 8) { setTopAway(true); lastY.current = y; }
      else if (dy < -8) { setTopAway(false); lastY.current = y; }
    };
    on(); window.addEventListener('scroll', on, { passive: true }); window.addEventListener('resize', on);
    const ro = new ResizeObserver(on); ro.observe(document.body);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); ro.disconnect(); };
  }, []);
  // the width moves only when she opens or narrows it, never on load (motion.md «نوار کناری»)
  const moved = useRef(false);
  const setDock = (n: boolean) => { moved.current = true; setPref(n ? 'docked' : 'hidden'); setOverlay(false); try { localStorage.setItem('mabda.sidebar', n ? 'docked' : 'hidden'); } catch { /* optional */ } };
  const toggleDock = () => { if (!roomy) setOverlay((v) => !v); else setDock(!docked); };
  // the page she is already on, pressed again: back to its top (as a tab bar does on iOS and Android); otherwise go there
  const go = (tab: Parameters<typeof onTabChange>[0]) => {
    setOverlay(false);
    if (tab === activeTab) { window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); }
    onTabChange(tab);
  };
  // the drawer is modal: focus goes in, Tab stays in, Esc closes, and focus returns to what opened it (overlays.md «رفتار»)
  const drawerRef = React.useRef<HTMLElement>(null);
  useEffect(() => {
    if (!overlay) return;
    const opener = document.activeElement as HTMLElement | null;
    const el = drawerRef.current;
    const items = () => Array.from(el?.querySelectorAll<HTMLElement>('button:not(:disabled),[href],input,[tabindex]:not([tabindex="-1"])') ?? []);
    items()[0]?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="menu"]')) { e.preventDefault(); setOverlay(false); }
      if (e.key === 'Tab') {
        const list = items(); if (!list.length) return;
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('keydown', k); if (opener && opener.isConnected) opener.focus(); };
  }, [overlay]);
  // navigation.md «تغییر اندازه»: the inner edge is a separator; 232–360 (tokens), a drag under 200 snaps to the rail,
  // double-click returns to the default, arrows move 8, Home/End, Enter docks/undocks, Ctrl/⌘+\ toggles. Remembered per device.
  const token = (name: string, fallback: number) => { try { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || fallback; } catch { return fallback; } };
  const [width, setWidth] = useState<number | null>(() => { try { const v = Number(localStorage.getItem('mabda.sidebar.width')); return v > 0 ? v : null; } catch { return null; } });
  const bounds = () => ({ min: token('--sidebar-width-min', 232), max: token('--sidebar-width-max', 360), def: token('--sidebar-width', 264) });
  const saveWidth = (w: number | null) => { setWidth(w); try { if (w === null) localStorage.removeItem('mabda.sidebar.width'); else localStorage.setItem('mabda.sidebar.width', String(w)); } catch { /* optional */ } };
  const SNAP = 200; // below this a drag means «narrow», not «narrower» (navigation.md)
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const aside = e.currentTarget.parentElement; if (!aside) return;
    e.preventDefault();
    const rtl = getComputedStyle(aside).direction === 'rtl';
    const rect = aside.getBoundingClientRect();
    const { min, max } = bounds();
    const move = (ev: PointerEvent) => {
      const w = rtl ? rect.right - ev.clientX : ev.clientX - rect.left;
      if (w < SNAP) { stop(); setDock(false); return; }
      setWidth(Math.round(Math.min(max, Math.max(min, w))));
    };
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); setWidth((w) => { try { if (w) localStorage.setItem('mabda.sidebar.width', String(w)); } catch { /* optional */ } return w; }); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
  };
  const keyResize = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const { min, max, def } = bounds();
    const now = width ?? def;
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    // the edge moves the way the arrow points: in RTL the inner edge is on the left, so ← widens
    const grow = e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 8 : e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -8 : 0;
    if (grow) { e.preventDefault(); saveWidth(Math.min(max, Math.max(min, now + grow))); }
    else if (e.key === 'Home') { e.preventDefault(); saveWidth(min); }
    else if (e.key === 'End') { e.preventDefault(); saveWidth(max); }
    else if (e.key === 'Enter') { e.preventDefault(); setDock(false); }
  };
  useEffect(() => {
    // the physical key (event.code), so it works on a Persian layout too (navigation.md «میان‌برها»)
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === 'Backslash') { e.preventDefault(); toggleRef.current(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggleRef = React.useRef(toggleDock);
  toggleRef.current = toggleDock;
  const toggleButton = (
    <IconButton icon="PanelRight" label={docked || overlay ? 'باریک کردن نوار کناری' : 'باز کردن نوار کناری'} aria-expanded={docked || overlay} aria-keyshortcuts={"Control+\\ Meta+\\"} variant="ghost" onClick={toggleDock} />
  );
  const here = destinationOf(activeTab);
  const sectionsBtn = useRef<HTMLDivElement>(null);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const sideGlide = useNavGlide<HTMLElement>();
  const railGlide = useNavGlide<HTMLElement>();
  const ai = useAiStatus();
  const { session, signOut } = useSession();
  const [peopleOpen, setPeopleOpen] = useState(false);
  const online = session?.mode === 'invite';
  // the owner, or the one person of a local install (a tester is neither): the sample is theirs to build and rebuild
  const ownerish = useOwnsSamples();
  // the account line says whose it is (there is no plan to name: the subscription model was removed)
  const accountLine = online ? (session?.user?.name ?? '') : 'روی همین دستگاه';
  const [theme, setTheme] = useTheme();
  // navigation.md: the space picker sits at the head of the bar; the account menu is at most 7 rows and has no spaces in it
  const workspaceItems: MenuItem[] = [
    // one's own spaces first, the sample last (§۳۷: «جای من» before «مثال»)
    // the name first and whole (a long one wraps in the menu; the bar's own row ends in «…»), the kind after it as a quiet detail at the
    // row's end, the way a settings row names its value; the current one's ✓ follows it
    ...[...allWorkspaces].sort((a, b) => Number(!!a.isDemo) - Number(!!b.isDemo)).map((w): MenuItem => ({
      lead: <SpaceMark name={w.name} color={w.color} />,
      text: w.name,
      // the ✓ has a column of its own in every row, so the kinds stand in one line whichever space is current
      label: (
        <span className="mb-menu-row flex w-full items-center gap-inline-md">
          <span className="min-w-space-0 flex-1 [overflow-wrap:anywhere]">{w.name}</span>
          {kindOf(w) && <span className="body-sm shrink-0 text-text-subtle">{kindOf(w)}</span>}
          <span className="inline-flex w-icon-md shrink-0 justify-center" aria-hidden="true">{w.id === currentWorkspace.id && <Icon name="Check" size="md" />}</span>
          {w.id === currentWorkspace.id && <span className="sr-only">، فضای فعلی</span>}
        </span>
      ),
      onSelect: () => p.onSelectWorkspace(w),
    })),
    { label: 'فضای تازه…', icon: 'Plus', onSelect: p.onOpenNewWorkspace, keep: true },
    // what she can do to the space she is in sits under the list: its name and its colour (Reminders' list: «Show List Info»). The
    // swatches are six quiet colours: they mark the space, nothing else. Removing it lives in «حساب و داده‌ها», behind a typed name,
    // not one tap from a list she switches spaces in all day
    { divider: true, keep: true },
    { label: 'تغییر نام این فضا', icon: 'Pencil', onSelect: p.onRenameSpace, keep: true, focusAway: true },
    { label: 'رنگ این فضا', icon: 'Palette', keep: true, choice: { value: String(currentWorkspace.color ?? ''), onChoose: (v) => p.onSetSpaceColor(Number(v)), options: SPACE_COLORS.map((c) => ({ value: String(c), label: SPACE_COLOR_FA[c], swatch: c })) } },
    // the sample is the owner's tool (a tester starts from a template, decisions §۶۵ب): the owner (and the one person of a local install) builds,
    // rebuilds and deletes it from here; a tester sees nothing about it, except «حذف» on a leftover sample while she is in it
    ...(ownerish || (currentWorkspace.isDemo && p.onDeleteDemo) ? [{ divider: true, keep: true } as const] : []),
    ...(ownerish ? [{ label: 'بازسازی فضای نمونه', icon: 'RotateCcw' as const, onSelect: p.onResetDemo, keep: true }] : []),
    ...(p.onDeleteDemo && (ownerish || currentWorkspace.isDemo) ? [{ label: 'حذف فضای نمونه', icon: 'Trash2' as const, onSelect: p.onDeleteDemo, keep: true }] : []),
  ];
  const [hintsOn, setHints] = useHints();
  const accountItems: MenuItem[] = [
    { label: 'حساب و داده‌ها', icon: 'User', onSelect: p.onOpenAccountModal },
    ...(online && session?.user?.role === 'owner' ? [{ label: 'افراد آزمون', icon: 'Users' as const, onSelect: () => setPeopleOpen(true) }] : []),
    ...(ai.managedEnabled ? [{ label: 'مصرف', icon: 'Wallet' as const, onSelect: p.onOpenLedger }] : []),
    ...(p.onOpenUsage && ai.admin ? [{ label: 'استفاده از امکانات', icon: 'ChartColumn' as const, onSelect: p.onOpenUsage }] : []),
    { label: 'بایگانی و حذف‌های اخیر', icon: 'Archive', onSelect: p.onOpenArchive },
    ...(p.onOpenTour ? [{ label: 'گشت کوتاه در مبدأ', icon: 'Map' as const, onSelect: p.onOpenTour }] : []),
    { label: 'راهنما و شروع سریع', icon: 'Compass', onSelect: p.onOpenOnboarding },
    { divider: true },
    { label: 'ظاهر', icon: 'SunMoon', choice: { value: theme, onChoose: (v) => setTheme(v as ThemePref), options: THEME_ORDER.map((t) => ({ value: t, label: THEME_LABEL[t] })) } },
    { label: 'راهنمای کوچک', icon: 'Info', choice: { value: hintsOn ? 'on' : 'off', onChoose: (v) => setHints(v === 'on'), options: [{ value: 'on', label: 'روشن' }, { value: 'off', label: 'خاموش' }] } },
    ...(online ? [{ label: 'خروج', icon: 'LogOut' as const, onSelect: () => void signOut() }] : []),
  ];
  const workspacePicker = (compact: boolean) => (
    <Menu
      label="فضاها"
      className={compact ? 'min-w-space-0 max-w-full' : 'min-w-space-0 flex-1'}
      trigger={(
        // the phone's bar: mark, name and ⌃⌄ are one control, as wide as its name (iOS title menu): the chevron follows the name
        // instead of standing at the far side next to search. A name too long for the bar ends in «…» (a bar is one line; the
        // whole name is in the menu it opens). The sidebar keeps the full-width row with the chevron at its end (a switcher row)
        <button type="button" aria-label={`فضا: ${currentWorkspace.name}، عوض کردن فضا`} className={`flex min-h-touch min-w-space-0 items-center gap-inline-sm rounded-control px-inset-sm text-start transition-colors hover:bg-interaction-hover active:bg-interaction-pressed ${compact ? 'max-w-full' : 'w-full'}`}>
          <SpaceMark name={currentWorkspace.name} color={currentWorkspace.color} size={compact ? 'sm' : undefined} />
          <span className={compact ? 'body-sm min-w-space-0 truncate text-text-subtle' : 'label min-w-space-0 flex-1 truncate text-text-default'}>{currentWorkspace.name}</span>
          <Icon name="ChevronsUpDown" size="md" className="shrink-0 text-icon-subtle" />
        </button>
      )}
      items={workspaceItems}
      filter={{ label: 'جست‌وجوی فضا' }}
    />
  );

  const sidebar = (
    <div className="flex h-full min-h-space-0 flex-col gap-stack-lg select-none">
      <div className="flex shrink-0 flex-col gap-stack-lg">
        <div className="flex items-center justify-between gap-inline-xs">
          {workspacePicker(false)}
          {toggleButton}
        </div>

        {/* VIS-02: «افزودن» has one face on every device, the ink of the phone bar's tile; here it heads the places it adds to */}
        {p.addAction && <Button variant="inverse" iconStart="Plus" fullWidth aria-keyshortcuts="N" onClick={p.addAction.onClick}>{p.addAction.label}</Button>}

        <button type="button" onClick={p.onOpenSearch} aria-keyshortcuts="Control+K Meta+K" className="label flex min-h-touch w-full items-center gap-inline-md rounded-control border border-border-default bg-surface-raised px-inset-md text-start text-text-subtle transition-colors hover:bg-interaction-hover hover:text-text-default active:bg-interaction-pressed">
          <Icon name="Search" size="lg" className="text-icon-subtle" />
          <span className="flex-1">جستجو</span>
          <span className="caption text-text-subtlest" dir="ltr">{SEARCH_KEYS}</span>
        </button>
      </div>

      {/* the only part that scrolls (navigation.md): vertical only, never sideways */}
      <div className="mb-sidebar__nav flex min-h-space-0 flex-1 flex-col gap-stack-lg">
      <nav ref={sideGlide.ref} className="mb-nav-glided flex flex-col gap-stack-xs" aria-label="بخش‌های اصلی نرم‌افزار">
          {sideGlide.glide}
          {/* counters only for «منتظر تو» (navigation.md): a destination never shows how much it holds */}
          {DESTINATIONS.map((d) => <NavItem key={d.id} icon={d.icon} label={DESTINATION_FA[d.id]} selected={here === d.id} onClick={() => go(d.id)} />)}
      </nav>
      <SectionTree key={currentWorkspace.id} nodes={p.nodes} current={p.sectionId} onOpen={(id) => { setOverlay(false); p.onOpenSection(id); }} />
      </div>

      <div className="shrink-0 border-t border-border-default pt-inset-lg">
        <Menu
          label="حساب کاربری"
          side="top"
          className="w-full"
          // the one exception to «تراز» (layout.md): a name and its caption that are ONE control; the avatar and ⇅ stand for the
          // whole control, so they are centred on the block (account switchers in Slack, Linear, macOS), not on its first line
          trigger={(
            <button type="button" data-align="block" aria-label={accountLine ? `حساب کاربری، ${accountLine}` : 'حساب کاربری'} className="flex min-h-touch w-full items-center gap-inline-md rounded-control p-inset-sm text-start transition-colors hover:bg-interaction-hover active:bg-interaction-pressed">
              <span className="grid size-control-sm shrink-0 place-items-center rounded-control-sm bg-bg-neutral-subtle text-icon-subtle"><Icon name="User" size="lg" /></span>
              <span className="min-w-space-0 flex-1">
                <span className="label block truncate text-text-default">حساب من</span>
                <span className="body-sm block truncate whitespace-nowrap text-text-subtle">{accountLine}</span>
              </span>
              <Icon name="ChevronsUpDown" size="md" className="text-icon-subtle" />
            </button>
          )}
          items={accountItems}
        />
      </div>
    </div>
  );

  const close = () => setDrawer(false);
  const drawerRow = (it: MenuItem, i: number) => it.divider ? <div key={i} role="separator" className="my-stack-xs border-t border-border-default" /> : it.choice ? <MenuChoiceRow key={i} item={it} labelId={`drawer-choice-${i}`} /> : (
    <button key={i} type="button" onClick={() => { it.onSelect?.(); close(); }}
      className="flex min-h-touch w-full items-center gap-inline-md rounded-control px-inset-md text-start body text-text-default hover:bg-interaction-hover active:bg-interaction-pressed">
      {it.icon ? <Icon name={it.icon as IconName} size="md" /> : <span className="inline-block w-icon-md" aria-hidden="true" />}
      <span>{it.label}</span>
    </button>
  );

  return (
    <>
      {/* Desktop sidebar (inline-start edge): open, or a narrow icons-only rail */}
      {docked ? (
        <aside aria-label="نوار کناری" className={`sticky top-space-0 z-dropdown hidden h-screen w-sidebar shrink-0 border-e border-border-default bg-surface-sunken p-inset-lg md:flex md:flex-col ${moved.current ? 'mb-side-open' : ''}`} style={width ? { inlineSize: `${width}px` } : undefined}>
          {sidebar}
          <div role="separator" tabIndex={0} aria-orientation="vertical" aria-label="پهنای نوار کناری" aria-valuemin={bounds().min} aria-valuemax={bounds().max} aria-valuenow={width ?? bounds().def}
            className="mb-sidebar-handle" onPointerDown={startResize} onDoubleClick={() => saveWidth(null)} onKeyDown={keyResize} />
        </aside>
      ) : (
        <aside data-testid="sidebar-rail" className={`mb-rail sticky top-space-0 z-dropdown hidden h-screen shrink-0 flex-col items-center border-e border-border-default bg-surface-sunken md:flex ${moved.current ? 'mb-side-close' : ''}`} style={{ '--side-from': width ? `${width}px` : 'var(--sidebar-width)' } as React.CSSProperties} aria-label="نوار کناری باریک">
          <Menu label="فضاها" filter={{ label: 'جست‌وجوی فضا' }} trigger={<button type="button" aria-label={`فضا: ${currentWorkspace.name}، عوض کردن فضا`} title={currentWorkspace.name} className="grid min-h-touch min-w-touch place-items-center rounded-control transition-colors hover:bg-interaction-hover active:bg-interaction-pressed"><SpaceMark name={currentWorkspace.name} color={currentWorkspace.color} /></button>} items={workspaceItems} />
          {toggleButton}
          {p.addAction && <IconButton icon="Plus" label={p.addAction.label} aria-keyshortcuts="N" variant="inverse" onClick={p.addAction.onClick} />}
          <IconButton icon="Search" label="جستجو" aria-keyshortcuts="Control+K Meta+K" variant="ghost" onClick={p.onOpenSearch} />
          {/* in the rail every control is the same icon button, so only a line tells the actions from the places (decisions §۳۱);
              the open sidebar needs none: its add, search box and place rows already differ in shape */}
          <div role="separator" className="w-space-6 border-t border-border-default" />
          <nav ref={railGlide.ref} className="mb-rail__nav mb-nav-glided flex min-h-space-0 w-full flex-1 flex-col overflow-y-auto" aria-label="بخش‌های اصلی نرم‌افزار">
            {railGlide.glide}
            {DESTINATIONS.map((d) => <NavItem key={d.id} compact icon={d.icon} label={DESTINATION_FA[d.id]} selected={here === d.id} onClick={() => go(d.id)} />)}
          </nav>
          {/* the sections have no room as a tree here: the same picker every form uses, from a button of its own (a tool, not a sixth place) */}
          {p.nodes.length > 0 && <div ref={sectionsBtn} className="w-full"><NavItem compact icon="FolderTree" label="بخش‌ها" selected={!!p.sectionId} expanded={sectionsOpen} onClick={() => setSectionsOpen((o) => !o)} /></div>}
          <NodePicker open={sectionsOpen} onClose={() => setSectionsOpen(false)} anchor={sectionsBtn} title="به کدام بخش می‌روی؟" nodes={p.nodes} value={p.sectionId ?? ''} onPick={(id) => { setSectionsOpen(false); p.onOpenSection(id); }} />
          <Menu label="حساب کاربری" side="top" trigger={<IconButton icon="User" label={accountLine ? `حساب کاربری، ${accountLine}` : 'حساب کاربری'} variant="ghost" />} items={accountItems} />
        </aside>
      )}
      {overlay && !docked && (
        // over the rail and the page (layer «dialog»), entering from its own edge with the scrim fading in (motion.md)
        <div className="fixed inset-space-0 z-dialog hidden md:block">
          <button type="button" aria-label="بستن نوار کناری" tabIndex={-1} className="mb-drawer-scrim absolute inset-space-0 bg-bg-scrim" onClick={() => setOverlay(false)} />
          <aside ref={drawerRef} role="dialog" aria-modal="true" data-testid="sidebar-overlay" className="mb-drawer absolute bottom-space-0 top-space-0 start-space-0 flex w-sidebar flex-col border-e border-border-default bg-surface-overlay p-inset-lg shadow-overlay" aria-label="نوار کناری">
            {sidebar}
          </aside>
        </div>
      )}

      {/* Rail only: once the page title scrolls away, a compact bar names the space again, like a large title collapsing into
          the toolbar (Apple HIG «Navigation bars»). The open sidebar already shows the name, so it never appears there (§۳۳, §۴۸). */}
      {!docked && under.titleGone && (
        <div data-testid="rail-title" data-sticky="app" data-under className="mb-glass mb-rail-title hidden items-center border-b border-border-default px-inset-lg py-inset-xs md:flex">
          {/* a name, not a second switcher (§۴۸): the rail's mark at the top already opens the space menu, two controls for one
              action is noise (Nielsen 8). It only answers «where am I» once the page title has gone */}
          <span className="body-sm min-w-space-0 truncate text-text-subtle" aria-hidden="true">{currentWorkspace.name}</span>
        </div>
      )}

      {/* Mobile top bar: brand + current workspace. The plan is NOT repeated here. */}
      <header data-sticky="app" data-under={under.top || undefined} data-away={topAway || undefined} onFocus={() => setTopAway(false)} className="mb-glass mb-appbar sticky top-space-0 z-chrome flex items-center justify-between gap-inline-md border-b border-border-default px-inset-lg py-inset-sm md:hidden">
        <span className="flex min-w-space-0 flex-1 items-center">{workspacePicker(true)}</span>
        <span className="flex items-center gap-inline-xs">
          <IconButton icon="Search" label="جستجو" variant="secondary" onClick={p.onOpenSearch} />
          <IconButton icon="User" label="حساب کاربری" variant="secondary" onClick={() => setDrawer(true)} />
        </span>
      </header>

      <PeopleDialog open={peopleOpen} onClose={() => setPeopleOpen(false)} />

      {/* Mobile account drawer */}
      <Dialog open={drawer} onClose={close} activityKey="account_menu" title="حساب کاربری" description={accountLine || undefined} size="sm">
        <div className="flex flex-col gap-stack-xs">{accountItems.map(drawerRow)}</div>
      </Dialog>

      {/* «افزودن» on a phone: five places fill the bar, so the one act stands above it at the thumb's corner. The end of every page keeps
          room for it (AppShell), and it steps aside with the top bar while she reads down, so it covers nothing she is reading (§۱۷۶) */}
      {p.addAction && (
        <button type="button" data-testid="quick-capture-fab" data-away={(topAway && under.bottom) || undefined} aria-label={p.addAction.label} onFocus={() => setTopAway(false)} onClick={p.addAction.onClick} className="mb-add md:hidden">
          <Icon name="Plus" size="xl" />
        </button>
      )}

      {/* Mobile bottom navigation: the five destinations (the account drawer is the button in the top bar) */}
      <BottomNav
        fixed
        under={under.bottom}
        className="md:hidden"
        label="منوی پایینی موبایل"
        value={here}
        onChange={(id) => go(id)}
        items={DESTINATIONS.map((d) => ({ id: d.id, label: DESTINATION_FA[d.id], icon: d.icon }))}
      />
    </>
  );
};
