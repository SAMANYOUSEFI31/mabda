/**
 * B12 — the guesses on texts they were NOT written on (bench/heldout.ts, decisions §۱۱۲). Two questions are kept apart:
 *   false — the sentence it says is untrue, or it acted by itself. Zero, like every family.
 *   stray — what it offered is true but out of place (the name of the section is in the text, the text is about something else). The
 *           offer itself says «put it here», so a true sentence does not save it: counted apart, with a ceiling CI holds.
 */
import { aspect, type FamilyResult } from '../lib';
import { CLOSE_CASES, COPY_PAIRS, KIND_TEXTS, LONG_SENTENCES, NUMBER_CASES, RED_LINE_PAIRS, SECTION_HARD, SECTION_NAMES, SECTION_NATURAL, type SectionSpace } from '../heldout';
import { mapBlock } from '../../src/core/answerMapping';
import type { ParsedBlock } from '../../src/core/answerParser';
import { detectContradictions } from '../../src/core/contextEngine';
import { guessTitle, kindSign } from '../../src/core/knowledgeGuess';
import { textNumberMismatch } from '../../src/core/metrics';
import { namedText } from '../../src/core/namedIn';
import type { ContextObject, Thought } from '../../src/types';

export function runB12(): FamilyResult {
  const kinds = aspect('پرسش نوع از واژه‌ها، متن‌های کنارگذاشته', 4);
  for (const [want, text] of KIND_TEXTS) {
    const k = kindSign(text);
    const accept = want.split('|');
    const got = k ? k.type.toLowerCase() : '';
    const could = accept.includes('constraint') || accept.includes('decision');
    // it only asks: the one thing it can say falsely is a word that is not in the text, or setting the kind itself
    const untrue = !!k && (k.sure || !k.word.split(' … ').every((w) => namedText(text).has(w)));
    kinds.add(text, untrue ? 'false' : got ? (accept.includes(got) ? 'right' : 'stray') : could && accept.length === 1 ? 'miss' : 'right', k?.word);
  }

  const sections = (name: string, spaces: Record<string, SectionSpace>, strayLimit = 0) => {
    const a = aspect(name, strayLimit);
    for (const s of Object.values(spaces)) for (const [text, accept] of s.cases) for (const kind of ['fact', 'idea'] as const) {
      const block = { id: 'x', kind, title: guessTitle(text), markdown: text, method: 'raw' } as unknown as ParsedBlock;
      const m = mapBlock(block, { objects: s.objects, nodes: s.nodes, thoughts: [] });
      const label = (id?: string) => (id ? s.nodes.find((n) => n.id === id)?.label ?? id : '');
      const got = [m.hintNodeId, m.altNodeId].filter(Boolean).map((id) => label(id));
      // every name the sentence quotes as standing in the text does stand there
      const quoted = [...m.reason.matchAll(/نام بخش «([^»]+)»|«([^»]+)» از بخش «[^»]+» در متن آمده|«([^»]+)» و «([^»]+)» در متن آمده‌اند/g)].map((x) => x.slice(1).filter(Boolean));
      const untrue = !!m.nodeId || (got.length > 0 && (quoted.length !== got.length || !quoted.flat().every((q) => namedText(text).has(q))));
      const outcome = untrue ? 'false' : !got.length ? (accept.includes('') ? 'right' : 'miss') : got.every((g) => accept.includes(g)) ? 'right' : 'stray';
      a.add(`${kind}: ${text}`, outcome, got.join('، '));
    }
    return a;
  };

  const red = aspect('نقض خط قرمز، جفت‌های کنارگذاشته');
  const o = (id: string, type: string, content: string) => ({ id, workspaceId: 'w', type, status: 'Confirmed', title: content, content, nodeId: 'n', version: 1, createdAt: '', updatedAt: '' }) as unknown as ContextObject;
  for (const [a, b, want] of RED_LINE_PAIRS) {
    const said = detectContradictions([o('1', 'Constraint', a), o('2', 'Fact', b)]).length > 0;
    red.add(`${a} | ${b}`, said === want ? 'right' : said ? 'false' : 'miss');
  }

  // a title is a claim she reads in every list: cut, it says so
  const titles = aspect('عنوان جملهٔ بلند می‌گوید که بریده است');
  for (const t of LONG_SENTENCES) { const g = guessTitle(t); titles.add(t, g.endsWith('…') && t.startsWith(g.slice(0, -1)) ? 'right' : 'false', g); }

  const held = (id: string, title: string, content: string) => ({ ...o(id, 'Fact', content), title }) as ContextObject;
  const block = (kind: string, title: string, markdown: string) => ({ id: 'x', kind, title: title || guessTitle(markdown), markdown, method: 'raw' }) as unknown as ParsedBlock;

  // «تکراری» sets an item aside by itself: one that is not a copy is a false act
  const copies = aspect('«تکراری»، جفت‌های کنارگذاشته');
  for (const [[t1, c1], [t2, c2], want] of COPY_PAIRS) {
    const said = mapBlock(block('fact', t2, c2), { objects: [held('1', t1 || guessTitle(c1), c1)], nodes: [], thoughts: [] }).action === 'duplicate';
    copies.add(`${t1}: ${c1} | ${t2}: ${c2}`, said === want ? 'right' : said ? 'false' : 'miss');
  }

  // closing a thought is off until she taps it; offered for an item that does not answer it, it is out of place
  const closes = aspect('بستن فکر با جواب، نمونه‌های کنارگذاشته');
  for (const { thoughts, item: [kind, title, text], answers } of CLOSE_CASES) {
    const mine = thoughts.map(([k, t]) => ({ id: t, kind: k, text: t, nodeId: '', status: 'open' })) as unknown as Thought[];
    const m = mapBlock(block(kind, title, text), { objects: [], nodes: [], thoughts: mine, fromThoughts: mine.map((t) => t.id) });
    const got = m.thoughtId ?? '';
    closes.add(`${text} | ${thoughts.map(([, t]) => t).join(' / ')}`, m.closesThought ? 'false' : got === answers ? 'right' : got ? 'stray' : 'miss', got);
  }

  // the line says the text has another number, and offers to write the last one in its place: a wrong place would corrupt her text
  const numbers = aspect('عدد متفاوت در متن، نمونه‌های کنارگذاشته');
  for (const [text, unit, last, prev, want] of NUMBER_CASES) {
    const got = textNumberMismatch(text, { unit }, { value: last }, prev === null ? [] : [{ value: prev }])?.written ?? '';
    numbers.add(`${text} (${prev ?? '—'} → ${last} ${unit})`, got === want ? 'right' : got ? 'stray' : 'miss', got);
  }

  return { code: 'B12', name: 'متن‌های کنارگذاشته (قاعده‌ها روی این‌ها نوشته نشده‌اند)', aspects: [kinds, sections('بخش پیشنهادی، متن‌های سخت', SECTION_HARD), sections('بخش پیشنهادی، متن‌های عادی', SECTION_NATURAL), sections('بخش پیشنهادی، نام یک‌واژه‌ای', SECTION_NAMES, 2), red, titles, copies, closes, numbers] };
}
