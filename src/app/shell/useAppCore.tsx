/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowMs } from '../../core/clock';
import type { ThinkingView } from '../../core/thinkingParts';
import type { ReadScope } from '../../core/readTogether';
import type { AboutTarget } from '../../core/thoughtAbout';
import type { FileQuotaInfo, WorkspaceState } from '../../types/state';
import type { NodeDialogState } from '../../components/structure/NodeDialogs';
import type { PackTarget } from '../../components/context/ContextPackDialog';
import { ContextObject, GeneratedDeliverable, ThoughtKind, Workspace, WorkstreamSpec } from '../../types';
import { approvalsOf } from '../../core/versionHistory';
import { dataApi, DataApiError, isNewerElsewhere, listenToKnown, listenToStored } from '../../services/dataApi';
import type { AddAct, Together } from '../../services/dataApi';
import { defaultNodeId } from '../../core/nodeTree';
import { openingSpace } from '../../core/openingSpace';
import { useAiStatus } from '../../services/aiStatus';
import { ownNotes } from '../../core/noteRecord';
import { textInHand } from '../../services/freshBuild';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { pageHistory, useToast, type ToastApi } from '../../ui';
import { switchPage } from '../../ui/pageTransition';
import { errText } from '../shared';
import { refusedForGood } from '../../core/notStored';
import type { TellHere } from '../../core/notStored';
import type { WaitingGroup } from '../../core/homeActions';
import type { SpaceKind } from '../../core/thinkingSpace';
import { LogView, type Asked } from '../../core/changeLogView';
import { SpaceView } from '../../core/spaceView';
import { staleOf } from '../../core/impactEngine';

export type AppCoreScope = ReturnType<typeof useAppCore>;

/** the space she was last in, on this device (a pointer, not data: the server stays the source of truth) */
const LAST_SPACE_KEY = 'mabda.space';
const readLastSpace = () => { try { return localStorage.getItem(LAST_SPACE_KEY); } catch { return null; } };
const rememberLastSpace = (id: string) => { try { localStorage.setItem(LAST_SPACE_KEY, id); } catch { /* private mode: the newest own space opens */ } };

/** what a handler may set on the page: everything but the change log, which has one owner (decisions §۱۴۰). Setting it does not compile */
type Patched = Omit<WorkspaceState, 'changes'> & { changes?: never };

