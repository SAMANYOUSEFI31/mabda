/**
 * One Markdown representation of the Context tree. The reading view, the "Markdown" tab, copy and download
 * all come from here (the Context pack uses its own compact format on top of the same objects).
 * Pure: no UI, no I/O.
 */

import type { ContextObject, ContextRelationship, ContextStatus, ContextType, TreeNode } from '../types';
import { byOrder, childrenOf, primaryDepth, primarySections, subtreeIds } from './nodeTree';
import { exceptionsOf, reachOf } from './effectiveContext';
import { reachWhere } from './packScope';
import { isActiveContext } from './contextStatus';
import { isExpired } from './validity';
import { hasReachChoice, kindWord } from './kinds';
import { joinNames } from './said';

const STATUS_FA: Record<ContextStatus, string> = {
  Confirmed: 'تأییدشده', Proposed: 'پیشنهادی (تأییدنشده)', 'Needs Review': 'قدیمی', Superseded: 'جایگزین‌شده', Archived: 'بایگانی',
};
/** the state word of an object's meta line, by the one «قدیمی» when it is given (a marked truth accepted since is «تأییدشده») */
const statusWord = (o: Pick<ContextObject, 'id' | 'status'>, reviews?: { has: (id: string) => boolean }) =>
  reviews && (o.status === 'Confirmed' || o.status === 'Needs Review') ? (reviews.has(o.id) ? STATUS_FA['Needs Review'] : STATUS_FA.Confirmed) : STATUS_FA[o.status];
const FA = '۰۱۲۳۴۵۶۷۸۹';
const fa = (n: number) => String(n).replace(/\d/g, (d) => FA[Number(d)]);
const heading = (level: number, text: string) => `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${text}`;

/**
 * The headings INSIDE an item's text sit under the item's own heading: the shallowest becomes `top`, the rest keep their steps
 * below it (at most `######`). A «### زیرعنوان» in a truth stood level with the sections of the document (an item four levels deep
 * had its own text's heading as large as the section above it). Lines in a code block are not headings.
 */
