/**
 * «درخواست برای AI»: the user picks a KIND of work and writes one line; Mabda assembles the prompt.
 *
 * Order follows Anthropic's guidance for long inputs: the data first (labelled, with id@version and origin), then the
 * rules of this kind of work, then the user's request at the very end, then the answer template (the same headings
 * the import dialog reads, so the answer can come back in). Pure and deterministic: same input → same text.
 *
 * What goes into the data (docs/current/product/domain-rules.md):
 *  • always: Constraints in force and Decisions that reach everywhere (`reach: global`)
 *  • the rest: ranked with BM25 (retrieval.ts) over the request, the scope node and the facets, until the budget is full
 *  • never: samples, Proposed / «قدیمی» as fact (the one definition, decisionGraph.needsReview, via `reviews`), expired or
 *    overridden objects, objects outside the scope
 *  • assumptions travel apart, in their own section with the rule; rejected options are listed so they are not proposed again
 * Every object that was left out comes back with its reason, and the user can add it by hand.
 */

import { opensWithTitle } from './persianFold';
import { tehranDay } from './tehranDate';
import { THOUGHTS_MARKER, answerTemplate } from './answerFormat';
import type { ContextChange, ContextObject, ContextRelationship, GapItem, Measurement, Metric, ThoughtKind, TreeNode, UsedContextRef, WorkstreamSpec } from '../types';
import { isActiveContext } from './contextStatus';
import { ASSUMPTION_RULE, REJECTED_RULE, isAssumption, rejectedOptions } from './assumptions';
import { exampleLines } from './redlineExamples';
import { calculateReadinessAndGaps } from './contextEngine';
import type { AmbiguityMap } from './contextEngine';
import { IN_FORCE, exceptionsOf, reachOf } from './effectiveContext';
import { fromText, leftWhy, scopeSeeds, standingOver } from './packScope';
import { metricsPackSection, packedMetrics, withNumberRefs } from './metrics';
import { ancestorIds, placeOf, subtreeIds, labelOf } from './nodeTree';
import type { Explain, ExplainItem, ExplainSkipped } from './scopeExplain';
import { bm25Rank } from './retrieval';
import { estimateTokens } from './tokens';
import { isChoice } from './kinds';
import { labelLets } from './labels';

export type RequestKind = 'question' | 'audit' | 'draft' | 'decision' | 'change_review' | 'free';

export const REQUEST_KINDS: ReadonlyArray<{ kind: RequestKind; label: string; hint: string; example: string }> = [
  { kind: 'question', label: 'سؤال', hint: 'از ابزار می‌خواهد فقط از دانش تأییدشده جواب بدهد و اگر جوابی نیست، بگوید.', example: 'مخاطب اصلی ما کیست؟' },
  { kind: 'audit', label: 'ممیزی', hint: 'از ابزار می‌خواهد ایده‌ات را با خط قرمزها، فرض‌ها و جاهای خالی بسنجد.', example: 'این طرح قیمت‌گذاری با خط قرمزهای ما جور است؟' },
  { kind: 'draft', label: 'نوشتن متن', hint: 'از ابزار می‌خواهد متنی بنویسد که با اصول و لحن ثبت‌شده‌ات جور باشد.', example: 'متن کوتاه معرفی محصول برای صفحهٔ فرود' },
  { kind: 'decision', label: 'تصمیم', hint: 'از ابزار می‌خواهد گزینه‌ها را بسنجد و گزینه‌های ردشده را دوباره پیشنهاد ندهد.', example: 'کانال اصلی جذب مشتری را کدام بگیریم؟' },
  { kind: 'change_review', label: 'بازبینی تغییر', hint: 'از ابزار می‌خواهد تغییرهای اخیر را (قبل و بعد) با بقیهٔ دانش بسنجد.', example: 'تغییرهای این ماه با تصمیم‌های قبلی تناقض دارند؟' },
  { kind: 'free', label: 'آزاد', hint: 'هر درخواستی؛ فقط قاعده‌های کلی درستی داده‌ها همراهش می‌رود.', example: 'یک جمع‌بندی یک‌صفحه‌ای از وضع فعلی بنویس' },
];
export const KIND_LABEL: Record<RequestKind, string> = Object.fromEntries(REQUEST_KINDS.map((k) => [k.kind, k.label])) as Record<RequestKind, string>;
export const isRequestKind = (v: unknown): v is RequestKind => REQUEST_KINDS.some((k) => k.kind === v);

/** rules every kind shares */
/** said only when a document in the pack carries `overrides` */
export const OVERRIDES_RULE = 'سندی که صفت `overrides` دارد، استثنای سندهای نام‌برده در بخش خودش (و زیربخش‌هایش) است: آنجا به‌جای آن‌ها اعمال می‌شود و تناقض یا نقض آن‌ها نیست؛ بیرون از آن بخش، سند نام‌برده همچنان برقرار است.';

