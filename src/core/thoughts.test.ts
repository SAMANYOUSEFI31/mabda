import test from 'node:test';
import assert from 'node:assert/strict';


test('the name offered for a section made from a thought is its first clause', async () => {
  const { sectionNameFromThought } = await import('./thoughts.ts');
  assert.equal(sectionNameFromThought('یک بخش برای کارگاه‌ها بسازیم، شاید ماهانه'), 'یک بخش برای کارگاه‌ها بسازیم');
});

test('a mention in a thought comes back as a suggested relation when it becomes knowledge (a raw thought draws no typed relation)', async () => {
  const { toBasis } = await import('./noteDraft.ts');
  const { suggestLinks } = await import('./mentions.ts');
  const target = { id: 'k1', title: 'تخفیف نداریم', status: 'Confirmed', type: 'Constraint', content: 'x', nodeId: 'offer' } as never;
  const thought = { id: 'thought-1', kind: 'idea', text: 'برای @«تخفیف نداریم» یک جایگزین پیدا کنیم', nodeId: 'offer', createdAt: '2026-03-01T00:00:00Z' } as never;
  const draft = toBasis({ thought }, 'Fact');
  assert.deepEqual(suggestLinks({ text: draft.content ?? '', objects: [target], relationships: [] }).map((s) => s.targetId), ['k1']);
});
