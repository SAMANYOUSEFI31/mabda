/**
 * Removal, said BEFORE it is done (docs/current/product/removal.md). Pure.
 *
 *  · nodeRemovalPlan — what a node delete does to the tree and to what reaches whom, for BOTH modes:
 *      «move»    the node goes; its knowledge, notes, Thoughts and files and its direct sub-sections go to a target (default: its parent)
 *      «archive» the node and its whole branch go; the branch's knowledge is ARCHIVED; notes, Thoughts and files go to the target
 *  · permanent delete — the words to look for (so «also found in …» can be listed) and how to scrub a line out of a note
 */

import { latinDigits, persianKeys } from './persianFold';
import { nowDate } from './clock';
import { saidText } from './said';
import type { Said } from './said';
import { formatNumber } from '../ui/format';
import type { ContextObject, ContextRelationship, Note, Thought, TreeNode } from '../types';
import { effectAfterRemoval, effectiveFor, inForce, reachOf } from './effectiveContext';
import { canDelete, defaultTransferTarget, flatten, subtreeIds , labelOf } from './nodeTree';
import type { NodeContent } from './nodeTree';
import { isActiveContext } from './contextStatus';
import { kindWord } from './kinds';

export type RemovalMode = 'move' | 'archive';

export interface TreePreviewRow { id: string; label: string; depth: number; state: 'kept' | 'removed' | 'moved'; /** where a section ends up when it moves (its new parent) */ to?: string }
export interface RemovalEffect {
  /** every item whose effect pointed at a section that goes, with the sections it applies in after (§۱۹۵); the server writes exactly these */
  moves: Array<{ id: string; to: string[] }>;
  /** how many of her items the move changes, and from where to where; absent when none */
  moved?: string;
  lost: Array<{ object: ContextObject; nodes: string[] }>;
  gained: Array<{ object: ContextObject; nodes: string[] }>;
  /** its sentences with the names whole (core/said.ts); `sentences` the same in plain text */
  said: Said[];
  sentences: string[];
}
export interface NodeRemovalPlan {
  ok: boolean;
  reason?: string;
  mode: RemovalMode;
  /** the section the content goes to (absent when the branch is empty) */
  target?: string;
  /** sections that disappear: the node (move) or the whole branch (archive) */
  removed: string[];
  tree: TreePreviewRow[];
  counts: NodeContent & { archived: number; branchNodes: number };
  effect: RemovalEffect;
}

const isLive = (o: ContextObject) => isActiveContext(o) && !o.sample;

