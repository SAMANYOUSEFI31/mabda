/**
 * The pieces of an output's text, so she can say which of them others should go by (decisions §۱۱۶). An output repeats what is already
 * settled; a piece that settles something itself (a plan she approved, a promise made only there) belongs in «مبنا». Pure: it cuts by
 * the shape of the text alone, claims nothing about what a piece means, and nothing is saved before the form is.
 */
import type { ContextObject, GeneratedDeliverable, ObjectSource } from '../types';
import { guessTitle, guessType } from './knowledgeGuess';
import { lineWords } from './noteDraft';
import { builtFrom } from './outputTaken';
import { textMadeAt } from './outputText';
import { headId } from './rerequest';
import { tehranDay } from './tehranDate';
import { lineHash } from './thinkingMarkers';
import { truthLabel } from './typedKind';

export interface OutputPart { key: string; /** exactly as it stands in the text */ markdown: string; kind: 'text' | 'item' | 'row'; /** the heading it stands under */ heading?: string; /** a row of a table: which table of the text, and its head (the names of the columns and the rule under them) */ table?: { n: number; head: string; columns: string[] } }

const HEADING = /^#{1,6}\s+(.*?)\s*#*$/;
const BULLET = /^(?:[-*+•–—]|[\d۰-۹٠-٩]+[.)])\s+/;
const FENCE = /^\s*(?:```|~~~)/;
const plainHeading = (s: string) => s.replace(/[*_`]/g, '').trim();

export const cellsOf = (row: string): string[] => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
const RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** paragraphs, list items (with what is indented under them) and the rows of tables, in the order they stand. Nothing but headings and rules
 *  is left out; a row carries the head of its table, for a day of a calendar says nothing without the names of its columns */
export function partsOf(content: string): OutputPart[] {
  const out: OutputPart[] = [];
  let heading: string | undefined;
  let open: { lines: string[]; kind: 'text' | 'item' | 'table' } | null = null;
  let tables = 0;
  let fenced = false;
  const close = () => {
    const markdown = open?.lines.join('\n').trim();
    const under = heading ? { heading } : {};
    if (open?.kind === 'table') {
      const lines = open.lines.filter((l) => l.trim());
      const headed = lines.length > 2 && RULE.test(lines[1]);
      // a table with no head, or nothing under it, is not a table to pick rows from: it stays whole
      if (!headed) out.push({ key: lineHash(markdown!), markdown: markdown!, kind: 'text', ...under });
      else { const table = { n: tables++, head: lines.slice(0, 2).join('\n'), columns: cellsOf(lines[0]) }; for (const l of lines.slice(2)) out.push({ key: lineHash(l), markdown: l, kind: 'row', ...under, table }); }
    } else if (open && markdown) out.push({ key: lineHash(markdown), markdown, kind: open.kind, ...under });
    open = null;
  };
  const start = (kind: 'text' | 'item' | 'table', line: string) => { close(); open = { kind, lines: [line] }; };
  for (const line of content.replace(/\r\n?/g, '\n').split('\n')) {
    const now = open as { lines: string[]; kind: 'text' | 'item' | 'table' } | null;
    if (FENCE.test(line)) { if (fenced) { now?.lines.push(line); close(); } else start('text', line); fenced = !fenced; continue; }
    if (fenced) { now?.lines.push(line); continue; }
    const h = HEADING.exec(line);
    if (h) { close(); heading = plainHeading(h[1]) || undefined; continue; }
    if (!line.trim()) { close(); continue; }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) { close(); continue; }
    if (line.trimStart().startsWith('|')) { if (now?.kind === 'table') now.lines.push(line); else start('table', line); continue; }
    if (BULLET.test(line)) { start('item', line); continue; }
    if (now && now.kind !== 'table') now.lines.push(line); else start('text', line);
  }
  close();
  return out;
}

/** the picked pieces as one text, in the order of the output. All of them = the output's own text, untouched */
export function joinParts(content: string, parts: readonly OutputPart[], picked: ReadonlySet<number>): string {
  if (picked.size === parts.length) return content.trim();
  const mine = parts.filter((_, i) => picked.has(i));
  if (mine.length === 1 && !mine[0].table) return mine[0].kind === 'item' ? lineWords(mine[0].markdown) : mine[0].markdown;
  // rows go with the head of their own table, so what she takes is a table too, in the words of the text
  return mine.map((p, i) => {
    const before = mine[i - 1];
    if (p.table) return before?.table?.n === p.table.n ? `\n${p.markdown}` : `${before ? '\n\n' : ''}${p.table.head}\n${p.markdown}`;
    return (!before ? '' : p.kind === 'item' && before.kind === 'item' ? '\n' : '\n\n') + p.markdown;
  }).join('');
}

