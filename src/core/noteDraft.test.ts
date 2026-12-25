import test from 'node:test';
import assert from 'node:assert/strict';
import { madeFromLine, observationDraft } from './noteDraft';

const note = { id: 'n1', nodeId: 'home', workspaceId: 'w', createdAt: '2026-12-01T21:00:00.000Z' };

test('a note line becomes the draft of an observation: her words, its section, and the Tehran day the note was written', () => {
  const d = observationDraft(note, '- مشتری گفت قیمت بالاست', '2026-12-25T10:00:00.000Z');
  assert.deepEqual([d.id, d.type, d.content, d.nodeId, d.observedOn], ['', 'Observation', 'مشتری گفت قیمت بالاست', 'home', '2026-12-02']);
  assert.deepEqual([d.source?.kind, d.source?.noteId, d.source?.quote], ['note', 'n1', 'مشتری گفت قیمت بالاست']);
});

test('the line knows the item it became, and only that line of that note', () => {
  const made = { ...observationDraft(note, 'مشتری گفت قیمت بالاست'), id: 'o1' };
  assert.equal(madeFromLine('n1', '• مشتری گفت قیمت بالاست', [made])?.id, 'o1');
  assert.equal(madeFromLine('n1', 'دو نفر انصراف دادند', [made]), undefined);
  assert.equal(madeFromLine('n2', 'مشتری گفت قیمت بالاست', [made]), undefined);
  assert.equal(madeFromLine('n1', 'مشتری گفت قیمت بالاست', [{ ...made, status: 'Archived' }]), undefined, 'an archived one can be made again');
});
