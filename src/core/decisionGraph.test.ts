import { readStatus } from './contextStatus';
import type { ContextState } from '../types';
import test from 'node:test';
import assert from 'node:assert/strict';
import { askedReviews, dependencyEdges, dependentsOf, needsReview, planDecisions, reviewReason, waitingBehind } from './decisionGraph';
import type { ContextChange, ContextObject, ContextRelationship } from '../types';

const obj = (id: string, o: Partial<ContextObject> = {}): ContextObject => ({
  id, workspaceId: 'w', type: 'Decision', status: 'Confirmed', provenance: 'User Input', title: id, content: id, nodeId: 'business', version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...o,
});
/** dep('B','A') = B depends on A */
const dep = (from: string, to: string): ContextRelationship => ({ id: `${from}>${to}`, sourceId: from, targetId: to, type: 'depends_on', createdAt: '2026-01-01T00:00:00Z' });
const chg = (objectId: string, kind: ContextChange['kind'], at: string, after?: Record<string, unknown>): ContextChange => ({ id: `${objectId}${kind}${at}`, workspaceId: 'w', objectId, fromVersion: 1, toVersion: 2, kind, actor: 'user', at, ...(after ? { after } : {}) });
const ids = (layers: ReturnType<typeof planDecisions>['layers']) => layers.map((l) => l.map((u) => u.ids.join('+')));

test('chain A ← B ← C: layers follow the order; ready vs blocked vs done', () => {
  const objects = [obj('A'), obj('B', { status: 'Proposed' }), obj('C', { status: 'Proposed' })];
  const p = planDecisions(objects, [dep('B', 'A'), dep('C', 'B')]);
  assert.deepEqual(ids(p.layers), [['A'], ['B'], ['C']]);
  assert.deepEqual(p.layers.map((l) => l[0].state), ['done', 'ready', 'blocked'], 'B can be decided (A is Confirmed); C waits for B');
  assert.deepEqual(p.layers[2][0].blockedBy, ['B']);
  assert.deepEqual(p.groups, []);
});

test('a cycle is a «concurrent decision» group, not an error; layers still work around it', () => {
  const objects = [obj('X'), obj('A', { status: 'Proposed' }), obj('B', { status: 'Proposed' }), obj('C', { status: 'Proposed' })];
  const p = planDecisions(objects, [dep('A', 'B'), dep('B', 'A'), dep('A', 'X'), dep('C', 'B')]);
  assert.deepEqual(p.groups, [['A', 'B']]);
  assert.deepEqual(ids(p.layers), [['X'], ['A+B'], ['C']]);
  assert.equal(p.layers[1][0].concurrent, true);
  assert.equal(p.layers[1][0].state, 'ready', 'its outside input X is Confirmed');
  assert.equal(p.layers[2][0].state, 'blocked');
});

test('self-loop = one-member cycle; superseded/archived objects and non depends_on relations are ignored', () => {
  const objects = [obj('A', { status: 'Proposed' }), obj('B', { status: 'Superseded' }), obj('C')];
  const rels = [dep('A', 'A'), dep('A', 'B'), { ...dep('C', 'A'), type: 'supersedes' as const }];
  assert.deepEqual(dependencyEdges(objects, rels), [{ from: 'A', to: 'A' }]);
  const p = planDecisions(objects, rels);
  assert.deepEqual(p.groups, [['A']]);
  assert.deepEqual(planDecisions([obj('A')], []).layers, [], 'objects without edges are not part of the graph');
});

test('dependentsOf: transitive, nearest first, multiple dependents, cycle-safe, never itself', () => {
  const rels = [dep('B', 'A'), dep('C', 'B'), dep('D', 'A'), dep('A', 'C')];
  assert.deepEqual(dependentsOf('A', rels), ['B', 'D', 'C']);
  assert.deepEqual(dependentsOf('D', rels), []);
  const objects = [obj('A'), obj('B', { status: 'Archived' }), obj('C'), obj('D')];
  assert.deepEqual(dependentsOf('A', rels, objects), ['D'], 'C only depends on the archived B, so it drops out of the active graph');
});

