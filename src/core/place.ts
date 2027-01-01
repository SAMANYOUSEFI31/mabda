/**
 * Where she is (decisions §۱۷۶, §۱۷۷): ONE value. A main destination is always the whole space, so it has no room for a section; a
 * section has its own page, with the kind she looks at there and whether its sub-sections are in it. What cannot be written down cannot
 * leak: no page reads «the section she was in» from somewhere else. The address says the same (#node=…), so a reload, a link and the
 * browser's back all come to the same place. Pure.
 */
import type { TreeNode } from '../types';
import type { WaitingGroup } from './homeActions';
import { labelOf } from './nodeTree';
import type { SpaceKind } from './thinkingSpace';
import type { TruthFilter } from './truthFilter';

export const SECTION_VIEWS = ['summary', 'notes', 'thoughts', 'basis', 'outputs'] as const;
export type SectionView = (typeof SECTION_VIEWS)[number];
/** `own`: the section alone; else with its sub-sections */
export interface SectionPlace { nodeId: string; view: SectionView; own: boolean }
/** a main destination, a section's page, or the work on one thought («نشست», §۱۸۰: `session` = the thought's id) */
export type Place = { tab: string; section?: undefined; session?: undefined } | { tab: 'section'; section: SectionPlace; session?: undefined } | { tab: 'session'; session: string; section?: undefined };

/** what a link asks the page it opens for, once: one note, one group of «منتظر تو» */
export interface Landing { noteId?: string; group?: WaitingGroup }

/**
 * What the list on the screen is narrowed to, by hand: ONE value for whichever list it is (§۱۷۶, §۱۹۳). It belongs to the visit, not to the
 * list: another page starts whole, and the browser's back brings the page with what it was left at. So a list keeps no filter of its own;
 * one that did was forgotten on the way back.
 */
export interface PageFilter extends TruthFilter {
  /** the section: '' = «بی‌بخش», none = every section */
  nodeId?: string;
  own?: boolean;
  /** «فکر»: none = every kind */
  kinds?: SpaceKind[];
  /** «فکر»: the closed ones, in the place of the open ones */
  closed?: boolean;
  /** «مبنا»: what was replaced stands in the tree too */
  past?: boolean;
  /** «مبنا › جدول»: the words looked for */
  search?: string;
  /** «خروجی‌ها»: a value of outputPlace.outputFilters */
  place?: string;
  /** only what asks for a look (AttentionFilter) */
  asks?: boolean;
}
/** one more choice on top of what is on. Another section starts with its sub-sections */
export const narrowed = (f: PageFilter, more: PageFilter): PageFilter => ({ ...f, ...('nodeId' in more ? { own: undefined } : {}), ...more });
/** nothing is left out of the list. «بی‌بخش» ('') is a choice like any section */
export const isWhole = (f: PageFilter): boolean => Object.values(f).every((v) => v === undefined || v === false || (Array.isArray(v) && v.length === 0));
/** a section that is gone narrows nothing: the list is whole, not empty under a name that cannot be read */
export const livingFilter = (f: PageFilter, nodes: readonly TreeNode[]): PageFilter => (f.nodeId && !nodes.some((n) => n.id === f.nodeId) ? narrowed(f, { nodeId: undefined }) : f);

export const SECTION_VIEW_FA: Record<SectionView, string> = { summary: 'خلاصه', notes: 'یادداشت', thoughts: 'فکر', basis: 'مبنا', outputs: 'خروجی' };

/** the page: what stays the same place when only the reach changes («با زیربخش‌ها») */
export const pageOf = (p: Place): string => (p.section ? `section:${p.section.nodeId}:${p.section.view}` : p.session ? `session:${p.session}` : p.tab);
export const samePlace = (a: Place, b: Place): boolean => pageOf(a) === pageOf(b) && a.section?.own === b.section?.own;

export const sectionHash = (s: SectionPlace): string => `#node=${encodeURIComponent(s.nodeId)}${s.view === 'summary' ? '' : `&view=${s.view}`}${s.own ? '&own=1' : ''}`;
export function sectionOfHash(hash: string): SectionPlace | null {
  const m = /^#node=([^&]+)/.exec(hash);
  if (!m) return null;
  let nodeId: string;
  try { nodeId = decodeURIComponent(m[1]); } catch { return null; }
  const view = /[&]view=([a-z]+)/.exec(hash)?.[1] as SectionView | undefined;
  return { nodeId, view: view && SECTION_VIEWS.includes(view) ? view : 'summary', own: /[&]own=1/.test(hash) };
}