/** where each document holds: without it a red line of one section read as one for everything (decisions §۱۲۸) */
export const REACH_RULE = 'هر سند در بخش `node` خودش (و بخش‌های `also_in`، اگر دارد) و زیربخش‌های آن‌ها به کار می‌رود، نه در بخش‌های دیگر. سندی که `applies="همه‌جا"` دارد در همهٔ بخش‌ها به کار می‌رود. در بخش‌هایی که `except` نام می‌برد و زیربخش‌هایشان به کار نمی‌رود.';

export const COMMON_RULES: readonly string[] = [
  'فقط از اسناد بالا کار کن. چیزی را از خودت اختراع نکن و واقعیتی را فرض نگیر که در اسناد نیست.',
  'هر ادعا را با شناسهٔ سند منبع بده: همان `id` که بالای سند آمده، عیناً (به شکل `ctx_1@v2`).',
  'هر چه برای ادامه لازم داری و در اسناد نیست را زیر `## سؤال:` بپرس.',
];

/** the rules of each kind of work (also in docs/current/engineering/ai-architecture.md → «درخواست برای AI») */
export const KIND_RULES: Record<RequestKind, readonly string[]> = {
  question: [
    'فقط از آنچه تأیید کرده‌ام جواب بده: واقعیت، مشاهده، تصمیم، اصل و خط قرمز. فرض‌ها، فکرها و گزینه‌های ردشده پایهٔ پاسخ نیستند.',
    'اگر پاسخ در اسناد نیست، دقیقاً بنویس «نمی‌دانم» و زیرش بگو چه چیزی کم است؛ حدس نزن.',
    'پاسخ کوتاه و مستقیم باشد و فقط به همان سؤال بپردازد.',
  ],
  audit: [
    'طرح یا ایدهٔ درخواست را یکی‌یکی با «خط قرمزها» بسنج و هر خط قرمز را «رعایت شده / نقض شده / نامشخص» اعلام کن.',
    'فرض‌هایی را که طرح به آن‌ها تکیه دارد جدا فهرست کن و بگو بر پایهٔ فرض است، نه واقعیت.',
    'جاهای خالیِ فهرست‌شده را با طرح بسنج: کدام نبودِ اطلاعات خطر دارد؟ آن‌ها را به پرسش تبدیل کن.',
    'تناقض با تصمیم‌های ثبت‌شده را اگر هست نام ببر. جمع‌بندی: آمادهٔ اجرا، نیازمند اصلاح یا ناکافی.',
  ],
  draft: [
    'متن را بر پایهٔ اصول و لحنی بنویس که در اسناد ثبت شده؛ خط قرمزها را نقض نکن.',
    'هر جایی که اطلاعات لازم در اسناد نیست، به‌جای حدس زدن علامت `[نیاز به اطلاعات: …]` بگذار.',
    'گزینه‌های ردشده را دوباره به متن نیاور. هرجا به فرض تکیه کردی، صریح بنویس «بر پایهٔ فرض …».',
    'متن کامل را زیر `## خروجی:` بده.',
  ],
  decision: [
    'گزینه‌ها را با معیارهایی بسنج که از خط قرمزها و تصمیم‌های ثبت‌شده می‌آیند؛ معیار تازه اگر آوردی بگو از کجاست.',
    'گزینه‌های ردشده را دوباره پیشنهاد نده، مگر دلیل رد آن‌ها دیگر برقرار نباشد؛ آن‌وقت دلیل را صریح بگو.',
    'هر فرض را که توصیه به آن تکیه دارد جدا نام ببر و بگو چه چیزی آن را تأیید یا رد می‌کند.',
    'در پایان یک توصیه، خطرهای آن و آنچه باید پیش از اجرا بررسی شود را بنویس؛ توصیه را زیر `## تصمیم:` بگذار (فقط پیشنهاد است، کاربر تأیید می‌کند).',
  ],
  change_review: [
    'برای هر تغییر فهرست‌شده بگو چه عوض شد (قبل ← بعد) و چه چیزی در اسناد با آن درگیر است.',
    'تناقض تازه، تصمیم یا خط قرمزی که دیگر نمی‌خواند و چیزهایی که باید دوباره بازبینی شوند را نام ببر.',
    'دربارهٔ اثر تغییر فقط از اسناد استناد کن؛ از ترتیب زمانی علت و معلول نتیجه نگیر.',
  ],
  free: [
    'اگر کار نیازمند دانشی است که در اسناد نیست، به‌جای حدس آن را بپرس.',
  ],
};

export const QUOTES_RULE = 'پیش از پاسخ، جمله‌های مرتبط با درخواست را از اسناد بالا کلمه‌به‌کلمه نقل کن (هر کدام با شناسهٔ سندش)، بعد فقط بر پایهٔ همان‌ها جواب بده. این نقل‌قول‌ها را زیر عنوان «نقل‌قول‌ها» و پیش از اولین سرتیتر `##` بنویس.';

/** above this many tokens of data the text counts as long and the quotes rule is added */
export const LONG_TEXT_TOKENS = 1500;
export const DEFAULT_TOKEN_BUDGET = 4000;
export const MIN_TOKEN_BUDGET = 500;
export const MAX_TOKEN_BUDGET = 1_000_000;
export const REQUEST_MAX_CHARS = 2000;
const CHANGE_LIMIT = 10;
const CHANGE_WINDOW_DAYS = 30;
const GAP_LIMIT = 12;

