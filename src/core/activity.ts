/**
 * The user-test record (docs/current/operations/test-data.md): what an event may carry, and the measures (KPIs) computed from the raw events.
 *
 * Goal (principle): learn how people really use Mabda from what they DO, without ever receiving what they WRITE. Method: every
 * event is a name, a time, a person, a visit (session) and a space, plus a few enum-like values and numbers. Raw events are
 * kept as they are; every measure below is computed from them on demand, so a new question can be asked of the same record
 * later and a changed definition never needs new data.
 *
 * Pure: the server (server/activity.ts) and the browser (src/services/activity.ts) both clean with these functions.
 */
import { nowDate } from './clock';
import { tehranDay, daysBetween } from './tehranDate.ts';

export type ActivityKind = 'action' | 'ui';
export type PropValue = string | number | boolean;
export type Props = Record<string, PropValue>;

export interface ActivityEvent {
  id: string; userId: string; sessionId?: string; spaceId?: string;
  kind: ActivityKind; name: string; status?: number; ms?: number; props?: Props; at: string;
}

/** the names a browser may send (everything else is refused: the browser is not trusted to invent kinds of events) */
export const UI_EVENTS = ['session_start', 'view', 'dialog_open', 'dialog_close', 'heartbeat', 'hidden', 'visible', 'feature', 'search', 'tour', 'capture_abandoned', 'validation_error'] as const;
export type InAppBrowser = 'instagram' | 'telegram' | 'none';
export function detectInAppBrowser(ua: string): InAppBrowser {
  if (/instagram/i.test(ua)) return 'instagram';
  if (/telegram/i.test(ua)) return 'telegram';
  return 'none';
}
export type UiEventName = typeof UI_EVENTS[number];
export const isUiEvent = (v: unknown): v is UiEventName => typeof v === 'string' && (UI_EVENTS as readonly string[]).includes(v);

export const DIALOG_ACTIVITY = {
  dialog: 'پنجره',
  capture: 'افزودن فکر',
  truth: 'افزودن یا ویرایش در مبنا',
  request: 'درخواست برای ابزار دیگر',
  import: 'مرور چندموردی',
  numbers: 'ثبت عددها',
  compare: 'مقایسهٔ مبنا',
  changes: 'تغییرهای مبنا',
  node: 'انتخاب بخش',
  gap: 'وصل کردن مورد به جای خالی',
  effect: 'آنچه اینجا اثر دارد',
  assumption: 'بازبینی فرض',
  discard: 'دور ریختن تغییرها',
  space_new: 'فضای تازه',
  file_add: 'افزودن فایل',
  output_add: 'افزودن خروجی',
  session_sources: 'انتخاب منبع‌های نشست',
  session_propose: 'پیشنهاد متن تازه از نشست',
  note_add: 'افزودن یادداشت',
  packs: 'درخواست‌های ذخیره‌شده',
  doc_import: 'سند به یادداشت‌ها',
  search: 'جستجو و فرمان‌ها',
  archive: 'بایگانی',
  output_basis: 'مبنای خروجی',
  account: 'حساب و داده‌ها',
  account_menu: 'حساب کاربری',
  quickstart: 'شروع سریع',
  section_templates: 'قالب‌های بخش',
  node_manage: 'مدیریت بخش',
  batch: 'چند مورد با هم',
  people: 'افراد آزمون',
  live_panel: 'دادهٔ آزمون، زنده',
  demo_reset: 'بازنشانی فضای نمونه',
} as const;
export type DialogActivityKey = keyof typeof DIALOG_ACTIVITY;
export const isDialogActivityKey = (v: unknown): v is DialogActivityKey => typeof v === 'string' && Object.hasOwn(DIALOG_ACTIVITY, v);

/** a value that is a label, not writing: Latin letters, digits and a few joiners, short */
const LABEL = /^[A-Za-z][A-Za-z0-9_.:\- ]{0,39}$/;
/** request-body fields whose values are labels chosen from a list (type, status, …), never something the person typed */
export const ACTION_FIELDS = ['type', 'status', 'provenance', 'kind', 'assumption', 'archive', 'reach', 'disabled', 'record'] as const;

/**
 * Keeps at most 12 label-like props. Dialog identities must be catalog keys, never visible titles.
 * Historical title labels remain readable in reports, but no new title is accepted here.
 */
export function cleanProps(raw: unknown): Props | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Props = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= 12) break;
    if (!/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(k)) continue;
    if (k === 'title') continue;
    if (k === 'dialogKey') { if (isDialogActivityKey(v)) out[k] = v; }
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 100) / 100;
    else if (typeof v === 'string' && k === 'tab') { const t = uiLabel(v); if (t) out[k] = t; }
    else if (typeof v === 'string' && LABEL.test(v)) out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** from the first quote mark of a kind to its last one, so a quote inside an item's name goes with it; to the end when it never closes (the
 *  session replay masks the same way, src/ui/privacy.tsx) */
