import test from 'node:test';
import assert from 'node:assert/strict';
import { actionCategoryOf, actionProps, categoryOf, cleanProps, computeKpis, detectInAppBrowser, eventsCsv, uiLabel } from './activity.ts';
import type { ActivityEvent } from './activity.ts';

let n = 0;
const ev = (userId: string, at: string, name: string, extra: Partial<ActivityEvent> = {}): ActivityEvent => ({ id: `e${String(++n).padStart(4, '0')}`, userId, kind: name.includes('/') ? 'action' : 'ui', name, at, ...(name.includes('/') ? { status: 200 } : {}), ...extra });
const persons = [{ id: 'a', name: 'الف', role: 'tester' }, { id: 'b', name: 'ب', role: 'tester' }, { id: 'c', name: 'ج', role: 'tester' }, { id: 'owner', name: 'صاحب', role: 'owner' }];

test('props keep labels and numbers only; historical labels can still be displayed', () => {
  assert.deepEqual(cleanProps({ tab: 'home', n: 3.14159, ok: true, text: 'سلام دنیا', evil: 'a'.repeat(80), 'bad key': 'x' }), { tab: 'home', n: 3.14, ok: true });
  assert.equal(uiLabel('حذف «پروژهٔ مخفی»'), 'حذف …');
  assert.equal(uiLabel('ویرایش: عنوان شخصی'), 'ویرایش');
  assert.equal(uiLabel('گفتگوی متمرکز · نام بخش'), 'گفتگوی متمرکز');
  assert.equal(uiLabel('حذف «پروژهٔ «مخفی» من» از فهرست'), 'حذف … از فهرست');
  assert.deepEqual(actionProps({ type: 'Fact', status: 'Confirmed', title: 'abc', content: 'سلام', source: { kind: 'paste' }, items: [1, 2] }), { type: 'Fact', status: 'Confirmed', sourceKind: 'paste', chars: 7, items: 2 });
  assert.equal(actionProps({ status: 'خیلی شخصی' }), undefined);
});

test('dialog records accept only fixed activity keys, never personal titles or forged identities', () => {
  assert.deepEqual(cleanProps({ title: 'حذف «نام» بقیهٔ متن شخصی', dialogKey: 'truth', ms: 25 }), { dialogKey: 'truth', ms: 25 });
  assert.equal(cleanProps({ title: 'private-title', dialogKey: 'private-title' }), undefined);
  assert.equal(cleanProps({ title: 12, dialogKey: true }), undefined);
  const k = computeKpis([
    ev('a', '2026-12-03T08:00:00Z', 'dialog_open', { props: { dialogKey: 'truth' }, sessionId: 's' }),
    ev('a', '2026-12-03T08:00:10Z', 'dialog_close', { props: { dialogKey: 'truth' }, ms: 10_000, sessionId: 's' }),
  ], persons);
  assert.ok(k.dialogs.some((d) => d.title === 'افزودن یا ویرایش در مبنا'));
});

test('routes map to what they mean', () => {
  assert.equal(categoryOf('POST /workspaces/:wid/notes'), 'capture');
  assert.equal(categoryOf('POST /workspaces/:wid/objects'), 'knowledge');
  assert.equal(categoryOf('POST /workspaces/:wid/objects/:id/draft/approve'), 'confirm');
  assert.equal(categoryOf('DELETE /workspaces/:wid/notes/:id'), 'remove');
  assert.equal(categoryOf('PATCH /workspaces/:wid/objects/:id'), 'edit');
  assert.equal(categoryOf('POST /workspaces/:wid/nodes'), 'organize');
  assert.equal(categoryOf('POST /workspaces/:wid/packs'), 'output');
});