/** said when thoughts were picked: an item that answers one names it, so the answer closes the loop it was asked for */
export const THOUGHT_REF_RULE = 'اگر موردی از پاسخ جواب یا ادامهٔ یکی از فکرهای انتخاب‌شده است، اولین خطِ متنش را «مرجع: شناسهٔ آن فکر» بنویس (شناسه را عیناً بردار).';

/** the answer template: the same headings ImportAnswerDialog reads (answerParser.ts) */
export const AI_RESPONSE_FORMAT = answerTemplate({ assetFirst: true, lead: 'پاسخ را با این سرتیترهای سطح دو بده (هر کدام را فقط اگر چیزی برایش داری)؛ بیرون از آن‌ها فقط بخش «نقل‌قول‌ها» مجاز است اگر خواسته شده:' });

export type IncludeReason = 'constraint' | 'global_decision' | 'global_principle' | 'rank' | 'small' | 'manual' | 'changed';
export type ExcludeReason = 'removed' | 'scope' | 'child' | 'facet' | 'expired' | 'overridden' | 'unconfirmed' | 'sample' | 'kind' | 'budget' | 'unranked';

/** a principle guides, a red line binds (decisions §۸۳): the other tool may set one aside, but must say so and why */
const PRINCIPLE_RULE = 'این‌ها اصل‌اند: راهنمای ترجیح، نه قاعدهٔ الزامی. تا جایی که می‌شود به آن‌ها پایبند بمان؛ اگر جایی کنارشان گذاشتی، صریح بگو کدام و چرا.';

export const INCLUDE_REASON_FA: Record<IncludeReason, string> = {
  constraint: 'خط قرمز؛ همیشه می‌آید',
  global_decision: 'تصمیم «همه‌جا»؛ همیشه می‌آید',
  global_principle: 'اصل «همه‌جا»؛ همیشه می‌آید',
  rank: 'مرتبط با درخواست',
  small: 'همه جا شد',
  manual: 'افزودهٔ تو',
  changed: 'تازه عوض شده',
};
export const EXCLUDE_REASON_FA: Record<ExcludeReason, string> = {
  // her own «برداشتن»: the one reason that is a choice, not a rule, so it is listed first and one tap brings it back
  removed: 'برداشتی',
  scope: 'از بخش‌های دیگر',
  child: 'در زیربخشی که انتخاب نشد',
  facet: 'برچسبش انتخاب نشده',
  // not «قدیمی»: in the product that word is a truth that needs a look (Needs Review); this is a date that has passed
  expired: 'اعتبارش گذشته',
  overridden: 'در این بخش کنار گذاشته شده',
  unconfirmed: 'تأییدنشده',
  sample: 'نمونه',
  kind: 'برای این نوع درخواست نیست',
  // the ONLY group that did not fit: the text has a size, and the most related came first
  budget: 'جا نشد',
  unranked: 'به درخواست ربطی پیدا نشد',
};
/** a skipped object the user may still add by hand */
const ADDABLE: ReadonlySet<ExcludeReason> = new Set<ExcludeReason>(['removed', 'scope', 'child', 'facet', 'budget', 'unranked']);

export interface IncludedItem { id: string; version: number; type: ContextObject['type']; title: string; nodeLabel: string; reason: IncludeReason; tokens: number; assumption: boolean; /** «از "برند"، همه‌جا» — where it was written and why it reaches this scope */ from: string }
export interface ExcludedItem { id: string; type: ContextObject['type']; title: string; nodeLabel: string; reason: ExcludeReason; tokens: number; canAdd: boolean; /** the reason as a sentence that names the node / the exception */ why: string }