test('needsReview: a changed dependency flags the dependent (and the chain behind it) until it is reviewed or rewritten', () => {
  const objects = [obj('A'), obj('B'), obj('C')];
  const rels = [dep('B', 'A'), dep('C', 'B')];
  const none = needsReview(objects, rels, [chg('A', 'created', '2026-01-01T00:00:00Z'), chg('B', 'created', '2026-01-01T00:00:00Z')]);
  assert.equal(none.size, 0, 'nothing changed yet');

  const edited = [chg('A', 'edited', '2026-02-01T00:00:00Z', { content: 'new' })];
  const r = needsReview(objects, rels, edited);
  assert.deepEqual([...r.keys()].sort(), ['B', 'C'], 'direct and transitive dependents');
  assert.deepEqual(r.get('B')!.changedDependencies, [{ id: 'A', at: '2026-02-01T00:00:00Z' }]);

  const reviewedB = [...edited, chg('B', 'review_accepted', '2026-02-02T00:00:00Z')];
  assert.equal(needsReview(objects, rels, reviewedB).size, 0, 'B is still right as it was, so nothing under C changed: one change is asked once (§۱۰۹)');

  const rewritten = [...edited, chg('B', 'edited', '2026-02-02T00:00:00Z', { content: 'adapted' })];
  const r2 = needsReview(objects, rels, rewritten);
  assert.equal(r2.has('B'), false, 'editing B itself counts as having looked at it');
  assert.deepEqual(r2.get('C')!.changedDependencies, [{ id: 'B', at: '2026-02-02T00:00:00Z' }], 'C is asked about B\'s own new text, not about A again');

  const again = [...reviewedB, chg('A', 'edited', '2026-03-01T00:00:00Z', { content: 'newer' })];
  assert.deepEqual([...needsReview(objects, rels, again).keys()].sort(), ['B', 'C'], 'a change after the answer is a new question');
});

test('one change is asked once: what rests on it only through an open item waits behind that item, and no cause is lost (§۱۰۹)', () => {
  const at = '2026-02-01T00:00:00Z';
  const change = chg('A', 'edited', at, { content: 'new' });
  const objects = [obj('A'), obj('B'), obj('C')];
  const chain = [dep('B', 'A'), dep('C', 'B')];
  const r = needsReview(objects, chain, [change]);
  assert.deepEqual([...askedReviews(r).keys()], ['B'], 'the one the change reaches first is asked');
  assert.deepEqual(waitingBehind('B', r), ['C'], 'and its row can say who waits for the answer');
  assert.equal(r.has('C'), true, 'C is still «قدیمی»: never sent as fact while the question is open');

  // C also rests on A directly: its own question
  const direct = needsReview(objects, [...chain, dep('C', 'A')], [change]);
  assert.deepEqual([...askedReviews(direct).keys()].sort(), ['B', 'C']);
  assert.deepEqual([...needsReview(objects, [...chain, dep('C', 'A')], [change, chg('B', 'review_accepted', '2026-02-02T00:00:00Z')]).keys()], ['C'], 'the answer on B does not answer for C');

  // a second, direct cause: C is asked now and both causes stay named
  const two = needsReview([...objects, obj('D')], [...chain, dep('C', 'D')], [change, chg('D', 'edited', at, { content: 'x' })]);
  assert.deepEqual([...askedReviews(two).keys()].sort(), ['B', 'C']);
  assert.deepEqual(two.get('C')!.changedDependencies.map((x) => x.id), ['A', 'D']);

  // marked by hand: asked, whatever is above it
  const marked = needsReview([obj('A'), obj('B'), obj('C', { status: 'Confirmed', reviewMark: true })], chain, [change]);
  assert.deepEqual([...askedReviews(marked).keys()].sort(), ['B', 'C']);

  // the item between is decided elsewhere (in a contradiction, so out of the list given), expired or replaced: it hides nothing
  assert.deepEqual([...askedReviews(new Map([...r].filter(([id]) => id !== 'B'))).keys()], ['C']);
  assert.deepEqual([...askedReviews(needsReview([obj('A'), obj('B', { validUntil: '2020-01-01' }), obj('C')], chain, [change])).keys()], ['C']);
  assert.deepEqual([...askedReviews(needsReview([obj('A'), obj('B', { status: 'Superseded' }), obj('C')], chain, [change])).keys()], ['C']);

  // a longer chain and a ring: someone is always asked
  const long = needsReview([...objects, obj('D')], [...chain, dep('D', 'C')], [change]);
  assert.deepEqual([...askedReviews(long).keys()], ['B']);
  assert.deepEqual(waitingBehind('B', long).sort(), ['C', 'D']);
  const ring = needsReview([...objects, obj('D')], [dep('B', 'A'), dep('C', 'B'), dep('B', 'C')], [change]);
  assert.deepEqual([...askedReviews(ring).keys()], ['B']);
});

