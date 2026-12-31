/**
 * The ONE scope rule for «درخواست ذخیره‌شده» and «درخواست برای AI» (docs/current/product/domain-rules.md → «دامنهٔ بسته»). Pure.
 *
 * A scope is a set of picked sections plus a switch «با زیربخش‌ها». What is read is the knowledge IN FORCE at the picked
 * sections (src/core/effectiveContext.ts): their own, what they inherit from above, Constraints (and anything marked
 * «همه‌جا») — never a sibling's, never an expired or overridden one. With «با زیربخش‌ها» the sub-sections are read as
 * well; without it a sub-section is left out only because it was not picked. No section picked = the whole tree; sections that were
 * picked and are gone are NOT «nothing picked»: they are named as missing, and with none left nothing is read (decisions §۱۳۴).
 *
 * Both consumers read the same `Standing` map, so a pack and a request can never disagree about what is «in scope», and
 * the explanation shown to the user («از کجا آمد؟ / چرا نیامد؟») comes from the same data as the text that is copied.
 */

import type { ContextObject, ContextRelationship, TreeNode } from '../types';
import { effectPlacesOf, effectiveFor, reachOf } from './effectiveContext';
import type { Origin } from './effectiveContext';
import { KIND_ORDER, kindWord } from './kinds';
import type { RequestKind } from './aiRequest';
import { ancestorIds, subtreeIds , labelOf } from './nodeTree';
import { formatJalaliDate, formatNumber } from '../ui/format';
import { saidText } from './said';
import type { Said } from './said';

export interface ScopeSeeds {
  /** the nodes whose effective context is read */
  seeds: string[];
  /** the sections the user picked (existing ones only) */
  picked: string[];
  /** picked sections that are not in the tree any more */
  missing: string[];
  /** nothing picked: the whole tree */
  whole: boolean;
  withChildren: boolean;
}

/** picked nodes that exist, expanded to their sub-trees when `withChildren`; nothing picked = every node, only gone ones picked = none */
export function scopeSeeds(nodes: TreeNode[], nodeIds: string[] | undefined, withChildren: boolean): ScopeSeeds {
  const have = new Set(nodes.map((n) => n.id));
  const asked = [...new Set((nodeIds ?? []).filter(Boolean))];
  if (asked.length === 0) return { seeds: nodes.map((n) => n.id), picked: [], missing: [], whole: true, withChildren };
  const picked = asked.filter((id) => have.has(id)), missing = asked.filter((id) => !have.has(id));
  const seeds = withChildren ? [...new Set(picked.flatMap((id) => subtreeIds(nodes, id)))] : picked;
  return { seeds, picked, missing, whole: false, withChildren };
}

/** every section that was asked about is gone: there is nothing to read, and the way on is hers to choose (another section, or the whole space) */
export const scopeLost = (s: { whole: boolean; picked: readonly string[] }): boolean => !s.whole && s.picked.length === 0;
export const SCOPE_LOST_FA = 'بخشی که این درخواست درباره‌اش بود دیگر نیست. بخش دیگری را انتخاب کن، یا «کل فضا» را بزن.';
/** stands for a section nothing can name any more, so a request about it is «gone» and never «everything» */
export const UNKNOWN_SECTION = 'section-gone';

/** the choice of sections in a few words, for the closed line of a window: «کل فضا», the one section's name, or how many */
export function pickedSaid(scope: ScopeSeeds, nodes: TreeNode[]): string {
  if (scope.whole) return 'کل فضا';
  if (scopeLost(scope)) return 'بخش حذف‌شده';
  return scope.picked.length === 1 ? labelOf(nodes, scope.picked[0], 'یک بخش') : `${formatNumber(scope.picked.length)} بخش انتخاب‌شده`;
}

/** descendants already included via a picked ancestor when `withChildren` is on (never the picked node itself) */
export function coveredDescendants(nodes: TreeNode[], picked: string[], withChildren: boolean): Set<string> {
  if (!withChildren || !picked.length) return new Set();
  const pickedSet = new Set(picked);
  const out = new Set<string>();
  for (const id of picked) {
    for (const sub of subtreeIds(nodes, id)) {
      if (sub !== id && !pickedSet.has(sub)) out.add(sub);
    }
  }
  return out;
}