export function nodeRemovalPlan(input: {
  nodes: TreeNode[]; objects: ContextObject[]; notes: Pick<Note, 'nodeId'>[]; files?: Array<{ nodeId?: string }>; relationships?: ContextRelationship[];
  thoughts?: Pick<Thought, 'nodeId'>[];
  id: string; mode?: RemovalMode; transferTo?: string; now?: Date;
}): NodeRemovalPlan {
  const { nodes, objects, id } = input;
  const mode = input.mode ?? 'move';
  const files = input.files ?? [];
  const thoughts = input.thoughts ?? [];
  const rels = input.relationships ?? [];
  const now = input.now ?? nowDate();
  const label = (nid: string) => labelOf(nodes, nid, nid);
  const branch = subtreeIds(nodes, id);
  const removed = mode === 'archive' ? branch : [id];
  const inBranch = new Set(branch);
  const here = nodes.find((n) => n.id === id);
  const direct = { objects: objects.filter((o) => o.nodeId === id && !o.sample).length, notes: input.notes.filter((n) => n.nodeId === id).length, thoughts: thoughts.filter((t) => t.nodeId === id).length, files: files.filter((f) => f.nodeId === id).length, children: nodes.filter((n) => n.parentId === id).length };
  const branchObjects = objects.filter((o) => inBranch.has(o.nodeId) && isLive(o));
  const empty0 = { objects: 0, notes: 0, thoughts: 0, files: 0, children: 0, archived: 0, branchNodes: branch.length };
  const fail = (reason: string): NodeRemovalPlan => ({ ok: false, reason, mode, removed, tree: [], counts: { ...empty0 }, effect: { moves: [], lost: [], gained: [], said: [], sentences: [] } });
  if (!here) return fail('این بخش وجود ندارد.');
  const target = input.transferTo ?? defaultTransferTarget(nodes, id);
  // a branch with content needs somewhere to put notes, Thoughts, files, and knowledge (move), or raw material and files (archive).
  const archivedCount = mode === 'archive' ? branchObjects.length : 0;
  const notesFiles = (mode === 'archive'
    ? { notes: input.notes.filter((n) => inBranch.has(n.nodeId)).length, thoughts: thoughts.filter((t) => inBranch.has(t.nodeId)).length, files: files.filter((f) => f.nodeId && inBranch.has(f.nodeId)).length }
    : { notes: direct.notes, thoughts: direct.thoughts, files: direct.files });
  const needsPlace = mode === 'archive' ? notesFiles.notes + notesFiles.thoughts + notesFiles.files > 0 : direct.objects + direct.notes + direct.thoughts + direct.files + direct.children > 0;
  if (mode === 'move') {
    const check = canDelete(nodes, id, objects.filter((o) => !o.sample), input.notes, needsPlace ? target : undefined, files, thoughts);
    if (!check.ok) return fail(check.reason);
  } else {
    // The branch's knowledge stays archived; its raw material, Thoughts and files need a home.
    if (!here.parentId && nodes.filter((n) => !n.parentId).length <= 1) return fail('این آخرین بخش اصلی است؛ موردها باید جایی بمانند. اول یک بخش دیگر بساز.');
    if (target && (!nodes.some((n) => n.id === target) || inBranch.has(target))) return fail(inBranch.has(target) ? 'مقصد نمی‌تواند خودِ بخش یا زیربخش‌هایش باشد.' : 'بخش مقصد وجود ندارد.');
  }
  if (needsPlace && !target) return fail('این بخش خالی نیست؛ محتوایش باید به جایی برود.');

  // — the tree after —
  const parentOf = (n: TreeNode): string | undefined => (mode === 'move' && n.parentId === id ? target : n.parentId);
  const after = nodes.filter((n) => !removed.includes(n.id)).map((n) => ({ ...n, parentId: parentOf(n) }));
  const preview: TreePreviewRow[] = [];
  const beforeFlat = flatten(nodes);
  const afterDepth = new Map(flatten(after).map((x) => [x.node.id, x.depth]));
  const movedIds = new Set(mode === 'move' ? nodes.filter((n) => n.parentId === id).map((n) => n.id) : []);
  for (const { node, depth } of beforeFlat) {
    if (removed.includes(node.id)) { preview.push({ id: node.id, label: node.label, depth, state: 'removed' }); continue; }
    if (movedIds.has(node.id)) { preview.push({ id: node.id, label: node.label, depth: afterDepth.get(node.id) ?? depth, state: 'moved', ...(target ? { to: label(target) } : {}) }); continue; }
    preview.push({ id: node.id, label: node.label, depth: afterDepth.get(node.id) ?? depth, state: 'kept' });
  }

  // — what reaches whom, before and after (approved, live knowledge only) —
  const truthBefore = objects.filter((o) => o.status === 'Confirmed' && !o.sample);
  // the effect goes where the content goes (§۱۹۵). What is archived with its section keeps its own: it is history, and comes back with it
  const gone = new Set(removed), goesTo = mode === 'move' && (needsPlace || objects.some((o) => o.nodeId === id)) ? target : undefined;
  const moves = objects.filter((o) => !(mode === 'archive' && inBranch.has(o.nodeId))).flatMap((o) => { const to = effectAfterRemoval(o, gone, goesTo); return to ? [{ id: o.id, to }] : []; });
  const effectOf = new Map(moves.map((m) => [m.id, m.to]));
  const truthAfter = truthBefore.filter((o) => !(mode === 'archive' && inBranch.has(o.nodeId))).map((o) => {
    const effectNodeIds = effectOf.get(o.id), moved = mode === 'move' && o.nodeId === id && !!target;
    return effectNodeIds || moved ? { ...o, ...(moved ? { nodeId: target } : {}), ...(effectNodeIds ? { effectNodeIds } : {}) } : o;
  });
  const hers = objects.filter((o) => isLive(o) && reachOf(o) !== 'global' && effectOf.has(o.id));
  const nowhere = hers.filter((o) => !effectOf.get(o.id)!.length);
  const lostBy = new Map<string, { object: ContextObject; nodes: string[] }>();
  const gainBy = new Map<string, { object: ContextObject; nodes: string[] }>();
  for (const n of after) {
    const b = new Map(inForce(effectiveFor(n.id, truthBefore, nodes, rels, now)).map((i) => [i.object.id, i.object]));
    const a = new Map(inForce(effectiveFor(n.id, truthAfter, after, rels, now)).map((i) => [i.object.id, i.object]));
    for (const [oid, o] of b) if (!a.has(oid)) { const e = lostBy.get(oid) ?? { object: o, nodes: [] }; e.nodes.push(n.label); lostBy.set(oid, e); }
    for (const [oid, o] of a) if (!b.has(oid)) { const e = gainBy.get(oid) ?? { object: o, nodes: [] }; e.nodes.push(n.label); gainBy.set(oid, e); }
  }
  const lost = [...lostBy.values()], gained = [...gainBy.values()];
  const said: Said[] = [
    ...nowhere.map((o): Said => [`${kindWord(o.type)} «${o.title}» می‌ماند، ولی دیگر در هیچ بخشی اثر ندارد.`]),
    ...lost.filter((l) => !nowhere.some((o) => o.id === l.object.id)).map((l): Said => [`${kindWord(l.object.type)} «${l.object.title}» دیگر به `, { names: l.nodes }, ` نمی‌رسد${mode === 'archive' && inBranch.has(l.object.nodeId) ? ' (بایگانی می‌شود)' : ''}.`]),
    ...gained.map((g): Said => [`${kindWord(g.object.type)} «${g.object.title}» حالا به `, { names: g.nodes }, ' هم می‌رسد.']),
  ];
  const sentences = said.map(saidText);
  return {
    ok: true, mode, ...(target ? { target } : {}), removed, tree: preview,
    counts: { ...direct, archived: archivedCount, branchNodes: branch.length, ...(mode === 'archive' ? { objects: branchObjects.length, notes: notesFiles.notes, thoughts: notesFiles.thoughts, files: notesFiles.files } : {}) },
    effect: { moves, ...(goesTo && hers.length ? { moved: `دامنهٔ اثر ${formatNumber(hers.length)} مورد از «${here.label}» به «${label(goesTo)}» می‌رود.` } : {}), lost, gained, said, sentences },
  };
}

