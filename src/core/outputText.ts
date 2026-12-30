/**
 * An output's TEXT, apart from its record. «درخواست دوباره» puts a new answer on the same output, so the record is older than the
 * text in it: the day shown, the order of the list and «what changed since it was built» all go by the text (decisions §۱۰۴). Pure.
 */
import { nowDate } from './clock';
import type { EarlierOutputText, GeneratedDeliverable, TextVersion } from '../types';
import { markdownExcerpt, markdownPlain } from './markdownPlain';
import { persianFold } from './persianFold';

/** when the text it has now was made: a brought-back answer says it itself, a record whose text never changed is as old as its text */
export function textMadeAt(d: { createdAt: string; rebuildCount?: number; source?: { at?: string } }): string {
  const at = d.rebuildCount ? d.source?.at : undefined;
  return at && at > d.createdAt ? at : d.createdAt;
}

/** up to when the text has read the changes of its basis: a copied request carries what stood at the copy, however late its answer is pasted
 *  (§۱۳۴). A text with no request has read everything up to the day it was made */
export const basisReadAt = (d: { createdAt: string; rebuildCount?: number; source?: { at?: string }; askedAt?: string }): string => d.askedAt ?? textMadeAt(d);

/** newest text first; equal days keep the order they came in */
export const byTextAge = <T extends Parameters<typeof textMadeAt>[0]>(list: T[]): T[] =>
  [...list].sort((a, b) => textMadeAt(b).localeCompare(textMadeAt(a)));

/** what a row shows of a text; a text no longer than this, in a few lines, is shown whole (decisions §۱۰۷) */
export const EXCERPT_CHARS = 240;
export const WHOLE_LINES = 4;

/** the whole text fits where its opening words would stand. By the text and not by measured pixels, so a row does not change its shape
 *  with the width of the window */
export function textFits(content: string): boolean {
  const lines = markdownPlain(content).split('\n').filter((l) => l.trim());
  return lines.length <= WHOLE_LINES && lines.join(' ').length <= EXCERPT_CHARS;
}

const k = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();

/** the opening words of a text for a closed row: one run, without Markdown signs, and without a first line that only repeats the title */
export function outputExcerpt(title: string, content: string, max = EXCERPT_CHARS): string {
  const lines = markdownExcerpt(content).split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && k(lines[0]) === k(title)) lines.shift();
  let out = '';
  for (const l of lines) {
    out = out ? `${out}${/[.!؟?:؛…]$/.test(out) ? ' ' : '؛ '}${l}` : l;
    if (out.length >= max) break;
  }
  return out;
}

/** the part of an output that is its text, kept as a version when another text takes its place (§۱۱۷) */
export const textOf = (d: GeneratedDeliverable): EarlierOutputText => ({
  content: d.content, usedContext: d.usedContext ?? [], createdAt: d.createdAt,
  ...(d.removedSources ? { removedSources: d.removedSources } : {}),
  ...(d.blocks ? { blocks: d.blocks } : {}), ...(d.source ? { source: d.source } : {}), ...(d.sourcePackId ? { sourcePackId: d.sourcePackId } : {}),
  ...(d.stillRight?.length ? { stillRight: d.stillRight } : {}), ...(d.editedAt ? { editedAt: d.editedAt } : {}),
});

/** which answer a text is: the request it came from and when it was brought back. The words alone do not say it: two requests with
 *  different bases can be answered in the same words (§۱۳۴) */
const answerOf = (d: Pick<EarlierOutputText, 'source' | 'sourcePackId'>): string => JSON.stringify([d.sourcePackId ?? null, d.source?.at ?? null]);
const basisOf = (d: Pick<EarlierOutputText, 'usedContext'>): string => (d.usedContext ?? []).map((r) => `${r.id}@${r.version}`).sort().join();

/** the days of an output as the server keeps them (§۱۵۸). A day it already holds is the one it gave; any other was read from the page's clock,
 *  which can be a second behind it, and then a text would look older than the change it was made after. So a new day is the server's own */
