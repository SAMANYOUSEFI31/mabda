import test from 'node:test';
import assert from 'node:assert/strict';
import { answerToThought, lineDraft, madeFromLine, observationOfNote, observationOfThought, toBasis } from './noteDraft';

const note = { id: 'n1', nodeId: 'home', workspaceId: 'w', createdAt: '2026-12-01T21:00:00.000Z' };

test('a note line opens the form with her words, its section and the day of the note; the kind is hers to choose (§۱۱۰)', () => {
  const d = lineDraft(note, '- مشتری گفت قیمت بالاست', '2026-12-25T10:00:00.000Z');
  assert.deepEqual([d.id, d.type, d.content, d.nodeId, d.observedOn], ['', 'Fact', 'مشتری گفت قیمت بالاست', 'home', '2026-12-02']);
  assert.deepEqual([d.source?.kind, d.source?.noteId, d.source?.quote], ['note', 'n1', 'مشتری گفت قیمت بالاست']);
  // a kind she wrote is a command, not content (typedKind.ts), and the line still knows the item it became
  const said = lineDraft(note, '- تصمیم: از بهمن گران می‌کنیم');
  assert.deepEqual([said.type, said.content, said.source?.quote], ['Decision', 'از بهمن گران می‌کنیم', 'تصمیم: از بهمن گران می‌کنیم']);
  assert.equal(madeFromLine('n1', '- تصمیم: از بهمن گران می‌کنیم', [{ ...said, id: 'o2' }])?.id, 'o2');
});

test('a thought and a whole note become the same draft: the day they were written, offered to be changed', () => {
  const t = observationOfThought({ id: 't1', nodeId: 'home', workspaceId: 'w', createdAt: '2026-12-01T21:00:00.000Z', text: 'دیروز دیدم در پارکینگ شکسته است' });
  assert.deepEqual([t.id, t.type, t.content, t.observedOn, t.source?.thoughtId], ['', 'Observation', 'دیروز دیدم در پارکینگ شکسته است', '2026-12-02', 't1']);
  const n = observationOfNote({ ...note, content: 'صف بلند بود' });
  assert.deepEqual([n.content, n.observedOn, n.source?.noteId, n.source?.thoughtId], ['صف بلند بود', '2026-12-02', 'n1', undefined]);
});

test('the line knows the item it became, and only that line of that note', () => {
  const made = { ...lineDraft(note, 'مشتری گفت قیمت بالاست'), id: 'o1' };
  assert.equal(madeFromLine('n1', '• مشتری گفت قیمت بالاست', [made])?.id, 'o1');
  assert.equal(madeFromLine('n1', 'دو نفر انصراف دادند', [made]), undefined);
  assert.equal(madeFromLine('n2', 'مشتری گفت قیمت بالاست', [made]), undefined);
  assert.equal(madeFromLine('n1', 'مشتری گفت قیمت بالاست', [{ ...made, status: 'Archived' }]), undefined, 'an archived one can be made again');
});

test('«به مبنا»: a thought and a whole note become an item by one rule; what the form says holds, and the origin is never the form\'s to say (§۱۴۲)', () => {
  const at = '2026-12-25T10:00:00.000Z';
  const thought = { ...note, id: 't1', text: 'تصمیم گرفتیم گران کنیم', facets: ['f1'], sourceNoteId: 'n1', sourceLineKey: 'k' } as never;
  const whole = { ...note, content: '[ایده] صف بلند بود' } as never;
  const a = toBasis({ thought }, 'Fact', undefined, at); const b = toBasis({ note: whole }, 'Fact', undefined, at);
  assert.deepEqual([a.status, a.provenance, a.nodeId], [b.status, b.provenance, b.nodeId]);
  assert.deepEqual([a.facets, a.content, a.source], [['f1'], 'تصمیم گرفتیم گران کنیم', { kind: 'note', thoughtId: 't1', noteId: 'n1', lineKey: 'k', quote: 'تصمیم گرفتیم گران کنیم', at }]);
  assert.deepEqual([b.content, b.source.noteId, 'observedOn' in b], ['صف بلند بود', 'n1', false]);
  // what she saw is dated by the day she wrote it, on either way there
  assert.deepEqual([toBasis({ thought }, 'Observation').observedOn, toBasis({ note: whole }, 'Observation').observedOn], ['2026-12-02', '2026-12-02']);
  const viaForm = toBasis({ thought }, 'Fact', { title: 'عنوان من', content: 'متن من', nodeId: 'work', status: 'Archived', source: { thoughtId: 'x' } }, at);
  assert.deepEqual([viaForm.title, viaForm.content, viaForm.nodeId, viaForm.facets, viaForm.status, viaForm.source.thoughtId], ['عنوان من', 'متن من', 'work', undefined, 'Confirmed', 't1']);
});

test('a question never stands in for its answer: the form opens empty under it, and with no answer the item says nothing (§۱۷۲)', () => {
  const q = { ...note, id: 't2', text: 'کی بفرستیم؟', kind: 'question', facets: ['f1'] } as never;
  const form = answerToThought(q);
  assert.deepEqual([form.type, form.title, form.content, form.source?.quote, form.facets, form.nodeId], ['Fact', '', '', 'کی بفرستیم؟', ['f1'], (note as { nodeId: string }).nodeId]);
  assert.equal(answerToThought({ ...(q as object), kind: 'open_decision' } as never).type, 'Decision');
  assert.deepEqual([toBasis({ thought: q }, 'Fact').content, toBasis({ thought: q }, 'Fact', { content: 'شنبه' }).content], ['', 'شنبه']);
  assert.equal(toBasis({ thought: { ...(q as object), kind: null } as never }, 'Fact').content, 'کی بفرستیم؟', 'a thought with no kind is never read for its «؟»');
});