// ───────────────────────── permanent delete: the words to look for ─────────────────────────

/** the same text however it was typed: Persian / Arabic digits, ZWNJ, ك/ي, spacing */
export const normalizeForMatch = (s: string): string => latinDigits(persianKeys(s))
  .replace(/[‌‍‎‏]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * what a piece of knowledge «says»: each long line, its title, and every long run of digits in it (a card number, a phone, an id —
 * the thing a person pastes by mistake — is found in a note even when the sentence around it is different). Short bits are too
 * common to mean anything. Digit needles start with `#` and are compared without spaces and dashes.
 */
export function needlesOf(o: Pick<ContextObject, 'title' | 'content' | 'examples'>): string[] {
  const { said, names } = wordsOf([o]);
  return [...new Set([...names, ...said])];
}

/** The words of a removed item in every text it had: what it said, and what it was called */
export interface RemovedWords { said: string[]; names: string[] }
export function wordsOf(texts: Array<Pick<ContextObject, 'title' | 'content' | 'examples'>>): RemovedWords {
  const names = texts.map((o) => normalizeForMatch(o.title)).filter((t) => t.length >= 6);
  const lines = texts.flatMap((o) => [...o.content.split(/\r?\n/), ...(o.examples ?? []).map((e) => e.text)]).map(normalizeForMatch);
  const runs = [...texts.map((o) => normalizeForMatch(o.title)), ...lines].flatMap((p) => p.match(/\d[\d\s-]{6,}\d/g) ?? []).map((r) => r.replace(/[\s-]/g, '')).filter((r) => r.length >= 8).map((r) => `#${r}`);
  return { said: [...new Set([...lines.filter((l) => l.length >= 8), ...runs])], names: [...new Set(names)] };
}

/**
 * Does this line SAY the removed text? What the item said, anywhere in the line; its name only as the whole line: a name inside a longer
 * sentence («مخاطب اصلی را با علی چک کنم») is that sentence's own word, and erasing it would take words that were never the item's.
 */
const saysIt = (line: string, w: RemovedWords): boolean => containsAny(line, w.said) || w.names.includes(normalizeForMatch(line));
export const saysRemoved = (text: string, w: RemovedWords): boolean => text.split(/\r?\n/).some((l) => saysIt(l, w));
/** every line of it says the removed text: erasing the whole takes nothing else with it */
export const onlySaysRemoved = (text: string, w: RemovedWords): boolean => text.split(/\r?\n/).filter((l) => l.trim()).every((l) => saysIt(l, w));

/** what stands where a text was erased from a history that goes on */
export const ERASED = 'حذف‌شده';
/** a stored value (a text, or anything holding texts) without the lines that say the removed text; a text with nothing rest says so */
export function withoutRemoved<T>(value: T, w: RemovedWords): T {
  if (typeof value === 'string') {
    if (!saysRemoved(value, w)) return value;
    const rest = value.split(/\r?\n/).filter((l) => !saysIt(l, w)).join('\n');
    return (rest.trim() ? rest : ERASED) as T;
  }
  if (Array.isArray(value)) return value.map((x) => withoutRemoved(x, w)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, withoutRemoved(x, w)])) as T;
  return value;
}
/** does any text inside a stored value say it? */
export const anySaysRemoved = (value: unknown, w: RemovedWords): boolean =>
  typeof value === 'string' ? saysRemoved(value, w) : !!value && typeof value === 'object' && Object.values(value).some((x) => anySaysRemoved(x, w));
export const containsAny = (text: string, needles: string[]): boolean => {
  const t = normalizeForMatch(text);
  const flat = t.replace(/[\s-]/g, '');
  return needles.some((n) => (n.startsWith('#') ? flat.includes(n.slice(1)) : t.includes(n)));
};

/** the lines of a text that say one of the needles are removed; every other line stays as typed */
export function scrubLines(content: string, needles: string[]): { content: string; removed: number } {
  const lines = content.split(/\r?\n/);
  const keep = lines.filter((l) => !containsAny(l, needles));
  return { content: keep.join('\n'), removed: lines.length - keep.length };
}
