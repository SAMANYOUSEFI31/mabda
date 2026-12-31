import test from 'node:test';
import assert from 'node:assert/strict';
import { HOME_TOP, UPKEEP_GROUPS, WAITING_GROUPS, waitingGroupWhy, gapDraft, homeActions, homeHasStarted } from './homeActions';
import type { HomeInput } from './homeActions';
import type { ReviewNeed } from './decisionGraph';

const NOW = new Date('2026-06-01T10:00:00Z');
const base = (p: Partial<HomeInput> = {}): HomeInput => ({ now: NOW, stale: [], deliverables: [], contradictions: [], reviews: [], proposedCount: 0, dueDecisions: 0, ...p });
const dl = (id: string, title: string, daysAgo: number) => ({ id, title, createdAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString() });

/** every line, the first ones and the rest */
const homeSections = (input: Parameters<typeof homeActions>[0]) => { const r = homeActions(input); const waiting = [...r.top, ...r.rest]; return { waiting, empty: r.total === 0 }; };

test('an output alone starts Home; a truly empty space does not', () => {
  assert.equal(homeHasStarted({ knowledge: 0, actions: 0, openThoughts: 0, notes: 0, outputs: 1 }), true);
  assert.equal(homeHasStarted({ knowledge: 0, actions: 0, openThoughts: 0, notes: 0, outputs: 0 }), false);
});

test('nothing to do → no actions (the page says everything is in order)', () => {
  assert.deepEqual(homeActions(base()), { top: [], rest: [], total: 0 });
});

test('at most three, one per kind, best first: contradiction › needs a look › an output left behind', () => {
  const r = homeActions(base({
    deliverables: [dl('a1', 'متن تبلیغ', 3), dl('a2', 'برنامهٔ محتوا', 5)],
    stale: [{ deliverableId: 'a1', reasons: [{ message: '«قیمت» از نسخهٔ ۲ به ۳ تغییر کرد.' }] }, { deliverableId: 'a2', reasons: [{ message: 'x' }] }],
    contradictions: [{ id: 'c1', titles: ['الف', 'ب'] }],
    reviews: [{ id: 'o2', title: 'قیمت اشتراک', because: ['قیمت پایه'] }],
    proposedCount: 4, dueDecisions: 2,
  }));
  assert.equal(r.top.length, HOME_TOP);
  assert.deepEqual(r.top.map((a) => a.kind), ['contradiction', 'review', 'stale']);
  assert.equal(r.top[2].id, 'stale:a1');
  assert.ok(r.rest.some((a) => a.id === 'stale:a2'), 'a second stale output waits in «همه»');
  assert.equal(r.total, r.top.length + r.rest.length);
  assert.deepEqual(r.rest.map((a) => a.kind).sort(), ['due', 'proposals', 'stale']);
});

test('every action is one sentence and one button, in plain words (no ids, no machinery)', () => {
  const r = homeActions(base({
    deliverables: [dl('a1', 'متن تبلیغ', 1)], stale: [{ deliverableId: 'a1', reasons: [{ message: '«قیمت» تغییر کرد.' }] }],
    contradictions: [{ id: 'c1', titles: ['الف', 'ب'] }], reviews: [{ id: 'o2', title: 'قیمت اشتراک', because: ['قیمت پایه', 'لحن'] }],
    proposedCount: 2, dueDecisions: 1,
  }));
  for (const a of [...r.top, ...r.rest]) {
    assert.ok(a.text.length > 8 && a.button.length > 1, a.id);
    assert.ok(!/\bid\b|@v|Object|Proposed|Confirmed|Gap|stale/i.test(a.text + a.button), a.text);
  }
  assert.match(r.top.find((a) => a.kind === 'review')!.text, /«قیمت پایه» و «لحن»/);
});