test('measures: activation, time to first truth, return days, active time, funnel, dialogs, errors', () => {
  const evs: ActivityEvent[] = [
    // A: arrives 10:00 Tehran (06:30Z) on day 0, writes a note, confirms after 12 minutes, comes back on day 1 and day 4
    ev('a', '2026-11-20T06:30:00.000Z', 'session_start', { sessionId: 'v_a1' }),
    ev('a', '2026-11-20T06:31:00.000Z', 'dialog_open', { props: { title: 'افزودن' }, sessionId: 'v_a1' }),
    ev('a', '2026-11-20T06:33:00.000Z', 'POST /workspaces/:wid/notes', { sessionId: 'v_a1' }),
    ev('a', '2026-11-20T06:33:01.000Z', 'dialog_close', { props: { title: 'افزودن' }, ms: 121_000, sessionId: 'v_a1' }),
    ev('a', '2026-11-20T06:42:00.000Z', 'POST /workspaces/:wid/objects', { props: { status: 'Proposed' }, sessionId: 'v_a1' }),
    ev('a', '2026-11-20T06:42:00.500Z', 'POST /workspaces/:wid/objects/:id/draft/approve', { sessionId: 'v_a1' }),
    ev('a', '2026-11-21T07:00:00.000Z', 'view', { props: { tab: 'home' }, sessionId: 'v_a2' }),
    ev('a', '2026-11-24T07:00:00.000Z', 'view', { props: { tab: 'thinking' }, sessionId: 'v_a3' }),
    // B: arrives, opens «افزودن», gives up, one refused request and one failure; never returns
    ev('b', '2026-11-20T08:00:00.000Z', 'session_start', { sessionId: 'v_b1' }),
    ev('b', '2026-11-20T08:01:00.000Z', 'dialog_open', { props: { title: 'افزودن' }, sessionId: 'v_b1' }),
    ev('b', '2026-11-20T08:02:00.000Z', 'dialog_close', { props: { title: 'افزودن' }, ms: 60_000, sessionId: 'v_b1' }),
    ev('b', '2026-11-20T08:03:00.000Z', 'POST /workspaces/:wid/objects', { status: 400, sessionId: 'v_b1' }),
    ev('b', '2026-11-20T08:04:00.000Z', 'POST /workspaces/:wid/notes', { status: 500, sessionId: 'v_b1' }),
    // the owner's own use is not part of the testers' measures
    ev('owner', '2026-11-20T09:00:00.000Z', 'POST /workspaces/:wid/notes'),
  ];
  const k = computeKpis(evs, persons, { now: new Date('2026-11-25T00:00:00Z'), clientErrors: { b: 2 } });
  const a = k.people.find((p) => p.id === 'a')!; const b = k.people.find((p) => p.id === 'b')!; const c = k.people.find((p) => p.id === 'c')!;
  assert.equal(a.minutesToFirstConfirm, 12); assert.equal(a.minutesToFirstCapture, 3);
  assert.equal(a.activated, true); assert.equal(a.coreLoop, true);
  assert.equal(a.returnedD1, true); assert.equal(a.returnedD3plus, true);
  assert.equal(a.activeDays, 3); assert.equal(a.sessions, 3);
  assert.equal(a.activeMinutes, 3, 'gaps of 1 + 2 min (and a second) count; the 9-minute gap and the days between do not');
  assert.equal(a.confirms, 1); assert.equal(a.captures, 2);
  assert.deepEqual(a.tabs, { home: 1, thinking: 1 });
  assert.equal(b.activated, false); assert.equal(b.refused, 1); assert.equal(b.broke, 1); assert.equal(b.clientErrors, 2); assert.equal(b.returnedD1, false);
  assert.equal(c.firstAt, undefined);
  assert.equal(k.summary.people, 3);
  assert.equal(k.summary.activated, 1);
  assert.deepEqual(k.funnel.map((f) => f.people), [3, 2, 1, 1, 1, 1]);
  assert.equal(k.summary.medianMinutesToFirstConfirm, 12);
  assert.equal(k.summary.refusedPer100, 20); assert.equal(k.summary.brokePer100, 20);
  assert.deepEqual(k.dialogs, [{ title: 'افزودن', opens: 2, completed: 1, medianSeconds: 90.5 }]);
  assert.equal(k.categories.capture, 1); // B's failed note is not a capture; the owner's is not counted
});

test('CSV: one line per event, quoted where needed, with a BOM for spreadsheets', () => {
  const csv = eventsCsv([ev('a', '2026-11-20T06:30:00.000Z', 'view', { props: { tab: 'home', x: 1 } })], persons);
  const [head, line] = csv.replace('﻿', '').split('\r\n');
  assert.ok(csv.startsWith('﻿'));
  assert.equal(head, 'at,tehran_day,user_id,person,role,session_id,space_id,kind,name,category,status,ms,props');
  assert.equal(line, '2026-11-20T06:30:00.000Z,2026-11-20,a,الف,tester,,,ui,view,,,,"{""tab"":""home"",""x"":1}"');
});

