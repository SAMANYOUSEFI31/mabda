/**
 * «خواندن با هم» (docs/decisions §۱۳۳): everything under one label, or in one section, as one text to read: what is settled in «مبنا», then
 * the outputs, then the thoughts still open. A look at what is there, never a thing of its own: nothing is stored and it is always today's.
 * What is settled and what is not are two parts and never one run of text. Pure.
 */
import type { ContextObject, ContextRelationship, GeneratedDeliverable, TreeNode } from '../types';
import type { NoteThinkingItem } from './thinkingMarkers';
import { THINKING_FA } from './thinkingMarkers';
import { contextDoc, inDocument, nestHeadings } from './contextMarkdown';
import type { OutlineItem } from './contextMarkdown';
import { hasLabel, labelsOf } from './labels';
import { flatten, sectionPath, subtreeIds } from './nodeTree';
import { outputPlace } from './outputPlace';
import { byTextAge } from './outputText';

export type ReadScope = { label: string; nodeId?: undefined } | { nodeId: string; label?: undefined };
export interface ReadInput {
  nodes: TreeNode[];
  objects: ContextObject[];
  outputs: GeneratedDeliverable[];
  /** the open ones (thinkingSpace.openThoughts) */
  thoughts: NoteThinkingItem[];
  now?: Date | string | number;
}

export const PART = { basis: 'مبنا', outputs: 'خروجی‌ها', thoughts: 'فکرهای باز' } as const;
export const partAnchor = (part: keyof typeof PART) => `part-${part}`;
export const outputAnchor = (id: string) => `r-${id}`;
/** said once at the head of the open thoughts, on the page and in the text that is copied */
export const UNSETTLED = 'هنوز تأیید نشده‌اند و جزو مبنا نیستند.';

export interface ReadParts { basis: ContextObject[]; outputs: GeneratedDeliverable[]; thoughts: NoteThinkingItem[]; /** suggestions of this part of the space that wait for her answer: counted, never printed */ waiting: number }

export function readParts(scope: ReadScope, input: ReadInput): ReadParts {
  const ids = scope.nodeId ? new Set(subtreeIds(input.nodes, scope.nodeId)) : undefined;
  const objectIn = (o: ContextObject) => (ids ? ids.has(o.nodeId) || !!o.alsoIn?.some((n) => ids.has(n)) : hasLabel(o, scope.label));
  const here = input.objects.filter(objectIn);
  return {
    basis: here.filter((o) => inDocument(o, input.now)),
    outputs: byTextAge(input.outputs.filter((d) => {
      if (d.archivedAt) return false;
      const p = outputPlace(d, input.objects, input.nodes);
      return ids ? p.nodeIds.some((n) => ids.has(n)) : hasLabel(p, scope.label);
    })),
    thoughts: input.thoughts.filter((t) => (ids ? ids.has(t.nodeId) : hasLabel(t, scope.label))),
    waiting: here.filter((o) => o.status === 'Proposed' && !o.sample).length,
  };
}

/** every label that gathers something to read, with how much; one whose things are all closed or replaced is not a set any more */
export function readSets(input: ReadInput): Array<{ label: string; count: number }> {
  const places = input.outputs.map((d) => outputPlace(d, input.objects, input.nodes));
  return labelsOf(input.objects, input.thoughts, places)
    .map((label) => { const p = readParts({ label }, input); return { label, count: p.basis.length + p.outputs.length + p.thoughts.length }; })
    .filter((x) => x.count > 0);
}

export interface ReadDoc extends ReadParts {
  /** the settled part and the outputs as Markdown: what the page sets as text */
  page: string;
  /** the whole of it as one text, the open thoughts marked in words: what is copied and downloaded */
  text: string;
  outline: OutlineItem[];
}

export function readTogether(scope: ReadScope, input: ReadInput & {
  relationships?: ContextRelationship[]; approvals?: Record<string, { version: number }>; reviews?: { has: (id: string) => boolean };
  /** the outputs that are behind their basis */
  stale?: { has: (id: string) => boolean };
  /** the day of an output's text, in words */
  day: (d: GeneratedDeliverable) => string;
}): ReadDoc {
  const parts = readParts(scope, input);
  const out: string[] = []; const outline: OutlineItem[] = [];
  const part = (id: keyof typeof PART) => { out.push(`# ${PART[id]}`, ''); outline.push({ id: partAnchor(id), level: 1, text: PART[id], kind: 'node', refId: id }); };
  if (parts.basis.length) {
    part('basis');
    const common = { known: input.objects, relationships: input.relationships, approvals: input.approvals, reviews: input.reviews, now: input.now };
    const add = (doc: { markdown: string; outline: OutlineItem[] }, under?: string) => {
      const [head, ...rest] = nestHeadings(doc.markdown.trim(), 2).split('\n');
      out.push(head, ...(under ? ['', `_${under}_`] : []), ...rest, '');
      outline.push(...doc.outline.map((i) => ({ ...i, level: Math.min(6, i.level + 1) })));
    };
    if (scope.nodeId) add(contextDoc({ ...common, nodes: input.nodes, objects: parts.basis, nodeId: scope.nodeId }));
    // a label crosses the tree: each section that has something is named once with the way to it under its name. The whole tree above every
    // item was more headings than text, and numbers with holes in them (۱، ۴، ۴.۲.۱)
    else for (const { node } of flatten(input.nodes)) {
      const own = parts.basis.filter((o) => o.nodeId === node.id).map(({ alsoIn: _, ...o }) => o);
      if (own.length) add(contextDoc({ ...common, nodes: [{ ...node, parentId: undefined, description: '' }], objects: own, nodeId: node.id, ownOnly: true }), sectionPath(input.nodes, node.id).slice(0, -1).join(' › '));
    }
  }
  if (parts.outputs.length) {
    part('outputs');
    for (const d of parts.outputs) {
      // «؛», not «،»: as a part of its own the word gets the mark of an old item, and that mark is for what is in the basis (iconography.md)
      out.push(`## ${d.title}`, '', `_خروجی، ${input.day(d)}${input.stale?.has(d.id) ? '؛ قدیمی شده' : ''}_`, '', nestHeadings(d.content.trim(), 3), '');
      outline.push({ id: outputAnchor(d.id), level: 2, text: d.title, kind: 'object', refId: d.id });
    }
  }
  const page = out.join('\n').trim();
  if (parts.thoughts.length) {
    outline.push({ id: partAnchor('thoughts'), level: 1, text: PART.thoughts, kind: 'node', refId: 'thoughts' });
    out.push(`# ${PART.thoughts} (تأییدنشده)`, '', `_${UNSETTLED}_`, '', ...parts.thoughts.map((t) => `- ${t.kind ? `${THINKING_FA[t.kind]}: ` : ''}${t.text.replace(/\n/g, '\n  ')}`));
  }
  return { ...parts, page, text: out.length ? `${out.join('\n').trim()}\n` : '', outline };
}