test('an output left behind ranks below a contradiction whenever it was made: the truth is settled before the text built on it', () => {
  const old = homeActions(base({ deliverables: [dl('a1', 'قدیمی', 90)], stale: [{ deliverableId: 'a1', reasons: [] }], contradictions: [{ id: 'c', titles: ['الف', 'ب'] }] }));
  assert.deepEqual(old.top.map((a) => a.kind), ['contradiction', 'stale']);
  const fresh = homeActions(base({ deliverables: [dl('a1', 'تازه', 2)], stale: [{ deliverableId: 'a1', reasons: [] }], contradictions: [{ id: 'c', titles: ['الف', 'ب'] }] }));
  assert.deepEqual(fresh.top.map((a) => a.kind), ['contradiction', 'stale']);
});

test('deterministic and stable: same input, same order; an unknown output is skipped', () => {
  const input = base({ deliverables: [dl('a1', 'الف', 1)], stale: [{ deliverableId: 'zzz', reasons: [] }, { deliverableId: 'a1', reasons: [] }], proposedCount: 1 });
  assert.deepEqual(homeActions(input), homeActions(input));
  assert.deepEqual(homeActions(input).top.map((a) => a.id), ['stale:a1', 'proposals']);
});

test('targets: an output goes to the assets, a decision opens, the rest scroll to their section', () => {
  const r = homeActions(base({ deliverables: [dl('a1', 'الف', 1)], stale: [{ deliverableId: 'a1', reasons: [] }], proposedCount: 1, contradictions: [{ id: 'c', titles: ['الف', 'ب'] }], dueDecisions: 1 }));
  const t = Object.fromEntries([...r.top, ...r.rest].map((a) => [a.kind, a.target]));
  assert.deepEqual(t.stale, { type: 'asset', id: 'a1' });
  assert.deepEqual(t.contradiction, { type: 'contradictions' });
  assert.deepEqual(t.proposals, { type: 'proposals' });
  assert.deepEqual(t.due, { type: 'due' });
});

test('§۷۶: an open question is a thought, never a row of «منتظر تو» (the margin counts it; «فکر» lists it under «فکرهای باز»)', () => {
  assert.equal(homeActions(base()).total, 0);
  const busy = homeActions(base({ proposedCount: 2, dueDecisions: 1, expired: [{ id: 'x', title: 'الف' }] }));
  assert.deepEqual(busy.top.map((a) => a.kind), ['proposals', 'expired', 'due']);
  assert.ok(!busy.top.concat(busy.rest).some((a) => (a.kind as string) === 'thinking'));
});

test('§۱۱۴: every question the product has for her is in «منتظر تو», one group each, whichever tab the thing lives in', () => {
  const r = homeSections(base({
    contradictions: [{ id: 'c1', titles: ['الف', 'ب'] }], reviews: [{ id: 'r', title: 'ر', because: ['ب'] }], proposedCount: 1, draftCount: 2, dueThoughts: 1,
    expired: [{ id: 'x', title: 'الف' }], dueDecisions: 1, suggested: [{ objectId: 's', title: 'فروش' }], monitors: [{ objectId: 'w', title: 'وزن', cadence: 'week', never: false }], unlinked: [{ id: 'm', name: 'پس‌انداز' }], deliverables: [dl('a1', 'متن', 3)], stale: [{ deliverableId: 'a1', reasons: [] }],
  }));
  assert.equal(new Set(r.waiting.map((a) => a.kind)).size, WAITING_GROUPS.length);
  assert.ok(UPKEEP_GROUPS.every((g) => WAITING_GROUPS.includes(g)));
});

test('home is what waits for her; with nothing waiting it is empty, whatever a template would ask (§۱۲۹)', () => {
  assert.equal(homeSections(base()).empty, true);
  const r = homeSections(base({
    deliverables: [dl('a1', 'متن تبلیغ', 3)], stale: [{ deliverableId: 'a1', reasons: [{ message: 'x' }] }],
    contradictions: [{ id: 'c1', titles: ['الف', 'ب'] }], proposedCount: 2,
  }));
  assert.deepEqual(r.waiting.map((a) => a.kind), ['contradiction', 'stale', 'proposals'], 'an output left behind asks for an answer like the rest (§۱۰۹)');
  assert.equal(r.empty, false);
});