test('an action on one of Mabda\'s examples is recorded but is not the person\'s own work', () => {
  const evs: ActivityEvent[] = [
    ev('a', '2026-11-20T06:30:00.000Z', 'session_start'),
    ev('a', '2026-11-20T06:31:00.000Z', 'POST /workspaces/:wid/objects/:id/draft/approve', { props: { sampleItem: true } }),
    ev('a', '2026-11-20T06:32:00.000Z', 'POST /workspaces/:wid/notes', { props: { sample: true } }),
    ev('a', '2026-11-20T06:33:00.000Z', 'PATCH /workspaces/:wid/objects/:id', { props: { status: 'Confirmed', sampleItem: true } }),
  ];
  const a = computeKpis(evs, persons).people.find((p) => p.id === 'a')!;
  assert.equal(a.actions, 3);
  assert.equal(a.confirms, 0); assert.equal(a.captures, 0); assert.equal(a.activated, false);
  assert.equal(a.sampleShare, 1);
});

test('«پایش» in the test record: monitors made or linked on a truth, numbers recorded, and who still recorded on a later day (§۴۲)', () => {
  // the request body says only whether a number is put on a truth and how many numbers came in, never which
  assert.deepEqual(actionProps({ objectId: 'obj_1', unit: 'کیلو', cadence: 'week' }), { onTruth: true });
  assert.deepEqual(actionProps({ entries: [{ metricId: 'm', value: 1 }, { metricId: 'n', value: 2 }] }), { items: 2 });
  const evs = [
    ev('a', '2026-11-20T06:00:00Z', 'POST /workspaces/:wid/metrics', { props: { onTruth: true } }),
    ev('a', '2026-11-20T06:01:00Z', 'POST /workspaces/:wid/measurements/batch', { props: { items: 1 } }),
    ev('a', '2026-11-24T06:00:00Z', 'POST /workspaces/:wid/measurements/batch', { props: { items: 2 } }),
    ev('b', '2026-11-20T06:00:00Z', 'PUT /workspaces/:wid/metrics/:id', { props: { onTruth: true } }),
    ev('b', '2026-11-20T06:02:00Z', 'PUT /workspaces/:wid/metrics/:id', {}), // editing a monitor is not linking
    ev('c', '2026-11-20T06:00:00Z', 'POST /workspaces/:wid/metrics', { props: { onTruth: true, sample: true } }), // in a sample: not her own
  ];
  const k = computeKpis(evs, persons, { now: new Date('2026-11-25T00:00:00Z') });
  const p = (id: string) => k.people.find((x) => x.id === id)!;
  assert.deepEqual([p('a').monitors, p('a').monitorLinks, p('a').numbers, p('a').monitorKept], [1, 0, 3, true]);
  assert.deepEqual([p('b').monitors, p('b').monitorLinks, p('b').numbers, p('b').monitorKept], [0, 1, 0, false]);
  assert.equal(p('c').monitors, 0);
  assert.equal(k.summary.monitoring, 2);
  assert.equal(k.summary.monitoringKept, 1);
});

test('every summary measure has a definition the owner reads beside it (§۵۴ ۱۶)', async () => {
  const { computeKpis, KPI_DEFINITIONS } = await import('./activity.ts');
  const k = computeKpis([], [{ id: 'a', name: 'الف', role: 'tester' }]);
  for (const key of Object.keys(k.summary)) {
    const d = KPI_DEFINITIONS[key as keyof typeof KPI_DEFINITIONS];
    assert.ok(d && d.label && d.formula.length > 20, `no definition for ${key}`);
  }
});

test('routeTemplate: the browser names a request as the server records it, never with an id', async () => {
  const { routeTemplate, categoryOf } = await import('./activity.ts');
  assert.equal(routeTemplate('post', '/workspaces/w_8f2k1/objects'), 'POST /workspaces/:wid/objects');
  assert.equal(routeTemplate('POST', '/workspaces/w_8f2k1/objects/o_19a3c/draft/approve'), 'POST /workspaces/:wid/objects/:id/draft/approve');
  assert.equal(routeTemplate('DELETE', '/workspaces/abc123/notes/3f9e?x=1'), 'DELETE /workspaces/:wid/notes/:id');
  assert.equal(categoryOf(routeTemplate('POST', '/workspaces/w1/objects/o2/draft/approve')), 'confirm');
  assert.equal(categoryOf(routeTemplate('POST', '/workspaces/w1/notes')), 'capture');
});