const cutQuoted = (s: string): string => s.replace(/"[^]*"|«[^]*»|“[^]*”/g, '…').replace(/'[^]*'/g, '…').replace(/["«“][^]*$/, '…');

/** the app's own words with every quoted part (a person's item name) cut out */
export function uiLabel(v: string): string {
  // and everything after a «: », «—», «·» or «،» (the same rule as the session replay, src/ui/privacy.tsx → uiParts): titles like «ویرایش: <item title>» name the item after it
  return cutQuoted(v.split(/[:—·،]/)[0]).replace(/\s+/g, ' ').trim().slice(0, 60);
}

/**
 * What a request said, as props: the label fields of its body, `source.kind`, and how long its text was (a number of
 * characters, never the characters). Used by the server for every action.
 */
export function actionProps(body: unknown): Props | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const b = body as Record<string, unknown>;
  const raw: Record<string, unknown> = {};
  for (const f of ACTION_FIELDS) if (b[f] !== undefined) raw[f] = b[f];
  const src = b.source as { kind?: unknown } | undefined;
  if (src && typeof src === 'object' && typeof src.kind === 'string') raw.sourceKind = src.kind;
  const chars = ['title', 'content', 'text'].reduce((n, f) => n + (typeof b[f] === 'string' ? (b[f] as string).length : 0), 0);
  if (chars) raw.chars = chars;
  if (Array.isArray(b.items)) raw.items = b.items.length;
  // «پایش»: a number batch says how many numbers (never which), and a monitor request whether it puts a number on a truth (a
  // new monitor, or linking a number made earlier) — the measures below tell whether monitoring was really needed (§۴۲)
  if (Array.isArray(b.entries)) raw.items = b.entries.length;
  if (typeof b.objectId === 'string' && b.objectId) raw.onTruth = true;
  return cleanProps(raw);
}

/**
 * The browser's view of a request as the server names it (server/activity.ts records `req.route.path`): every path segment that
 * is not a route word (an id) becomes `:id`, and the one after `workspaces` becomes `:wid`. Used to name a request in the session
 * replay (src/services/activity.ts → noteAction) with the same categories as the server's record; never an id.
 */
export function routeTemplate(method: string, path: string): string {
  const parts = path.split('?')[0].split('/').filter(Boolean);
  const out = parts.map((p, i) => (parts[i - 1] === 'workspaces' ? ':wid' : /^[a-z]+(-[a-z]+)*$/.test(p) && p.length <= 24 ? p : ':id'));
  return `${method.toUpperCase()} /${out.join('/')}`;
}

// ── what an action means (analysis, not recording: the raw name stays the route, so this map can change later) ──

export type ActionCategory = 'capture' | 'knowledge' | 'confirm' | 'edit' | 'remove' | 'organize' | 'output' | 'review' | 'preview' | 'other';

/** route templates → category; checked in order, first match wins */
const CATEGORY_RULES: Array<[RegExp, ActionCategory]> = [
  [/^POST \/workspaces\/:wid\/(imports\/parse|memory\/document\/preview|saved-packs\/preview)$/, 'preview'],
  [/^POST \/workspaces\/:wid\/objects\/:id\/draft\/approve$/, 'confirm'],
  [/^POST \/workspaces\/:wid\/objects\/:id\/review-accept$/, 'confirm'],
  [/^POST \/workspaces\/:wid\/weekly-review\/done$/, 'review'],
  [/^POST \/workspaces\/:wid\/(objects|thoughts\/:id\/promote|canvas\/free\/notes\/:id\/to-knowledge)$/, 'knowledge'],
  [/^POST \/workspaces\/:wid\/(notes|files|memory\/document|canvas\/free\/notes|measurements(\/batch|\/csv)?)$/, 'capture'],
  [/^(POST \/workspaces\/:wid\/(packs|saved-packs|ai-requests)|PUT \/workspaces\/:wid\/deliverables\/:id)$/, 'output'],
  [/^DELETE |\/archive$|\/permanent$|\/samples\/delete$/, 'remove'],
  [/^(PATCH |PUT \/workspaces\/:wid\/objects|POST \/workspaces\/:wid\/(objects\/:id\/(replace|supersede|outcome)|thoughts\/:id\/(revise|reclassify|resolve|split|about)|notes\/:id\/split))/, 'edit'],
  [/^POST \/workspaces\/:wid\/(nodes|nodes\/from-items|nodes\/:id\/move|starters\/:id\/apply|templates\/:id\/apply|notes\/:id\/move-node|files\/:id\/move)|^PUT \/workspaces\/:wid\/canvas|^POST \/workspaces\/:wid\/canvas/, 'organize'],
];
export function categoryOf(name: string): ActionCategory {
  for (const [re, c] of CATEGORY_RULES) if (re.test(name)) return c;
  return 'other';
}
/** event-aware category: an unrecorded ai-request is a live preview, never a completed output */
export function actionCategoryOf(e: Pick<ActivityEvent, 'name' | 'props'>): ActionCategory {
  if (e.name === 'POST /workspaces/:wid/ai-requests' && e.props?.record !== true) return 'preview';
  return categoryOf(e.name);
}

/** an act that makes a knowledge item the person's truth: approved, accepted on review, or created / patched as Confirmed. The
 *  server's record and the page's own note of the act (src/services/activity.ts → noteAction) both ask here */
export const confirmsTruth = (e: { name: string; props?: { status?: unknown } }): boolean =>
  categoryOf(e.name) === 'confirm' || (/^(POST|PATCH) \/workspaces\/:wid\/objects(\/:id)?$/.test(e.name) && e.props?.status === 'Confirmed');
export const isConfirm = (e: ActivityEvent): boolean => isOwnAction(e) && confirmsTruth(e);

/** a well-formed Microsoft Clarity project id; anything else is as if none was set (read by the server that passes it on and by the page that loads it) */
export const isClarityId = (v: string | undefined): v is string => !!v && /^[a-z0-9]{6,16}$/i.test(v);
const ok = (e: ActivityEvent) => e.status === undefined || (e.status >= 200 && e.status < 300);
const isAction = (e: ActivityEvent) => e.kind === 'action' && ok(e);
/**
 * An action on something Mabda wrote as an example (the showcase or long-use sample space, or a pre-written item anywhere,
 * server/db/sampleIds.ts) is real use and stays in the record, but it is not the person's OWN work: confirming a ready-made
 * suggestion is not activation. Every «own» measure below counts only these.
 */
export const isOwnAction = (e: ActivityEvent) => isAction(e) && e.props?.sample !== true && e.props?.sampleItem !== true;
const isNumber = (e: ActivityEvent) => /^POST \/workspaces\/:wid\/measurements(\/batch|\/csv)?$/.test(e.name);
const isCapture = (e: ActivityEvent) => isOwnAction(e) && (actionCategoryOf(e) === 'capture' || actionCategoryOf(e) === 'knowledge');
const isKnowledge = (e: ActivityEvent) => isOwnAction(e) && actionCategoryOf(e) === 'knowledge';

// ── the measures ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** a gap longer than this between two visible events is not «using Mabda» (the person left the tab open) */
export const IDLE_MS = 2 * 60_000;
/** two events separated by more than this count as separate visits (sessions) */
export const SESSION_GAP_MS = 15 * 60_000;

export interface PersonInput { id: string; name: string; role: string }

export interface PersonKpis {
  id: string; name: string; role: string;
  firstAt?: string; lastAt?: string;
  activeDays: number; sessions: number; activeMinutes: number;
  actions: number; captures: number; knowledge: number; confirms: number; edits: number; removes: number; outputs: number;
  /** «پایش» (owner decision §۴۲, to decide after the test whether it stays or goes to «later»): monitors made on a truth, numbers
   *  made earlier linked to a truth, and numbers recorded (a batch counts each number) */
  monitors: number; monitorLinks: number; numbers: number;
  /** recorded a number on a later day than the first monitor: monitoring was used, not only tried */
  monitorKept: boolean;
  /** minutes from the first event to the first capture / first confirmed truth (undefined = never) */
  minutesToFirstCapture?: number; minutesToFirstConfirm?: number;
  activated: boolean; coreLoop: boolean; returnedAfter6h: boolean; returnedD1: boolean; returnedD3plus: boolean;
  spaceCreated: boolean; externalUse: boolean; importedBack: boolean;
  device?: string; inAppBrowser?: InAppBrowser;
  refused: number; broke: number; clientErrors: number;
  sampleShare?: number;
  tabs: Record<string, number>;
}

export interface FunnelStep { key: string; label: string; people: number }
export interface DialogStat { title: string; opens: number; completed: number; medianSeconds?: number }

export interface Kpis {
  computedAt: string;
  people: PersonKpis[];
  /** over the testers (role tester; in the local mode, everyone) */
  summary: {
    people: number; activated: number; coreLoop: number; returnedAfter6h: number; returnedD1: number; returnedD3plus: number;
    medianMinutesToFirstCapture?: number; medianMinutesToFirstConfirm?: number; medianActiveMinutes?: number; medianActiveDays?: number;
    actions: number; refusedPer100: number; brokePer100: number; clientErrors: number;
    /** «پایش»: people who made or linked a monitor, and people who recorded a number on a later day than the monitor was made */
    monitoring: number; monitoringKept: number;
  };
  funnel: FunnelStep[];
  coreFunnel: FunnelStep[];
  firstRunFunnel: FunnelStep[];
  ttvByDevice: {
    phone: { people: number; medianMinutesToFirstCapture?: number; medianMinutesToFirstConfirm?: number };
    desktop: { people: number; medianMinutesToFirstCapture?: number; medianMinutesToFirstConfirm?: number };
  };
  diagnostics: {
    inAppBrowsers: Record<InAppBrowser, number>;
    captureAbandoned: { total: number; withText: number; empty: number };
    validationErrors: Array<{ form: string; field: string; count: number }>;
  };
  dialogs: DialogStat[];
  categories: Record<ActionCategory, number>;
  tabs: Array<{ tab: string; people: number; views: number }>;
}

/**
 * How each measure is computed, in words the owner reads beside the number (decisions §۵۴ ۱۶): a measure she cannot check is a
 * number she cannot decide by. One entry per summary field; activity.test.ts fails when a measure has no definition.
 */
const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
export const KPI_DEFINITIONS: Record<keyof Kpis['summary'], { label: string; formula: string }> = {
  people: { label: 'افراد آزمون', formula: 'همهٔ حساب‌های آزمون‌گرِ خودجوش (در حالت محلی: این دستگاه). صاحب، نفرات داخلی و تست‌های حضوری شمرده نمی‌شوند.' },
  activated: { label: 'به ارزش رسیدند', formula: 'کسانی که دست‌کم یک ثبتِ واقعی در فضای خودشان داشتند و اولین موردِ خودشان را تأیید کردند (بدون سقف زمانی مصنوعی). کار روی نمونه‌ها شمرده نمی‌شود.' },
  coreLoop: { label: 'چرخهٔ اصلی', formula: 'پیش از اولین تأیید چیزی افزودند (یادداشت، فایل، دانش، عدد…)، تأیید کردند، و در روزی جز روز اول (به وقت تهران) هم رویدادی دارند.' },
  returnedAfter6h: { label: 'برگشت پس از ۶ ساعت', formula: 'دست‌کم ۶ ساعت پس از اولین ورودشان دوباره رویدادی ثبت کرده‌اند (بازگشتِ همان روز مثل بامداد تا ظهر را هم می‌گیرد).' },
  returnedD1: { label: 'برگشت فردا', formula: 'رویدادی در روز دقیقاً بعد از روز اول (به وقت تهران) دارند.' },
  returnedD3plus: { label: 'برگشت از روز سوم', formula: 'رویدادی در روز سوم پس از روز اول یا بعدتر دارند.' },
  medianMinutesToFirstCapture: { label: 'زمان تا اولین ثبت', formula: 'میانهٔ دقیقه‌ها از اولین رویداد هر نفر تا اولین یادداشت، فایل یا دانشِ خودش؛ فقط کسانی که ثبتی دارند.' },
  medianMinutesToFirstConfirm: { label: 'زمان تا اولین تأیید', formula: 'میانهٔ دقیقه‌ها از اولین رویداد هر نفر تا اولین تأییدش؛ فقط کسانی که تأییدی دارند.' },
  medianActiveMinutes: { label: 'زمان استفاده', formula: `میانهٔ دقیقه‌های فعال هر نفر: فقط در بازه‌هایی که صفحه باز و دیده‌شده است، جمع فاصله‌های کوتاه‌تر از ${fa(IDLE_MS / 60_000)} دقیقه (بدون زمانِ قفل گوشی یا فاصلهٔ پیش از بارگذاریِ تازه).` },
  medianActiveDays: { label: 'روزهای فعال', formula: 'میانهٔ تعداد روزهای جدا (به وقت تهران) که هر نفر رویدادی دارد.' },
  actions: { label: 'کارها', formula: 'همهٔ درخواست‌های تغییر (POST/PUT/PATCH/DELETE) آزمون‌گرها، موفق و ناموفق.' },
  refusedPer100: { label: 'رد شده در هر ۱۰۰ کار', formula: 'پاسخ‌های ۴xx (مثلاً تداخل ۴۰۹ یا ورودی نادرست) تقسیم بر همهٔ کارها، ضرب در ۱۰۰.' },
  brokePer100: { label: 'خرابی سرور در هر ۱۰۰ کار', formula: 'پاسخ‌های ۵xx تقسیم بر همهٔ کارها، ضرب در ۱۰۰.' },
  clientErrors: { label: 'خطای دستگاه', formula: 'گزارش‌های خطایی که مرورگر آزمون‌گرها فرستاد.' },
  monitoring: { label: 'پایش ساختند', formula: 'روی یک مورد پایش ساختند یا عددی قدیمی را به موردی وصل کردند.' },
  monitoringKept: { label: 'پایش را نگه داشتند', formula: 'در روزی بعد از ساخت اولین پایش، عددی ثبت کردند.' },
};

export const median = (xs: number[]): number | undefined => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};
const minutes = (a: string, b: string) => Math.round(((Date.parse(b) - Date.parse(a)) / 60_000) * 10) / 10;

