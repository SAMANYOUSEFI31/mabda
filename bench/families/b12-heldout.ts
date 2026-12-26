/**
 * B12 — the guesses on texts they were NOT written on (bench/heldout.ts, decisions §۱۱۰). Two questions are kept apart:
 *   false — the sentence it says is untrue, or it acted by itself. Zero, like every family.
 *   miss  — it stayed quiet, or what it offered is true but out of place («نابجا» in the note: the name of the section is in the text,
 *           the text is about something else). An offer is off until she taps it; a needless one still costs a glance, so it is never «right».
 */
import { aspect, type FamilyResult } from '../lib';
import { KIND_TEXTS, LONG_SENTENCES, RED_LINE_PAIRS, SECTION_HARD, SECTION_NATURAL, type SectionSpace } from '../heldout';
import { mapBlock } from '../../src/core/answerMapping';
import type { ParsedBlock } from '../../src/core/answerParser';
import { detectContradictions } from '../../src/core/contextEngine';
import { guessTitle, kindSign } from '../../src/core/knowledgeGuess';
import { namedText } from '../../src/core/namedIn';
import type { ContextObject } from '../../src/types';

export function runB12(): FamilyResult {
  const kinds = aspect('پرسش نوع از واژه‌ها، متن‌های کنارگذاشته');
  for (const [want, text] of KIND_TEXTS) {
    const k = kindSign(text);
    const accept = want.split('|');
    const got = k ? k.type.toLowerCase() : '';
    const could = accept.includes('constraint') || accept.includes('decision');
    // it only asks: the one thing it can say falsely is a word that is not in the text, or setting the kind itself
    const untrue = !!k && (k.sure || !k.word.split(' … ').every((w) => namedText(text).has(w)));
    kinds.add(text, untrue ? 'false' : got ? (accept.includes(got) ? 'right' : 'miss') : could && accept.length === 1 ? 'miss' : 'right', got && !accept.includes(got) ? `نابجا: ${k!.word}` : k?.word);
  }

  const sections = (name: string, spaces: Record<string, SectionSpace>) => {
    const a = aspect(name);
    for (const s of Object.values(spaces)) for (const [text, accept] of s.cases) for (const kind of ['fact', 'idea'] as const) {
      const block = { id: 'x', kind, title: guessTitle(text), markdown: text, method: 'raw' } as unknown as ParsedBlock;
      const m = mapBlock(block, { objects: s.objects, nodes: s.nodes, thoughts: [] });
      const label = (id?: string) => (id ? s.nodes.find((n) => n.id === id)?.label ?? id : '');
      const got = [m.hintNodeId, m.altNodeId].filter(Boolean).map((id) => label(id));
      // every name the sentence quotes as standing in the text does stand there
      const quoted = [...m.reason.matchAll(/نام بخش «([^»]+)»|«([^»]+)» در متن آمده و/g)].map((x) => x[1] ?? x[2]);
      const untrue = !!m.nodeId || (got.length > 0 && (quoted.length !== got.length || !quoted.every((q) => namedText(text).has(q))));
      const outcome = untrue ? 'false' : !got.length ? (accept.includes('') ? 'right' : 'miss') : got.every((g) => accept.includes(g)) ? 'right' : 'miss';
      a.add(`${kind}: ${text}`, outcome, got.length && outcome === 'miss' ? `نابجا: ${got.join('، ')}` : got.join('، '));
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

  return { code: 'B12', name: 'متن‌های کنارگذاشته (قاعده‌ها روی این‌ها نوشته نشده‌اند)', aspects: [kinds, sections('بخش پیشنهادی، متن‌های سخت', SECTION_HARD), sections('بخش پیشنهادی، متن‌های عادی', SECTION_NATURAL), red, titles] };
}