export function nestHeadings(text: string, top: number): string {
  const lines = text.split('\n');
  let fence = false;
  const isHead: boolean[] = lines.map((l) => { if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return false; } return !fence && /^ {0,3}#{1,6}\s/.test(l); });
  const levels = lines.filter((_, i) => isHead[i]).map((l) => /^ {0,3}(#{1,6})/.exec(l)![1].length);
  if (!levels.length) return text;
  const shift = Math.max(1, Math.min(6, top)) - Math.min(...levels);
  return lines.map((l, i) => (isHead[i] ? l.replace(/^ {0,3}(#{1,6})/, (_m, h: string) => '#'.repeat(Math.min(6, Math.max(1, h.length + shift)))) : l)).join('\n');
}

/** one heading of the document, with an id that survives edits (the node or object id, never the text) */
export interface OutlineItem { id: string; level: number; text: string; kind: 'node' | 'object'; refId: string; /** a section with nothing in it: on the page it is a place to fill, in the text it is not printed */ blank?: true }
export const nodeAnchor = (nodeId: string) => `n-${nodeId}`;
export const objectAnchor = (objectId: string) => `o-${objectId}`;

export interface DocOptions {
  /** «با ارجاع‌ها»: one flat line «وابسته به: …» and one «برگرفته از: …» under an object's meta line. Nothing nested. */
  refs?: boolean;
  relationships?: ContextRelationship[];
  /** the last approval of each object (see versionHistory): «آخرین تأیید: نسخهٔ N» is added when it is not the current version */
  approvals?: Record<string, { version: number }>;
  /** when validity is judged (default: now) */
  now?: Date | string | number;
  /** the page itself: sections with nothing in them keep their place (outline `blank`), to be filled there. Without it, the text
   *  someone copies, downloads or hands on: only what is written, as a form's empty prompts are not part of the letter (decisions §۱۰۲) */
  blanks?: boolean;
  /** the ONE «قدیمی» (decisionGraph.needsReview): a truth whose base changed says «قدیمی» here as in the tree. Absent = the stored status */
  reviews?: { has: (id: string) => boolean };
  /** the document of a FILTERED part («برچسب: زمستان»): said under its title, so a text that is copied or sent on never reads as the
   *  whole. `objects` are the ones left; `known` = all of them, so a reference to one that is not here keeps its name */
  only?: string;
  known?: ContextObject[];
}

/** the document is the truth: approved knowledge and approved knowledge that needs a look, still valid. A suggestion or an
 * expired item is not truth, so it is not written into a document someone copies or downloads (the tree view reads the same). */
export const inDocument = (o: ContextObject, now?: Date | string | number): boolean =>
  (o.status === 'Confirmed' || o.status === 'Needs Review') && !isExpired(o, now ?? Date.now());

interface Ctx extends DocOptions { outline: OutlineItem[]; all: ContextObject[]; withChildren: boolean; written: Set<string>; /** the sections this document prints (undefined: all) */ inDoc?: Set<string>; /** items printed away from their home, once each */ printed?: Set<string>; /** «فقط …», printed once, under the first heading */ note?: string }
const onlyLine = (what: string) => `_فقط ${what}_`;


/** where a red line or a principle applies travels with the document (its reader may not know the defaults), and any item's exceptions do */
function reachLine(o: ContextObject, nodes: TreeNode[], ctx: Ctx): string {
  const off = exceptionsOf(o, ctx.all, nodes, ctx.relationships ?? [], ctx.now ?? Date.now()).map((b) => b.nodeId);
  return hasReachChoice(o.type) || reachOf(o) === 'global' || off.length ? `${reachWhere(o, nodes, off)}، ` : '';
}

function refLines(o: ContextObject, ctx: Ctx): string[] {
  if (!ctx.refs) return [];
  const byId = new Map(ctx.all.map((x) => [x.id, x]));
  // a relation to a suggestion (Proposed) is not truth yet: it only appears after that end is approved
  const live = (id: string) => { const x = byId.get(id); return x && isActiveContext(x) && x.status !== 'Proposed' ? x.title : undefined; };
  const rels = ctx.relationships ?? [];
  const deps = [...new Set(rels.filter((r) => r.type === 'depends_on' && r.sourceId === o.id).map((r) => live(r.targetId)).filter((t): t is string => !!t))];
  const from = [
    ...rels.filter((r) => r.type === 'derived_from' && r.sourceId === o.id).map((r) => live(r.targetId)).filter((t): t is string => !!t),
    ...(o.source?.kind === 'asset' && o.source.label ? [`خروجی ${o.source.label}`] : []),
  ];
  const out: string[] = [];
  if (deps.length) out.push(`وابسته به: ${joinNames(deps)}`, '');
  if (from.length) out.push(`برگرفته از: ${joinNames([...new Set(from)])}`, '');
  return out;
}

/** the sections that have something in them or below them (an item that is also in a section counts there, §۸۷) */
function writtenSections(nodes: TreeNode[], objects: ContextObject[], now: DocOptions['now']): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Set<string>();
  for (const o of objects) if (inDocument(o, now)) for (const at of [o.nodeId, ...(o.alsoIn ?? [])]) for (let cur = byId.get(at); cur && !out.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) out.add(cur.id);
  return out;
}

function nodeSection(node: TreeNode, nodes: TreeNode[], objects: ContextObject[], level: number, out: string[], ctx: Ctx): void {
  const kids = ctx.withChildren ? childrenOf(nodes, node.id).sort(byOrder).filter((c) => ctx.blanks || ctx.written.has(c.id)) : [];
  const blank = !ctx.written.has(node.id) && kids.length === 0;
  out.push(heading(level, node.label), '');
  ctx.outline.push({ id: nodeAnchor(node.id), level: Math.min(6, level), text: node.label, kind: 'node', refId: node.id, ...(blank ? { blank: true as const } : {}) });
  if (ctx.note) { out.push(onlyLine(ctx.note), ''); ctx.note = undefined; }
  if (node.description) out.push(`> ${node.description}`, '');
  const own = objects.filter((o) => o.nodeId === node.id && inDocument(o, ctx.now));
  // «بخش‌های دیگر» (decisions §۸۷): an item also in this section is ONE item. When its home is printed in this document too, it is
  // named here and its text stays under its home (never twice, one anchor); when its home is outside, it is printed here, with its home
  const also = objects.filter((o) => o.nodeId !== node.id && o.alsoIn?.includes(node.id) && inDocument(o, ctx.now));
  ctx.printed ??= new Set();
  const homeHere = (o: ContextObject) => !ctx.inDoc || ctx.inDoc.has(o.nodeId) || ctx.printed!.has(o.id);
  const named = also.filter(homeHere);
  const away = also.filter((x) => !homeHere(x));
  for (const o of away) ctx.printed.add(o.id);
  const nameOf = (id: string) => nodes.find((n) => n.id === id)?.label ?? '';
  // asked for by name and empty: the text says so (on the page, the place to fill says it)
  if (blank && !ctx.blanks) out.push('_چیزی در این بخش نیست._', '');
  for (const o of [...own, ...away]) {
    out.push(heading(level + 1, o.title), '');
    ctx.outline.push({ id: objectAnchor(o.id), level: Math.min(6, level + 1), text: o.title, kind: 'object', refId: o.id });
    const ap = ctx.approvals?.[o.id];
    out.push(`_${o.nodeId !== node.id ? `جای اصلی: «${nameOf(o.nodeId)}»، ` : ''}${kindWord(o.type)}، ${reachLine(o, nodes, ctx)}${statusWord(o, ctx.reviews)}، نسخهٔ ${fa(o.version)}${ap && ap.version !== o.version ? `، آخرین تأیید: نسخهٔ ${fa(ap.version)}` : ''}_`, '');
    out.push(...refLines(o, ctx));
    out.push(nestHeadings(o.content.trim(), level + 2), '');
  }
  if (named.length) out.push(`از بخش‌های دیگر: ${named.map((o) => `«${o.title}» (جای اصلی: «${nameOf(o.nodeId)}»)`).join('، ')}`, '');
  for (const child of kids) nodeSection(child, nodes, objects, level + 1, out, ctx);
}

export interface ContextDoc { markdown: string; outline: OutlineItem[]; /** is anything written in it */ written: boolean }

/** the Markdown AND its outline (headings with stable ids), from one pass. `ownOnly`: just the node's own objects, not its sub-tree. */
export function contextDoc(input: { nodes: TreeNode[]; objects: ContextObject[]; nodeId?: string; title?: string; ownOnly?: boolean } & DocOptions): ContextDoc {
  const { nodes, objects, nodeId, title } = input;
  const out: string[] = [];
  const written = writtenSections(nodes, objects, input.now);
  const ctx: Ctx = { written, blanks: input.blanks, outline: [], all: input.known ?? objects, withChildren: !input.ownOnly, refs: input.refs, relationships: input.relationships, approvals: input.approvals, now: input.now, reviews: input.reviews };
  if (nodeId) {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return { markdown: '', outline: [], written: false };
    const inScope = new Set(input.ownOnly ? [nodeId] : subtreeIds(nodes, nodeId));
    ctx.inDoc = inScope;
    ctx.note = input.only;
    nodeSection(node, nodes, objects.filter((o) => inScope.has(o.nodeId) || !!o.alsoIn?.some((p) => inScope.has(p))), 1, out, ctx);
  } else {
    if (title) out.push(heading(1, title), '');
    if (input.only) out.push(onlyLine(input.only), '');
    for (const root of childrenOf(nodes, undefined).sort(byOrder)) if (input.blanks || written.has(root.id)) nodeSection(root, nodes, objects, title ? 2 : 1, out, ctx);
  }
  return { markdown: out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n', outline: ctx.outline, written: nodeId ? written.has(nodeId) : written.size > 0 };
}

/** Markdown of a node and everything under it (`nodeId` omitted = the whole tree under `title`). */
export function contextToMarkdown(input: { nodes: TreeNode[]; objects: ContextObject[]; nodeId?: string; title?: string } & DocOptions): string {
  return contextDoc(input).markdown;
}

/** a section of the document that is its own tab: the first-level sections of the tree */
export interface DocTab { id: string; nodeId: string; label: string; /** the root's own objects (not its children) */ own?: boolean; /** the whole document in one (NEW-07): read, copy or download all sections at once */ whole?: boolean }

export const WHOLE_TAB_ID = 'whole';
/** «کل سند» as the last tab, only when there is more than one tab (with one, that tab already is the whole document) */
export const withWholeTab = (tabs: DocTab[]): DocTab[] => (tabs.length > 1 ? [...tabs, { id: WHOLE_TAB_ID, nodeId: '', label: 'کل سند', whole: true }] : tabs);

/**
 * Suggestions that wait in a tab's scope. The document is only approved truth (LOGIC-02), so a new person whose knowledge is all
 * still «پیشنهاد» would read empty sections and think it was lost; the reader says how many wait and where, without writing them in.
 */
export function pendingInTab(tab: DocTab, nodes: TreeNode[], objects: ContextObject[]): number {
  const scope = tab.whole ? null : new Set(tab.own ? [tab.nodeId] : subtreeIds(nodes, tab.nodeId));
  return objects.filter((o) => o.status === 'Proposed' && !o.sample && (!scope || scope.has(o.nodeId))).length;
}

/**
 * Tabs = the first-level sections. With one root (the usual tree) they are the root's children; the root's own objects get a
 * leading tab, named as the root is named everywhere else (the outline, the overview, the structure heading), only if it has any.
 * One thing, one name (Nielsen 4, decisions §۵۳ پس از ممیزی): an invented «کلیات» here and the user's own label there read as two places.
 * With several roots, each root is a tab.
 */
export function docTabs(nodes: TreeNode[], objects: ContextObject[], now?: Date | string | number): DocTab[] {
  // the main sections are the tabs (primarySections: the same rule as the sidebar, the outline and the overview, §۵۳ ۷)
  const tabs = primarySections(nodes).map((k) => ({ id: k.id, nodeId: k.id, label: k.label }));
  if (primaryDepth(nodes) === 0) return tabs;
  const root = childrenOf(nodes, undefined)[0];
  const hasOwn = objects.some((o) => o.nodeId === root.id && inDocument(o, now));
  return hasOwn ? [{ id: root.id, nodeId: root.id, label: root.label, own: true }, ...tabs] : tabs;
}

/** which tab holds an anchor (`n-…` / `o-…`), for permalinks */
export function tabOfAnchor(anchor: string, tabs: DocTab[], nodes: TreeNode[], objects: ContextObject[]): DocTab | undefined {
  const nodeIdOf = anchor.startsWith('n-') ? anchor.slice(2) : anchor.startsWith('o-') ? objects.find((o) => o.id === anchor.slice(2))?.nodeId : undefined;
  if (!nodeIdOf) return undefined;
  const up = new Set<string>(); let cur = nodes.find((n) => n.id === nodeIdOf);
  while (cur && !up.has(cur.id)) { up.add(cur.id); cur = cur.parentId ? nodes.find((n) => n.id === cur!.parentId) : undefined; }
  // the nearest tab on the way up; the root's own tab only holds objects of the root itself
  const own = tabs.find((t) => t.own);
  if (own && nodeIdOf === own.nodeId) return own;
  return tabs.find((t) => !t.own && !t.whole && up.has(t.nodeId));
}
