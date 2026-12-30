/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * decisions §۸۳: every waiting decision (suggestion, rewrite, contradiction, «قدیمی», due assumption) is decided in ONE list,
 * «منتظر تو»: the whole space's on Home, a section's own part of it on that section's page (§۱۷۷). «فکر» holds her own thoughts only. Red = re-read the reason in §۸۳ before changing it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('«فکر» draws no decision surface: no inbox, no contradiction, no rewrite, no «قدیمی»', () => {
  for (const f of ['components/thinking/ThinkingSpace.tsx', 'app/thinking/ThinkingPage.tsx']) {
    const s = src(f);
    for (const part of ['ProposalInbox', 'ContradictionPanel', 'ReviewEvidence', 'WaitingDecisions', 'onApproveDraft']) assert.ok(!s.includes(part), `${f} still has ${part}`);
  }
});

test('Home and a section draw the one list of what waits, and a count that names «منتظر تو» opens it', () => {
  assert.ok(src('app/home/WaitingPanel.tsx').includes('<WaitingDecisions'));
  for (const p of ['app/home/HomePage.tsx', 'app/section/SectionPage.tsx']) assert.ok(src(p).includes('<WaitingPanel'), p);
  const core = src('app/shell/useAppCore.tsx');
  assert.match(core, /kinds\?\.includes\('waiting'\)\) \{ openWaiting/);
  assert.match(core, /const openWaiting = [\s\S]{0,200}openSection\(nodeId, \{ own \}\); else setActiveTab\('home'\)/);
});

/**
 * decisions §۹۳: a sentence that sends her somewhere names the act that is there. A thought goes to «مبنا» with «به مبنا» (confirmed at
 * once, §۶۴); «تأیید» is the answer to a suggestion, and a suggestion or rewrite waits in «خانه», never in «فکر».
 */
test('no sentence asks her to «تأیید» a thought, or to go to «فکر» for a decision', () => {
  const walk = (p: string): string[] => readdirSync(p, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${p}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [`${p}/${e.name}`] : []));
  const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
  const wrong = [/«فکر»[^'"`\n]{0,40}تأیید(ش|شان)? کن(ی)?(?![ا-ی])/, /فکری[^'"`\n]{0,40}تأیید(ش)? کن(ی)?(?![ا-ی])/];
  const found = walk(root).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (/^\s*(\*|\/\/)/.test(l) || !wrong.some((r) => r.test(l)) ? [] : [`${f.slice(root.length)}:${i + 1}`])));
  assert.deepEqual(found, []);
});