test('«هنوز درست است» on one item settles another only when it was that one\'s only cause (§۱۰۹)', () => {
  const at = '2026-02-01T00:00:00Z', yes = '2026-02-02T00:00:00Z';
  const A = chg('A', 'edited', at, { content: 'x' }), D = chg('D', 'edited', at, { content: 'y' });
  // C rests on two items, each open for its own change: one answer leaves C waiting for the other, both settle it
  const objects = ['A', 'B', 'C', 'D', 'E'].map((id) => obj(id));
  const rels = [dep('B', 'A'), dep('C', 'B'), dep('E', 'D'), dep('C', 'E')];
  const both = needsReview(objects, rels, [A, D]);
  assert.deepEqual([[...askedReviews(both).keys()].sort(), waitingBehind('B', both), waitingBehind('E', both)], [['B', 'E'], ['C'], ['C']]);
  const one = needsReview(objects, rels, [A, D, chg('B', 'review_accepted', yes)]);
  assert.deepEqual([[...one.keys()].sort(), one.get('C')!.changedDependencies.map((c) => c.id)], [['C', 'E'], ['D']], 'C stays, and names only the cause that remains');
  assert.equal(needsReview(objects, rels, [A, D, chg('B', 'review_accepted', yes), chg('E', 'review_accepted', yes)]).size, 0);
  // a second road to the same change, through an item that is never asked (an observation): the answer on B does not close it
  const roads = [obj('A'), obj('B'), obj('O', { type: 'Observation' }), obj('C')];
  const two = [dep('B', 'A'), dep('O', 'A'), dep('C', 'B'), dep('C', 'O')];
  assert.deepEqual([...askedReviews(needsReview(roads, two, [A, chg('B', 'review_accepted', yes)])).keys()], ['C']);
});

test('needsReview: moving a dependency between sections or moving a Node does not count; multiple changes are listed', () => {
  const objects = [obj('A'), obj('P'), obj('Y')];
  const rels = [dep('Y', 'A'), dep('Y', 'P')];
  assert.equal(needsReview(objects, rels, [chg('A', 'edited', '2026-02-01T00:00:00Z', { nodeId: 'offer' }), chg('A', 'status_changed', '2026-02-02T00:00:00Z', { status: 'Confirmed', reviewMark: true })]).size, 0);
  assert.equal(needsReview(objects, rels, [chg('node:offer', 'node_moved', '2026-02-03T00:00:00Z')]).size, 0, 'structural moves are not content changes of a dependency');
  const r = needsReview([obj('A'), obj('P', { status: 'Superseded' }), obj('Y')], rels, [chg('A', 'edited', '2026-02-01T00:00:00Z', { title: 't' }), chg('P', 'superseded', '2026-02-05T00:00:00Z')]);
  assert.deepEqual(r.get('Y')!.changedDependencies.map((d) => d.id), ['A', 'P']);
  assert.equal(r.get('Y')!.since, '2026-02-05T00:00:00Z');
});

test('needsReview in a cycle terminates; Proposed / archived dependents are never flagged', () => {
  const objects = [obj('A'), obj('B'), obj('Q', { status: 'Proposed' })];
  const rels = [dep('A', 'B'), dep('B', 'A'), dep('Q', 'A')];
  const r = needsReview(objects, rels, [chg('A', 'edited', '2026-02-01T00:00:00Z', { content: 'x' })]);
  assert.deepEqual([...r.keys()], ['B'], 'A rewrote itself; Q is only a proposal');
});

import { flipFlops, unitBonds, waitingDecisions } from './decisionGraph';

