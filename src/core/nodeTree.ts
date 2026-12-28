/**
 * Rules of the tree. THE TREE IS DATA: no node is locked and no node id is known to the code (the five nodes of the default
 * start are an ordinary starting point, see startTemplate.ts). What stays:
 *  - every piece of knowledge lives in some node, so there is always at least one root (the last one is not deleted)
 *  - a node with content is deleted only after the content moves somewhere (default: its parent; a root → another root)
 *  - a node never moves under itself
 * Pure functions: the server enforces them, the UI uses the same functions to explain why an action is disabled.
 */

import type { ContextObject, Note, TreeNode } from '../types';

export const byOrder = (a: TreeNode, b: TreeNode) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id);

export const childrenOf = (nodes: TreeNode[], parentId: string | undefined): TreeNode[] =>
  nodes.filter((n) => (n.parentId ?? undefined) === parentId).sort(byOrder);

/** the node itself + every descendant (the «scope» of a node chat) */
export function subtreeIds(nodes: TreeNode[], id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (cur: string) => {
    if (seen.has(cur)) return;
    seen.add(cur);
    out.push(cur);
    for (const c of childrenOf(nodes, cur)) walk(c.id);
  };
  if (nodes.some((n) => n.id === id)) walk(id);
  return out;
}

/** node → root chain, node first. Cycle-safe. */
/** where a section stands in the tree: its id, then its parents up to the root («pricing<offer<business»). Same id + same parents =
 *  same place; it is what an output's lineage keeps (UsedContextRef.place) */
export const placeOf = (nodes: TreeNode[], id: string): string => ancestorIds(nodes, id).join('<') || id;

export function ancestorIds(nodes: TreeNode[], id: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let cur = nodes.find((n) => n.id === id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur.id);
    cur = cur.parentId ? nodes.find((n) => n.id === cur!.parentId) : undefined;
  }
  return out;
}

/** the parents of a node, nearest first, root last (the node itself is not in it). Stops at a node it has already seen or at a parent
 *  that is not in `byId`, so a loop or a dangling parent in the data ends the walk instead of hanging it. */
