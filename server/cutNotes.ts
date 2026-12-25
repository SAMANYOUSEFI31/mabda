/**
 * Notes cut by the canvas editor (decisions §۹۴). Until 1405/10/04 the pencil on a note card opened with the card's EXTRACT (one line,
 * 400 characters) and saving stored it as the note. This file knows that trace and counts it; it never changes a note and never
 * returns a text, a name or an id. Temporary: it goes with the rescue (server/rescueCutNotes.ts) once that has ended.
 */
import { markdownPlain } from '../src/core/markdownPlain.ts';
import { asSql } from './db/sql/sqlite.ts';
import type { SqlLike } from './db/sql/types.ts';

export const CUT_AT = 400;
/** the card's extract exactly as it was from 1405/09/14 to 1405/10/04, frozen here: today's one treats more markers */
const MARKER_THEN = /^\s*(?:[-*•]\s*)?\[(?:ایده|سؤال|سوال|فرض|تصمیم\s*باز|idea|question|assumption|open\s*decision)\]\s*[:：\-–—]?\s*/gim;
export const oneLineThen = (s: string): string =>
  markdownPlain(s.replace(MARKER_THEN, '').replace(/\\[ \t]*(?=\r?\n|$)/g, '')).replace(/\s+/g, ' ').trim();
export const cardExtractThen = (s: string): string => { const t = oneLineThen(s); return t.length > CUT_AT ? `${t.slice(0, CUT_AT)}…` : t; };

/** the whole trace, untouched since: 400 characters and «…», in one line */
export const looksCut = (content: string): boolean => content.length === CUT_AT + 1 && content.endsWith('…') && !/[\r\n]/.test(content);

/** how many notes look cut, and how many of them still have the whole text in a thought or in a thought's history */
export function countCutNotes(handle: SqlLike): { cut: number; inThoughts: number } {
  const db = asSql(handle);
  const cut = (db.prepare("SELECT id, user_id, workspace_id, content FROM notes WHERE content LIKE '%…'").all() as Array<{ id: string; user_id: string; workspace_id: string; content: string }>).filter((n) => looksCut(n.content));
  const inThoughts = cut.filter((n) => {
    const texts = [
      ...db.prepare('SELECT text AS t FROM thoughts WHERE source_note_id = ? AND workspace_id = ? AND user_id = ?').all(n.id, n.workspace_id, n.user_id),
      ...db.prepare('SELECT r.before_text AS t FROM thought_revisions r JOIN thoughts t ON t.id = r.thought_id WHERE t.source_note_id = ? AND r.workspace_id = ? AND r.user_id = ?').all(n.id, n.workspace_id, n.user_id),
    ] as Array<{ t: string }>;
    // «[فکر]» was not a marker to that extract: it stayed in the note, but a thought's own text never holds it
    const head = n.content.slice(0, CUT_AT).replace(/^\[فکر\]\s*[:：\-–—]?\s*/, '');
    return texts.some(({ t }) => { const one = oneLineThen(t); return one.length > head.length && one.startsWith(head); });
  }).length;
  return { cut: cut.length, inThoughts };
}
