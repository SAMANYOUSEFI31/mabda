/**
 * «دامنهٔ اثر»: where does ONE piece of knowledge reach, and what changes if its home moves (to another section, or to
 * «همه‌جا»)? Said BEFORE it is confirmed, in the same spirit as `moveEffect`. The object is simulated as Confirmed so a
 * proposal also shows what it WOULD reach. The exceptions on it count: a section that set it aside does not get it (§۱۳۴). Pure.
 */

import { saidText } from './said';
import type { Said } from './said';
import type { ContextObject, ContextRelationship, TreeNode } from '../types';
import { isActiveContext } from './contextStatus';
import { effectPlacesOf, effectiveFor, inForce } from './effectiveContext';
import { governingRedLines } from './governingRedLines';
import { labelOf } from './nodeTree';

export type ScopeTarget = { kind: 'global' } | { kind: 'node'; nodeId: string };
/** `said`: the sentence with its names whole (core/said.ts); `sentence` the same in plain text */
export interface ScopeEffect { gained: string[]; lost: string[]; said: Said; sentence: string }

type When = Date | string | number;
/** the sections one item is read in, by the one rule (effectiveFor): with whatever sets it aside in `objects`, since a relation needs both its ends */
function sectionsOf(o: ContextObject, objects: ContextObject[], nodes: TreeNode[], rels: ContextRelationship[], now: When): Set<string> {
  const by = new Set(rels.filter((r) => r.type === 'overrides' && r.targetId === o.id).map((r) => r.sourceId));
  const list = [{ ...o, status: 'Confirmed' as const, sample: false }, ...(by.size ? objects.filter((x) => by.has(x.id) && x.id !== o.id) : [])];
  return new Set(nodes.filter((n) => inForce(effectiveFor(n.id, list, nodes, rels, now)).some((i) => i.object.id === o.id)).map((n) => n.id));
}

export function scopeEffect(nodes: TreeNode[], rels: ContextRelationship[], objects: ContextObject[], o: ContextObject, target: ScopeTarget, now: When): ScopeEffect {
  const next: ContextObject = target.kind === 'global' ? { ...o, reach: 'global', effectNodeIds: effectPlacesOf(o) } : { ...o, reach: 'position', effectNodeIds: [target.nodeId] };
  const gained: string[] = [], lost: string[] = [];
  const was = o.status === 'Proposed' ? new Set<string>() : sectionsOf(o, objects, nodes, rels, now);
  const will = sectionsOf(next, objects, nodes, rels, now);
  for (const n of nodes) if (!was.has(n.id) && will.has(n.id)) gained.push(n.label); else if (was.has(n.id) && !will.has(n.id)) lost.push(n.label);
  const said: Said = !gained.length && !lost.length ? ['دامنهٔ اثر عوض نمی‌شود.'] : [
    ...(gained.length ? ['این بخش‌ها آن را می‌گیرند: ', { names: gained }, lost.length ? '. ' : '.'] : []),
    ...(lost.length ? ['این بخش‌ها از دست می‌دهند: ', { names: lost }, '.'] : []),
  ];
  return { gained, lost, said, sentence: saidText(said) };
}

/**
 * What changes when one or several items go to another section (decisions §۱۱۳), said BEFORE it is saved: the red lines that begin or
 * stop to hold for them, and the other sections that begin or stop to get them. The two ends themselves are what she chose, so they
 * are not news; nothing else changed = no sentence. Each item keeps its own reach. No output becomes stale by a move: a place is not
 * part of an item's version. An item that sets another aside takes that with it: where the other one stops and starts to hold is said too
 * (§۱۳۴). One answer for the item's form and for several rows of the table.
 */