test('answering a gap from home opens a new truth bound to that gap, in its place', () => {
  const d = gapDraft({ key: 'price', label: 'قیمت', nodeId: 'n1' }, 'w1');
  assert.equal(d.id, '');
  assert.equal(d.slotKey, 'price');
  assert.equal(d.nodeId, 'n1');
  assert.equal(d.title, 'قیمت');
  assert.equal(d.status, 'Confirmed');
  assert.equal(d.type, 'Fact', 'a gap does not say it is a decision');
});

test('a contradiction between two items with the same title names it once', () => {
  const r = homeActions(base({ contradictions: [{ id: 'c1', titles: ['اجارهٔ ماهانه', 'اجارهٔ ماهانه'] }] }));
  assert.equal(r.top[0].text, 'دو مورد «اجارهٔ ماهانه» با هم نمی‌خوانند.');
});

test('UX-01: both sides of home answer a gap the same way (before: the list under «جزئیات بیشتر» made a «تصمیم», the top a «واقعیت»)', async () => {
  const { gapAnswer, gapDraft } = await import('./homeActions');
  const gap = { key: 'audience', label: 'مخاطب', nodeId: 'brand', importance: 'required' as const };
  const a = gapAnswer(gap, 'فریلنسرها', 'w');
  const d = gapDraft(gap, 'w');
  assert.equal(a.type, d.type);
  assert.equal(a.slotKey, 'audience');
  assert.equal(a.content, 'فریلنسرها');
});

test('«پایش»: one due number is one quiet sentence with «ثبت عدد» on its truth; an unlinked number asks to be linked; both below the decisions that wait', () => {
  const base = { now: new Date('2026-03-10T08:00:00Z'), stale: [], deliverables: [], contradictions: [], reviews: [], ready: [], proposedCount: 2, dueDecisions: 0 };
  const r = homeSections({ ...base, monitors: [{ objectId: 'w', title: 'وزن من', cadence: 'week', never: false }], unlinked: [{ id: 'm1', name: 'پس‌انداز' }] });
  assert.equal(r.waiting[0].kind, 'proposals');
  assert.deepEqual(r.waiting.slice(1).map((a) => a.kind), ['monitor', 'unlinked']);
  const w = r.waiting.find((a) => a.id === 'monitor:w')!;
  assert.deepEqual([w.text, w.button, w.target], ['عدد «وزن من» این هفته هنوز ثبت نشده.', 'ثبت عدد', { type: 'object', id: 'w' }]);
  assert.equal(homeSections({ ...base, monitors: [{ objectId: 'p', title: 'پیشرفت پایان‌نامه', cadence: 'month', never: true }] }).waiting.find((a) => a.id === 'monitor:p')!.text, 'برای «پیشرفت پایان‌نامه» هنوز عددی ثبت نشده.');
  assert.deepEqual(r.waiting.at(-1)!.target, { type: 'link-metric', id: 'm1' });
});

test('§۷۴: several due numbers are ONE row that opens their fields together (one row per kind), not a row per truth', () => {
  const two = homeActions(base({ monitors: [{ objectId: 'w', title: 'وزن من', cadence: 'week', never: false }, { objectId: 'p', title: 'پیشرفت پایان‌نامه', cadence: 'month', never: true }] }));
  assert.deepEqual(two.top.map((a) => [a.kind, a.text, a.button, a.target]), [['monitor', 'عدد ۲ مورد پایش‌شده هنوز ثبت نشده.', 'ثبت عددها', { type: 'monitors' }]]);
  assert.equal(two.total, 1);
});

test('§۷۴: no weekly-review row: what it counted has its own rows (a due item alone never reads «۰ تغییر»)', () => {
  const r = homeActions(base({ dueDecisions: 1 }));
  assert.deepEqual(r.top.map((a) => a.kind), ['due']);
  assert.ok(![...r.top, ...r.rest].some((a) => /بازبینی هفتگی|۰ تغییر/.test(a.text)));
});

test('a draft waiting on a truth reaches Home too (one line, one button, to Think)', () => {
  const r = homeActions(base({ draftCount: 2 }));
  const a = [...r.top, ...r.rest].find((x) => x.kind === 'drafts');
  assert.ok(a, 'drafts appear');
  assert.match(a!.text, /۲ پیش‌نویس/);
  assert.equal(homeActions(base({ draftCount: 0 })).total, 0, 'no drafts, no line');
});

