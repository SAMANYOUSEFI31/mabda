/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Where she is, and every way of going somewhere else: one value (core/place.ts), one door in, one step of the history for each. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReadScope } from '../../core/readTogether';
import { pageOf, samePlace, sectionHash, sectionOfHash, sessionHash, sessionOfHash, stepTo } from '../../core/place';
import type { Entry, Place, SectionPlace } from '../../core/place';
import { pageHistory } from '../../ui';
import { switchPage } from '../../ui/pageTransition';

/** what a list is narrowed to by section, chosen by hand on the page that is on the screen */
export interface PageFilter { nodeId?: string; own?: boolean }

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
const readingOfHistory = () => { try { return (window.history.state as { reading?: ReadScope } | null)?.reading ?? null; } catch { return null; } };

export function usePlace(currentWorkspaceId: string) {
  const [place, setPlace] = useState<Place>(placeOfHistory);
  const [pageFilter, setPageFilter] = useState<PageFilter>({});
  // the place we are going to, set at once: a second call for the same place in the same click must not start a second fade over the first
  const goingTo = useRef(place);
  // where she was on each page of each space (taste-review.md «جای اسکرول»): a page she comes BACK to from the bars, a shortcut or the
  // browser opens where she left it, like a tab bar on iOS and Android; anywhere else (a link, a new destination) opens at its top
  const scrollMemo = useRef(new Map<string, number>());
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
  const goPlace = useCallback((to: Place, opts?: { restore?: boolean; fromHistory?: boolean; instead?: boolean }) => {
    const from = goingTo.current;
    if (readingNow.current && !opts?.fromHistory) {
      readingNow.current = null; switchPage(() => setReading(null));
      if (samePlace(from, to)) pageHistory.write(() => pageHistory.replace({ ...pageHistory.state(), reading: undefined }, window.location.href));
    }
    if (samePlace(from, to)) return;
    if (!opts?.fromHistory) pageHistory.write(() => {
      const url = to.section ? sectionHash(to.section) : to.session ? sessionHash(to.session) : undefined;
      const step = opts?.instead ? { how: 'replace' as const, entry: { tab: to.tab, section: to.section, session: to.session } } : stepTo(from, pageHistory.state<Entry>(), to);
      // the page itself has already turned, so a step back is a quiet one
      if (step.how === 'back') pageHistory.backQuietly(); else pageHistory[step.how](step.entry, url);
    });
    goingTo.current = to;
    const turning = pageOf(from) !== pageOf(to);
    if (turning) {
      // the page on screen is the one last shown (a page still being built is not on screen yet)
      scrollMemo.current.set(`${wid.current}:${pageSeen.current}`, window.scrollY);
      scrollTarget.current = opts?.restore ? scrollMemo.current.get(`${wid.current}:${pageOf(to)}`) ?? 0 : 0;
    }
    // a filter belongs to the page it was chosen on, and ends with it: nothing is carried to the next one
    switchPage(() => { setPlace(to); if (turning) setPageFilter({}); });
  }, []);
  const setActiveTab = useCallback((tab: string, opts?: { restore?: boolean }) => goPlace({ tab }, opts), [goPlace]);
  /** a section's own page. From elsewhere: its summary with its sub-sections, unless the link says which */
  const openSection = useCallback((nodeId: string, to: Partial<Omit<SectionPlace, 'nodeId'>> = {}) => goPlace({ tab: 'section', section: { nodeId, view: to.view ?? 'summary', own: !!to.own } }), [goPlace]);

  /** the work on one thought (§۱۸۰) */
  const openSession = useCallback((thoughtId: string) => goPlace({ tab: 'session', session: thoughtId }), [goPlace]);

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

  return { activeTab: place.tab, sectionPlace: place.section, sessionPlace: place.session, setActiveTab, openSection, openSession, goPlace, pageFilter, setPageFilter, reading, openReading, closeReading, openAtTop };
}