export interface AiRequestInput {
  kind: RequestKind;
  /** the user's one line */
  request: string;
  /** the node the work is about (default: the whole tree) */
  scopeNodeId?: string;
  /** several sections (src/core/packScope.ts); `scopeNodeId` is the same thing for one */
  scopeNodeIds?: string[];
  /** the sub-sections of the picked sections are read too (default: no) */
  withChildren?: boolean;
  /** only knowledge with one of these dimensions (a saved pack's «برچسب»); red lines in force come whatever their dimension, the same
   *  rule as the saved pack itself (contextPack.ts), so starting a request from a pack reads what the pack reads */
  facets?: string[];
  /** see `PackSelection.assumptionsByLabel`; default yes */
  assumptionsByLabel?: boolean;
  /** tokens for the data blocks (always-included items may exceed it; `overBudget` says so) */
  tokenBudget?: number;
  workspaceName: string;
  nodes: TreeNode[];
  /** the workspace's objects as the repo gives them (samples are not there; if one slips in it is left out) */
  objects: ContextObject[];
  relationships?: ContextRelationship[];
  changes?: Array<Pick<ContextChange, 'objectId' | 'fromVersion' | 'toVersion' | 'kind' | 'actor' | 'at' | 'before' | 'after'>>;
  metrics?: { metrics: Metric[]; measurements: Measurement[]; changes: Pick<ContextChange, 'objectId' | 'kind' | 'at' | 'after'>[] };
  /** audit: the gaps to weigh the work against (see `gapsInScope`) */
  gaps?: Array<Pick<GapItem, 'label' | 'status' | 'question' | 'importance'>>;
  /** objects the user added by hand from the «left out» list */
  extraIds?: string[];
  /** objects she took off by hand («برداشتن» on «شامل شد», or a truth she took off an output's basis since it was asked): they stay
   *  listed under «چه نیامد و چرا» as «برداشتی» with «افزودن». Red lines and «همه‌جا» decisions always come, so they cannot be taken off */
  excludeIds?: string[];
  /** the truths that need a look («قدیمی»: decisionGraph.needsReview, the one definition the tree, Home and «فکر» use). Absent =
   *  the stored status alone (old callers). A truth marked and then accepted is truth again; one whose base changed is not fact here */
  reviews?: { has: (id: string) => boolean };
  /** explicitly selected, open Thoughts; separate from Truth documents */
  thoughts?: Array<{ id: string; kind: ThoughtKind | null; text: string; nodeId: string }>;
  /** change_review: only this object's changes */
  focusObjectId?: string;
  /** the id for the import link; absent = no marker line */
  packId?: string;
  now?: Date;
}