test('previews are never counted as outputs, captures, or dialog completions', () => {
  assert.deepEqual(actionProps({ kind: 'audit', record: true }), { kind: 'audit', record: true });
  assert.equal(actionCategoryOf(ev('a', '2026-12-05T10:00:00Z', 'POST /workspaces/:wid/ai-requests', { props: { kind: 'audit' } })), 'preview');
  assert.equal(actionCategoryOf(ev('a', '2026-12-05T10:00:00Z', 'POST /workspaces/:wid/ai-requests', { props: { kind: 'audit', record: true } })), 'output');
  assert.equal(categoryOf('POST /workspaces/:wid/imports/parse'), 'preview');
  const k = computeKpis([
    ev('a', '2026-12-05T10:00:00Z', 'dialog_open', { props: { dialogKey: 'request' } }),
    ev('a', '2026-12-05T10:00:02Z', 'POST /workspaces/:wid/ai-requests', { props: { kind: 'audit' } }),
    ev('a', '2026-12-05T10:00:10Z', 'dialog_close', { props: { dialogKey: 'request' }, ms: 10_000 }),
    ev('a', '2026-12-05T10:01:00Z', 'POST /workspaces/:wid/imports/parse'),
    ev('a', '2026-12-05T10:02:00Z', 'dialog_open', { props: { dialogKey: 'request' } }),
    ev('a', '2026-12-05T10:02:05Z', 'POST /workspaces/:wid/ai-requests', { props: { kind: 'audit', record: true } }),
    ev('a', '2026-12-05T10:02:10Z', 'dialog_close', { props: { dialogKey: 'request' }, ms: 10_000 }),
  ], [{ id: 'a', name: 'الف', role: 'tester' }]);
  const pa = k.people.find((p) => p.id === 'a')!;
  assert.equal(pa.outputs, 1);
  assert.equal(pa.captures, 0);
  assert.equal(k.categories.preview, 2);
  assert.equal(k.categories.output, 1);
  assert.equal(k.dialogs.find((d) => d.title === 'درخواست برای ابزار دیگر')?.completed, 1);
});

test('visible-only active time, 15-min sessions, internal/assisted exclusion, late activation, and 6h return', () => {
  const mixed = [
    { id: 't1', name: 'تستر', role: 'tester' },
    { id: 'in1', name: 'داخلی', role: 'internal' },
    { id: 'as1', name: 'حضوری', role: 'assisted' },
  ];
  const evs: ActivityEvent[] = [
    // t1: 30s active, then hidden for 1m, then fresh session_start after 100s (not counted!), confirms after 55 min, returns 7h later same Tehran day
    ev('t1', '2026-12-06T00:05:00Z', 'session_start'),
    ev('t1', '2026-12-06T00:05:30Z', 'view', { props: { tab: 'first-run' } }),
    ev('t1', '2026-12-06T00:05:35Z', 'hidden'),
    ev('t1', '2026-12-06T00:06:35Z', 'POST /bootstrap'),
    ev('t1', '2026-12-06T00:08:15Z', 'session_start'),
    ev('t1', '2026-12-06T01:00:00Z', 'POST /workspaces/:wid/notes'),
    ev('t1', '2026-12-06T01:01:00Z', 'POST /workspaces/:wid/objects', { props: { status: 'Confirmed' } }),
    ev('t1', '2026-12-06T07:30:00Z', 'view', { props: { tab: 'home' } }),
    // internal & assisted users must be excluded from summary/funnel
    ev('in1', '2026-12-06T01:00:00Z', 'POST /workspaces/:wid/objects', { props: { status: 'Confirmed' } }),
    ev('as1', '2026-12-06T01:00:00Z', 'POST /workspaces/:wid/objects', { props: { status: 'Confirmed' } }),
  ];
  const k = computeKpis(evs, mixed);
  assert.equal(k.summary.people, 1);
  assert.equal(k.summary.activated, 1);
  assert.equal(k.summary.returnedAfter6h, 1);
  const t1 = k.people.find((p) => p.id === 't1')!;
  assert.equal(t1.activated, true, 'confirming after 55 minutes still counts as activated');
  assert.equal(t1.returnedAfter6h, true);
  assert.equal(t1.returnedD1, false);
  assert.equal(t1.sessions, 3, '00:05-00:08 (1), 01:00-01:01 (2), 07:30 (3)');
  assert.equal(t1.activeMinutes, 1.6, '35s + 60s = 95s ≈ 1.6m; hidden gap and pre-session_start gap excluded');
});

