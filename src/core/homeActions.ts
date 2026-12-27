/**
 * «الان چه کاری ارزش دارد؟» — the home page shows at most THREE things, each one sentence and one button; everything else waits
 * under «همه (N)». The ranking is a pure function of what the engines already computed (nothing new is detected here):
 *
 *   تناقض › مورد قدیمی › خروجی به‌روز نیست › پیشنهادهای منتظر › پیش‌نویس › اعتبار گذشته ›
 *   مواردی که موعدشان رسیده › عدد پیشنهادی › عددی که آهنگش رسیده
 *
 * One item per kind goes to the top (three different kinds beat three stale outputs); the rest are listed in «همه».
 */

import type { ContextObject, GapItem } from '../types';
import type { ReviewNeed } from './decisionGraph';
import type { UpkeepKind } from './upkeep';
import { formatNumber } from '../ui/format';
import { joinNames } from './said';

export type HomeActionKind = 'stale' | 'contradiction' | 'review' | 'proposals' | 'due' | 'due-assumptions' | 'suggested' | 'monitor' | 'unlinked' | 'drafts' | 'expired';
export type HomeTarget = { type: 'asset' | 'object' | 'link-metric'; id: string } | { type: 'contradictions' | 'reviews' | 'proposals' | 'monitors' | 'due' | 'thinking' };

/**
 * ONE name, ONE set (decisions §۷۶, §۸۳, §۱۱۴): «منتظر تو» is every question the product has that only she can answer, whichever tab the
 * thing lives in: a contradiction, a truth gone «قدیمی», an output left behind, a suggestion, a rewrite, and what came due by its own date
 * (upkeep.ts; it had a section of its own, «نگه‌داری», from the days «منتظر تو» was a list of «فکر»). What is NOT a question of the
 * product's stays out: an open thought is hers to pick up when she likes (the margin counts it), «چه چیزی کم است» is a template's list,
 * and «به زیربخش‌ها هم رسید» is news.
 */
export interface HomeAction { id: string; kind: HomeActionKind; text: string; button: string; target: HomeTarget; score: number }

export interface HomeInput {
  now: Date;
  /** outputs that are no longer up to date, with the reasons the impact engine gave */
  stale: Array<{ deliverableId: string; reasons: Array<{ message: string }> }>;
  deliverables: Array<{ id: string; title: string; createdAt: string }>;
  /** one per thing that disagrees (contradictionGroups.ts): the titles of every claim in it */
  contradictions: Array<{ id: string; titles: string[] }>;
  /** THE «قدیمی» (decisionGraph.needsReview): `because` = the changed things it rests on; `reason` = why it was marked by hand */
  reviews: Array<{ id: string; title: string; because: string[]; reason?: string }>;
  proposedCount: number;
  /** confirmed truths whose «معتبر تا» has passed: every engine leaves them out from that day on, so Home says so (else they vanish) */
  expired?: Array<{ id: string; title: string }>;
  /** rewrites of confirmed truths that wait for approval (a draft on the truth): decided in «فکر», named here (decisions §۴۹) */
  draftCount?: number;
  /** the waiting draft when there is exactly ONE: Home opens that truth directly instead of a list of one (decisions §۵۱) */
  draftOne?: { id: string; title: string };
  /** decisions whose «نتیجه چه شد؟» date has come: answered on Home (DueItems) */
  dueDecisions: number;
  /** working assumptions whose review date has come: reviewed in Home's «منتظر تو» (§۸۳); a separate line so each count is what opens */
  dueAssumptions?: number;
  /** numbers suggested from outside, on a truth, not confirmed yet */
  suggested?: Array<{ objectId: string; title: string }>;
  /** «پایش»: monitored truths whose cadence has passed since the last number (the calm upkeep, like expiry and assumptions) */
  monitors?: Array<{ objectId: string; title: string; cadence: 'week' | 'month'; never: boolean }>;
  /** numbers made before monitoring moved onto truths and not linked to one yet: the person links each one herself */
  unlinked?: Array<{ id: string; name: string }>;
}