export function useAppCore() {
  /** for what is about the spaces themselves (made, restored, deleted); everything else speaks through `toast`, which knows its space */
  const appToast = useToast();
  const ai = useAiStatus();

  // ── data: the server (SQLite) is the source of truth; nothing is kept in localStorage ──────────────
  const [boot, setBoot] = useState<{ status: 'loading' | 'ready' | 'error'; message?: string }>({ status: 'loading' });
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const workspacesRef = useRef<Workspace[]>([]);
  const [currentWorkspaceId, setCurrentWorkspaceId] = useState<string>('');
  const [stored, setData] = useState<WorkspaceState | null>(null);
  // «قدیمی» is made from the lists on the page by the server's own rule, so it can never be behind them (decisions §۱۵۵)
  const { deliverables, objects, thoughts, relationships, changes, metrics, measurements, nodes: sections } = stored ?? {};
  const stale = useMemo(() => (deliverables && objects && thoughts && relationships && changes && metrics && measurements && sections ? staleOf({ deliverables, objects, thoughts, relationships, changes, metrics, measurements, nodes: sections }) : []), [deliverables, objects, thoughts, relationships, changes, metrics, measurements, sections]);
  const data = useMemo(() => stored && { ...stored, stale }, [stored, stale]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [quota, setAnyQuota] = useState<FileQuotaInfo | null>(null);

  const setWs = useCallback((list: Workspace[]) => { workspacesRef.current = list; setWorkspaces(list); }, []);

  // the last space's state is asked for at the same time as the list of spaces (one round trip less before the first page);
  // a failure here is silent: the ordinary load after the list answers decides what is shown
  const log = useRef(new LogView()).current;
  /** every other list: the rows an act changed are put in by their order, not by the order their answers came in (decisions §۱۵۵) */
  const view = useRef(new SpaceView()).current;
  const early = useRef<{ id: string; asked: Asked; p: Promise<WorkspaceState | null> } | null>(null);
  const startup = useCallback(async () => {
    setBoot({ status: 'loading' });
    const last = readLastSpace();
    if (last) early.current = { id: last, asked: log.asking(last), p: dataApi.state(last).catch(() => null) };
    try {
      const list = await dataApi.bootstrap();
      setWs(list);
      setCurrentWorkspaceId((cur) => openingSpace(list, cur || readLastSpace()));
      setBoot({ status: 'ready' });
    } catch (e) {
      setBoot({ status: 'error', message: errText(e) });
    }
  }, [setWs, log]);
  useEffect(() => { void startup(); }, [startup]);

  // the last space asked for: an answer for a space she has already left is dropped
  const wanted = useRef('');
  /** how many acts of each space were answered: a state that was on its way meanwhile is older than what they put on the page */
  const answered = useRef(new Map<string, number>()).current;
  /** the read whose state is on the page: reads are numbered as they are asked, so of two that cross, the one asked last stays */
  const shown = useRef({ id: '', read: 0 });
  const reads = useRef(0);
  /**
   * The space as it is stored. An older state never replaces a newer page: when an act was answered, or a read asked later came, while this
   * one was on its way, it is asked again. It ends as soon as nothing happened in between.
   */
  const readState = useCallback(async (id: string): Promise<WorkspaceState> => {
    for (;;) {
      const acts = answered.get(id), read = ++reads.current, asked = log.asking(id);
      // eslint-disable-next-line no-await-in-loop -- a read asked again, nothing is stored
      const st = await dataApi.state(id);
      if (wanted.current !== id) return st; // she is in another space by now, so the caller drops it
      // a reading that says its place among the acts gets back what was done after it (`SpaceView`); an older server's is asked again
      if ((st.seq === undefined && acts !== answered.get(id)) || (shown.current.id === id && shown.current.read > read)) continue;
      shown.current = { id, read };
      return { ...st, changes: log.read(asked, st.changes) };
    }
  }, [answered, log]);
  const load = useCallback(async (id: string) => {
    wanted.current = id;
    setLoadError(null);
    try {
      const pre = early.current?.id === id ? early.current : null;
      early.current = null;
      const first = pre && (await pre.p);
      const st = first ? { ...first, changes: log.read(pre.asked, first.changes) } : await readState(id);
      if (wanted.current !== id) return;
      if (first) shown.current = { id, read: ++reads.current };
      const now = view.read(st, st.seq);
      setData(now);
      setWs(workspacesRef.current.map((w) => (w.id === id ? now.workspace : w)));
      dataApi.fileQuota(id).catch(() => null).then((q) => { if (wanted.current === id) setAnyQuota(q); });
    } catch (e) {
      if (wanted.current !== id) return;
      // the space is on the page already (read again after a save): the page stays, and it is said that it may be behind
      if (shown.current.id === id) appToast.show({ intent: 'warning', message: 'صفحه تازه نشد؛ شاید آخرین تغییر را نشان ندهد. نوشته‌هایت سر جایشان‌اند.', action: { label: 'دوباره', onClick: () => void loadAgain.current(id) } });
      else setLoadError(errText(e));
    }
  }, [appToast, setWs, log, readState, view]);
  const loadAgain = useRef(load);
  loadAgain.current = load;
  // the change log has one owner: the server says what each act added, and it is put in here for every act alike. No handler sets it (`ahead`).
  useEffect(() => listenToStored((id, changed) => {
    answered.set(id, (answered.get(id) ?? 0) + 1);
    const space = changed?.space;
    if (space) { view.add(space); setData((d) => view.withAct(d, space)); }
    // a server that does not say its rows (an older build, after going back): what is stored is read again, as the page always could;
    // this reading holds what she has just stored, so when it fails the page says it may be behind
    else if (wanted.current === id) { void loadAgain.current(id); return; }
    const show = () => setData((d) => (d && d.workspace.id === id && d.changes !== log.now ? { ...d, changes: log.now } : d));
    if (changed && changed.log !== 'reread') { log.add(id, changed.log); if (wanted.current === id) show(); return; }
    // older rows changed (an erase for good), or an older server that does not say: the whole log is read again
    if (wanted.current !== id) return;
    const asked = log.asking(id);
    dataApi.changeLog(id).then((r) => { if (wanted.current === id) { log.read(asked, r.changes); show(); } }).catch(() => { /* review hints are optional */ });
  }), [answered, log, view]);
  /** the stored state read again in the background: a failure keeps what is on screen and says nothing, since she did not ask for it */
  const refresh = useCallback(async (id: string): Promise<WorkspaceState | undefined> => {
    try {
      const st = await readState(id);
      if (wanted.current !== id) return undefined;
      const now = view.read(st, st.seq);
      setData(now);
      setWs(workspacesRef.current.map((w) => (w.id === id ? now.workspace : w)));
      return now;
    } catch { return undefined; }
  }, [setWs, readState, view]);
  // switching spaces keeps the page she was on until the new one arrives (patterns.md §5: nothing jumps, no full-screen wait)
  useEffect(() => { if (currentWorkspaceId) { void load(currentWorkspaceId); rememberLastSpace(currentWorkspaceId); } }, [currentWorkspaceId, load]);
  // back to a tab that was hidden for a while (the laptop after the phone, the phone after a call): the space is read again,
  // quietly. A failed read keeps what is on screen and says nothing — it is not something she asked for.
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      const id = wanted.current;
      if (!id || !hiddenAt || Date.now() - hiddenAt < 30_000) return;
      hiddenAt = 0;
      void refresh(id);
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [refresh]);

  /** archived workspaces are out of the menu (nothing is deleted); the list the app works with is the live one */
  const liveWorkspaces = workspaces.filter((w) => !w.archivedAt);
  const currentWorkspace = (data?.workspace.id === currentWorkspaceId ? data.workspace : undefined) ?? liveWorkspaces.find((w) => w.id === currentWorkspaceId) ?? liveWorkspaces[0];
  // the workspace she was in was archived or deleted: go to another one (or to the empty start)
  useEffect(() => { if (boot.status === 'ready' && currentWorkspaceId && !liveWorkspaces.some((w) => w.id === currentWorkspaceId)) { setData(null); setCurrentWorkspaceId(openingSpace(liveWorkspaces)); } }, [workspaces, currentWorkspaceId, boot.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const wid = currentWorkspaceId;
  const selectedWorkspaceRef = useRef(wid);
  selectedWorkspaceRef.current = wid;

  // ── an answer belongs to the space its act began in (docs/current/flows/saving-and-offline.md) ──
  // Every handler of a render holds that render's `wid`; so does everything below. An answer that comes after she has gone to another
  // space changes nothing there: it is stored, it is said with its space's name, and that space is read afresh when she returns.
  /** is she still in the space this render's acts belong to? */
  const here = useCallback(() => selectedWorkspaceRef.current === wid, [wid]);
  /**
   * What shows on a press, before the server has answered (a new note, a moved card), and what takes it back when it was not stored.
   * Nothing else: what an act DID is put in for every act alike (`listenToStored` above), so no handler writes an answer into a list.
   */
  const ahead = (fn: (d: Patched) => Patched) => setData((d) => (d && d.workspace.id === wid ? { ...fn(d as unknown as Patched), changes: d.changes } : d));
  /** `reload(wid)` after an act would otherwise pull the space she left back over the one she is in */
  const reload = async (id: string) => { if (id !== wid || here()) await load(id); };
  const setQuota = (q: FileQuotaInfo | null) => { if (here()) setAnyQuota(q); };
  /** an action of a message («واگرد», «دیدن») pressed in another space: its own space comes first, then the action, so its result is seen */
  const afterArrival = useRef<{ wid: string; go: () => void } | null>(null);
  useEffect(() => {
    const next = afterArrival.current;
    if (!next || data?.workspace.id !== currentWorkspaceId) return;
    afterArrival.current = null;
    if (next.wid === currentWorkspaceId) next.go();
  }, [data, currentWorkspaceId]);
  const toast = useMemo<ToastApi>(() => {
    const nameOf = () => workspacesRef.current.find((w) => w.id === wid)?.name ?? 'فضای قبلی';
    /** go back to this space and do it there; what she is writing where she is now is never left behind, and the press is offered again */
    const goBack = async (label: string, act: () => void) => {
      const offer = (intent: 'warning' | 'danger', message: string) => appToast.show({ intent, message, duration: 60_000, action: { label, onClick: () => void goBack(label, act) } });
      const busy = () => textInHand() && !!offer('warning', `اول نوشته یا پنجرهٔ باز این‌جا را ذخیره کن یا ببند، بعد دوباره بزن تا به «${nameOf()}» برگردی.`);
      if (busy()) return;
      const name = nameOf();
      try { setWs(await dataApi.bootstrap()); } catch (e) { offer('danger', errText(e)); return; }
      const target = workspacesRef.current.find((w) => w.id === wid);
      if (!target) { appToast.show({ intent: 'warning', message: `فضای «${name}» حذف شده است؛ این کار دیگر برنمی‌گردد.` }); return; }
      if (target.archivedAt) { offer('warning', `فضای «${name}» بایگانی شده است؛ اول از «بایگانی و حذف‌های اخیر» برش گردان، بعد دوباره بزن.`); return; }
      if (busy()) return;
      afterArrival.current = { wid, go: act };
      setCurrentWorkspaceId(wid);
    };
    return {
      ...appToast,
      show: (t) => appToast.show({
        ...t,
        message: here() ? t.message : `در «${nameOf()}»: ${t.message}`,
        ...(t.action ? { action: { ...t.action, onClick: () => { const act = () => t.action?.onClick?.(); if (here()) act(); else void goBack(t.action!.label, act); } } } : {}),
      }),
    };
  }, [appToast, here, wid, setWs]);

  /**
   * run an API call; failures are shown (never swallowed, never replaced by fake data). `onConflict` gets the stored state when the item
   * was newer than the one she acted on. `here`: the caller shows the failure in its own place, so no message is shown
   */
  const open = useRef(new Map<string, string>()).current;
  // «معلوم نیست ذخیره شد یا نه» is true only until the same act has its answer
  useEffect(() => listenToKnown((question) => { const said = open.get(question); if (said) { open.delete(question); appToast.dismiss(said); } }), [appToast, open]);
  const attempt = async <T,>(fn: () => Promise<T>, onConflict?: (now: WorkspaceState) => void, here?: TellHere): Promise<T | undefined> => {
    try { return await fn(); } catch (e) {
      const stored = e instanceof DataApiError && e.outcome === 'stored';
      // the box she wrote in is open and says it itself: no second message over the page
      const said = here ? undefined : toast.show({ intent: stored ? 'info' : 'danger', message: errText(e) });
      here?.({ outcome: stored ? 'stored' : e instanceof DataApiError && e.outcome === 'unknown' ? 'unknown' : 'refused', why: errText(e), never: e instanceof DataApiError && !e.outcome && refusedForGood(e.status) });
      if (said && e instanceof DataApiError && e.question) { const before = open.get(e.question); if (before) appToast.dismiss(before); open.set(e.question, said); }
      // already stored the first time: the screen takes what is there. Nothing went wrong, so it does not look like an error
      // a conflict (409): the stored copy is newer than the one she edited, so the screen takes the stored one
      // an unknown outcome: the act may have been stored, so the screen asks what is there instead of guessing
      if (e instanceof DataApiError && (e.status === 409 || e.outcome === 'unknown') && wid) {
        void refresh(wid).then((now) => { if (now && isNewerElsewhere(e)) onConflict?.(now); });
      }
      return undefined;
    }
  };

  /** several acts under one press: all stored and shown, or none (docs/decisions §۱۵۴). Nothing back: not stored, and the message said which one and why */
  const together = async (write: (add: AddAct) => void, onConflict?: (now: WorkspaceState) => void, here?: TellHere): Promise<Together | undefined> => {
    return attempt(() => dataApi.together(wid, write), onConflict, here);
  };

  const createSection = async (label: string, parentId?: string): Promise<string | null> => {
    const r = await attempt(() => dataApi.createNode(wid, { label, ...(parentId ? { parentId } : {}) }));
    if (!r) return null;
    // not to be picked in another space
    if (!here()) { toast.show({ intent: 'success', message: `بخش «${label}» ساخته شد.` }); return null; }
    return r.node.id;
  };

  /** a request was copied in this space: the answer's way back (Home's line) opens the import bound to THAT request (`packId`) */
  const [pendingExternalWorkspace, setPendingExternalWorkspace] = useState<{ wid: string; packId?: string } | null>(null);

  const updateWorkspace = async (fn: (w: Workspace) => Workspace, id = wid): Promise<boolean> => {
    const cur = workspacesRef.current.find((w) => w.id === id);
    if (!cur) return false;
    const next = fn(cur);
    setWs(workspacesRef.current.map((w) => (w.id === id ? next : w)));
    ahead((d) => (d.workspace.id === id ? { ...d, workspace: next } : d));
    const saved = await attempt(() => dataApi.saveWorkspace(next));
    if (saved !== undefined) return true;
    // not saved: the screen goes back to what the server still holds (only where nothing newer was set meanwhile)
    setWs(workspacesRef.current.map((w) => (w.id === id && w === next ? cur : w)));
    ahead((d) => (d.workspace.id === id && d.workspace === next ? { ...d, workspace: cur } : d));
    return false;
  };

  // UI state
  const tabHistory = (from: string, to: string) => pageHistory.write(() => {
    const st = pageHistory.state<{ tab: string; mbOverlay: boolean; node: unknown }>();
    const plain = st.mbOverlay === undefined && st.node === undefined;
    // back to the start: the entry «خانه» left is the start (inside a section or under a dialog, this entry just says «خانه»). The page
    // itself has already turned, so the step is a quiet one
    if (to === 'home') { if (st.tab && st.tab !== 'home') { if (plain) pageHistory.backQuietly(); else pageHistory.replace({ tab: 'home' }); } return; }
    // a dialog that sends to a page is closing: its entry becomes the page's (it would otherwise be a stale step of back)
    if (from === 'home' && !st.mbOverlay) pageHistory.push({ tab: to });
    else pageHistory.replace({ tab: to });
  });
  const [selectedSpecId, setSelectedSpecId] = useState<string>('main_positioning');
  // the page is in the history (Android «Principles of navigation»: one fixed start, and back = up): «خانه» is the start; going
  // from it to another page adds ONE entry, moving between the other pages replaces that entry (no trap of tabs to back out of),
  // so the system's back from any page lands on «خانه» and from «خانه» leaves. A reload keeps the page it was on
  // a document address (#o-<object> / #n-<section>, «پیوند این بخش») opens «حقیقت › سند» at it: a pasted link, or one typed into
  // the address bar, had landed on «خانه» (no page in the history entry)
  const docAnchor = () => { try { return /^#[on]-/.test(window.location.hash) && !(window.history.state as { tab?: unknown } | null)?.tab; } catch { return false; } };
  const tabOfHistory = () => { try { const t = (window.history.state as { tab?: unknown } | null)?.tab; return typeof t === 'string' ? t : docAnchor() ? 'context' : 'home'; } catch { return 'home'; } };
  const [activeTab, setTab] = useState<string>(tabOfHistory);
  // every change of page goes through one door, so it moves the same way wherever it starts (motion.md «رفتن بین صفحه‌ها»)
  // the page we are going to, set at once: a second call for the same page in the same click (a section link asks for «مبنا» and
  // then for its place) must not start a second fade over the first
  const goingTo = useRef(activeTab);
  // where she was on each page of each space (taste-review.md «جای اسکرول»): a page she comes BACK to from the bars or a shortcut
  // opens where she left it, like a tab bar on iOS and Android; anywhere else (a link to a place, a new destination) opens at its top
  const scrollMemo = useRef(new Map<string, number>());
  const scrollTarget = useRef(0);
  const widRef = useRef(currentWorkspaceId);
  widRef.current = currentWorkspaceId;
  // «خواندن با هم» (§۱۳۳): a page over the one she is on, not a destination: it has its own step in the history (back leaves it, a reload
  // keeps it), the tab under it stays the one she came from, and she returns to the line she left
  const readingOfHistory = () => { try { return (window.history.state as { reading?: ReadScope } | null)?.reading ?? null; } catch { return null; } };
  const [reading, setReading] = useState<ReadScope | null>(readingOfHistory);
  const readingNow = useRef(reading); readingNow.current = reading;
  const readingFrom = useRef(0);
  const showReading = (r: ReadScope | null, y: number) => { switchPage(() => setReading(r)); let tries = 0; const go = () => { window.scrollTo({ top: y }); if (tries++ < 12 && (Math.abs(window.scrollY - y) > 2 || tries < 4)) requestAnimationFrame(go); }; requestAnimationFrame(go); };
  const openReading = (r: ReadScope) => {
    const already = !!readingNow.current; if (!already) readingFrom.current = window.scrollY;
    pageHistory.write(() => { const state = { ...pageHistory.state(), reading: r }; if (already) pageHistory.replace(state); else pageHistory.push(state); });
    showReading(r, 0);
  };
  // another space has its own labels and sections
  const readingIn = useRef(currentWorkspaceId);
  useEffect(() => { if (readingIn.current && readingIn.current !== currentWorkspaceId && readingNow.current) setReading(null); readingIn.current = currentWorkspaceId; }, [currentWorkspaceId]);
  const closeReading = () => pageHistory.write(pageHistory.back);
  const setActiveTab = useCallback((tab: string, opts?: { restore?: boolean; fromHistory?: boolean }) => {
    if (readingNow.current && !opts?.fromHistory) {
      readingNow.current = null; switchPage(() => setReading(null));
      if (tab === goingTo.current) pageHistory.write(() => pageHistory.replace({ ...pageHistory.state(), reading: undefined }, window.location.href));
    }
    if (tab === goingTo.current) return;
    if (!opts?.fromHistory) tabHistory(goingTo.current, tab);
    // the page on screen is the one last shown (a page still being built is not on screen yet)
    scrollMemo.current.set(`${widRef.current}:${tabSeen.current}`, window.scrollY);
    scrollTarget.current = opts?.restore ? scrollMemo.current.get(`${widRef.current}:${tab}`) ?? 0 : 0;
    goingTo.current = tab;
    switchPage(() => setTab(tab));
  }, []);
  const [contextViewMode, setContextViewMode] = useState<'doc' | 'read' | 'table' | 'canvas'>(() => (docAnchor() ? 'read' : 'doc'));
  // «فکر» is its own destination (not a view of the truth): a list to review and decide, and a canvas to think on
  const [thinkingView, setThinkingView] = useState<ThinkingView>('list');
  /** its thoughts and notes stand side by side now (the page has the room and says so: ThinkingParts, §۱۷۳) */
  const [thinkingBeside, setThinkingBeside] = useState(false);
  /** a link has just opened a part of «فکر»: it lands on that part, also when both are on the page (ThinkingPage forgets it) */
  const [thinkingLanding, setThinkingLanding] = useState<{ noteId?: string } | undefined>(undefined);
  /** a new value makes the truth map show what is on its way (the thinking space asks «اگر همه را تأیید کنم؟») */
  const [previewNonce, setPreviewNonce] = useState(0);
  // switching a view never moves the page (layout.md «بی‌جابه‌جایی»): the title, the view switch and «افزودن» stay where they are,
  // as in «فکر». (It used to scroll to the canvas, when the canvas sat below panels that are gone.)
  // a new destination opens at its top (the scroll of the previous page must not carry over)
  // before the new page is painted (layout effect), so it never shows for a frame at the old page's offset. A long page is built
  // in parts (the truth's sections arrive a frame later): until it is tall enough, try again for a few frames
  const tabSeen = useRef(activeTab);
  useLayoutEffect(() => {
    if (tabSeen.current === activeTab) return;
    tabSeen.current = activeTab;
    const y = scrollTarget.current;
    let tries = 0;
    const go = () => { window.scrollTo({ top: y }); if (Math.abs(window.scrollY - y) > 2 && tries++ < 12) requestAnimationFrame(go); };
    go();
  }, [activeTab]);
  // an error she has had time to read was about the page it happened on: it does not follow her to the next (overlays.md «پیام گذرا»)
  useEffect(() => { toast.settle(); }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selectedContextObject, setSelectedContextObject] = useState<ContextObject | null>(null);
  const [isContextModalOpen, setIsContextModalOpen] = useState(false);
  const [modalDefaultNodeId, setModalDefaultNodeId] = useState('');
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [isSpecLibraryOpen, setIsSpecLibraryOpen] = useState(false);
  const [isPacksOpen, setIsPacksOpen] = useState(false);
  /** the notes she wrote as notes, for every list and count; `data.notes` also has the rows her thoughts are kept in (§۱۰۶) */
  const myNotes = useMemo(() => ownNotes(data?.notes ?? [], data?.thoughts ?? []), [data?.notes, data?.thoughts]);
  const approvals = useMemo(() => approvalsOf(data?.changes ?? []), [data?.changes]);
  /** «درخواست برای AI»: open + the node it is about ('' = the whole tree) */
  const [aiRequest, setAiRequest] = useState<{ scopeNodeId: string; kind?: import('../../core/aiRequest').RequestKind; request?: string; thoughtIds?: string[]; scopeNodeIds?: string[]; withChildren?: boolean; facets?: string[]; extraIds?: string[]; excludeIds?: string[]; /** «درخواست دوباره»: the truths the output rests on today (core/rerequest.ts) */ basisIds?: string[]; /** «درخواست دوباره» of this output */ replaces?: string; /** «درخواست» on a saved pack: start from it */ packId?: string } | null>(null);
  const [isStarterOpen, setIsStarterOpen] = useState(false);
  const [templateDraft, setTemplateDraft] = useState<{ kind: 'node' | 'workstream'; sourceId: string; name: string } | null>(null);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isCustomSpecModalOpen, setIsCustomSpecModalOpen] = useState(false);
  const [editingSpec, setEditingSpec] = useState<WorkstreamSpec | undefined>(undefined);
  const [isNewWorkspaceModalOpen, setIsNewWorkspaceModalOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [nodeDialog, setNodeDialog] = useState<NodeDialogState>(null);
  const [extractingNoteId, setExtractingNoteId] = useState<string | null>(null);
  const [chatScope, setChatScope] = useState<string | undefined>(undefined);
  const [packTarget, setPackTarget] = useState<PackTarget | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  /** the import continues a request she just copied: its answer binds to that request even when the other tool dropped the marker */
  const [importPackId, setImportPackId] = useState<string | null>(null);
  useEffect(() => { if (isImportOpen) setPendingExternalWorkspace(null); else setImportPackId(null); }, [isImportOpen]);
  const [isMemoryOpen, setIsMemoryOpen] = useState(false);
  const [memoryMode, setMemoryMode] = useState<'document' | 'memory'>('document');
  const openMemory = (mode: 'document' | 'memory' = 'document') => { setMemoryMode(mode); setIsMemoryOpen(true); };
  /** «فایل‌ها» of «مبنا» (its ⋯ and the palette open the same list) */
  const [filesOpen, setFilesOpen] = useState(false);
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [effectNodeId, setEffectNodeId] = useState<string | null>(null);
  /** the item «آنچه این‌جا اثر دارد» was opened to set aside (from the item's own form) */
  const [effectAside, setEffectAside] = useState<ContextObject | null>(null);
  const [threadNodeId, setThreadNodeId] = useState<string | null>(null);
  const [pendingRebuild, setPendingRebuild] = useState<GeneratedDeliverable | null>(null);

  const nodes = data?.nodes ?? [];
  const workspaceContexts = data?.objects ?? [];
  // the old «گفتگو» destination: it left the navigation; anything that still points to it lands in «درخواست برای AI»
  useEffect(() => {
    const on = () => { const r = readingOfHistory(); if (JSON.stringify(r) !== JSON.stringify(readingNow.current)) showReading(r, r ? 0 : readingFrom.current); if (docAnchor()) setContextViewMode('read'); setActiveTab(tabOfHistory(), { restore: true, fromHistory: true }); };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, [setActiveTab]);
  useEffect(() => { if (activeTab === 'chat') { setActiveTab('home'); setAiRequest({ scopeNodeId: chatScope ?? '' }); } }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── notes ──────────────────────────────────────────────────────────────────────────────────────
  // «فضای فکر» (thoughts that are not truth yet) and «فکر تازه»
  const [thoughtDialog, setThoughtDialog] = useState<{ nodeId?: string; initialKind?: ThoughtKind; initialAbout?: AboutTarget[]; initialText?: string } | null>(null);
  const [spaceNode, setSpaceNode] = useState<string | undefined>(undefined);
  // «فقط همین بخش» (a section's own counter opened it) or, by default, the section with its sub-sections
  const [spaceOwn, setSpaceOwn] = useState(false);
  /** what «فکر» opens on: a section, and (from a count that names a kind, Home's «۳ پیشنهاد منتظر تأیید») that kind ticked in its
   *  filter, so the number she tapped is the list she lands on. A new object each time, so the same ask twice still applies */
  const [spaceKinds, setSpaceKinds] = useState<{ kinds: SpaceKind[]; closed?: boolean } | undefined>(undefined);
  // «منتظر تو» lives on Home (decisions §۸۳): a count that names it opens Home, scoped to the section it was counted in
  const [waitScope, setWaitScope] = useState<{ nodeId?: string; own?: boolean; group?: { id: WaitingGroup; n: number } }>({});
  const openWaiting = (nodeId?: string, own = false, group?: WaitingGroup) => { setWaitScope({ nodeId, own, group: group && { id: group, n: nowMs() } }); setActiveTab('home'); };
  // a scope that a link brought (a section's count, «مرور») belongs to that visit: leaving Home, or going to another space, ends
  // it, so «خانه» from the bar is the whole space again. She did not choose it as a filter, so it must not outlive its errand (§۹۸)
  useEffect(() => { if (activeTab !== 'home') setWaitScope((s) => (s.nodeId || s.group ? {} : s)); }, [activeTab]);
  // a section belongs to one space: the old one's scopes would empty the new space's lists. The first space of a visit is not a move
  // (a link to a section, #node=…, has just set its scope)
  const scopedSpace = useRef(currentWorkspaceId);
  useEffect(() => {
    const from = scopedSpace.current;
    scopedSpace.current = currentWorkspaceId;
    if (!from || from === currentWorkspaceId) return;
    setWaitScope((s) => (s.nodeId || s.group ? {} : s)); setSpaceNode(undefined); setSpaceOwn(false);
  }, [currentWorkspaceId]);
  /** the section a link opened «فکر» on; the same rule, but a filter she sets there herself stays (useSearchAndFocus ends it) */
  const linkedSpace = useRef<string | undefined>(undefined);
  const openThinkingSpace = (nodeId?: string, kinds?: SpaceKind[], own = false, closed = false) => {
    if (kinds?.includes('waiting')) { openWaiting(nodeId, own); return; }
    linkedSpace.current = nodeId; linkedNotes.current = false; setSpaceNode(nodeId); setSpaceOwn(own); setSpaceKinds({ kinds: kinds ?? [], closed }); setThinkingView('list'); setThinkingLanding({}); setActiveTab('thinking');
  };
  /** the notes were opened by a link: that view ends with the visit, as its section does (§۹۸), so «فکر» from the bar is the thoughts */
  const linkedNotes = useRef(false);
  /** a section's notes, or every note: their view in «فکر» (decisions §۸۴, §۱۲۵), one way there from everywhere that shows a note */
  const openNotes = (nodeId?: string, noteId?: string) => {
    linkedSpace.current = nodeId; linkedNotes.current = activeTab !== 'thinking'; setSpaceNode(nodeId); setSpaceOwn(!!nodeId); setThinkingView('notes'); setThinkingLanding({ noteId }); setActiveTab('thinking');
  };

  // ── removal (docs/current/product/removal.md): archive comes back, delete for good does not ──
  const [archiveSection, setArchiveSection] = useState<'knowledge' | 'removals' | 'outputs' | 'workspaces' | null>(null);
  const archiveOpen = archiveSection !== null;
  const setArchiveOpen = (open: boolean) => setArchiveSection(open ? 'knowledge' : null);
  const openArchive = (section: 'knowledge' | 'removals' | 'outputs' | 'workspaces' = 'knowledge') => setArchiveSection(section);

  // «تصمیم همزمان»: any member of a concurrent unit opens the one surface where all of them are read and settled together
  const [togetherId, setTogetherId] = useState<string | null>(null);
  const openTogether = (id: string) => setTogetherId(id);
  const [opening, setOpening] = useState(0);
  /** the form on the screen right now (null: none): an answer that comes later is only for the form that asked (§۱۵۹) */
  const onScreen = useRef<number | null>(null);
  useLayoutEffect(() => { onScreen.current = isContextModalOpen ? opening : null; }, [isContextModalOpen, opening]);
  const leaveForm = useRef<((go: () => void) => void) | null>(null);
  /**
   * The list an item was opened from, to open again when the item is closed (§۱۱۴). A list in a dialog gives way to the item it opens, so
   * without this one look at one line cost her the whole list. One item leads to another (a relation, a search): closing still goes back
   * to where she set out from. `leaveContext` is for a way out to another place: nothing is opened behind her there.
   */
  const backTo = useRef<(() => void) | null>(null);
  const leaveContext = () => { backTo.current = null; setIsContextModalOpen(false); };
  const closeContext = () => { const back = backTo.current; leaveContext(); back?.(); };
  const openContext = (obj: ContextObject | null, nodeId = defaultNodeId(nodes), from?: () => void) => {
    if (!here()) return; // an answer that came after she left this space does not open its item over another one
    // the same stored item, or a blank form over a blank form, is the form already open; anything else (drafts have no id) is another one
    const same = obj?.id ? obj.id === selectedContextObject?.id : obj === selectedContextObject;
    const go = () => { if (!isContextModalOpen) backTo.current = from ?? null; if (!same || !isContextModalOpen) setOpening((n) => n + 1); setSelectedContextObject(obj); setModalDefaultNodeId(nodeId); setIsContextModalOpen(true); };
    // from inside an open form (its links, search over it): unsaved text there asks first, the same question as ×
    if (leaveForm.current && !same) leaveForm.current(go); else go();
  };
  /** an item decided on in its open dialog turned out newer: the dialog shows the text there is now, so the next press is about that one */
  const showNow = (id: string) => (now: WorkspaceState) => {
    if (!isContextModalOpen || onScreen.current !== opening || selectedContextObject?.id !== id) return;
    const o = now.objects.find((x) => x.id === id);
    if (!o || o.status === 'Archived') return leaveContext();
    setSelectedContextObject(o); setOpening((n) => n + 1);
  };
  return { appToast, here, showNow, myNotes, openNotes, pendingExternalWorkspace, setPendingExternalWorkspace, createSection, toast, ai, boot, workspaces, workspacesRef, currentWorkspaceId, setCurrentWorkspaceId, data, setData, loadError, quota, setQuota, setWs, startup, reload, liveWorkspaces, currentWorkspace, ahead, wid, attempt, together, updateWorkspace, selectedSpecId, setSelectedSpecId, activeTab, setActiveTab, contextViewMode, setContextViewMode, thinkingView, setThinkingView, previewNonce, setPreviewNonce, selectedContextObject, isContextModalOpen, setIsContextModalOpen, modalDefaultNodeId, isOnboardingOpen, setIsOnboardingOpen, isSpecLibraryOpen, setIsSpecLibraryOpen, isPacksOpen, setIsPacksOpen, approvals, aiRequest, setAiRequest, isStarterOpen, setIsStarterOpen, templateDraft, setTemplateDraft, isAccountModalOpen, setIsAccountModalOpen, isCustomSpecModalOpen, setIsCustomSpecModalOpen, editingSpec, setEditingSpec, isNewWorkspaceModalOpen, setIsNewWorkspaceModalOpen, newWsName, setNewWsName, nodeDialog, setNodeDialog, extractingNoteId, setExtractingNoteId, setChatScope, packTarget, setPackTarget, isImportOpen, setIsImportOpen, importPackId, setImportPackId, isMemoryOpen, setIsMemoryOpen, memoryMode, openMemory, filesOpen, setFilesOpen, isBatchOpen, setIsBatchOpen, reading, openReading, closeReading, effectNodeId, setEffectNodeId, effectAside, setEffectAside, threadNodeId, setThreadNodeId, pendingRebuild, setPendingRebuild, nodes, workspaceContexts, thoughtDialog, setThoughtDialog, spaceNode, setSpaceNode, linkedSpace, linkedNotes, thinkingBeside, setThinkingBeside, thinkingLanding, setThinkingLanding, spaceOwn, setSpaceOwn, spaceKinds, setSpaceKinds, openThinkingSpace, waitScope, setWaitScope, openWaiting, archiveOpen, setArchiveOpen, archiveSection, openArchive, openContext, closeContext, leaveContext, leaveForm, opening, togetherId, setTogetherId, openTogether };
}