/** toggle one section in a pack/request scope; with `withChildren` on, picking a parent drops its already-picked descendants. A choice made
 *  now replaces the sections that are gone */
export function togglePickedSection(nodes: TreeNode[], picked: string[], id: string, on: boolean, withChildren: boolean): string[] {
  picked = picked.filter((x) => nodes.some((n) => n.id === x));
  if (!on) return picked.filter((x) => x !== id);
  const drop = withChildren ? new Set(subtreeIds(nodes, id).filter((sub) => sub !== id)) : null;
  const base = drop ? picked.filter((x) => !drop.has(x)) : picked;
  return base.includes(id) ? base : [...base, id];
}

export interface Standing {
  origin: Origin;
  fromNodeId: string;
  overriddenBy?: string;
  /** read at one of the picked sections themselves (not only through a sub-section) */
  own: boolean;
}
const RANK: Record<Origin, number> = { own: 0, inherited: 1, global: 2, expired: 3, overridden: 4 };

/** the best standing of every live object over the seeds (in force iff its origin is own / inherited / global) */
export function standingOver(scope: ScopeSeeds, objects: ContextObject[], nodes: TreeNode[], relations: ContextRelationship[], now: Date | string | number): Map<string, Standing> {
  const out = new Map<string, Standing>();
  const pickedSet = new Set(scope.picked);
  for (const seed of scope.seeds) {
    for (const it of effectiveFor(seed, objects, nodes, relations, now)) {
      const cur = out.get(it.object.id);
      const own = !scope.whole && it.origin === 'own' && pickedSet.has(seed);
      if (!cur || RANK[it.origin] < RANK[cur.origin] || (RANK[it.origin] === RANK[cur.origin] && own && !cur.own)) {
        out.set(it.object.id, { origin: it.origin, fromNodeId: it.fromNodeId, ...(it.overriddenBy ? { overriddenBy: it.overriddenBy } : {}), own: own || (cur?.own ?? false) });
      } else if (own && !cur.own) cur.own = true;
    }
  }
  return out;
}

/** how an object relates to the picked sections: where it was written, in words the user knows */
export type Relation = 'global' | 'own' | 'above' | 'below' | 'whole';

/** the relation and the one place of the item it comes from: an item in more than one section (§۸۷) relates by its nearest place */
function relationAt(o: Pick<ContextObject, 'nodeId' | 'type' | 'reach' | 'alsoIn' | 'effectNodeIds'>, scope: ScopeSeeds, nodes: TreeNode[]): { relation: Relation; place: string } {
  if (reachOf(o) === 'global') return { relation: 'global', place: o.nodeId };
  if (scope.whole) return { relation: 'whole', place: o.nodeId };
  const places = effectPlacesOf(o);
  const own = places.find((p) => scope.picked.includes(p));
  if (own) return { relation: 'own', place: own };
  const above = places.find((x) => scope.picked.some((p) => ancestorIds(nodes, p).includes(x)));
  if (above) return { relation: 'above', place: above };
  return { relation: 'below', place: o.nodeId };
}

const label = (nodes: TreeNode[], id: string) => labelOf(nodes, id, id);

/** «از "برند"، همه‌جا» · «از بخش بالاتر ("برند")» · «مال "محصول"» · «از زیربخش "قیمت"» — one phrase, never a code */
export function fromText(o: Pick<ContextObject, 'nodeId' | 'type' | 'reach' | 'alsoIn' | 'effectNodeIds'>, scope: ScopeSeeds, nodes: TreeNode[]): string {
  const at = relationAt(o, scope, nodes);
  const name = label(nodes, at.place);
  switch (at.relation) {
    case 'global': return `از «${name}»، همه‌جا`;
    case 'own': return `مال «${name}»`;
    case 'above': return `از بخش بالاتر («${name}»)`;
    case 'below': return `از زیربخش «${name}»`;
    default: return `در «${name}»`;
  }
}