export const HOME_TOP = 3;
/** a list Home shows unasked («چه چیزی کم است») opens with its first few, the rest one tap away IN PLACE. A group of
 *  «منتظر تو» is closed until she opens it, and then it is whole: she already asked for it (decisions §۱۰۹) */
export const GROUP_FIRST = 3;
/** the groups of «منتظر تو», in Home's one order of consequence (the scores below: contradiction 85, «قدیمی» 80, output 75, proposal 62,
 *  rewrite 61, expired 52, a decision's outcome 50, due assumption 49, a suggested number 48.5, a number to record 48, one on no truth 40): what is already wrong downstream first. Guarded against the scores in homeActions.test.ts */
export const WAITING_GROUPS = ['contradictions', 'reviews', 'outputs', 'proposals', 'drafts', 'expired', 'outcomes', 'due', 'suggested', 'numbers', 'unlinked'] as const;
export type WaitingGroup = typeof WAITING_GROUPS[number];
/** the name of each group, short enough for a chip (a word table: the chip and its count read from here) */
export const WAITING_GROUP_FA: Record<WaitingGroup, string> = { contradictions: 'تناقض‌ها', due: 'فرض‌های سررسیده', drafts: 'پیش‌نویس‌ها', proposals: 'پیشنهادها', reviews: 'قدیمی‌ها', outputs: 'خروجی‌هایی که به‌روز نیست', expired: 'اعتبارهای گذشته', outcomes: 'نتیجهٔ تصمیم‌ها', suggested: 'عددهای پیشنهادی', numbers: 'عددهای ثبت‌نشده', unlinked: 'عددهای بی‌مورد' };
/** the groups upkeep.ts fills, one for one */
export const UPKEEP_GROUPS: readonly UpkeepKind[] = ['expired', 'outcomes', 'suggested', 'numbers', 'unlinked'];
/** why each group matters, in one line that fits a phone row (Home's «منتظر تو», decisions §۸۶). «قدیمی» has two reasons, so its line
 *  is made from the items it stands over (waitingGroupWhy) */
