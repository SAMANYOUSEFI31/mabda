/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * decisions.md §۸۳: every waiting decision (suggestion, rewrite, contradiction, «قدیمی», due assumption) is decided in ONE place,
 * Home's «منتظر تو». «فکر» holds her own thoughts only. Red = re-read the reason in §۸۳ before changing it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('«فکر» draws no decision surface: no inbox, no contradiction, no rewrite, no «قدیمی»', () => {
  for (const f of ['components/thinking/ThinkingSpace.tsx', 'app/thinking/ThinkingPage.tsx']) {
    const s = src(f);
    for (const part of ['ProposalInbox', 'ContradictionPanel', 'ReviewEvidence', 'WaitingDecisions', 'onApproveDraft']) assert.ok(!s.includes(part), `${f} still has ${part}`);
  }
});

test('Home draws the waiting decisions, and a count that names «منتظر تو» opens Home', () => {
  assert.ok(src('app/home/HomePage.tsx').includes('<WaitingDecisions'));
  const core = src('app/shell/useAppCore.tsx');
  assert.match(core, /kinds\?\.includes\('waiting'\)\) \{ openWaiting/);
  assert.match(core, /const openWaiting = [^\n]*setActiveTab\('home'\)/);
});