/** why a thing is left out, one sentence */
export type LeftReason = 'removed' | 'unchosen' | 'scope' | 'child' | 'expired' | 'overridden' | 'facet' | 'status' | 'assumption' | 'budget' | 'unranked' | 'kind';
export const LEFT_REASON_FA: Record<LeftReason, string> = {
  removed: 'برداشتی',
  scope: 'از بخش‌های دیگر',
  child: 'در زیربخشی که انتخاب نشد',
  expired: 'اعتبارش گذشته',
  overridden: 'در این بخش به کار نمی‌رود (کنار گذاشته شده)',
  facet: 'این برچسب را ندارد',
  status: 'تأییدنشده؛ تیکش نخورده',
  assumption: 'فرض است؛ تیکش نخورده',
  budget: 'جا نشد',
  unchosen: 'انتخابش نکردی',
  unranked: 'به درخواست ربطی پیدا نشد',
  kind: 'برای این نوع کار نمی‌آید',
};

/** it sits in a subsection of a picked section, not in a picked section itself (the request and the saved pack both ask here) */
export const inPickedSub = (scope: Pick<ScopeSeeds, 'picked'>, nodes: TreeNode[], o: Pick<ContextObject, 'nodeId' | 'alsoIn' | 'effectNodeIds'>): boolean =>
  effectPlacesOf(o).some((at) => scope.picked.some((p) => p !== at && subtreeIds(nodes, p).includes(at)));

/** the sentence for one skipped object (it names the node, the exception or the way to bring it in) */
export function leftWhy(reason: LeftReason, o: Pick<ContextObject, 'nodeId' | 'type' | 'reach' | 'validUntil' | 'alsoIn' | 'effectNodeIds'>, nodes: TreeNode[], extra?: { overriddenByTitle?: string }): string {
  const name = label(nodes, effectPlacesOf(o)[0] ?? o.nodeId);
  switch (reason) {
    case 'scope': return o.type === 'Constraint' ? `خط قرمز فقط ${reachWhere(o, nodes)} به کار می‌رود` : `مال «${name}» است و به بخش‌های انتخاب‌شده نمی‌رسد`;
    case 'child': return `در زیربخش «${name}» است؛ «با زیربخش‌ها» را روشن کن یا خودش را تیک بزن`;
    case 'expired': return o.validUntil ? `تا ${formatJalaliDate(o.validUntil)} معتبر بود` : 'اعتبارش گذشته';
    case 'overridden': return extra?.overriddenByTitle ? `«${extra.overriddenByTitle}» آن را در این بخش کنار گذاشته` : 'در این بخش کنار گذاشته شده';
    default: return LEFT_REASON_FA[reason];
  }
}

/** where an item applies, as a phrase: «همه‌جا» · «در «فروش» و زیربخش‌هایش» · «…، جز در «عمده»» (`except`: exceptionsOf's sections) */
export function reachWhere(o: Pick<ContextObject, 'nodeId' | 'type' | 'reach' | 'alsoIn' | 'effectNodeIds'>, nodes: TreeNode[], except: string[] = []): string {
  return saidText(whereSaid(o, nodes, except));
}
function whereSaid(o: Pick<ContextObject, 'nodeId' | 'type' | 'reach' | 'alsoIn' | 'effectNodeIds'>, nodes: TreeNode[], except: string[], verb = ''): Said {
  const names = effectPlacesOf(o).filter((p) => nodes.some((n) => n.id === p)).map((p) => label(nodes, p));
  if (!names.length && reachOf(o) !== 'global') return ['در هیچ بخشی', verb ? ' به کار نمی‌رود' : ''];
  const off = [...new Set(except)].map((id) => label(nodes, id));
  return [
    ...(reachOf(o) === 'global' ? ['همه‌جا'] : ['در ', { names }, names.length > 1 ? ' و زیربخش‌هایشان' : ' و زیربخش‌هایش']),
    verb,
    ...(off.length ? ['، جز در ', { names: off }] : []),
  ];
}