test('telemetry enrichment: inAppBrowser, 6-step coreFunnel, firstRunFunnel, TTFV by device, capture_abandoned and validation_error', () => {
  assert.equal(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7) Instagram 350.0'), 'instagram');
  assert.equal(detectInAppBrowser('Mozilla/5.0 Telegram/10.0'), 'telegram');
  assert.equal(detectInAppBrowser('Mozilla/5.0 Safari/604.1'), 'none');
  const ppl = [{ id: 'm', name: 'موبایل', role: 'tester' }, { id: 'd', name: 'دسکتاپ', role: 'tester' }];
  const evs: ActivityEvent[] = [
    ev('m', '2026-12-06T08:00:00Z', 'session_start', { props: { device: 'phone', inAppBrowser: 'instagram' } }),
    ev('m', '2026-12-06T08:00:05Z', 'view', { props: { tab: 'first-run' } }),
    ev('m', '2026-12-06T08:00:10Z', 'feature', { props: { key: 'first_run.purpose', purpose: 'work', entry: true } }),
    ev('m', '2026-12-06T08:00:12Z', 'feature', { props: { key: 'first_run.more_templates', purpose: 'work', entry: true } }),
    ev('m', '2026-12-06T08:00:15Z', 'validation_error', { props: { form: 'first_run', field: 'name' } }),
    ev('m', '2026-12-06T08:00:30Z', 'PUT /workspaces/:wid'),
    ev('m', '2026-12-06T08:01:00Z', 'capture_abandoned', { props: { source: 'quick', hadText: false } }),
    ev('m', '2026-12-06T08:02:00Z', 'POST /workspaces/:wid/notes'),
    ev('d', '2026-12-06T09:00:00Z', 'session_start', { props: { device: 'desktop', inAppBrowser: 'none' } }),
    ev('d', '2026-12-06T09:01:00Z', 'PUT /workspaces/:wid'),
    ev('d', '2026-12-06T09:04:00Z', 'POST /workspaces/:wid/objects', { props: { status: 'Confirmed' } }),
    ev('d', '2026-12-06T09:05:00Z', 'feature', { props: { key: 'action.pack-copy' } }),
    ev('d', '2026-12-06T09:06:00Z', 'PUT /workspaces/:wid/deliverables/:id'),
    ev('d', '2026-12-06T09:07:00Z', 'capture_abandoned', { props: { source: 'thought', hadText: true } }),
  ];
  const k = computeKpis(evs, ppl);
  assert.deepEqual(k.coreFunnel.map((s) => [s.key, s.people]), [
    ['arrived', 2], ['space_created', 2], ['first_thought', 2], ['first_truth', 1], ['first_external_use', 1], ['first_import_back', 1],
  ]);
  assert.deepEqual(k.firstRunFunnel.map((s) => [s.key, s.people]), [
    ['saw_first_run', 1], ['changed_purpose', 1], ['opened_templates', 1], ['opened_sample', 0], ['name_error', 1], ['created_space', 1],
  ]);
  assert.equal(k.summary.medianMinutesToFirstCapture, 3);
  assert.equal(k.ttvByDevice.phone.people, 1);
  assert.equal(k.ttvByDevice.phone.medianMinutesToFirstCapture, 2);
  assert.equal(k.ttvByDevice.desktop.medianMinutesToFirstConfirm, 4);
  assert.deepEqual(k.diagnostics.inAppBrowsers, { instagram: 1, telegram: 0, none: 1 });
  assert.deepEqual(k.diagnostics.captureAbandoned, { total: 2, withText: 1, empty: 1 });
  assert.deepEqual(k.diagnostics.validationErrors, [{ form: 'first_run', field: 'name', count: 1 }]);
});