test('waitingDecisions: steps of what is left (the blocker named); a concurrent unit is one item of its step; done units are not listed', () => {
  const objects = [obj('A'), obj('B', { status: 'Proposed' }), obj('C', { status: 'Proposed' }), obj('X', { status: 'Proposed' }), obj('Y', { status: 'Proposed' })];
  const w = waitingDecisions(planDecisions(objects, [dep('B', 'A'), dep('C', 'B'), dep('X', 'Y'), dep('Y', 'X')]));
  assert.deepEqual(w.stages.map((s) => s.map((u) => [u.ids, u.state, u.blockedBy])), [[[['B'], 'ready', []], [['X', 'Y'], 'ready', []]], [[['C'], 'blocked', ['B']]]]);
});

test('stages: 1 → a group of 4 → a group of 2 (the user\'s example) is three steps, each group one unit, each step waiting on the one before', () => {
  const p = (id: string) => obj(id, { status: 'Proposed' });
  const objects = [p('S'), p('a'), p('b'), p('c'), p('d'), p('x'), p('y')];
  const rels = [dep('a', 'S'), dep('a', 'b'), dep('b', 'c'), dep('c', 'd'), dep('d', 'a'), dep('x', 'y'), dep('y', 'x'), dep('x', 'c')];
  const w = waitingDecisions(planDecisions(objects, rels));
  assert.deepEqual(w.stages.map((s) => s.map((u) => [u.ids, u.concurrent, u.blockedBy])), [
    [[['S'], false, []]],
    [[['a', 'b', 'c', 'd'], true, ['S']]],
    [[['x', 'y'], true, ['a', 'b', 'c', 'd']]],
  ]);
  // once the first step is settled, the group of 4 is «now» and the pair is the step after it
  const after = waitingDecisions(planDecisions(objects.map((o) => (o.id === 'S' ? { ...o, status: 'Confirmed' as const } : o)), rels));
  assert.deepEqual(after.stages.map((s) => s.map((u) => u.ids.length)), [[4], [2]]);
});

test('a unit is settled as a whole: resting on a CONFIRMED member of an open concurrent unit is still waiting (that member can change with the others)', () => {
  const objects = [obj('P'), obj('Q', { status: 'Proposed' }), obj('D', { status: 'Proposed' })];
  const w = waitingDecisions(planDecisions(objects, [dep('P', 'Q'), dep('Q', 'P'), dep('D', 'P')]));
  assert.deepEqual(w.stages.map((s) => s.map((u) => [u.ids, u.state, u.blockedBy])), [[[['P', 'Q'], 'ready', []]], [[['D'], 'blocked', ['Q']]]]);
});

test('unitBonds: a ring reads as a ring, each member with what it rests on inside the unit', () => {
  assert.deepEqual(unitBonds(['A', 'B', 'C'], [dep('A', 'C'), dep('C', 'B'), dep('B', 'A'), dep('A', 'Z')]), [{ id: 'A', restsOn: ['C'] }, { id: 'C', restsOn: ['B'] }, { id: 'B', restsOn: ['A'] }]);
});

test('flipFlops: a decision replaced 3+ times (chain from the Change log) is flagged; fewer is not; cycles terminate', () => {
  const sup = (oldId: string, newId: string): ContextChange => chg(oldId, 'superseded', `2026-0${oldId.length}-01T00:00:00Z`, { supersededById: newId });
  const objects = [obj('d1', { status: 'Superseded' }), obj('d2', { status: 'Superseded' }), obj('d3', { status: 'Superseded' }), obj('d4'), obj('e1', { status: 'Superseded' }), obj('e2')];
  const changes = [sup('d1', 'd2'), sup('d2', 'd3'), sup('d3', 'd4'), sup('e1', 'e2')];
  assert.deepEqual(flipFlops(objects, changes), [{ id: 'd4', times: 3 }]);
  assert.deepEqual(flipFlops(objects, changes, 1).map((x) => x.id), ['d4', 'e2']);
  const cyc = [sup('p', 'q'), sup('q', 'p')];
  assert.doesNotThrow(() => flipFlops([obj('p'), obj('q')], cyc, 1));
});

