import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { OWNER_ACCESS_NOTICE, OWNER_NOTICE_VERSION } from './ownerNotice.ts';

// the text each version was accepted with; changing the notice means: add a line here AND raise OWNER_NOTICE_VERSION
const ACCEPTED: Record<number, string> = { 1: '35ab948bc97c133a', 2: '5dea3b0c9bdd5745', 3: 'c0a69e001f0cc781', 4: '44836d375cb2f889', 5: 'ba76a7a511f427ef', 6: '1ac56538e38d9c33' };

test('a changed owner-access notice comes with a new version (so everyone is asked again)', () => {
  const now = crypto.createHash('sha256').update(OWNER_ACCESS_NOTICE).digest('hex').slice(0, 16);
  assert.equal(ACCEPTED[OWNER_NOTICE_VERSION], now, 'the notice text changed: raise OWNER_NOTICE_VERSION and record the new text here');
});
