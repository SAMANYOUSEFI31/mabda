/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Where she is, and every way of going somewhere else: one value (core/place.ts), one door in, one step of the history for each. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReadScope } from '../../core/readTogether';
import { isWhole, narrowed, pageOf, samePlace, sectionHash, sectionOfHash, sessionHash, sessionOfHash, stepTo } from '../../core/place';
import type { Entry, PageFilter, Place, SectionPlace } from '../../core/place';
import { pageHistory } from '../../ui';
import { switchPage } from '../../ui/pageTransition';

/** a document address (#o-<object> / #n-<section>, «پیوند این بخش») opens «مبنا › سند» at it: a pasted link, or one typed into the address bar */
export const docAnchor = (): boolean => { try { return /^#[on]-/.test(window.location.hash) && !(window.history.state as Entry | null)?.tab; } catch { return false; } };

/** a reload, a link and the browser's back all read the place from here. An entry of an older build (`{ tab, node }`) has the section in
 *  its address, so it opens that section's page */
function placeOfHistory(): Place {
  try {
    const st = window.history.state as Entry | null, linked = sectionOfHash(window.location.hash), session = st?.session ?? sessionOfHash(window.location.hash);
    if (st?.tab === 'section' && st.section) return { tab: 'section', section: st.section };
    if (session) return { tab: 'session', session };
    if (linked) return { tab: 'section', section: linked };
    return { tab: typeof st?.tab === 'string' && st.tab !== 'section' && st.tab !== 'session' ? st.tab : docAnchor() ? 'context' : 'home' };
  } catch { return { tab: 'home' }; }
}
/** a name for one visit, unlike those a reload left in the entries behind her */
const newVisit = () => Math.random().toString(36).slice(2);
const readingOfHistory = () => { try { return (window.history.state as { reading?: ReadScope } | null)?.reading ?? null; } catch { return null; } };

export function usePlace(currentWorkspaceId: string) {
  const [place, setPlace] = useState<Place>(placeOfHistory);
  const [pageFilter, setPageFilter] = useState<PageFilter>({});
  const filterNow = useRef(pageFilter);
  useLayoutEffect(() => { filterNow.current = pageFilter; }, [pageFilter]);
  const narrow = useCallback((more: PageFilter) => setPageFilter((f) => narrowed(f, more)), []);
  // the place we are going to, set at once: a second call for the same place in the same click must not start a second fade over the first
  const goingTo = useRef(place);
  // how she left each page of each space: by the page, for the line she was on (taste-review.md «جای اسکرول»: a page she comes BACK to from
  // the bars, a shortcut or the browser opens where she left it, like a tab bar on iOS and Android; a link or a new destination opens at its
  // top); and by the visit, for the browser's back, which also brings what the list was narrowed to (§۱۹۳)
  const leftAt = useRef(new Map<string, { y: number; filter: PageFilter }>());
  const visit = useRef('');
  const scrollTarget = useRef(0);
  const wid = useRef(currentWorkspaceId);
  wid.current = currentWorkspaceId;
  const page = pageOf(place);
  const pageSeen = useRef(page);

  // «خواندن با هم» (§۱۳۳): a page over the one she is on, not a destination: it has its own step in the history (back leaves it, a reload
  // keeps it), the place under it stays the one she came from, and she returns to the line she left
  const [reading, setReading] = useState<ReadScope | null>(readingOfHistory);
  const readingNow = useRef(reading); readingNow.current = reading;
  const readingFrom = useRef(0);
  const showReading = (r: ReadScope | null, y: number) => { switchPage(() => setReading(r)); let tries = 0; const go = () => { window.scrollTo({ top: y }); if (tries++ < 12 && (Math.abs(window.scrollY - y) > 2 || tries < 4)) requestAnimationFrame(go); }; requestAnimationFrame(go); };
  const openReading = (r: ReadScope) => {
    const already = !!readingNow.current; if (!already) readingFrom.current = window.scrollY;
    pageHistory.write(() => { const state = { ...pageHistory.state(), reading: r }; if (already) pageHistory.replace(state, window.location.href); else pageHistory.push(state, window.location.href); });
    showReading(r, 0);
  };
  const closeReading = () => pageHistory.write(pageHistory.back);

  /** the one door: every change of place goes through it, so it moves the same way wherever it starts (motion.md «رفتن بین صفحه‌ها») */
  const goPlace = useCallback((to: Place, opts?: { restore?: boolean; fromHistory?: boolean; instead?: boolean; /** a link that counted some of them opens the page with only those */ filter?: PageFilter }) => {
    const from = goingTo.current;
    if (readingNow.current && !opts?.fromHistory) {
      readingNow.current = null; switchPage(() => setReading(null));
      if (samePlace(from, to)) pageHistory.write(() => pageHistory.replace({ ...pageHistory.state(), reading: undefined }, window.location.href));
    }
    const entered = (opts?.fromHistory && pageHistory.state<Entry>().visit) || undefined, otherVisit = !!entered && entered !== visit.current;
    if (samePlace(from, to) && !otherVisit) { if (opts?.filter) narrow(opts.filter); return; }
    const turning = otherVisit || pageOf(from) !== pageOf(to), here = (by: string) => `${wid.current}:${by}`;
    if (turning) {
      // the page on screen is the one last shown (a page still being built is not on screen yet)
      const was = { y: window.scrollY, filter: filterNow.current };
      leftAt.current.set(here(pageSeen.current), was);
      if (pageSeen.current === pageOf(from)) leftAt.current.set(here(visit.current), was);
      visit.current = entered ?? newVisit();
    }
    const now = visit.current;
    if (!opts?.fromHistory) pageHistory.write(() => {
      const url = to.section ? sectionHash(to.section) : to.session ? sessionHash(to.session) : undefined;
      const step = opts?.instead ? { how: 'replace' as const, entry: { tab: to.tab, section: to.section, session: to.session } } : stepTo(from, pageHistory.state<Entry>(), to);
      // the page itself has already turned, so a step back is a quiet one
      if (step.how !== 'back') { pageHistory[step.how]({ ...step.entry, visit: now }, url); return; }
      pageHistory.backQuietly();
      // the entry she lands on keeps its place and is this visit from now on
      pageHistory.write(() => pageHistory.replace({ ...pageHistory.state(), visit: now }, window.location.href));
    });
    goingTo.current = to;
    const back = entered ? leftAt.current.get(here(entered)) : undefined;
    // a press brings the page whole: the line she was on is there only if it was whole when she left it
    const last = leftAt.current.get(here(pageOf(to)));
    if (turning) scrollTarget.current = opts?.restore ? (back ?? (last && isWhole(last.filter) ? last : undefined))?.y ?? 0 : 0;
    // a filter belongs to the visit it was chosen in: nothing is carried to the next page, and back finds it there
    switchPage(() => { setPlace(to); if (turning) setPageFilter(back?.filter ?? opts?.filter ?? {}); });
  }, [narrow]);
  const setActiveTab = useCallback((tab: string, opts?: { restore?: boolean }) => goPlace({ tab }, opts), [goPlace]);
  /** a section's own page. From elsewhere: its summary with its sub-sections, unless the link says which */
  const openSection = useCallback((nodeId: string, to: Partial<Omit<SectionPlace, 'nodeId'>> = {}) => goPlace({ tab: 'section', section: { nodeId, view: to.view ?? 'summary', own: !!to.own } }), [goPlace]);

  /** the work on one thought (§۱۸۰) */
  const openSession = useCallback((thoughtId: string) => goPlace({ tab: 'session', session: thoughtId }), [goPlace]);

  // the entry she came in on is a visit like the others; after a reload it is the one it was
  useEffect(() => pageHistory.write(() => {
    visit.current ||= pageHistory.state<Entry>().visit ?? newVisit();
    pageHistory.replace({ ...pageHistory.state(), visit: visit.current }, window.location.href);
  }), []);

  useEffect(() => {
    const on = () => {
      const r = readingOfHistory();
      if (JSON.stringify(r) !== JSON.stringify(readingNow.current)) showReading(r, r ? 0 : readingFrom.current);
      goPlace(placeOfHistory(), { restore: true, fromHistory: true });
    };
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, [goPlace]);

  // a section, its reading and a filter belong to one space. The first space of a visit is not a move (a link has just said the place)
  const inSpace = useRef(currentWorkspaceId);
  useEffect(() => {
    const from = inSpace.current;
    inSpace.current = currentWorkspaceId;
    if (!from || from === currentWorkspaceId) return;
    window.scrollTo({ top: 0 }); // the same page of another space is another page: it opens at its top
    setPageFilter({});
    if (readingNow.current) setReading(null);
    if (goingTo.current.section || goingTo.current.session) goPlace({ tab: 'home' }, { instead: true });
  }, [currentWorkspaceId, goPlace]);

  /** the page she comes back to is not the one she left (its rows were made again), so the line she left means nothing: said by the page as it is built, before the scroll below */
  const openAtTop = useCallback(() => { scrollTarget.current = 0; }, []);

  // a new destination opens at its top, before it is painted (layout effect), so it never shows for a frame at the old page's offset. A long
  // page is built in parts (the truth's sections arrive a frame later): until it is tall enough, try again for a few frames
  useLayoutEffect(() => {
    if (pageSeen.current === page) return;
    pageSeen.current = page;
    const y = scrollTarget.current;
    let tries = 0;
    const go = () => { window.scrollTo({ top: y }); if (Math.abs(window.scrollY - y) > 2 && tries++ < 12) requestAnimationFrame(go); };
    go();
  }, [page]);

  return { activeTab: place.tab, sectionPlace: place.section, sessionPlace: place.session, setActiveTab, openSection, openSession, goPlace, pageFilter, narrow, reading, openReading, closeReading, openAtTop };
}