test('needsReview: a relation to a suggestion (Proposed) does not make truth «need a look» — thinking never reaches the truth engines', () => {
  const objects = [obj('A'), obj('B', { status: 'Proposed' }), obj('C')];
  const rels = [dep('C', 'B')];
  const edited = [chg('B', 'edited', '2026-02-01T00:00:00Z', { content: 'new' }), chg('C', 'created', '2026-01-01T00:00:00Z')];
  assert.equal(needsReview(objects, rels, edited).size, 0, 'C rests on a suggestion that changed: not flagged');
  const approved = [obj('A'), obj('B'), obj('C')];
  assert.deepEqual([...needsReview(approved, rels, edited).keys()], ['C'], 'once B is approved the same relation is real');
});

test('flipFlops: a decision changed again and again by direct edits WITH a reason counts too; a typo fix (no reason) does not (algorithm review #9)', () => {
  const edit = (id: string, at: string, reason?: string): ContextChange => ({ ...chg(id, 'edited', at, { content: `نسخه ${at}` }), ...(reason ? { reason } : {}) });
  const changes = [edit('d', '2026-01-01T00:00:00Z', 'تغییر نظر'), edit('d', '2026-02-01T00:00:00Z', 'دوباره'), edit('d', '2026-03-01T00:00:00Z', 'باز هم'), edit('f', '2026-01-01T00:00:00Z'), edit('f', '2026-02-01T00:00:00Z'), edit('f', '2026-03-01T00:00:00Z')];
  assert.deepEqual(flipFlops([obj('d'), obj('f')], changes), [{ id: 'd', times: 3 }]);
  assert.deepEqual(flipFlops([obj('x', { type: 'Fact' })], [edit('x', '2026-01-01T00:00:00Z', 'a'), edit('x', '2026-02-01T00:00:00Z', 'b'), edit('x', '2026-03-01T00:00:00Z', 'c')]), [], 'a fact that is updated is not «changing a decision»');
});