/** where an item applies, said under its reach in the form: the sub-sections always, and by name where it was set aside (decisions §۱۲۸) */
export function reachSaid(o: Pick<ContextObject, 'nodeId' | 'type' | 'reach' | 'alsoIn' | 'effectNodeIds'>, nodes: TreeNode[], except: string[] = []): Said {
  return [...whereSaid(o, nodes, except, ' به کار می‌رود'), '.'];
}

/**
 * «درخواست برای ابزار دیگر» → «فکرهای باز»: the open thoughts she can add, by the SAME scope as the knowledge (with
 * «زیربخش‌هایشان هم بیایند» a sub-section's thoughts too), plus the ones already chosen. A working assumption is left out
 * unless chosen: it already goes in its own labelled «فرض» part of the text, and a second copy as a thought said it twice.
 */
export function addableThoughts<T extends { id?: string; status?: string; nodeId: string; workingSince?: string }>(thoughts: T[], nodes: TreeNode[], scopes: string[], withChildren: boolean, chosen: string[]): T[] {
  const scope = scopeSeeds(nodes, scopes, withChildren);
  const inScope = new Set(scope.seeds);
  return thoughts.filter((t) => !!t.id && t.status !== 'resolved' && (chosen.includes(t.id) || (!t.workingSince && (!scopes.length || inScope.has(t.nodeId)))));
}

/**
 * A saved request as a starting point: its line replaces the request line only when it has one. Without one, a line she
 * typed stays; the line the previous saved request put there (`applied`) goes, so a switch never mixes two requests.
 */
export function requestAfterPack(current: string, applied: string | null, template: string | undefined): string {
  if (template?.trim()) return template;
  return applied !== null && current === applied ? '' : current;
}

/** what a starting point gives a request: a ready request, a saved one, or nothing («از صفر») */
export interface StartOption { kind?: RequestKind; line?: string; scopes: string[]; withChildren?: boolean; facets?: string[] }
export interface StartState { kind: RequestKind; request: string; scopes: string[]; withChildren: boolean; facets: string[]; applied: string | null }

/**
 * Every «شروع از» choice through ONE rule, «از صفر» included (`option` null): the choice sets the whole starting state, so the form
 * always matches what the menu says. «از صفر» goes back to where the dialog opened (`base`: its kind and sections) and takes away the
 * line a starting point put there; a line she typed herself stays (requestAfterPack). `applied` is the line the field holds that she
 * did not type: the dialog starts it from the line it was opened with, so a later switch clears that one too. A section that is gone stays
 * in `scopes`: the window says so, instead of quietly asking about everything.
 */
export function startState(option: StartOption | null, current: string, applied: string | null, base: { kind: RequestKind; scopes: string[] }): StartState {
  if (!option) return { kind: base.kind, request: requestAfterPack(current, applied, undefined), scopes: base.scopes, withChildren: true, facets: [], applied: null };
  const request = requestAfterPack(current, applied, option.line);
  return {
    kind: option.kind ?? base.kind, request, scopes: option.scopes,
    withChildren: option.withChildren !== false, facets: option.facets ?? [], applied: option.line?.trim() ? option.line : null,
  };
}

/** what an approval sets aside, and where: «با تأیید این، خط قرمز «بدون تخفیف» در «عمده» …». The kind is said, once for the items of one
 *  kind, because it is what makes her stop (§۱۳۴) */
export function asideSaid(aside: Array<Pick<ContextObject, 'type' | 'title'>>, nodeLabel: string): Said {
  const groups = [...new Set([...KIND_ORDER, ...aside.map((x) => x.type)])].map((type) => ({ type, names: aside.filter((x) => x.type === type).map((x) => x.title) })).filter((g) => g.names.length);
  return ['با تأیید این، ', ...groups.flatMap((g, i): Said => [`${i ? ' و ' : ''}${kindWord(g.type)} `, { names: g.names }]), ` در «${nodeLabel}» و زیربخش‌هایش دیگر به کار نمی‌رود.`];
}