const WAITING_GROUP_WHY: Record<Exclude<WaitingGroup, 'reviews'>, string> = { contradictions: 'با یک خط قرمز نمی‌خوانند.', proposals: 'تا تأیید نکنی، به مبنا نمی‌روند.', drafts: 'متن تازه برای موردی که داری.', due: 'وقت سنجیدنشان رسیده.', outputs: 'مبنای پشتشان عوض شده.', expired: 'دیگر در خروجی‌ها به کار نمی‌روند.', outcomes: 'وقت گفتن اینکه چه شد رسیده.', suggested: 'تا تأیید نکنی، حساب نمی‌شوند.', numbers: 'وقت ثبت عدد تازه رسیده.', unlinked: 'هنوز به موردی در مبنا وصل نیستند.' };
/** what the button beside one of these does: a noun of the act (§۷۶) */
export const UPKEEP_ACT_FA: Record<Exclude<UpkeepKind, 'outcomes'>, string> = { expired: 'باز کردن', suggested: 'باز کردن', numbers: 'ثبت عدد', unlinked: 'وصل کردن' };
/** the same line when there is ONE of them: it names it, for the row goes straight to it */
export const upkeepOneWhy = (kind: Exclude<UpkeepKind, 'outcomes'>, title: string): string => ({
  expired: `${q(title)} دیگر در خروجی‌ها به کار نمی‌رود.`, suggested: `عدد ${q(title)} تا تأیید نکنی حساب نمی‌شود.`,
  numbers: `وقت ثبت عدد تازهٔ ${q(title)} رسیده.`, unlinked: `${q(title)} هنوز به موردی در مبنا وصل نیست.`,
})[kind];
/** the outputs that are behind but wait for the answer about a «قدیمی» item: the same words on Home and in «خروجی‌ها», so their two numbers explain each other */
export const OUTPUTS_BEHIND = (n: number, among = false) => `${fa(n)} ${among ? 'تا از آن‌ها' : 'خروجی دیگر'} منتظر جواب یک مورد قدیمی است.`;
/** an item is «قدیمی» because something under it changed or because it was marked by hand; the line says only what is true of these (§۹۳) */
export function waitingGroupWhy(group: WaitingGroup, reviews: Iterable<Pick<ReviewNeed, 'changedDependencies' | 'marked'>>, outputsBehind = 0): string {
  // «خروجی‌ها» counts every one that is behind; Home asks about fewer when some wait for another answer, and says so (§۱۰۹)
  if (group === 'outputs' && outputsBehind > 0) return `${WAITING_GROUP_WHY.outputs} ${OUTPUTS_BEHIND(outputsBehind)}`;
  if (group !== 'reviews') return WAITING_GROUP_WHY[group];
  const all = [...reviews];
  const changed = all.some((r) => r.changedDependencies.length > 0);
  if (changed && all.every((r) => r.changedDependencies.length > 0)) return 'چیزی که به آن تکیه دارند عوض شده.';
  return changed ? 'چیزی زیرشان عوض شده یا علامت خورده‌اند.' : 'برای نگاه دوباره علامت خورده‌اند.';
}
/** the group open when she arrives (decisions §۸۶): none, unless she was sent to one that has anything */
export function openGroupOf(counts: Record<WaitingGroup, number>, asked?: WaitingGroup): WaitingGroup | undefined {
  return asked && counts[asked] > 0 ? asked : undefined;
}
const q = (t: string) => `«${t}»`;
const fa = (n: number) => formatNumber(n);