export const sessionHash = (thoughtId: string): string => `#session=${encodeURIComponent(thoughtId)}`;
export function sessionOfHash(hash: string): string | null {
  const m = /^#session=([^&]+)/.exec(hash);
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}

export const hasSubs = (nodes: readonly TreeNode[], id?: string): boolean => !!id && nodes.some((n) => n.parentId === id);

/** a section and its reach in words: «فقط X» or «X و زیربخش‌ها»; one with no sub-sections has one reach only, so it says none */
export const scopeWords = (nodes: TreeNode[], id: string, own?: boolean): string => {
  const name = labelOf(nodes, id, '');
  return hasSubs(nodes, id) ? (own ? `فقط ${name}` : `${name} و زیربخش‌ها`) : name;
};

const OF: Record<Exclude<SectionView, 'summary'>, string> = { notes: 'یادداشت‌های', thoughts: 'فکرهای', basis: 'مبنای', outputs: 'خروجی‌های' };
/** the title of a section's page says all of it: the kind, the section and the reach («خروجی‌های فروش و زیربخش‌ها») */
export function sectionTitle(nodes: TreeNode[], s: SectionPlace): string {
  if (s.view === 'summary') return scopeWords(nodes, s.nodeId, s.own);
  const name = labelOf(nodes, s.nodeId, '');
  return `${OF[s.view]} ${s.own && hasSubs(nodes, s.nodeId) ? `خود ${name}` : scopeWords(nodes, s.nodeId)}`;
}

/** one step of the history: what the entry holds, and what lies right under it (`over`), so a step back is taken only to where it leads.
 *  `visit`: this time on the page, so back finds how THIS one was left and not the last time the same page was open */
export interface Entry { tab?: string; section?: SectionPlace; session?: string; over?: 'home' | 'summary'; mbOverlay?: boolean; visit?: string }
export type Step = { how: 'push' | 'replace'; entry: Entry } | { how: 'back' };

/**
 * What going there does to the history. «خانه» is the start: a main page over it is one entry, the other main pages take each other's
 * place, so back from any of them is «خانه». A section's page is a place of its own: opening one, or the next one, is a step she can go
 * back from; so is a session. Inside a section its lists take each other's place over its summary, and the reach never adds a step. A dialog that sends
 * to a page is closing: its entry becomes the page's.
 */
export function stepTo(from: Place, now: Entry, to: Place): Step {
  const overlay = !!now.mbOverlay, under = overlay ? (from.section || from.session ? undefined : from.tab === 'home' ? 'home' as const : undefined) : now.over;
  const over = <T extends Entry>(e: T, o: Entry['over']): T => (o ? { ...e, over: o } : e);
  const deep = !!(from.section || from.session);
  if (to.session) {
    const entry: Entry = { tab: 'session', session: to.session };
    return overlay ? { how: 'replace', entry: over(entry, under) } : { how: 'push', entry: over(entry, from.tab === 'home' ? 'home' : undefined) };
  }
  if (!to.section) {
    if (to.tab === 'home') return under === 'home' ? { how: 'back' } : { how: 'replace', entry: { tab: 'home' } };
    if (overlay) return { how: 'replace', entry: over({ tab: to.tab }, under) };
    if (deep || from.tab === 'home') return { how: 'push', entry: over({ tab: to.tab }, deep ? undefined : 'home') };
    return { how: 'replace', entry: over({ tab: to.tab }, under) };
  }
  const entry: Entry = { tab: 'section', section: to.section };
  if (overlay) return { how: 'replace', entry: over(entry, under) };
  const here = from.section;
  if (here && here.nodeId === to.section.nodeId) {
    if (here.view === to.section.view) return { how: 'replace', entry: over(entry, under) };
    if (here.view === 'summary') return { how: 'push', entry: over(entry, 'summary') };
    return to.section.view === 'summary' && under === 'summary' && here.own === to.section.own ? { how: 'back' } : { how: 'replace', entry: over(entry, under) };
  }
  return { how: 'push', entry: over(entry, !here && from.tab === 'home' ? 'home' : undefined) };
}