/** sessions: visits separated by more than SESSION_GAP_MS (15 min) of inactivity, immune to duplicate tab loads */
function sessionsOf(evs: ActivityEvent[]): number {
  if (!evs.length) return 0;
  let visits = 1;
  for (let i = 1; i < evs.length; i++) {
    if (Date.parse(evs[i].at) - Date.parse(evs[i - 1].at) > SESSION_GAP_MS) visits++;
  }
  return visits;
}

/** active time: sum of visible-only gaps shorter than IDLE_MS, never counting time spent hidden or before a fresh page load */
function activeMinutesOf(evs: ActivityEvent[]): number {
  let ms = 0;
  let visible = true;
  for (let i = 1; i < evs.length; i++) {
    const prev = evs[i - 1];
    const cur = evs[i];
    if (prev.name === 'hidden') visible = false;
    else if (prev.name === 'visible' || prev.name === 'session_start' || prev.name === 'view' || prev.name === 'dialog_open' || prev.name === 'heartbeat' || prev.kind === 'action') visible = true;
    const d = Date.parse(cur.at) - Date.parse(prev.at);
    if (visible && cur.name !== 'session_start' && d > 0 && d <= IDLE_MS) ms += d;
    if (cur.name === 'hidden') visible = false;
    else if (cur.name === 'visible' || cur.name === 'session_start') visible = true;
  }
  return Math.round(ms / 6_000) / 10;
}

