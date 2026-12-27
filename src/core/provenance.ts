/**
 * «از کجا آمده / به چه تبدیل شد»: the chain around one piece of knowledge, from data that already exists —
 *   thought     the note line it was made from (`source.kind = 'note'` + `noteId` + `lineKey`, the same tie as «✓ converted»)
 *   source      the AI answer / file / chat / imported external source it came from (`source`)
 *   replaced    the versions it replaced (`supersedes` relations: new → old)
 *   replacedBy  what replaced it
 *   output      the outputs built from it (`usedContext`), with the version they used
 * Each link says what it is and where to go. Pure; nothing is invented — a link exists only if its data does.
 */

import type { ContextObject, ContextProvenance, ContextRelationship, GeneratedDeliverable, Note } from '../types';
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

/** where a piece of knowledge came from, in words: the one dictionary (provenance lines, the proposal inbox) */
export const SOURCE_FA: Record<NonNullable<ContextObject['source']>['kind'], string> = {
  mcp: 'ابزار دیگر', chat: 'گفتگو', coach: 'مربی دانش', file: 'فایل', note: 'یادداشت', paste: 'پاسخ چسبانده‌شده', user: 'خودت', asset: 'خروجی ساخته‌شده',
};

/** who wrote it, for an item with no recorded source */
export const PROVENANCE_LABEL: Record<ContextProvenance, string> = {
  Onboarding: 'شروع سریع', 'User Input': 'نوشتهٔ خودت', 'AI Suggested': 'پیشنهاد هوش مصنوعی',
  'Asset Derived': 'برگرفته از یک خروجی', Imported: 'وارد شده از بیرون', Sample: 'نمونهٔ مبدأ',
};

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

/**
 * «منبع» in a word: the ONE answer to «where did this come from?» for every list, card and table (decisions §۱۲۳). The recorded source
 * comes first; who wrote it only where there is none.
 */
export function sourceWord(o: Pick<ContextObject, 'provenance' | 'source'>, notes: NoteRow[] = []): string {
  const src = o.source;
  if (o.provenance === 'Sample' || !src) return PROVENANCE_LABEL[o.provenance];
  if (src.thoughtId || (src.kind === 'note' && rowOf(src, notes).thought)) return 'فکر';
  if (src.kind === 'user') return PROVENANCE_LABEL['User Input'];
  // her own lines pasted in are a text; only an answer is called one
  if (src.kind === 'paste' && o.provenance !== 'AI Suggested') return 'متن چسبانده‌شده';
  return SOURCE_FA[src.kind] ?? 'منبع دیگر';
}
/** the same with the name it was given then (a file, a tool), where that adds something */
export function sourceSaid(o: Pick<ContextObject, 'provenance' | 'source'>, notes: NoteRow[] = []): string {
  const word = sourceWord(o, notes); const label = o.source?.label;
  return label && word !== 'فکر' && label !== word && o.provenance !== 'Sample' ? `${word} («${label}»)` : word;
}

const FROM_OUTSIDE: Record<Exclude<ContextProvenance, 'User Input' | 'Sample'>, string> = {
  Onboarding: 'از «شروع سریع» آمد', 'AI Suggested': 'از پیشنهاد هوش مصنوعی آمد', 'Asset Derived': 'از یک خروجی آمد', Imported: 'از بیرون وارد شد',
};
const sayRow = (thought: boolean, words?: string) => `از ${thought ? 'فکری' : 'یک یادداشت'} آمد${words ? `: «${clipWords(words, 90)}»` : ''}`;

export function provenanceOf(input: { objectId: string; objects: ContextObject[]; relationships: ContextRelationship[]; notes: NoteRow[]; deliverables: Array<Pick<GeneratedDeliverable, 'id' | 'title' | 'usedContext' | 'archivedAt'>> }): Provenance {
  const byId = new Map(input.objects.map((o) => [o.id, o]));
  const o = byId.get(input.objectId);
  if (!o) return { links: [], counts: { outputs: 0, replaced: 0 } };
  const links: ProvenanceLink[] = [];

  // Mabda's own example says so first: it is never «خودت مستقیم نوشته‌ای»
  if (o.provenance === 'Sample') links.push({ kind: 'source', text: 'نمونه است، نه نوشتهٔ تو؛ اگر متنش را عوض کنی، مال خودت می‌شود' });
  const src = o.source;
  if (src && (src.thoughtId || (src.kind === 'note' && src.noteId))) {
    const { note, words, thought } = rowOf(src, input.notes);
    if (note || thought) links.push({ kind: 'thought', text: sayRow(thought, words), ...(note ? { target: { type: 'note' as const, noteId: note.id, nodeId: note.nodeId } } : {}) });
    else links.push({ kind: 'thought', text: 'از یک یادداشت آمد (یادداشت دیگر نیست)' });
  } else if (src?.kind === 'asset' && src.outputId) {
    // its name today, not the one it had then; an output that is gone leaves only the words
    const d = input.deliverables.find((x) => x.id === src.outputId);
    links.push({ kind: 'source', text: `از ${d ? `خروجی «${d.title}»` : 'یک خروجی'} آمد${src.quote ? `: «${clipWords(src.quote, 90)}»` : ''}${d ? '' : ' (خروجی دیگر نیست)'}`, ...(d && !d.archivedAt ? { target: { type: 'output' as const, deliverableId: d.id } } : {}) });
  } else if (src) {
    links.push({ kind: 'source', text: `از ${src.kind === 'user' ? 'خودت' : sourceSaid(o)} آمد${src.quote ? `: «${clipWords(src.quote, 90)}»` : ''}` });
  }
  // no record of where, but not her own typing either: never «خودت مستقیم نوشته‌ای»
  else if (o.provenance !== 'User Input' && o.provenance !== 'Sample') links.push({ kind: 'source', text: FROM_OUTSIDE[o.provenance] });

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