export function itemsMoveEffect(items: ContextObject[], to: string, objects: ContextObject[], nodes: TreeNode[], rels: ContextRelationship[], now: When): { redLines: Said[]; reach: Said[] } {
  const going = items.filter((o) => o.nodeId !== to && !o.sample);
  const ids = new Set(going.map((o) => o.id));
  const after = objects.map((o) => (ids.has(o.id) ? { ...o, nodeId: to, effectNodeIds: effectPlacesOf(o) } : o));
  const one = items.length === 1;
  const begin = new Map<string, { line: ContextObject; on: string[] }>(), stop: typeof begin = new Map();
  const gains = new Map<string, { sections: string[]; of: string[] }>(), losses: typeof gains = new Map();
  const put = (m: typeof gains, sections: string[], title: string) => {
    if (!sections.length) return;
    const e = m.get(sections.join()) ?? { sections, of: [] };
    e.of.push(title); m.set(sections.join(), e);
  };
  for (const o of going) {
    const next: ContextObject = { ...o, nodeId: to, effectNodeIds: effectPlacesOf(o) };
    if (o.type !== 'Constraint') {
      const lines = (item: ContextObject, list: ContextObject[]) => new Map(governingRedLines(effectPlacesOf(item), list, nodes, rels, now, o.id).map((i) => [i.object.id, i.object]));
      const was = lines(o, objects), will = lines(next, after);
      const note = (m: typeof begin, line: ContextObject) => { const e = m.get(line.id) ?? { line, on: [] }; e.on.push(o.title); m.set(line.id, e); };
      for (const [id, l] of will) if (!was.has(id)) note(begin, l);
      for (const [id, l] of was) if (!will.has(id)) note(stop, l);
    }
    const others = nodes.filter((n) => n.id !== to && n.id !== o.nodeId);
    const was = sectionsOf(o, objects, nodes, rels, now), will = sectionsOf(next, after, nodes, rels, now);
    put(gains, others.filter((n) => !was.has(n.id) && will.has(n.id)).map((n) => n.id), o.title);
    put(losses, others.filter((n) => was.has(n.id) && !will.has(n.id)).map((n) => n.id), o.title);
  }
  // what the going items set aside, and stays where it is
  const targets = new Set(rels.filter((r) => r.type === 'overrides' && ids.has(r.sourceId) && !ids.has(r.targetId)).map((r) => r.targetId));
  const asides = objects.filter((t) => targets.has(t.id) && isActiveContext(t)).map((t) => {
    const was = sectionsOf(t, objects, nodes, rels, now), will = sectionsOf(t, after, nodes, rels, now);
    return { t, off: nodes.filter((n) => was.has(n.id) && !will.has(n.id)).map((n) => n.id), on: nodes.filter((n) => !was.has(n.id) && will.has(n.id)).map((n) => n.id) };
  });
  const names = (sections: string[]) => ({ names: sections.map((id) => labelOf(nodes, id, id)) });
  // one item is «این»: its name is already in front of her; of several, the ones it is true of are named, or «همه» when it is
  // every one she chose (one that was already there is not among them)
  const on = (of: string[]): Said => (one ? ['این'] : of.length === items.length ? ['همهٔ این‌ها'] : [{ names: of }]);
  const asideSaid = (line: boolean): Said[] => asides.filter(({ t }) => (t.type === 'Constraint') === line).flatMap(({ t, off, on: back }): Said[] => {
    const head = `${line ? 'خط قرمز ' : ''}«${t.title}» از این پس در `;
    return [...(off.length ? [[head, names(off), ' به کار نمی‌رود.']] : []), ...(back.length ? [[head, names(back), ' هم به کار می‌رود.']] : [])];
  });
  return { redLines: [
    ...[...begin.values()].map((e): Said => [`خط قرمز «${e.line.title}» از این پس بر `, ...on(e.on), ' هم حاکم است.']),
    ...[...stop.values()].map((e): Said => [`خط قرمز «${e.line.title}» دیگر بر `, ...on(e.on), ' حاکم نیست.']),
    ...asideSaid(true),
  ], reach: [
    ...[...gains.values()].map((e): Said => [...on(e.of), ' از این پس به ', names(e.sections), ' هم می‌رسد.']),
    ...[...losses.values()].map((e): Said => [...on(e.of), ' دیگر به ', names(e.sections), ' نمی‌رسد.']),
    ...asideSaid(false),
  ] };
}