/** Every measure, from raw events. `clientErrors` per person come from the error reports (server/diagnostics.ts). */
export function computeKpis(events: ActivityEvent[], persons: PersonInput[], opts: { now?: Date; clientErrors?: Record<string, number> } = {}): Kpis {
  const now = opts.now ?? nowDate();
  const byUser = new Map<string, ActivityEvent[]>();
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id))) {
    if (!byUser.has(e.userId)) byUser.set(e.userId, []);
    byUser.get(e.userId)!.push(e);
  }
  const known = new Map(persons.map((p) => [p.id, p]));
  for (const id of byUser.keys()) if (!known.has(id)) known.set(id, { id, name: id, role: 'unknown' });

  const people: PersonKpis[] = [...known.values()].map((p) => {
    const evs = byUser.get(p.id) ?? [];
    const actions = evs.filter(isAction);
    const own = actions.filter(isOwnAction);
    const first = evs[0]?.at; const last = evs[evs.length - 1]?.at;
    const days = new Set(evs.map((e) => tehranDay(e.at)));
    const firstDay = first ? tehranDay(first) : undefined;
    const offsets = firstDay ? [...days].map((d) => daysBetween(firstDay, d)) : [];
    const firstCapture = evs.find(isCapture)?.at; const firstConfirm = evs.find(isConfirm)?.at;
    const tabs: Record<string, number> = {};
    for (const e of evs) if (e.kind === 'ui' && e.name === 'view' && typeof e.props?.tab === 'string') tabs[e.props.tab] = (tabs[e.props.tab] ?? 0) + 1;
    const inSample = actions.filter((e) => !isOwnAction(e)).length;
    const ttfc = first && firstConfirm ? minutes(first, firstConfirm) : undefined;
    const hasCaptureBeforeConfirm = !!firstConfirm && evs.some((e) => isCapture(e) && e.at <= firstConfirm);
    return {
      id: p.id, name: p.name, role: p.role, firstAt: first, lastAt: last,
      activeDays: days.size, sessions: sessionsOf(evs), activeMinutes: activeMinutesOf(evs),
      actions: actions.length,
      captures: evs.filter(isCapture).length, knowledge: evs.filter(isKnowledge).length, confirms: evs.filter(isConfirm).length,
      edits: own.filter((e) => actionCategoryOf(e) === 'edit').length, removes: own.filter((e) => actionCategoryOf(e) === 'remove').length,
      outputs: own.filter((e) => actionCategoryOf(e) === 'output').length,
      ...(() => {
        const isMonitor = (e: ActivityEvent) => (e.name === 'POST /workspaces/:wid/metrics' || e.name === 'PUT /workspaces/:wid/metrics/:id') && e.props?.onTruth === true;
        const firstMonitor = own.find(isMonitor)?.at;
        return { monitorKept: !!firstMonitor && own.some((e) => isNumber(e) && tehranDay(e.at) > tehranDay(firstMonitor)) };
      })(),
      monitors: own.filter((e) => e.name === 'POST /workspaces/:wid/metrics' && e.props?.onTruth === true).length,
      monitorLinks: own.filter((e) => e.name === 'PUT /workspaces/:wid/metrics/:id' && e.props?.onTruth === true).length,
      numbers: own.filter(isNumber).reduce((n, e) => n + (typeof e.props?.items === 'number' ? e.props.items : 1), 0),
      ...(first && firstCapture ? { minutesToFirstCapture: minutes(first, firstCapture) } : {}),
      ...(ttfc !== undefined ? { minutesToFirstConfirm: ttfc } : {}),
      activated: firstCapture !== undefined && firstConfirm !== undefined,
      coreLoop: hasCaptureBeforeConfirm && offsets.some((o) => o >= 1),
      returnedAfter6h: !!first && !!last && Date.parse(last) - Date.parse(first) >= 6 * 3_600_000,
      returnedD1: offsets.includes(1), returnedD3plus: offsets.some((o) => o >= 3),
      spaceCreated: own.some((e) => e.name === 'PUT /workspaces/:wid') || evs.some((e) => e.kind === 'ui' && e.name === 'feature' && e.props?.key === 'action.space-new'),
      externalUse: own.some((e) => actionCategoryOf(e) === 'output' && e.name !== 'PUT /workspaces/:wid/deliverables/:id') || evs.some((e) => e.kind === 'ui' && e.name === 'feature' && (e.props?.key === 'action.ai-copy' || e.props?.key === 'action.pack-copy')),
      importedBack: own.some((e) => e.name === 'PUT /workspaces/:wid/deliverables/:id' || e.name === 'POST /workspaces/:wid/memory/document' || (e.name === 'POST /workspaces/:wid/objects' && e.props?.sourceKind === 'paste')),
      ...(() => {
        const ss = evs.find((e) => e.kind === 'ui' && e.name === 'session_start');
        const dev = typeof ss?.props?.device === 'string' ? ss.props.device : undefined;
        const iab = ss?.props?.inAppBrowser === 'instagram' || ss?.props?.inAppBrowser === 'telegram' || ss?.props?.inAppBrowser === 'none' ? ss.props.inAppBrowser : undefined;
        return { ...(dev ? { device: dev } : {}), ...(iab ? { inAppBrowser: iab } : {}) };
      })(),
      refused: evs.filter((e) => e.kind === 'action' && e.status !== undefined && e.status >= 400 && e.status < 500).length,
      broke: evs.filter((e) => e.kind === 'action' && e.status !== undefined && e.status >= 500).length,
      clientErrors: opts.clientErrors?.[p.id] ?? 0,
      ...(actions.length ? { sampleShare: Math.round((inSample / actions.length) * 100) / 100 } : {}),
      tabs,
    };
  });

  const testers = people.filter((p) => p.role === 'tester' || p.role === 'local');
  const allActions = testers.reduce((n, p) => n + p.actions + p.refused + p.broke, 0);
  const per100 = (n: number) => (allActions ? Math.round((n / allActions) * 1000) / 10 : 0);
  const count = (f: (p: PersonKpis) => boolean) => testers.filter(f).length;

  const funnel: FunnelStep[] = [
    { key: 'invited', label: 'دعوت شد', people: testers.length },
    { key: 'arrived', label: 'وارد شد', people: count((p) => !!p.firstAt) },
    { key: 'captured', label: 'اولین چیز را افزود', people: count((p) => p.captures > 0) },
    { key: 'knowledge', label: 'اولین دانش را ساخت', people: count((p) => p.knowledge > 0 || p.confirms > 0) },
    { key: 'confirmed', label: 'اولین مورد را تأیید کرد', people: count((p) => p.confirms > 0) },
    { key: 'returned', label: 'روز دیگری برگشت', people: count((p) => p.activeDays > 1) },
  ];

  // dialogs: opened, and «completed» when a successful action happened while it was open
  const dialogs = new Map<string, { opens: number; completed: number; secs: number[] }>();
  for (const [uid, evs] of byUser) {
    if (!testers.some((t) => t.id === uid)) continue;
    const open = new Map<string, { at: string; done: boolean }>();
    for (const e of evs) {
      const title = isDialogActivityKey(e.props?.dialogKey) ? DIALOG_ACTIVITY[e.props.dialogKey] : typeof e.props?.title === 'string' ? e.props.title : undefined;
      if (e.kind === 'ui' && e.name === 'dialog_open' && title) {
        const d = dialogs.get(title) ?? { opens: 0, completed: 0, secs: [] }; d.opens++; dialogs.set(title, d);
        open.set(title, { at: e.at, done: false });
      } else if (e.kind === 'ui' && e.name === 'dialog_close' && title && open.has(title)) {
        const o = open.get(title)!; const d = dialogs.get(title)!;
        if (o.done) d.completed++;
        d.secs.push(typeof e.ms === 'number' ? Math.round(e.ms / 1000) : Math.round((Date.parse(e.at) - Date.parse(o.at)) / 1000));
        open.delete(title);
      } else if (
        (isAction(e) && ((actionCategoryOf(e) !== 'preview' && actionCategoryOf(e) !== 'other') || e.name === 'PUT /workspaces/:wid' || e.name === 'POST /demo/reset'))
        || (e.kind === 'ui' && e.name === 'feature' && (e.props?.key === 'action.ai-copy' || e.props?.key === 'action.pack-copy'))
      ) {
        for (const o of open.values()) o.done = true;
      }
    }
  }

  const categories = { capture: 0, knowledge: 0, confirm: 0, edit: 0, remove: 0, organize: 0, output: 0, review: 0, preview: 0, other: 0 } as Record<ActionCategory, number>;
  const tabs = new Map<string, { people: Set<string>; views: number }>();
  for (const [uid, evs] of byUser) {
    if (!testers.some((t) => t.id === uid)) continue;
    for (const e of evs) {
      if (isOwnAction(e)) categories[actionCategoryOf(e)]++;
      if (e.kind === 'ui' && e.name === 'view' && typeof e.props?.tab === 'string') {
        const t = tabs.get(e.props.tab) ?? { people: new Set(), views: 0 }; t.people.add(uid); t.views++; tabs.set(e.props.tab, t);
      }
    }
  }

  return {
    computedAt: now.toISOString(),
    people,
    summary: {
      people: testers.length, activated: count((p) => p.activated), coreLoop: count((p) => p.coreLoop),
      returnedAfter6h: count((p) => p.returnedAfter6h), returnedD1: count((p) => p.returnedD1), returnedD3plus: count((p) => p.returnedD3plus),
      medianMinutesToFirstCapture: median(testers.flatMap((p) => (p.minutesToFirstCapture !== undefined ? [p.minutesToFirstCapture] : []))),
      medianMinutesToFirstConfirm: median(testers.flatMap((p) => (p.minutesToFirstConfirm !== undefined ? [p.minutesToFirstConfirm] : []))),
      medianActiveMinutes: median(testers.filter((p) => p.firstAt).map((p) => p.activeMinutes)),
      medianActiveDays: median(testers.filter((p) => p.firstAt).map((p) => p.activeDays)),
      actions: allActions,
      refusedPer100: per100(testers.reduce((n, p) => n + p.refused, 0)), brokePer100: per100(testers.reduce((n, p) => n + p.broke, 0)),
      clientErrors: testers.reduce((n, p) => n + p.clientErrors, 0),
      monitoring: count((p) => p.monitors + p.monitorLinks > 0), monitoringKept: count((p) => p.monitorKept),
    },
    funnel,
    coreFunnel: [
      { key: 'arrived', label: 'وارد شد', people: count((p) => !!p.firstAt) },
      { key: 'space_created', label: 'فضای خودش را ساخت', people: count((p) => p.spaceCreated) },
      { key: 'first_thought', label: 'اولین فکر یا ثبت', people: count((p) => p.captures > 0) },
      { key: 'first_truth', label: 'اولین مورد تأییدشده', people: count((p) => p.confirms > 0) },
      { key: 'first_external_use', label: 'اولین کپی برای ابزار دیگر', people: count((p) => p.externalUse) },
      { key: 'first_import_back', label: 'اولین برگرداندن پاسخ/خروجی', people: count((p) => p.importedBack) },
    ],
    firstRunFunnel: (() => {
      const testerIds = new Set(testers.map((t) => t.id));
      const saw = new Set<string>(), purp = new Set<string>(), more = new Set<string>(), smp = new Set<string>(), err = new Set<string>(), made = new Set<string>();
      for (const [uid, evs] of byUser) {
        if (!testerIds.has(uid)) continue;
        for (const e of evs) {
          if (e.kind === 'ui' && e.name === 'view' && e.props?.tab === 'first-run') saw.add(uid);
          if (e.kind === 'ui' && e.name === 'feature' && e.props?.key === 'first_run.purpose' && e.props?.entry === true) purp.add(uid);
          if (e.kind === 'ui' && e.name === 'feature' && e.props?.key === 'first_run.more_templates' && e.props?.entry === true) more.add(uid);
          if (e.kind === 'ui' && e.name === 'feature' && e.props?.key === 'first_run.sample') smp.add(uid);
          if (e.kind === 'ui' && e.name === 'validation_error' && e.props?.form === 'first_run') err.add(uid);
        }
        const p = testers.find((t) => t.id === uid);
        if (p?.spaceCreated && saw.has(uid)) made.add(uid);
      }
      return [
        { key: 'saw_first_run', label: 'صفحهٔ اول را دید', people: saw.size },
        { key: 'changed_purpose', label: 'نوع فضا را عوض کرد', people: purp.size },
        { key: 'opened_templates', label: '«ساختار دیگر» را باز کرد', people: more.size },
        { key: 'opened_sample', label: '«دیدن فضای نمونه» را زد', people: smp.size },
        { key: 'name_error', label: 'خطای نامِ خالی گرفت', people: err.size },
        { key: 'created_space', label: 'فضا را ساخت', people: made.size },
      ];
    })(),
    ttvByDevice: (() => {
      const bucket = (list: PersonKpis[]) => ({
        people: list.length,
        ...(median(list.flatMap((p) => (p.minutesToFirstCapture !== undefined ? [p.minutesToFirstCapture] : []))) !== undefined
          ? { medianMinutesToFirstCapture: median(list.flatMap((p) => (p.minutesToFirstCapture !== undefined ? [p.minutesToFirstCapture] : []))) } : {}),
        ...(median(list.flatMap((p) => (p.minutesToFirstConfirm !== undefined ? [p.minutesToFirstConfirm] : []))) !== undefined
          ? { medianMinutesToFirstConfirm: median(list.flatMap((p) => (p.minutesToFirstConfirm !== undefined ? [p.minutesToFirstConfirm] : []))) } : {}),
      });
      return {
        phone: bucket(testers.filter((p) => p.device === 'phone')),
        desktop: bucket(testers.filter((p) => p.device === 'desktop')),
      };
    })(),
    diagnostics: (() => {
      const testerIds = new Set(testers.map((t) => t.id));
      const inAppBrowsers: Record<InAppBrowser, number> = { instagram: 0, telegram: 0, none: 0 };
      for (const p of testers) if (p.inAppBrowser) inAppBrowsers[p.inAppBrowser]++;
      let abTotal = 0, abWithText = 0, abEmpty = 0;
      const valMap = new Map<string, { form: string; field: string; count: number }>();
      for (const [uid, evs] of byUser) {
        if (!testerIds.has(uid)) continue;
        for (const e of evs) {
          if (e.kind === 'ui' && e.name === 'capture_abandoned') {
            abTotal++;
            if (e.props?.hadText === true) abWithText++; else abEmpty++;
          } else if (e.kind === 'ui' && e.name === 'validation_error') {
            const form = typeof e.props?.form === 'string' ? e.props.form : 'unknown';
            const field = typeof e.props?.field === 'string' ? e.props.field : 'unknown';
            const key = `${form}|${field}`;
            const cur = valMap.get(key) ?? { form, field, count: 0 };
            cur.count++;
            valMap.set(key, cur);
          }
        }
      }
      return {
        inAppBrowsers,
        captureAbandoned: { total: abTotal, withText: abWithText, empty: abEmpty },
        validationErrors: [...valMap.values()].sort((a, b) => b.count - a.count || a.form.localeCompare(b.form)),
      };
    })(),
    dialogs: [...dialogs.entries()].map(([title, d]) => ({ title, opens: d.opens, completed: d.completed, ...(d.secs.length ? { medianSeconds: median(d.secs) } : {}) })).sort((a, b) => b.opens - a.opens),
    categories,
    tabs: [...tabs.entries()].map(([tab, t]) => ({ tab, people: t.people.size, views: t.views })).sort((a, b) => b.views - a.views),
  };
}

/** one CSV line per event (RFC 4180 quoting), the columns an analyst opens in a spreadsheet */
export const CSV_COLUMNS = ['at', 'tehran_day', 'user_id', 'person', 'role', 'session_id', 'space_id', 'kind', 'name', 'category', 'status', 'ms', 'props'] as const;
export function eventsCsv(events: ActivityEvent[], persons: PersonInput[]): string {
  const who = new Map(persons.map((p) => [p.id, p]));
  const q = (v: unknown) => { const s = v === undefined || v === null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [CSV_COLUMNS.join(',')];
  for (const e of events) {
    const p = who.get(e.userId);
    lines.push([e.at, tehranDay(e.at), e.userId, p?.name ?? '', p?.role ?? '', e.sessionId ?? '', e.spaceId ?? '', e.kind, e.name, e.kind === 'action' ? actionCategoryOf(e) : '', e.status ?? '', e.ms ?? '', e.props ? JSON.stringify(e.props) : ''].map(q).join(','));
  }
  // a BOM so Excel opens the Persian names as UTF-8
  return '﻿' + lines.join('\r\n') + '\r\n';
}