/** the form of «مبنا» with these pieces in it. Its kind is what the form itself would say of the words; her «افزودن» there is the yes (§۶۴) */
export function draftOfParts(d: Pick<GeneratedDeliverable, 'id' | 'workspaceId' | 'title' | 'content' | 'createdAt' | 'rebuildCount' | 'source'>, parts: readonly OutputPart[], picked: ReadonlySet<number>, nodeId: string, now = new Date().toISOString()): ContextObject {
  const mine = parts.filter((_, i) => picked.has(i));
  const text = joinParts(d.content, parts, picked);
  const said = truthLabel(text);
  const body = said?.rest.trim() || text;
  // a whole output keeps its name; pieces that all stand under one heading carry it; one sentence, or one row, names itself
  const heading = mine.length > 1 && mine.every((p) => p.heading === mine[0].heading) ? mine[0].heading : undefined;
  const title = parts.length > 1 && mine.length === parts.length ? d.title : heading ?? (mine[0]?.table ? (mine.length > 1 ? d.title : guessTitle(cellsOf(mine[0].markdown).filter(Boolean).join('، '))) : guessTitle(body));
  const source: ObjectSource = { kind: 'asset', outputId: d.id, partKeys: mine.map((p) => p.key), quote: text.slice(0, 200), at: now };
  return {
    id: '', workspaceId: d.workspaceId, type: said?.rest.trim() ? said.label.kind : guessType(body), status: 'Confirmed', provenance: 'Asset Derived',
    title, content: body, nodeId, observedOn: tehranDay(textMadeAt(d)), source, version: 1, createdAt: now, updatedAt: now,
  };
}

/** the form does not know the kind of what was taken: nothing in the words says it for certain, so she is asked instead of «واقعیت» standing there */
export const kindUnsaid = (source: ObjectSource | undefined): boolean => source?.kind === 'asset' && !!source.outputId && !truthLabel(source.quote ?? '')?.rest.trim();

/** a table among the words: the form shows it as a table first (its raw marks are not how she knew it) */
export const hasTable = (text: string): boolean => partsOf(text).some((p) => p.kind === 'row');

/** the live item each piece already became: it says so and opens it, instead of a second copy */
export function madeFromParts<T extends Pick<ContextObject, 'status' | 'source'>>(outputId: string, objects: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const o of objects) {
    if (o.source?.kind !== 'asset' || o.source.outputId !== outputId || o.status === 'Archived' || o.status === 'Superseded') continue;
    for (const k of o.source.partKeys ?? []) if (!out.has(k)) out.set(k, o);
  }
  return out;
}

/** the items of «مبنا» taken from words of this output that a new text no longer has as they were: they stay as they are, so she is told (§۱۱۹) */
export function takenFromChanged<T extends Pick<ContextObject, 'status' | 'source'>>(outputId: string, before: string, after: string, objects: readonly T[]): T[] {
  if (before === after) return [];
  const was = new Set(partsOf(before).map((p) => p.key)), now = new Set(partsOf(after).map((p) => p.key));
  return [...new Set([...madeFromParts(outputId, objects)].filter(([k]) => was.has(k) && !now.has(k)).map(([, o]) => o))];
}

/**
 * What the output was made from, offered to the item taken out of it as «وابسته به»: a fact of the record, not a guess, but whether THIS
 * piece rests on each is hers to say, so nothing is picked for her.
 */
export function basisToOffer<T extends Offered>(source: ObjectSource | undefined, deliverables: readonly Pick<GeneratedDeliverable, 'id' | 'usedContext'>[], objects: readonly T[]): T[] {
  if (source?.kind !== 'asset' || !source.outputId) return [];
  return inForceOf(builtFrom(deliverables.find((d) => d.id === source.outputId)?.usedContext), objects);
}

type Offered = Pick<ContextObject, 'id' | 'status' | 'supersededById'>;
/** the items of a record as they stand today, each once: a replaced one is its newest version, one that left «مبنا» is not offered */
export function inForceOf<T extends Offered>(refs: readonly { id: string }[], objects: readonly T[]): T[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const heads = new Set(refs.map((r) => headId(r.id, byId)));
  return objects.filter((o) => heads.has(o.id) && o.status !== 'Superseded' && o.status !== 'Archived' && o.status !== 'Proposed');
}