function allActions(input: HomeInput): HomeAction[] {
  const all: HomeAction[] = [];
  const titleOfAsset = new Map(input.deliverables.map((d) => [d.id, d]));
  for (const s of input.stale) {
    const d = titleOfAsset.get(s.deliverableId);
    if (!d) continue;
    all.push({ id: `stale:${d.id}`, kind: 'stale', text: `خروجی ${q(d.title)} دیگر به‌روز نیست${s.reasons[0] ? `: ${s.reasons[0].message}` : '.'}`, button: 'باز کردن', target: { type: 'asset', id: d.id }, score: 75 });
  }
  // two items often share a title («اجارهٔ ماهانه» written twice with different amounts): then the sentence names it once
  // three rents that differ are ONE row («۳ مورد «اجارهٔ ماهانه»»), not three rows of two
  // ONE row per kind of thing to decide, each opening exactly the list it counted (a row per contradiction and per review pushed
  // «N پیشنهاد» under «N مورد دیگر»: nine proposals were hidden behind three rows of the same kind). One of a kind keeps its own
  // sentence and opens that one thing
  if (input.contradictions.length === 1) { const c = input.contradictions[0]; all.push({ id: `contradiction:${c.id}`, kind: 'contradiction', text: `${claimsPhrase(c.titles)} با هم نمی‌خوانند.`, button: 'بررسی', target: { type: 'contradictions' }, score: 85 }); }
  else if (input.contradictions.length > 1) all.push({ id: 'contradictions', kind: 'contradiction', text: `${fa(input.contradictions.length)} تناقض منتظر توست.`, button: 'بررسی', target: { type: 'contradictions' }, score: 85 });
  if (input.reviews.length === 1) { const r = input.reviews[0]; all.push({ id: `review:${r.id}`, kind: 'review', text: r.because.length ? `${q(r.title)} به‌خاطر تغییر ${joinNames(r.because)} یک نگاه می‌خواهد.` : `${q(r.title)} یک نگاه می‌خواهد${r.reason ? `: ${r.reason.replace(/[.。]$/, '')}` : ''}.`, button: 'باز کردن', target: { type: 'object', id: r.id }, score: 80 }); }
  else if (input.reviews.length > 1) all.push({ id: 'reviews', kind: 'review', text: `${fa(input.reviews.length)} مورد یک نگاه می‌خواهند.`, button: 'مرور', target: { type: 'reviews' }, score: 80 });
  // a proposal whose prerequisites are all confirmed is still ONE proposal: «تصمیم X آماده است» was a second row for an item this
  // line already counts (and opened the editor instead of the inbox). «فکر» lists the ready ones first (decisionOrder.ts)
  if (input.proposedCount > 0) all.push({ id: 'proposals', kind: 'proposals', text: `${fa(input.proposedCount)} پیشنهاد منتظر تأیید توست.`, button: 'مرور', target: { type: 'proposals' }, score: 62 });
  // its «معتبر تا» has passed: the engines dropped it (isValidKnowledge), so the outputs no longer use it. Each opens itself (the date
  // is changed or it is archived there); nothing else lists them
  for (const e of input.expired ?? []) all.push({ id: `expired:${e.id}`, kind: 'expired', text: `اعتبار ${q(e.title)} گذشته است؛ دیگر در خروجی‌ها به کار نمی‌رود.`, button: 'باز کردن', target: { type: 'object', id: e.id }, score: 52 });
  // a waiting rewrite of a truth is a decision like a proposal; its only place to decide is «فکر» (that is where the before and after are)
  if (input.draftCount === 1 && input.draftOne) all.push({ id: 'drafts', kind: 'drafts', text: `پیش‌نویس ${q(input.draftOne.title)} منتظر تأیید توست.`, button: 'باز کردن', target: { type: 'object', id: input.draftOne.id }, score: 61 });
  else if ((input.draftCount ?? 0) > 0) all.push({ id: 'drafts', kind: 'drafts', text: `${fa(input.draftCount!)} پیش‌نویس روی مبنایت منتظر تأیید توست.`, button: 'مرور', target: { type: 'thinking' }, score: 61 });
  if (input.dueDecisions > 0) all.push({ id: 'due', kind: 'due', text: `${fa(input.dueDecisions)} تصمیم موعد بازبینی دارد.`, button: 'باز کردن', target: { type: 'due' }, score: 50 });
  if ((input.dueAssumptions ?? 0) > 0) all.push({ id: 'due-assumptions', kind: 'due-assumptions', text: `${fa(input.dueAssumptions!)} فرض موعد بازبینی دارد.`, button: 'بازبینی', target: { type: 'thinking' }, score: 49 });

  // a number is part of keeping a truth current: quiet, below the decisions that wait for her, one sentence and one button
  // one row per kind (§۷۰): one number names its truth and opens it; several are ONE row that opens their fields together (the
  // batch entry that lived in the weekly review, now where the need is said, at its own cadence; decisions §۷۴)
  const mons = input.monitors ?? [];
  for (const x of input.suggested ?? []) all.push({ id: `suggested:${x.objectId}`, kind: 'suggested', text: `عدد پیشنهادی ${q(x.title)} منتظر تأیید توست.`, button: 'باز کردن', target: { type: 'object', id: x.objectId }, score: 48.5 });
  if (mons.length === 1) { const m = mons[0]; all.push({ id: `monitor:${m.objectId}`, kind: 'monitor', text: m.never ? `برای ${q(m.title)} هنوز عددی ثبت نشده.` : `عدد ${q(m.title)} ${m.cadence === 'week' ? 'این هفته' : 'این ماه'} هنوز ثبت نشده.`, button: 'ثبت عدد', target: { type: 'object', id: m.objectId }, score: 48 }); }
  else if (mons.length > 1) all.push({ id: 'monitors', kind: 'monitor', text: `عدد ${fa(mons.length)} مورد پایش‌شده هنوز ثبت نشده.`, button: 'ثبت عددها', target: { type: 'monitors' }, score: 48 });
  for (const m of input.unlinked ?? []) all.push({ id: `unlinked:${m.id}`, kind: 'unlinked', text: `عددهای ${q(m.name)} هنوز به موردی وصل نیستند.`, button: 'وصل کردن', target: { type: 'link-metric', id: m.id }, score: 40 });

  all.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return all;
}

