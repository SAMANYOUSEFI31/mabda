/**
 * The precision bar of every automatic guess in «افزودن» (the user, 2026-11-30): whatever a guess DOES or SAYS must be right; a
 * guess that cannot be sure stays quiet. Each test below runs a rule over realistic Persian examples (heuristicFixtures.ts) and
 * fails on the first wrong claim. A miss (staying quiet when it could have spoken) is allowed and counted in the message.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASK_ONLY, DUPLICATE_PAIRS, PASTE_SHAPES, THOUGHT_QUESTIONS, TRUTH_KINDS } from './heuristicFixtures';
import { kindSign } from './knowledgeGuess';
import { findExactDuplicate, findNearDuplicate } from './quickCapture';
import { looksStructured } from './answerStructure';
import { guessThoughtKind } from './thoughts';
import type { Thought } from '../types';

test('the words of a truth never SET its kind; a likely decision or rule is only asked about', () => {
  let quiet = 0, asked = 0, askedRight = 0;
  for (const [text, gold] of TRUTH_KINDS) {
    const s = kindSign(text);
    if (!s) { if (gold !== 'Fact') quiet++; continue; }
    if (!s.sure) { asked++; if (s.type === gold) askedRight++; continue; }
    assert.fail(`«${text}» was set to ${s.type} from «${s.word}»: words only ask (knowledgeGuess.ts)`);
  }
  assert.equal(quiet, 0, 'every decision and red line of the examples is asked about');
  assert.equal(askedRight, asked, 'what is asked about in the examples is a rule');
  for (const text of ASK_ONLY) assert.equal(kindSign(text)?.sure, false, `«${text}» may be asked about, never set`);
});

test('«همین را پیش‌تر نوشته‌ای» is said only of the same words', () => {
  for (const [a, b, dup] of DUPLICATE_PAIRS) {
    const th = [{ id: 't', workspaceId: 'w', nodeId: '', kind: 'idea', text: a, status: 'open', createdAt: '', updatedAt: '' } as Thought];
    const said = !!(findExactDuplicate(b, th, []) ?? findNearDuplicate(b, th, []));
    assert.equal(said, dup, said ? `«${b}» was called a duplicate of «${a}»` : `«${b}» was not seen as «${a}»`);
  }
});

test('«شبیه پاسخ یک ابزار است» is said only of headings or a table', () => {
  for (const [text, shaped] of PASTE_SHAPES) assert.equal(looksStructured(text), shaped, JSON.stringify(text));
});

test('a thought is called a question only when a line of it asks one', () => {
  for (const [text, q] of THOUGHT_QUESTIONS) assert.equal(guessThoughtKind(text) === 'question', q, JSON.stringify(text));
});
