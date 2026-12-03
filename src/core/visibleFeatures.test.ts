import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleFeatures } from './visibleFeatures';
import type { FeatureState } from './visibleFeatures';

const NOW = new Date('2026-06-10T10:00:00Z');
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const empty = (p: Partial<FeatureState> = {}): FeatureState => ({ now: NOW, changes: [], relationships: [], contradictions: 0, metrics: 0, savedPacks: 0, proposed: 0, confirmed: 0, ...p });

test('a new workspace shows none of the level-2 features', () => {
  assert.deepEqual(visibleFeatures(empty()), { waitingDecisions: false, contradictions: false, metrics: false, packs: false, proposals: false });
});

test('waiting decisions need a dependency; contradictions, metrics, packs and proposals need one of their own', () => {
  assert.equal(visibleFeatures(empty({ relationships: [{ type: 'supersedes' }, { type: 'overrides' }] })).waitingDecisions, false, 'only depends_on makes an order');
  assert.equal(visibleFeatures(empty({ relationships: [{ type: 'depends_on' }] })).waitingDecisions, true);
  assert.equal(visibleFeatures(empty({ contradictions: 1 })).contradictions, true);
  assert.equal(visibleFeatures(empty({ metrics: 2 })).metrics, true);
  assert.equal(visibleFeatures(empty({ savedPacks: 1 })).packs, true);
  assert.equal(visibleFeatures(empty({ confirmed: 1 })).packs, true, 'one approved knowledge is enough to make a pack from');
  assert.equal(visibleFeatures(empty({ proposed: 3 })).proposals, true);
});

test('the features are independent: showing one never shows another', () => {
  const v = visibleFeatures(empty({ metrics: 1 }));
  assert.deepEqual(Object.entries(v).filter(([, on]) => on).map(([k]) => k), ['metrics']);
});

