/**
 * What is empty, only where the answer is in the structure she made or picked (decisions §۱۲۹): a section nothing sits in, a heading
 * nothing is written under. It never says what she should have: that would be read out of her words, or out of a list nobody asked for.
 * An empty place is a fact, not a fault, so it is said once, where it matters, and quietly. Pure.
 */
import type { ContextObject, TreeNode } from '../types';
import { isActiveContext } from './contextStatus';
import { placesOf } from './effectiveContext';
import { subtreeIds } from './nodeTree';
import type { ScopeSeeds } from './packScope';
import { FENCE_LINE } from './lineShape';

/**
 * The sections of a request that hold nothing of «مبنا»: the picked ones (with their sub-sections when those are read too), or for the
 * whole space its topmost empty branches. A section whose items stay out of the text (not confirmed, past their date) is NOT empty: the
 * request lists each of those with its reason.
 */
export function emptySections(scope: ScopeSeeds, objects: readonly ContextObject[], nodes: TreeNode[]): string[] {
  const held = new Set(objects.filter((o) => isActiveContext(o) && !o.sample).flatMap((o) => placesOf(o)));
  const empty = (id: string) => (scope.whole || scope.withChildren ? subtreeIds(nodes, id) : [id]).every((n) => !held.has(n));
  if (!scope.whole) return scope.picked.filter(empty);
  const parent = new Map(nodes.map((n) => [n.id, n.parentId]));
  return nodes.filter((n) => empty(n.id) && !(n.parentId && parent.has(n.parentId) && empty(n.parentId))).map((n) => n.id);
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
const RULE = /^\s*(?:[-*_]\s*){3,}$/;

/**
 * Headings with nothing under them: the next thing in the text is a heading of the same or a higher level, or the end. A heading over
 * sub-headings is not empty. The heading a text opens with may be its title, which nobody writes under, so it is never named.
 */
export function emptyHeadings(markdown: string): string[] {
  const out: string[] = [];
  let open: { level: number; name: string; first: boolean } | null = null;
  let any = false, fenced = false;
  const close = () => { if (open && open.name && !open.first) out.push(open.name); open = null; };
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) continue;
    if (FENCE_LINE.test(line)) { fenced = !fenced; open = null; any = true; continue; }
    const h = fenced ? null : HEADING.exec(line);
    if (h) {
      const now = open as { level: number } | null;
      if (now && h[1].length > now.level) open = null; else close();
      open = { level: h[1].length, name: h[2].replace(/[*_`]/g, '').trim(), first: !any };
      any = true;
    } else if (fenced || !RULE.test(line)) { open = null; any = true; }
  }
  close();
  return out;
}