export function parentChain(byId: Map<string, TreeNode>, node: TreeNode): TreeNode[] {
  const out: TreeNode[] = [];
  const seen = new Set<string>([node.id]);
  for (let p = node.parentId ? byId.get(node.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

export type Check = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Check => ({ ok: false, reason });

export function canRename(nodes: TreeNode[], id: string, label: string): Check {
  if (!nodes.some((n) => n.id === id)) return no('این بخش وجود ندارد.');
  if (!label.trim()) return no('نام بخش نمی‌تواند خالی باشد.');
  return { ok: true };
}

export function canCreateUnder(nodes: TreeNode[], parentId: string, label: string): Check {
  if (!nodes.some((n) => n.id === parentId)) return no('بخش والد وجود ندارد.');
  if (!label.trim()) return no('نام بخش نمی‌تواند خالی باشد.');
  return { ok: true };
}

/** the value of the «سطح اصلی» choice in a picker; the API and the core use '' for «no parent» */
export const ROOT_TARGET = '__root';

/** `newParentId === ''` = the top level (a main section). A node moves under any node that is not itself or inside itself. */
export function canMove(nodes: TreeNode[], id: string, newParentId: string): Check {
  const node = nodes.find((n) => n.id === id);
  if (!node) return no('این بخش وجود ندارد.');
  if (!newParentId) return { ok: true };
  if (!nodes.some((n) => n.id === newParentId)) return no('مقصد وجود ندارد.');
  if (subtreeIds(nodes, id).includes(newParentId)) return no('بخش را نمی‌شود زیر خودش یا زیربخش‌هایش گذاشت.');
  return { ok: true };
}

/** the quick moves of the node menu: where each one would put the node (undefined = not possible now). '' = the top level */
export function quickMoves(nodes: TreeNode[], id: string): { up?: number; down?: number; outdent?: { parentId: string }; indent?: { parentId: string } } {
  const node = nodes.find((n) => n.id === id);
  if (!node) return {};
  const sibs = childrenOf(nodes, node.parentId ?? undefined);
  const at = sibs.findIndex((n) => n.id === id);
  const prev = sibs[at - 1];
  const parent = node.parentId ? nodes.find((n) => n.id === node.parentId) : undefined;
  return {
    ...(at > 0 ? { up: at - 1 } : {}),
    ...(at >= 0 && at < sibs.length - 1 ? { down: at + 1 } : {}),
    ...(parent ? { outdent: { parentId: parent.parentId ?? '' } } : {}),
    ...(prev ? { indent: { parentId: prev.id } } : {}),
  };
}

export interface NodeContent {
  objects: number;
  notes: number;
  thoughts: number;
  /** files added to this node */
  files: number;
  children: number;
}

export function contentOf(nodes: TreeNode[], id: string, objects: Pick<ContextObject, 'nodeId'>[], notes: Pick<Note, 'nodeId'>[], files: Array<{ nodeId?: string }> = [], thoughts: Array<{ nodeId: string }> = []): NodeContent {
  return {
    files: files.filter((f) => f.nodeId === id).length,
    objects: objects.filter((o) => o.nodeId === id).length,
    notes: notes.filter((n) => n.nodeId === id).length,
    thoughts: thoughts.filter((t) => t.nodeId === id).length,
    children: nodes.filter((n) => n.parentId === id).length,
  };
}

export type DeleteCheck = Check | { ok: false; reason: string; needsTransfer: true; content: NodeContent };

/** Delete only when empty; otherwise the caller must pass `transferTo` (all content, including Thoughts, moves there). */
export function canDelete(
  nodes: TreeNode[],
  id: string,
  objects: Pick<ContextObject, 'nodeId'>[],
  notes: Pick<Note, 'nodeId'>[],
  transferTo?: string,
  files: Array<{ nodeId?: string }> = [],
  thoughts: Array<{ nodeId: string }> = [],
): DeleteCheck {
  const node = nodes.find((n) => n.id === id);
  if (!node) return no('این بخش وجود ندارد.');
  if (!node.parentId && nodes.filter((n) => !n.parentId).length <= 1) return no('این آخرین بخش اصلی است؛ موردها باید جایی بمانند. اول یک بخش دیگر بساز.');
  const content = contentOf(nodes, id, objects, notes, files, thoughts);
  const empty = content.objects + content.notes + content.thoughts + content.files + content.children === 0;
  if (empty) return { ok: true };
  if (!transferTo) return { ok: false, reason: 'این بخش خالی نیست؛ محتوایش را به بخش دیگری ببر.', needsTransfer: true, content };
  if (!nodes.some((n) => n.id === transferTo)) return no('بخش مقصد وجود ندارد.');
  if (subtreeIds(nodes, id).includes(transferTo)) return no('مقصد نمی‌تواند خودِ بخش یا زیربخش‌هایش باشد.');
  return { ok: true };
}

export const nextOrder = (nodes: TreeNode[], parentId: string | undefined): number =>
  childrenOf(nodes, parentId).reduce((m, n) => Math.max(m, (n.order ?? 0) + 1), 0);

/** Re-number siblings so that `id` sits at `index` (0-based). Returns the new order for every sibling. */
export function reorderSiblings(nodes: TreeNode[], parentId: string | undefined, id: string, index: number): Array<{ id: string; order: number }> {
  const sibs = childrenOf(nodes, parentId).filter((n) => n.id !== id);
  const at = Math.max(0, Math.min(index, sibs.length));
  const ids = [...sibs.slice(0, at).map((n) => n.id), id, ...sibs.slice(at).map((n) => n.id)];
  return ids.map((x, i) => ({ id: x, order: i }));
}

/** Build the same candidate tree used by a committed move; descendants stay attached through their parent links. */
export function movedNodeTree(nodes: TreeNode[], id: string, parentId: string, index?: number): TreeNode[] {
  const to = parentId || undefined;
  const moved = nodes.map((n) => (n.id === id ? { ...n, parentId: to } : n));
  const orders = new Map(reorderSiblings(moved, to, id, index ?? nextOrder(nodes, to)).map((item) => [item.id, item.order]));
  return moved.map((n) => ({ ...n, ...(orders.has(n.id) ? { order: orders.get(n.id)! } : {}) }));
}

/**
 * the indent before a section's name in a native picker (<select> cannot pad its options): two em-spaces per level and one dash,
 * so each level steps in by the same, clearly visible amount; a dash per level («— — ») read as one flat column (decisions §۳۵)
 */
/** what a history line says for a section that no longer exists (never its raw id) */
export const DELETED_SECTION = 'بخش حذف‌شده';

/** the name of a section by its id (the one place this lookup lives); `fallback` when the section is gone */
export const labelOf = (nodes: Pick<TreeNode, 'id' | 'label'>[], id: string | null | undefined, fallback = ''): string => nodes.find((n) => n.id === id)?.label ?? fallback;

export const treeIndent = (depth: number): string => (depth > 0 ? `${'\u2003'.repeat(2 * depth - 1)}– ` : '');

/** flattened for pickers: depth-first with depth */
export function flatten(nodes: TreeNode[]): Array<{ node: TreeNode; depth: number }> {
  const out: Array<{ node: TreeNode; depth: number }> = [];
  const seen = new Set<string>(); // two nodes with one id (a bad import) must not walk the same branch twice, or forever
  const walk = (parentId: string | undefined, depth: number) => {
    for (const n of childrenOf(nodes, parentId)) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push({ node: n, depth });
      walk(n.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/**
 * Where something with no place of its own goes (a note, a file, an extracted piece of knowledge, an answer to a Gap):
 * the first root of the tree, by order. It is an ordinary node — rename it, move it, delete it — nothing knows its id.
 * '' only when the workspace has no node at all (a brand-new, still empty one).
 */
export function defaultNodeId(nodes: TreeNode[]): string {
  return childrenOf(nodes, undefined)[0]?.id ?? nodes.slice().sort(byOrder)[0]?.id ?? '';
}

/** `hint` when that node exists, otherwise the default place (a template's or a spec item's `nodeId` is only a hint) */
export const resolveNodeId = (nodes: TreeNode[], hint: string | undefined | null): string => (hint && nodes.some((n) => n.id === hint) ? hint : defaultNodeId(nodes));

/** the node ids in tree order (depth first, siblings by `order`): the order knowledge is laid out for an AI */
export const treeOrder = (nodes: TreeNode[]): string[] => flatten(nodes).map((x) => x.node.id);

/** where the content of a node about to be deleted goes by default: its parent; a root → the next other root; none when it is the last root */
export function defaultTransferTarget(nodes: TreeNode[], id: string): string | undefined {
  const node = nodes.find((n) => n.id === id);
  if (!node) return undefined;
  if (node.parentId && nodes.some((n) => n.id === node.parentId)) return node.parentId;
  return childrenOf(nodes, undefined).find((n) => n.id !== id)?.id;
}

/**
 * The level a person thinks in (decisions §۵۳ ۷). A tree with ONE root that has children (the work tree «کسب‌وکار») is a wrapper:
 * its children are the main sections. With several roots (the personal tree) the roots are. One rule for every place that shows
 * «the main sections»: the sidebar under «حقیقت», the document's tabs, the structure's «فهرست» and scrubber, the overview's rows.
 * Before, the outline and the overview counted from the wrapper, so in a one-root space the scrubber had 3 parts and did not show
 * at all, and the overview spent one of its two row levels on the wrapper.
 */
export function primaryDepth(nodes: TreeNode[]): 0 | 1 {
  const roots = childrenOf(nodes, undefined);
  return roots.length === 1 && childrenOf(nodes, roots[0].id).length > 0 ? 1 : 0;
}
export function primarySections(nodes: TreeNode[]): TreeNode[] {
  const roots = childrenOf(nodes, undefined);
  return primaryDepth(nodes) === 1 ? childrenOf(nodes, roots[0].id) : roots;
}

/** the labels from the main level down to a section (the wrapper root is not named): «محصول و خدمت › اشتراک ماهانه» */
export function sectionPath(nodes: TreeNode[], id: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const path: TreeNode[] = [];
  for (let cur = byId.get(id), n = 0; cur && n < 64; cur = cur.parentId ? byId.get(cur.parentId) : undefined, n++) path.unshift(cur);
  return path.slice(Math.min(primaryDepth(nodes), Math.max(0, path.length - 1))).map((n) => n.label);
}

/** does a document of these sections need their numbers? Only when one of them sits inside a main section: a flat list of
 *  sections says its order by itself, and numbers would only weigh it down (§۱۳۰) */
export const needsNumbers = (nodes: TreeNode[], printed: string[]): boolean => printed.some((id) => sectionPath(nodes, id).length > 1);

/** each section's number, as «ساختار» writes it (۱.۲.۱.): its place among its sisters, after its parent's (decisions §۱۳۰) */
export function sectionNumbers(nodes: TreeNode[], format: (n: number) => string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (list: TreeNode[], above: string) => list.forEach((n, i) => {
    if (out.has(n.id)) return;
    const own = `${above}${format(i + 1)}.`;
    out.set(n.id, own);
    walk(childrenOf(nodes, n.id), own);
  });
  walk(childrenOf(nodes, undefined), '');
  return out;
}