test('exactly one waiting draft: Home names it and opens that truth (a list of one is an extra step); several go to Think', () => {
  const one = [...homeActions(base({ draftCount: 1, draftOne: { id: 'o1', title: 'قیمت' } })).top, ...homeActions(base({ draftCount: 1, draftOne: { id: 'o1', title: 'قیمت' } })).rest].find((x) => x.kind === 'drafts');
  assert.deepEqual(one?.target, { type: 'object', id: 'o1' });
  assert.match(one!.text, /«قیمت»/);
  const many = [...homeActions(base({ draftCount: 3 })).top, ...homeActions(base({ draftCount: 3 })).rest].find((x) => x.kind === 'drafts');
  assert.deepEqual(many?.target, { type: 'thinking' });
});

test('due decisions and due thoughts are two lines: each count is exactly what its line opens', () => {
  const r = homeActions(base({ dueDecisions: 2, dueThoughts: 3 }));
  const all = [...r.top, ...r.rest];
  const dec = all.find((a) => a.kind === 'due');
  const asm = all.find((a) => a.kind === 'due-thoughts');
  assert.match(dec!.text, /^(۲|2) تصمیم/);
  assert.deepEqual(dec!.target, { type: 'due' });
  assert.match(asm!.text, /^(۳|3) فکر/);
  assert.deepEqual(asm!.target, { type: 'thinking' });
  const onlyThoughts = homeActions(base({ dueDecisions: 0, dueThoughts: 1 }));
  assert.deepEqual([...onlyThoughts.top, ...onlyThoughts.rest].map((a) => a.kind), ['due-thoughts']);
});

test('three claims that disagree on one thing are ONE row, not three rows of two', () => {
  const r = homeActions(base({ contradictions: [{ id: 'c1', titles: ['اجارهٔ ماهانه', 'اجارهٔ ماهانه', 'اجارهٔ ماهانه'] }] }));
  assert.equal(r.top[0].text, '۳ مورد «اجارهٔ ماهانه» با هم نمی‌خوانند.');
  const s = homeActions(base({ contradictions: [{ id: 'c1', titles: ['الف', 'ب', 'ج'] }] }));
  assert.equal(s.top[0].text, '«الف»، «ب» و «ج» با هم نمی‌خوانند.');
});

test('one row per kind of decision, each opening what it counted: many contradictions and reviews never bury the proposals', () => {
  const r = homeSections(base({
    contradictions: [{ id: 'c1', titles: ['الف', 'ب'] }, { id: 'c2', titles: ['ج', 'د'] }, { id: 'c3', titles: ['ه', 'و'] }],
    reviews: [{ id: 'o1', title: 'الف', because: ['ب'] }, { id: 'o2', title: 'ج', because: ['ب'] }, { id: 'o3', title: 'د', because: [], reason: 'ظرفیت تیم عوض شد.' }],
    proposedCount: 9, draftCount: 1, draftOne: { id: 'o9', title: 'قیمت' },
  }));
  assert.deepEqual(r.waiting.slice(0, 3).map((a) => a.kind), ['contradiction', 'review', 'proposals'], 'the first three rows are three different decisions');
  assert.deepEqual(r.waiting[0].target, { type: 'contradictions' });
  assert.match(r.waiting[0].text, /۳ تناقض/);
  assert.deepEqual(r.waiting[1].target, { type: 'reviews' });
  assert.match(r.waiting[1].text, /۳ مورد یک نگاه می‌خواهند/);
});

test('a single review keeps its own sentence; one marked by hand gives its reason; an expired truth is said, never dropped silently', () => {
  const one = homeSections(base({ reviews: [{ id: 'o3', title: 'تقویم محتوا', because: [], reason: 'ظرفیت تیم عوض شد؛ دوباره بررسی شود.' }] }));
  assert.equal(one.waiting[0].text, '«تقویم محتوا» یک نگاه می‌خواهد: ظرفیت تیم عوض شد؛ دوباره بررسی شود.');
  assert.deepEqual(one.waiting[0].target, { type: 'object', id: 'o3' });
  const ex = homeSections(base({ expired: [{ id: 'x', title: 'قیمت تابستان' }] }));
  assert.deepEqual(ex.waiting.map((a) => [a.kind, a.target]), [['expired', { type: 'object', id: 'x' }]]);
  assert.match(ex.waiting[0].text, /اعتبار «قیمت تابستان» گذشته است/);
});