export function datedHere(next: GeneratedDeliverable, stored: GeneratedDeliverable | undefined, versions: TextVersion[], now: string): GeneratedDeliverable {
  const held = [stored, stored?.previous, ...versions.map((v) => v.output)].flatMap((t) => (t ? [t.createdAt, t.source?.at, t.editedAt] : []));
  const day = (at: string) => (held.includes(at) ? at : now);
  return { ...next, createdAt: day(next.createdAt), ...(next.source?.at ? { source: { ...next.source, at: day(next.source.at) } } : {}), ...(next.editedAt ? { editedAt: day(next.editedAt) } : {}) };
}

/** what is stored on a save. The text it replaces is kept by the save itself (Repo.saveDeliverable, §۱۱۷); the one earlier text from before
 *  that stays on the record, unless it is the text that has come back */
export function forStoring(next: GeneratedDeliverable, stored: GeneratedDeliverable | undefined, versions: TextVersion[] = []): GeneratedDeliverable {
  const { previous: _claimed, removedSources: _removalClaim, ...restOfNext } = next;
  const given = { ...restOfNext, ...(stored?.removedSources ? { removedSources: stored.removedSources } : {}) };
  // «هنوز درست است» was said about the text that was there, never about the one that takes its place (§۱۰۹). A text she had before comes
  // back with what she answered about IT; read from its version, never from the copy that is sent
  const { stillRight: _answered, editedAt: _edited, removedSources: _removedSources, ...fresh } = given;
  const back = versions.find((v) => v.content === next.content && v.output && answerOf(v.output) === answerOf(next) && basisOf(v.output) === basisOf(next))?.output;
  // a text she corrected by hand is the same text, corrected: what she had answered about it stays, with what she answered now (§۱۱۹)
  if (!back && stored && stored.content !== next.content && next.editedAt && next.editedAt > (stored.editedAt ?? '')) return keepPrevious(given, stored);
  // the same words from another request (or built again) are another text too; a new name or an item she links by hand are not
  const another = !!stored && (stored.content !== next.content || answerOf(stored) !== answerOf(next) || (stored.rebuildCount ?? 0) !== (next.rebuildCount ?? 0));
  const rest = another ? { ...fresh, ...(back?.stillRight?.length ? { stillRight: back.stillRight } : {}), ...(back?.editedAt ? { editedAt: back.editedAt } : {}), ...(back?.removedSources ? { removedSources: back.removedSources } : {}) } : given;
  return keepPrevious(rest, stored);
}

const keepPrevious = (next: GeneratedDeliverable, stored: GeneratedDeliverable | undefined): GeneratedDeliverable =>
  (stored?.previous && stored.previous.content !== next.content ? { ...next, previous: stored.previous } : next);

/** an earlier text on the output again, resting on what IT rested on (so «قدیمی» is judged for that text); its name stays */
export function withVersion(d: GeneratedDeliverable, v: Pick<TextVersion, 'content' | 'output'>): GeneratedDeliverable {
  const { blocks: _b, source: _s, sourcePackId: _p, checks: _c, critiqueFeedback: _f, validationFailed: _v, stillRight: _r, editedAt: _e, removedSources: _removed, ...rest } = d;
  return { ...rest, ...v.output, content: v.content };
}

/** the output with her own correction (§۱۱۹). What it was made from and the day it was made stay, so «قدیمی» stays too until she answers
 *  it: correcting a word is not reading the change. What was judged or cut from the old words (criteria, blocks) no longer speaks of these */
export function withEdit(d: GeneratedDeliverable, edit: { title: string; content: string }, at = nowDate().toISOString()): GeneratedDeliverable {
  const title = edit.title.trim() || d.title;
  if (edit.content === d.content) return { ...d, title };
  const { blocks: _b, checks: _c, critiqueFeedback: _f, validationFailed: _v, ...rest } = d;
  return { ...rest, title, content: edit.content, editedAt: at };
}
