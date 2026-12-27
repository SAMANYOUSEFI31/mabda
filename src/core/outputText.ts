/**
 * An output's TEXT, apart from its record. «درخواست دوباره» puts a new answer on the same output, so the record is older than the
 * text in it: the day shown, the order of the list and «what changed since it was built» all go by the text (decisions §۱۰۴). Pure.
 */
import type { EarlierOutputText, GeneratedDeliverable, TextVersion } from '../types';
import { markdownPlain } from './markdownPlain';
import { persianFold } from './persianFold';

/** when the text it has now was made: a brought-back answer says it itself, a record whose text never changed is as old as its text */
export function textMadeAt(d: { createdAt: string; rebuildCount?: number; source?: { at?: string } }): string {
  const at = d.rebuildCount ? d.source?.at : undefined;
  return at && at > d.createdAt ? at : d.createdAt;
}

/** newest text first; equal days keep the order they came in */
export const byTextAge = <T extends Parameters<typeof textMadeAt>[0]>(list: T[]): T[] =>
  [...list].sort((a, b) => textMadeAt(b).localeCompare(textMadeAt(a)));

/** what a row shows of a text; a text no longer than this, in a few lines, is shown whole (decisions §۱۰۷) */
export const EXCERPT_CHARS = 240;
const WHOLE_LINES = 4;

/** the whole text fits where its opening words would stand. By the text and not by measured pixels, so a row does not change its shape
 *  with the width of the window */
export function textFits(content: string): boolean {
  const lines = markdownPlain(content).split('\n').filter((l) => l.trim());
  return lines.length <= WHOLE_LINES && lines.join(' ').length <= EXCERPT_CHARS;
}

const k = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();

/** the opening words of a text for a closed row: one run, without Markdown signs, and without a first line that only repeats the title */
export function outputExcerpt(title: string, content: string, max = EXCERPT_CHARS): string {
  const lines = markdownPlain(content).split('\n').map((l) => l.trim()).filter(Boolean);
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
  ...(d.blocks ? { blocks: d.blocks } : {}), ...(d.source ? { source: d.source } : {}), ...(d.sourcePackId ? { sourcePackId: d.sourcePackId } : {}),
  ...(d.stillRight?.length ? { stillRight: d.stillRight } : {}),
});

/** what is stored on a save. The text it replaces is kept by the save itself (Repo.saveDeliverable, §۱۱۷); the one earlier text from before
 *  that stays on the record, unless it is the text that has come back */
export function forStoring(next: GeneratedDeliverable, stored: GeneratedDeliverable | undefined, versions: TextVersion[] = []): GeneratedDeliverable {
  const { previous: _claimed, ...given } = next;
  // «هنوز درست است» was said about the text that was there, never about the one that takes its place (§۱۰۹). A text she had before comes
  // back with what she answered about IT; read from its version, never from the copy that is sent
  const { stillRight: _answered, ...fresh } = given;
  const answered = versions.find((v) => v.content === next.content)?.output?.stillRight;
  const rest = stored && stored.content !== next.content ? { ...fresh, ...(answered?.length ? { stillRight: answered } : {}) } : given;
  const previous = stored?.previous;
  return previous && previous.content !== next.content ? { ...rest, previous } : rest;
}

/** an earlier text on the output again, resting on what IT rested on (so «به‌روز نیست» is judged for that text); its name stays */
export function withVersion(d: GeneratedDeliverable, v: Pick<TextVersion, 'content' | 'output'>): GeneratedDeliverable {
  const { blocks: _b, source: _s, sourcePackId: _p, checks: _c, critiqueFeedback: _f, validationFailed: _v, ...rest } = d;
  return { ...rest, ...v.output, content: v.content };
}