test('«منتظر تو» opens one group: the one she was sent to when it has items, else the first by consequence (§۸۳)', async () => {
  const { openGroupOf } = await import('./homeActions');
  const z = Object.fromEntries(WAITING_GROUPS.map((g) => [g, 0])) as Record<typeof WAITING_GROUPS[number], number>;
  assert.equal(openGroupOf(z), undefined);
  assert.equal(openGroupOf({ ...z, proposals: 9, reviews: 4 }), undefined, 'nothing open until she picks (§۸۶)');
  assert.equal(openGroupOf({ ...z, proposals: 9, reviews: 4 }, 'proposals'), 'proposals');
  assert.equal(openGroupOf({ ...z, proposals: 9 }, 'reviews'), undefined, 'an empty group asked for opens nothing');
});

test('the groups of «منتظر تو» follow the same consequence scores as the rest of Home (one order, §۸۳)', async () => {
  const kindOf = { contradictions: 'contradiction', reviews: 'review', outputs: 'stale', proposals: 'proposals', drafts: 'drafts', due: 'due-thoughts', expired: 'expired', outcomes: 'due', suggested: 'suggested', numbers: 'monitor', unlinked: 'unlinked' } as const;
  const r = homeActions({ ...base(), contradictions: [{ id: 'c', titles: ['a', 'b'] }, { id: 'd', titles: ['a', 'c'] }], reviews: [{ id: 'x', title: 'x', because: [] }, { id: 'y', title: 'y', because: [] }], proposedCount: 2, draftCount: 2, dueThoughts: 1, dueDecisions: 1, expired: [{ id: 'e', title: 'e' }], suggested: [{ objectId: 's', title: 's' }], monitors: [{ objectId: 'w', title: 'w', cadence: 'week', never: true }], unlinked: [{ id: 'm', name: 'm' }], deliverables: [dl('a1', 'متن', 90)], stale: [{ deliverableId: 'a1', reasons: [] }] } as HomeInput);
  const all = [...r.top, ...r.rest];
  const score = (k: string) => all.find((a) => a.kind === k)!.score;
  const scores = WAITING_GROUPS.map((g) => score(kindOf[g]));
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
});

test('an empty Home claims only that its own lists are empty: never that all is right, current or without conflict (§۹۲)', async () => {
  const { HOME_CLEAR } = await import('./homeActions');
  assert.equal(homeSections(base()).empty, true);
  assert.doesNotMatch(HOME_CLEAR, /همه|به‌روز|درست|تناقض|کامل/, 'what the engines cannot see is not vouched for');
  assert.match(HOME_CLEAR, /منتظر تو/, 'it speaks of the queue of that name');
  assert.doesNotMatch(HOME_CLEAR, /مبنا|فکر|خروجی/, 'the queue holds outputs, thoughts and numbers too: no one place is named (§۱۸۴)');
});

test('the line under «موردهای قدیمی» gives the reason its items have: a change underneath, a mark put by hand, or both (§۹۳)', () => {
  const at = '2026-05-01T00:00:00Z';
  const changed: ReviewNeed = { since: at, changedDependencies: [{ id: 'x', at }] };
  const marked: ReviewNeed = { since: at, changedDependencies: [], marked: { at } };
  assert.equal(waitingGroupWhy('reviews', [changed]), 'چیزی که به آن تکیه دارند عوض شده.');
  assert.doesNotMatch(waitingGroupWhy('reviews', [marked]), /عوض شده/, 'nothing changed under a marked item');
  assert.match(waitingGroupWhy('reviews', [marked]), /علامت/);
  const both = waitingGroupWhy('reviews', [changed, marked]);
  assert.match(both, /عوض شده/); assert.match(both, /علامت/);
  assert.equal(waitingGroupWhy('proposals', [marked]), waitingGroupWhy('proposals', []), 'the other groups have one reason each');
});