export interface AiRequestResult {
  kind: RequestKind;
  markdown: string;
  tokens: number;
  chars: number;
  /** tokens of the data blocks only */
  dataTokens: number;
  tokenBudget: number;
  overBudget: boolean;
  /** the data is long enough that the «quotes first» rule was added */
  longText: boolean;
  included: IncludedItem[];
  excluded: ExcludedItem[];
  /** the scope that was read (the sections picked, with or without their sub-sections) */
  scope: Explain['scope'];
  refs: UsedContextRef[];
  counts: { facts: number; assumptions: number; constraints: number; decisions: number; principles: number; rejected: number; changes: number; gaps: number; metrics: number; thoughts: number };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** a user's text must not be able to close our tags */
const safe = (s: string) => s.replace(/<(\/?)(document|documents|data)\b/gi, '‹$1$2');
const SOURCE_FA: Record<ContextObject['provenance'], string> = { Onboarding: 'راه‌اندازی اولیه', 'User Input': 'ورودی کاربر', 'AI Suggested': 'پیشنهاد ابزار (تأییدشده)', 'Asset Derived': 'برگرفته از خروجی', Imported: 'واردشده', Sample: 'نمونهٔ مبدأ' };

/** `ctx_1@v2` */
export const refOf = (o: Pick<ContextObject, 'id' | 'version'>) => `${o.id}@v${o.version}`;

export function clampBudget(n: number | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_TOKEN_BUDGET;
  return Math.min(MAX_TOKEN_BUDGET, Math.max(MIN_TOKEN_BUDGET, Math.round(n)));
}

/** the gaps of the enabled workstreams that fall inside a node's sub-tree (or anywhere when no node) — for the audit */
export function gapsInScope(specs: WorkstreamSpec[], objects: ContextObject[], nodes: TreeNode[], scopeNodeId: string | string[] | undefined, judgments: AmbiguityMap = {}): Array<Pick<GapItem, 'label' | 'status' | 'question' | 'importance'>> {
  const picked = Array.isArray(scopeNodeId) ? scopeNodeId : scopeNodeId ? [scopeNodeId] : [];
  const inside = picked.length ? new Set(picked.flatMap((id) => subtreeIds(nodes, id))) : null;
  const seen = new Set<string>();
  const out: Array<Pick<GapItem, 'label' | 'status' | 'question' | 'importance'>> = [];
  for (const spec of specs) {
    for (const g of calculateReadinessAndGaps(spec, objects, [], judgments).gaps) {
      if (g.status === 'confirmed' || g.importance === 'optional') continue;
      if (inside && !inside.has(g.nodeId)) continue;
      const key = `${g.nodeId}|${g.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ label: g.label, status: g.status, question: g.question, importance: g.importance });
    }
  }
  return out
    .sort((a, b) => Number(b.importance === 'required') - Number(a.importance === 'required') || a.label.localeCompare(b.label))
    .slice(0, GAP_LIMIT);
}

export function buildAiRequest(input: AiRequestInput): AiRequestResult {
  const { kind, nodes } = input;
  const now = input.now ?? new Date();
  const request = input.request.trim().slice(0, REQUEST_MAX_CHARS);
  const budget = clampBudget(input.tokenBudget);
  const selectedThoughts = input.thoughts ?? [];
  const rels = input.relationships ?? [];
  const nameOf = (id: string) => labelOf(nodes, id, id);
  const path = (id: string) => ancestorIds(nodes, id).reverse().map(nameOf).join(' ‹ ');

  // 1) where does each live object stand at the scope? (whole tree = the best standing over every node) — src/core/packScope.ts
  const scope = scopeSeeds(nodes, [...(input.scopeNodeIds ?? []), ...(input.scopeNodeId ? [input.scopeNodeId] : [])], !!input.withChildren);
  const scopeNode = scope.picked.length === 1 ? nodes.find((n) => n.id === scope.picked[0]) : undefined;
  const scopeName = scope.whole ? 'کل درخت' : scope.picked.map(path).join(' + ');
  const standing = standingOver(scope, input.objects, nodes, rels, now);

  const live = input.objects.filter(isActiveContext);
  const facetSet = new Set(input.facets ?? []);
  const excluded: ExcludedItem[] = [];
  const itemTokens = (o: ContextObject) => estimateTokens(renderDoc(o, path(o.nodeId)));
  const inPickedSub = (o: ContextObject) => scope.picked.some((p) => p !== o.nodeId && subtreeIds(nodes, p).includes(o.nodeId));
  const stale = (o: ContextObject) => (input.reviews ? input.reviews.has(o.id) : o.status === 'Needs Review') && (o.status === 'Confirmed' || o.status === 'Needs Review');
  const whyOf = (o: ContextObject, reason: ExcludeReason): string => {
    if (reason === 'scope' || reason === 'child' || reason === 'expired' || reason === 'overridden') return leftWhy(reason, o, nodes, { overriddenByTitle: input.objects.find((x) => x.id === standing.get(o.id)?.overriddenBy)?.title });
    if (reason === 'unconfirmed') return stale(o) ? 'قدیمی؛ اول در «خانه» نگاهش کن' : 'تأییدنشده؛ در درخواست هیچ‌وقت واقعیت نیست';
    return EXCLUDE_REASON_FA[reason];
  };
  const leave = (o: ContextObject, reason: ExcludeReason) => excluded.push({ id: o.id, type: o.type, title: o.title, nodeLabel: path(o.nodeId), reason, tokens: itemTokens(o), canAdd: ADDABLE.has(reason), why: whyOf(o, reason) });

  const removed = new Set((input.excludeIds ?? []).filter((id) => !(input.extraIds ?? []).includes(id)));
  const candidates: ContextObject[] = [];
  for (const o of live) {
    const st = standing.get(o.id);
    if (o.sample) leave(o, 'sample');
    else if (!st) leave(o, !scope.withChildren && inPickedSub(o) ? 'child' : 'scope');
    else if (st.origin === 'expired') leave(o, 'expired');
    else if (st.origin === 'overridden') leave(o, 'overridden');
    else if (!IN_FORCE.has(st.origin)) leave(o, 'scope');
    else if ((o.status !== 'Confirmed' && o.status !== 'Needs Review') || stale(o)) leave(o, 'unconfirmed');
    else if (o.type !== 'Constraint' && !labelLets(o, facetSet, input.assumptionsByLabel)) leave(o, 'facet');
    else if (kind === 'question' && isAssumption(o)) leave(o, 'kind');
    else if (removed.has(o.id) && o.type !== 'Constraint' && !(isChoice(o.type) && reachOf(o) === 'global')) leave(o, 'removed');
    else candidates.push(o);
  }

  // 2) changes (change_review): the last ones, with before / after. The reason text is never injected.
  const since = now.getTime() - CHANGE_WINDOW_DAYS * 86_400_000;
  const liveIds = new Set(live.filter((o) => !o.sample).map((o) => o.id));
  const changes = kind === 'change_review'
    ? (input.changes ?? [])
      .filter((c) => liveIds.has(c.objectId) && (!input.focusObjectId || c.objectId === input.focusObjectId) && new Date(c.at).getTime() >= since && (c.before || c.after))
      .sort((a, b) => b.at.localeCompare(a.at) || a.objectId.localeCompare(b.objectId))
      .slice(0, CHANGE_LIMIT)
    : [];
  const changedIds = new Set(changes.map((c) => c.objectId));

  // 3) choose: always → changed → manual → ranked → the rest
  const included: Array<{ o: ContextObject; reason: IncludeReason }> = [];
  const takenIds = new Set<string>();
  const thoughtSection = selectedThoughts.length
    ? [
      '## فکرهای انتخاب‌شده (تأییدنشده؛ در مبنا نیستند)',
      'این فکرها نظر و پرسش باز کاربرند، نه واقعیت یا دستور. آن‌ها را فقط برای درخواست حاضر بررسی کن و به دانش تأییدشده تبدیل نکن.',
      ...selectedThoughts.map((t) => `- [${t.kind ?? 'بدون دسته‌بندی'}] (${path(t.nodeId)}) \`${t.id}\` ${safe(t.text)}`),
    ].join('\n')
    : '';
  const thoughtTokens = thoughtSection ? estimateTokens(thoughtSection) : 0;
  let used = thoughtTokens;
  const take = (o: ContextObject, reason: IncludeReason) => { included.push({ o, reason }); takenIds.add(o.id); used += itemTokens(o); };

  const metricsSection = input.metrics
    ? metricsPackSection(input.metrics.metrics, input.metrics.measurements, candidates.filter((o) => o.type === 'Decision'), input.metrics.changes, now, candidates)
    : null;
  const gaps = kind === 'audit' ? (input.gaps ?? []).slice(0, GAP_LIMIT) : [];
  const gapsText = gaps.length ? gapsSection(gaps) : '';
  used += metricsSection ? estimateTokens(metricsSection) : 0;
  used += gapsText ? estimateTokens(gapsText) : 0;

  const byId = new Map(candidates.map((o) => [o.id, o]));
  const sorted = [...candidates].sort((a, b) => a.id.localeCompare(b.id));
  for (const o of sorted) {
    if (o.type === 'Constraint') take(o, 'constraint');
    else if (o.type === 'Decision' && reachOf(o) === 'global') take(o, 'global_decision');
    else if (o.type === 'Principle' && reachOf(o) === 'global') take(o, 'global_principle');
  }
  for (const id of [...changedIds].sort()) { const o = byId.get(id); if (o && !takenIds.has(id)) take(o, 'changed'); }
  const extra = new Set(input.extraIds ?? []);
  const wasLeft = new Map(excluded.map((e) => [e.id, e]));
  for (const id of [...extra].sort()) {
    if (takenIds.has(id)) continue;
    const cand = byId.get(id);
    if (cand) { take(cand, 'manual'); continue; } // would have been ranked: the user's choice wins
    const o = live.find((x) => x.id === id);
    const left = wasLeft.get(id);
    if (o && left?.canAdd) { take(o, 'manual'); excluded.splice(excluded.indexOf(left), 1); }
  }

  const rest = candidates.filter((o) => !takenIds.has(o.id));
  const docText = (o: ContextObject) => `${o.title}\n${o.content}\n${(o.facets ?? []).join(' ')}\n${path(o.nodeId)}\n${o.record?.question ?? ''}`;
  const query = `${request} ${scope.picked.map(nameOf).join(' ')}`;
  const ranked = bm25Rank(query, rest.map((o) => ({ o, text: docText(o) })));
  // an object of the scope node itself wins a tie; then a stable order
  const ownOf = (o: ContextObject) => (standing.get(o.id)?.own ? 0 : 1);
  ranked.sort((a, b) => b.score - a.score || ownOf(a.chunk.o) - ownOf(b.chunk.o) || a.chunk.o.id.localeCompare(b.chunk.o.id));
  const scoredIds = new Set(ranked.map((r) => r.chunk.o.id));
  for (const { chunk } of ranked) {
    const t = itemTokens(chunk.o);
    if (used + t <= budget) take(chunk.o, 'rank'); else leave(chunk.o, 'budget');
  }
  const unscored = rest.filter((o) => !scoredIds.has(o.id)).sort((a, b) => ownOf(a) - ownOf(b) || a.id.localeCompare(b.id));
  const unscoredTokens = unscored.reduce((s, o) => s + itemTokens(o), 0);
  if (used + unscoredTokens <= budget) for (const o of unscored) take(o, 'small');
  else for (const o of unscored) leave(o, 'unranked');

  // 4) render
  const inc = included.map((x) => x.o);
  // an observation is a fact with its day (what happened then), so it goes with the facts and says its date (`observed_on`)
  const facts = inc.filter((o) => (o.type === 'Fact' || o.type === 'Observation') && !isAssumption(o));
  const assumptions = inc.filter((o) => isAssumption(o));
  const constraints = inc.filter((o) => o.type === 'Constraint');
  const decisions = inc.filter((o) => o.type === 'Decision');
  const principles = inc.filter((o) => o.type === 'Principle');
  const rejected = rejectedOptions(inc);
  const order = (list: ContextObject[]) => [...list].sort((a, b) => path(a.nodeId).localeCompare(path(b.nodeId)) || a.id.localeCompare(b.id));
  // what each document rests on, but only among the documents that are here: the reader (the other tool, and she in the preview)
  // sees why two items belong together; nothing outside the pack is named, so no unrelated text comes in (decisions §۴۹)
  const here = new Map(inc.map((o) => [o.id, o]));
  const restsOn = (o: ContextObject) => rels.filter((r) => r.type === 'depends_on' && r.sourceId === o.id && here.has(r.targetId)).map((r) => refOf(here.get(r.targetId)!));
  // an exception («در این بخش اعمال نشود»): when the rule it sets aside is in the pack too (a scope over several sections), the
  // reader must see that the two do not contradict each other — same principle as depends_on, nothing outside the pack is named
  const setsAside = (o: ContextObject) => rels.filter((r) => r.type === 'overrides' && r.sourceId === o.id && here.has(r.targetId) && exceptionsOf(here.get(r.targetId)!, input.objects, nodes, rels, now).some((b) => b.id === o.id)).map((r) => refOf(here.get(r.targetId)!));
  const hasException = inc.some((o) => setsAside(o).length > 0);
  const docs = (list: ContextObject[]) => order(list).map((o) => renderDoc(o, path(o.nodeId), restsOn(o), setsAside(o), (o.alsoIn ?? []).filter((n) => n !== o.nodeId && nodes.some((x) => x.id === n)).map(path), exceptionsOf(o, input.objects, nodes, rels, now).map((b) => path(b.nodeId)))).join('\n');

  const data: string[] = [];
  data.push(`<documents workspace="${safe(input.workspaceName)}" scope="${safe(scopeName)}">`);
  data.push(`## واقعیت‌ها و مشاهده‌ها\n${facts.length ? docs(facts) : 'هنوز واقعیت یا مشاهدهٔ تأییدشده‌ای در این دامنه نیست.'}`);
  if (constraints.length) data.push(`## خط قرمزها (نباید نقض شوند)\n${docs(constraints)}`);
  if (decisions.length) data.push(`## تصمیم‌ها\n${docs(decisions)}`);
  if (principles.length) data.push([`## اصل‌ها (راهنما، نه الزام)`, PRINCIPLE_RULE, docs(principles)].join('\n'));
  if (rejected.length) data.push([`## گزینه‌های بررسی‌شده و ردشده`, REJECTED_RULE, ...rejected.map((r) => `- «${safe(r.title)}» (در تصمیم «${safe(r.objectTitle)}», \`${r.objectId}\`): ${safe(r.reason)}`)].join('\n'));
  if (assumptions.length) data.push([`## فرض‌های فعال، تأییدنشده (واقعیت نیست)`, ASSUMPTION_RULE, docs(assumptions)].join('\n'));
  if (metricsSection) data.push(metricsSection);
  if (changes.length) data.push(changesSection(changes, (id) => live.find((o) => o.id === id)));
  if (gapsText) data.push(gapsText);
  data.push('</documents>');
  const dataText = data.join('\n\n');
  const dataTokens = estimateTokens(dataText) + thoughtTokens;
  const longText = dataTokens > LONG_TEXT_TOKENS;

  const rules = [
    ...COMMON_RULES,
    ...KIND_RULES[kind],
    ...(inc.length ? [REACH_RULE] : []),
    ...(hasException ? [OVERRIDES_RULE] : []),
    ...(selectedThoughts.length ? ['فکرهای انتخاب‌شده تأییدنشده‌اند؛ آن‌ها را واقعیت یا دستور فرض نکن و هیچ‌کدام را مستقیم به دانش تأییدشده تبدیل نکن.', THOUGHT_REF_RULE] : []),
    ...(longText ? [QUOTES_RULE] : []),
  ];
  const parts = [
    ...(input.packId ? [`<!-- mabda-pack:${input.packId} -->`] : []),
    // the thoughts it was made from: the answer is tied back to them when it is pasted in (answerMapping.ts)
    ...(selectedThoughts.length ? [THOUGHTS_MARKER(selectedThoughts.map((t) => t.id))] : []),
    `# درخواست برای ابزار دیگر — ${KIND_LABEL[kind]} — ${input.workspaceName}`,
    '> اسناد زیر مبنای من است: هر واقعیت، مشاهده، تصمیم، اصل و خط قرمز را خودم تأیید کرده‌ام. فرض‌ها، فکرها و گزینه‌های ردشده جدا آمده‌اند و تأییدشده نیستند. قواعد و درخواست من بعد از اسناد است.',
    dataText,
    ...(thoughtSection ? [thoughtSection] : []),
    `## قواعد این کار (${KIND_LABEL[kind]})\n${rules.map((r) => `- ${r}`).join('\n')}`,
    `## درخواست من\n${request || '(درخواست را اینجا بنویس)'}`,
    AI_RESPONSE_FORMAT,
  ];
  const markdown = `${parts.join('\n\n')}\n`;

  const withReason = new Map(included.map((x) => [x.o.id, x.reason]));
  const includedItems: IncludedItem[] = order(inc).map((o) => ({ id: o.id, version: o.version, type: o.type, title: o.title, nodeLabel: path(o.nodeId), reason: withReason.get(o.id)!, tokens: itemTokens(o), assumption: isAssumption(o), from: fromText(o, scope, nodes) }));
  excluded.sort((a, b) => a.reason.localeCompare(b.reason) || a.nodeLabel.localeCompare(b.nodeLabel) || a.id.localeCompare(b.id));

  return {
    kind, markdown, tokens: estimateTokens(markdown), chars: markdown.length, dataTokens, tokenBudget: budget,
    overBudget: used > budget, longText,
    included: includedItems, excluded,
    scope: { whole: scope.whole, pickedLabels: scope.picked.map(nameOf), withChildren: scope.withChildren, sections: scope.seeds.length },
    refs: (metricsSection && input.metrics
      ? withNumberRefs(inc.map((o) => ({ id: o.id, version: o.version, nodeId: o.nodeId, place: placeOf(nodes, o.nodeId) })), input.metrics.metrics, input.metrics.measurements, candidates)
      : inc.map((o) => ({ id: o.id, version: o.version, nodeId: o.nodeId, place: placeOf(nodes, o.nodeId) }))).sort((a, b) => a.id.localeCompare(b.id)),
    counts: { facts: facts.length, assumptions: assumptions.length, constraints: constraints.length, decisions: decisions.length, principles: principles.length, rejected: rejected.length, changes: changes.length, gaps: gaps.length, metrics: metricsSection ? packedMetrics(input.metrics!.metrics, candidates).length : 0, thoughts: selectedThoughts.length },
  };
}

function renderDoc(o: ContextObject, nodePath: string, dependsOn: string[] = [], overrides: string[] = [], alsoIn: string[] = [], except: string[] = []): string {
  const extra: string[] = [];
  if (o.type === 'Decision' && o.record?.question) extra.push(`سؤال تصمیم: ${o.record.question}`);
  if (o.type === 'Decision' && o.record?.expectation) extra.push(`انتظار: ${o.record.expectation}`);
  const content = o.content.replace(/\n{2,}/g, '\n').trim();
  // a title the text itself opens with adds no word: said once, not twice in a row
  const body = [opensWithTitle(o.title, content) ? '' : o.title, content, ...extra, ...exampleLines(o)].filter(Boolean).join('\n');
  const attrs = `id="${refOf(o)}" type="${o.type}" node="${safe(nodePath)}"${alsoIn.length ? ` also_in="${safe(alsoIn.join('، '))}"` : ''}${reachOf(o) === 'global' ? ' applies="همه‌جا"' : ''}${except.length ? ` except="${safe([...new Set(except)].join('، '))}"` : ''} source="${SOURCE_FA[o.provenance]}"${o.type === 'Observation' && o.observedOn ? ` observed_on="${o.observedOn}"` : ''}${o.reviewBy ? ` review_by="${o.reviewBy}"` : ''}${dependsOn.length ? ` depends_on="${[...new Set(dependsOn)].sort().join(' ')}"` : ''}${overrides.length ? ` overrides="${[...new Set(overrides)].sort().join(' ')}"` : ''}`;
  return `<document ${attrs}>\n${safe(body)}\n</document>`;
}

function gapsSection(gaps: Array<Pick<GapItem, 'label' | 'status' | 'question' | 'importance'>>): string {
  return ['## جاهای خالی (چیزهایی که هنوز ثبت یا روشن نشده)', ...gaps.map((g) => `- ${g.status === 'missing' ? 'ثبت‌نشده' : 'مبهم'}${g.importance === 'required' ? ' (ضروری)' : ''}: **${safe(g.label)}**${g.question ? ` — ${safe(g.question)}` : ''}`)].join('\n');
}

const CHANGE_KIND_FA: Partial<Record<string, string>> = { created: 'ساخته شد', edited: 'ویرایش شد', status_changed: 'وضعیت عوض شد', superseded: 'جایگزین شد', archived: 'بایگانی شد', proposal_accepted: 'پیشنهاد پذیرفته شد', imported: 'وارد شد' };
const SHOWN_FIELDS = ['title', 'content', 'status', 'type'] as const;
function changesSection(changes: NonNullable<AiRequestInput['changes']>, find: (id: string) => ContextObject | undefined): string {
  const KIND = (c: (typeof changes)[number]) => CHANGE_KIND_FA[c.kind] ?? c.kind.replace(/_/g, ' ');
  const val = (v: unknown) => clip(String(v ?? '—').replace(/\s+/g, ' '), 400);
  const lines = changes.map((c) => {
    const o = find(c.objectId);
    const fields = SHOWN_FIELDS.filter((f) => c.before?.[f] !== undefined || c.after?.[f] !== undefined);
    const diff = fields.map((f) => `  - ${f}: «${safe(val(c.before?.[f]))}» ← «${safe(val(c.after?.[f]))}»`);
    return [`- \`${c.objectId}\` «${safe(o?.title ?? '')}» — نسخهٔ ${c.fromVersion} به ${c.toVersion}، ${KIND(c)}، ${tehranDay(c.at)}`, ...diff].join('\n');
  });
  return ['## تغییرهای اخیر (قبل ← بعد)', ...lines].join('\n');
}

/** the request's included / skipped lists in the SAME shape the pack explains itself with (one component shows both) */
export function explainOfRequest(r: Pick<AiRequestResult, 'included' | 'excluded' | 'scope'>): Explain {
  const items: ExplainItem[] = r.included.map((i) => ({
    id: i.id, title: i.title, type: i.type, nodeLabel: i.nodeLabel, from: i.from,
    group: i.assumption ? 'assumption' : i.type === 'Constraint' ? 'guardrail' : isChoice(i.type) ? 'decision' : 'fact',
    ...(i.type === 'Constraint' ? { editable: true } : {}), note: INCLUDE_REASON_FA[i.reason],
  }));
  const skipped: ExplainSkipped[] = [];
  for (const e of r.excluded) {
    if (e.reason === 'sample') continue;
    skipped.push({ id: e.id, title: e.title, type: e.type, nodeLabel: e.nodeLabel, reason: e.reason === 'unconfirmed' ? 'status' : e.reason, why: e.why, canAdd: e.canAdd });
  }
  return { scope: r.scope, items, skipped };
}