/** «دو مورد «الف»» when they share a title, «الف» و «ب»، «الف»، «ب» و «ج», or the first two and «N مورد دیگر» */
function claimsPhrase(titles: string[]): string {
  const t = titles.map((x) => x.trim());
  const n = t.length;
  if (new Set(t).size === 1) return `${n === 2 ? 'دو' : formatNumber(n)} مورد ${q(t[0])}`;
  if (n <= 3) return joinNames(t);
  return `${q(t[0])}، ${q(t[1])} و ${formatNumber(n - 2)} مورد دیگر`;
}

export function homeActions(input: HomeInput): { top: HomeAction[]; rest: HomeAction[]; total: number } {
  const all = allActions(input);
  const seen = new Set<HomeActionKind>();
  const top: HomeAction[] = [];
  for (const a of all) { if (top.length < HOME_TOP && !seen.has(a.kind)) { top.push(a); seen.add(a.kind); } }
  const rest = all.filter((a) => !top.includes(a));
  return { top, rest, total: all.length };
}

/**
 * The home page: «منتظر تو» (every question that waits for her answer, decisions §۸۳, §۱۱۴), then «چه چیزی کم است» (the required gaps). Each
 * list is ranked best first; a section with nothing in it is not shown.
 */
export interface HomeSections { waiting: HomeAction[]; missing: Array<Pick<GapItem, 'key' | 'label' | 'question' | 'nodeId' | 'importance' | 'status'>>; empty: boolean }

/** what Home says when every section is empty. It claims the emptiness of its own lists and nothing about what they cannot see: not «all
 *  is up to date» or «nothing disagrees» (a conflict in other words is not read, engines.md), and not that no thought is open (a
 *  thought is not in «مبنا»; the margin counts them). decisions §۹۲ */
export const HOME_CLEAR = 'در مبنا چیزی منتظر تو نیست.';

export function homeSections(input: HomeInput, gaps: Array<Pick<GapItem, 'key' | 'label' | 'question' | 'nodeId' | 'importance' | 'status'>>): HomeSections {
  const waiting = allActions(input);
  const missing = gaps.filter((g) => g.status !== 'confirmed').map(({ key, label, question, nodeId, importance, status }) => ({ key, label, question, nodeId, importance, status }));
  return { waiting, missing, empty: waiting.length + missing.length === 0 };
}

/**
 * UX-01: the home has two places to answer a gap (the top «چه چیزی کم است» and the full list under «جزئیات بیشتر»). Both make
 * the SAME knowledge: before, the top made a «واقعیت» and the list below silently made a «تصمیم» for a required gap.
 */
export function gapAnswer(gap: Pick<GapItem, 'key' | 'label' | 'nodeId'>, answer: string, workspaceId: string): Omit<ContextObject, 'id' | 'version' | 'createdAt' | 'updatedAt'> {
  const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...rest } = gapDraft(gap, workspaceId);
  return { ...rest, content: answer };
}

/** answering a gap from home: a new truth already bound to that gap (its slot), in its place, for her to write and save. A gap
 *  says nothing about its kind («حساسیت‌ها» is not a decision), so it starts as «واقعیت», the plainest; she can change it there */
export function gapDraft(gap: Pick<GapItem, 'key' | 'label' | 'nodeId'>, workspaceId: string, now = new Date().toISOString()): ContextObject {
  return {
    id: '', workspaceId, type: 'Fact', status: 'Confirmed', provenance: 'User Input',
    title: gap.label, content: '', nodeId: gap.nodeId, slotKey: gap.key, version: 1, createdAt: now, updatedAt: now,
  };
}
