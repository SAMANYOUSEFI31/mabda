/**
 * What a piece of knowledge is tied to HERE, from data that already exists:
 *   thought     the thought or note it was made from (`source.kind = 'note'` + `noteId` + `lineKey`, the same tie as «✓ converted»)
 *   source      the output it was taken from, or the file she added here
 *   replaced    the versions it replaced (`supersedes` relations: new → old)
 *   replacedBy  what replaced it
 *   output      the outputs built from it (`usedContext`), with the version they used
 * Only acts done here are said. Where a text came from, or who wrote it, is not known and never said (decisions §۱۶۴): the stored
 * `provenance` is read in `isExample` alone, and `Traced` leaves it out, so no sentence below can be written from it. Pure.
 */

import type { ContextObject, ContextRelationship, GeneratedDeliverable, Note } from '../types';
import { clipWords } from './said';
import { thinkingOf } from './thinkingMarkers';

export type ProvenanceKind = 'thought' | 'source' | 'replaced' | 'replacedBy' | 'output';
export interface ProvenanceLink {
  kind: ProvenanceKind;
  /** one short line for the user */
  text: string;
  /** where a click goes */
  target?: { type: 'note'; noteId: string; nodeId: string } | { type: 'object'; objectId: string } | { type: 'output'; deliverableId: string };
}
export interface Provenance { links: ProvenanceLink[]; /** the pieces, grouped for a sentence like «از فکر X آمد؛ در ۲ خروجی رفت» */ counts: { outputs: number; replaced: number } }

/** an example Mabda itself made: the one thing the stored `provenance` may say, for the product knows its own words */
export const isExample = (o: Pick<ContextObject, 'provenance'>): boolean => o.provenance === 'Sample';
export const EXAMPLE_LABEL = 'نمونهٔ مبدأ';
/** an item without who or what its text is from: what every sentence about it is made of */
type Traced = Omit<ContextObject, 'provenance'>;

export type NoteRow = Pick<Note, 'id' | 'nodeId' | 'content' | 'asThought'>;
const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
/**
 * Was it a thought or a note? The stored kind is 'note' for both, so it is never read alone. A thought's own id settles it, also after
 * its row is gone; without one, a row is what she calls it today, also after it was turned from one to the other (decisions §۱۱۰)
 */
function rowOf(src: NonNullable<ContextObject['source']>, notes: NoteRow[]) {
  const note = src.noteId ? notes.find((n) => n.id === src.noteId) : undefined;
  const line = note ? thinkingOf([note]).find((t) => t.hash === src.lineKey || (!!src.quote && same(t.text, src.quote))) : undefined;
  return { note, words: line?.text ?? src.quote, thought: !!src.thoughtId || note?.asThought === true || (!!line && !line.inferred) };
}

const sayRow = (thought: boolean, words?: string) => `از ${thought ? 'فکری' : 'یک یادداشت'} آمد${words ? `: «${clipWords(words, 90)}»` : ''}`;

export function provenanceOf(input: { objectId: string; /** Mabda's own example (`isExample`) */ example?: boolean; objects: Traced[]; relationships: ContextRelationship[]; notes: NoteRow[]; deliverables: Array<Pick<GeneratedDeliverable, 'id' | 'title' | 'usedContext' | 'archivedAt'>> }): Provenance {
  const byId = new Map(input.objects.map((o) => [o.id, o]));
  const o = byId.get(input.objectId);
  if (!o) return { links: [], counts: { outputs: 0, replaced: 0 } };
  const links: ProvenanceLink[] = [];

  if (input.example) links.push({ kind: 'source', text: 'نمونه است، نه نوشتهٔ تو؛ اگر متنش را عوض کنی، مال خودت می‌شود' });
  const src = o.source;
  if (src && (src.thoughtId || (src.kind === 'note' && src.noteId))) {
    const { note, words, thought } = rowOf(src, input.notes);
    if (note || thought) links.push({ kind: 'thought', text: sayRow(thought, words), ...(note ? { target: { type: 'note' as const, noteId: note.id, nodeId: note.nodeId } } : {}) });
    else links.push({ kind: 'thought', text: 'از یک یادداشت آمد (یادداشت دیگر نیست)' });
  } else if (src?.kind === 'asset') {
    // its name today, not the one it had then; an output that is gone leaves only the words
    const d = input.deliverables.find((x) => x.id === src.outputId);
    links.push({ kind: 'source', text: `از ${d ? `خروجی «${d.title}»` : 'یک خروجی'} آمد${src.quote ? `: «${clipWords(src.quote, 90)}»` : ''}${d ? '' : ' (خروجی دیگر نیست)'}`, ...(d && !d.archivedAt ? { target: { type: 'output' as const, deliverableId: d.id } } : {}) });
  } else if (src?.kind === 'file') {
    links.push({ kind: 'source', text: src.label ? `از فایل «${src.label}» آمد` : 'از یک فایل آمد' });
  }

  const supersedes = input.relationships.filter((r) => r.type === 'supersedes');
  for (const r of supersedes.filter((x) => x.sourceId === o.id)) { const old = byId.get(r.targetId); if (old) links.push({ kind: 'replaced', text: `جای «${old.title}» را گرفت`, target: { type: 'object', objectId: old.id } }); }
  for (const r of supersedes.filter((x) => x.targetId === o.id)) { const neu = byId.get(r.sourceId); if (neu) links.push({ kind: 'replacedBy', text: `جایش را «${neu.title}» گرفت`, target: { type: 'object', objectId: neu.id } }); }

  const outs = input.deliverables.filter((d) => !d.archivedAt && (d.usedContext ?? []).some((u) => u.id === o.id));
  for (const d of outs) {
    const ref = d.usedContext!.find((u) => u.id === o.id)!;
    if (ref.takenAt) continue; // it came from there, and the line above says so: it was not used in making it
    const v = ref.version;
    links.push({ kind: 'output', text: `در «${d.title}» استفاده شد${v !== o.version ? ` (نسخهٔ ${v})` : ''}`, target: { type: 'output', deliverableId: d.id } });
  }
  return { links, counts: { outputs: outs.length, replaced: links.filter((l) => l.kind === 'replaced').length } };
}