test('needsReview is the ONE «قدیمی»: a stored «Needs Review» is in it with its reason, until «هنوز درست است» (review_accepted) clears it', () => {
  const o = (id: string, status: ContextState) => ({ id, workspaceId: 'w', type: 'Decision', ...readStatus(status), provenance: 'User Input', title: id, content: '', nodeId: 'n', version: 1, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' }) as ContextObject;
  const marked = { id: 'm1', workspaceId: 'w', objectId: 'X', fromVersion: 1, toVersion: 1, kind: 'status_changed', actor: 'user', at: '2026-01-05T00:00:00Z', reason: 'ظرفیت تیم عوض شد.', after: { status: 'Needs Review' } } as unknown as ContextChange;
  const r = needsReview([o('X', 'Needs Review')], [], [marked]);
  assert.deepEqual(r.get('X'), { changedDependencies: [], since: '2026-01-05T00:00:00Z', marked: { at: '2026-01-05T00:00:00Z', reason: 'ظرفیت تیم عوض شد.' } });
  assert.equal(reviewReason(r.get('X')!, (id) => id), 'ظرفیت تیم عوض شد.');
  const accepted = { ...marked, id: 'm2', kind: 'review_accepted', at: '2026-01-06T00:00:00Z', after: undefined, reason: undefined } as unknown as ContextChange;
  assert.equal(needsReview([o('X', 'Needs Review')], [], [marked, accepted]).size, 0, 'accepted after it was marked: no longer «قدیمی», even if the stored status was never put back');
  assert.equal(needsReview([o('X', 'Confirmed')], [], [marked]).size, 0, 'a mark in the history of a truth that is Confirmed now does not count');
});

test('dependencyChange: the dependency text when the item was last looked at, and now (or what replaced it); nothing when the text did not change', async () => {
  const { dependencyChange } = await import('./decisionGraph');
  const objs = [obj('P', { content: 'ماهی ۹۵۰' }), obj('Old', { status: 'Superseded', content: 'رایگان', supersededById: 'New' }), obj('New', { content: 'تا ۳ کیلومتر رایگان' })];
  const ch = [chg('P', 'edited', '2026-02-01T00:00:00Z', { content: 'ماهی ۹۵۰' }), chg('Old', 'superseded', '2026-02-02T00:00:00Z', { status: 'Superseded', supersededById: 'New' })];
  ch[0].before = { content: 'ماهی ۹۰۰' };
  assert.deepEqual(dependencyChange('P', '2026-01-01T00:00:00Z', ch, objs), { before: 'ماهی ۹۰۰', after: 'ماهی ۹۵۰' });
  assert.deepEqual(dependencyChange('Old', '2026-01-01T00:00:00Z', ch, objs), { before: 'رایگان', after: 'تا ۳ کیلومتر رایگان' });
  assert.equal(dependencyChange('P', '2026-03-01T00:00:00Z', ch, objs), undefined, 'reviewed after the change');
});

test('togetherSteps: after «تأیید با هم» no member is «قدیمی» because of the act, whichever order the edits were saved in (Gemini: two confirmed members both edited)', async () => {
  const { togetherSteps } = await import('./decisionGraph');
  const rels = [dep('A', 'B'), dep('B', 'C'), dep('C', 'A')];
  for (const order of [['A', 'B'], ['B', 'A'], ['A', 'C', 'B'], ['B']]) {
    const objects = [obj('A'), obj('B'), obj('C', { status: 'Proposed' })];
    const changes: ContextChange[] = ['A', 'B', 'C'].map((id) => chg(id, 'created', '2026-01-01T00:00:00Z'));
    let t = 0;
    const at = () => `2026-02-01T00:00:${String(++t).padStart(2, '0')}Z`;
    for (const { id, step } of togetherSteps(['A', 'B', 'C'], (x) => objects.find((o) => o.id === x)?.status, order)) {
      if (step === 'edit') changes.push(chg(id, 'edited', at(), { content: `new ${id}` }));
      if (step === 'confirm') { changes.push(chg(id, 'proposal_accepted', at(), { status: 'Confirmed' })); objects.find((o) => o.id === id)!.status = 'Confirmed'; }
      if (step === 'accept') changes.push(chg(id, 'review_accepted', at()));
    }
    assert.deepEqual([...needsReview(objects, rels, changes).keys()], [], `edits saved in the order ${order.join(', ')}`);
  }
});

test('needsReview: a dependency reached through others carries the shortest path between (via); a direct one carries none', () => {
  // C → B → A and C → D → E → A: A is reached in two hops through B (shortest), not three through D, E
  const objects = [obj('A'), obj('B'), obj('C'), obj('D'), obj('E')];
  const rels = [dep('C', 'B'), dep('B', 'A'), dep('C', 'D'), dep('D', 'E'), dep('E', 'A')];
  const r = needsReview(objects, rels, [chg('A', 'edited', '2026-02-01T00:00:00Z', { content: 'new' })]);
  assert.deepEqual(r.get('C')!.changedDependencies, [{ id: 'A', at: '2026-02-01T00:00:00Z', via: ['B'] }]);
  assert.deepEqual(r.get('B')!.changedDependencies, [{ id: 'A', at: '2026-02-01T00:00:00Z' }], 'direct: no path, no extra words');
  assert.deepEqual(r.get('D')!.changedDependencies, [{ id: 'A', at: '2026-02-01T00:00:00Z', via: ['E'] }]);
  const t = (id: string) => ({ A: 'قیمت', B: 'منو', C: 'تابلو', D: 'د', E: 'ه' } as Record<string, string>)[id];
  assert.equal(reviewReason(r.get('C')!, t), '«قیمت» عوض شده است، و این از راه «منو» به آن تکیه دارد.');
  assert.equal(reviewReason(r.get('B')!, t), '«قیمت» عوض شده است، و این به آن تکیه دارد.');
});

test('needsReview: an observation records a day, so a change in what it rests on does not make it stale (decisions §۸۳)', () => {
  const objects = [obj('A'), obj('O', { type: 'Observation', observedOn: '2026-01-10' }), obj('B')];
  const rels = [dep('O', 'A'), dep('B', 'O')];
  const r = needsReview(objects, rels, [chg('A', 'edited', '2026-02-01T00:00:00Z', { content: 'new' })]);
  assert.equal(r.has('O'), false, 'what happened that day still happened');
  assert.equal(r.has('B'), true, 'what rests on it through the chain is still told');
});
