/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {  ContextObject,
  ContextRelationship,
  Contradiction,
  GapItem,
  ReadinessResult,
  TreeNode,
  WorkstreamSpec,
} from '../types';
import { foldList, persianFold } from './persianFold';
import { isValidKnowledge } from './validity';
import { governanceOf } from './coGoverning';
import type { GovernanceInput } from './coGoverning';

/**
 * Returns parent chain for a node to resolve context inheritance:
 * e.g. a node → [node, its parent, … its root] (the tree is the workspace's own)
 */
export function getAncestorNodeIds(nodeId: string, nodes: TreeNode[]): string[] {
  const result: string[] = [nodeId];
  let current = nodes.find((n) => n.id === nodeId);
  while (current && current.parentId) {
    result.push(current.parentId);
    current = nodes.find((n) => n.id === current?.parentId);
  }
  return result;
}


/** What the decision layer said about one object version: is it too vague to build on? */
export interface AmbiguityJudgment {
  version: number;
  ambiguous: boolean;
  reason: string;
}
export type AmbiguityMap = Record<string, AmbiguityJudgment>;

// one definition of valid knowledge (validity.ts): an expired item never fills a gap or makes a workstream ready
const activeOf = (objects: ContextObject[], now: Date | string | number = Date.now()) => objects.filter((o) => isValidKnowledge(o, now));

/** Persian-aware normalisation for title matching: ی/ک variants, ZWNJ, diacritics, case, spacing. */
export function normalizeFa(text: string): string {
  return persianFold(text).replace(/\s+/g, ' ').trim();
}

/** «مخاطب اصلی» -> «مخاطب اصلی» : the part of a label a human would actually type as a title. */
const labelCore = (label: string) => normalizeFa(label.replace(/\([^)]*\)/g, ''));

/**
 * Does this object fill that required/suggested item?
 *  1. an object with an explicit `slotKey` fills exactly the item whose `key` equals it — and no other (the binding the
 *     Gap answer flow and proposal writes);
 *  2. only an object WITHOUT a slotKey is matched by TITLE, and only by the same words (the item's label, or its core without
 *     the parenthesis) — never by a title that contains it.
 * Living in the same node, or mentioning the item's key in the text, never counts.
 */
export function fillsItem(req: { key?: string; label: string }, o: ContextObject): boolean {
  if (o.content.trim().length === 0) return false;
  if (o.slotKey) return !!req.key && o.slotKey === req.key;
  // only the SAME words prove it (gates: closed domain, silence = «filled»): a title that merely CONTAINS the label is another
  // thing as often as not («بودجهٔ خرید ماهانه» is not a trip's «بودجه»), so it never fills; she binds such a truth with «دارمش»
  const title = normalizeFa(o.title);
  const core = labelCore(req.label);
  if (core.length === 0) return false;
  return labelCore(o.title) === core || normalizeFa(req.label) === title;
}

/** The object that fills a required item, if any (same matching rule the readiness uses). Confirmed wins over Proposed; an explicit slot wins over a title match. */
export function findForRequired(req: { key?: string; label: string }, objects: ContextObject[], now: Date | string | number = Date.now()): ContextObject | undefined {
  const rank = (o: ContextObject) => (o.status === 'Confirmed' && !o.assumption ? 0 : o.status === 'Confirmed' || o.status === 'Proposed' ? 1 : 2); // an assumption never counts as established
  return activeOf(objects, now)
    .filter((o) => fillsItem(req, o))
    .sort((a, b) => Number(!!b.slotKey) - Number(!!a.slotKey) || rank(a) - rank(b))[0];
}

/** Objects whose ambiguity is worth judging for this spec: the ones that fill required items. */
export function objectsToJudge(spec: WorkstreamSpec, objects: ContextObject[]): ContextObject[] {
  const seen = new Map<string, ContextObject>();
  for (const req of spec.requiredContext) {
    const f = findForRequired(req, objects);
    if (f) seen.set(f.id, f);
  }
  return [...seen.values()];
}

/**
 * The order gaps are asked in: a gap comes after every gap it depends on, through any chain (Kahn's algorithm). Ties keep the
 * input order, so the result is the same on every run. Gaps in a dependency cycle (or depending on each other) cannot be ordered
 * by it: they follow in input order, after everything that could be — none is dropped.
 */
export function gapOrder<T extends Pick<GapItem, 'key' | 'dependsOn'>>(gaps: readonly T[]): T[] {
  const index = new Map(gaps.map((g, i) => [g.key, i]));
  const waitsOn = gaps.map((g) => new Set((g.dependsOn ?? []).map((k) => index.get(k)).filter((i): i is number => i !== undefined && gaps[i].key !== g.key)));
  const done = new Set<number>();
  const out: T[] = [];
  for (let progressed = true; progressed;) {
    progressed = false;
    for (let i = 0; i < gaps.length; i++) {
      if (done.has(i) || [...waitsOn[i]].some((j) => !done.has(j))) continue;
      done.add(i); out.push(gaps[i]); progressed = true;
      break; // restart from the top: the earliest ready gap always goes next (stable)
    }
  }
  for (let i = 0; i < gaps.length; i++) if (!done.has(i)) out.push(gaps[i]);
  return out;
}

/**
 * Analyzes gaps and calculates readiness for a specific Workstream spec.
 * «مبهم» is a semantic judgement: it comes from the decision layer (`ambiguity`, per object version) or from the
 * user's own «Needs Review» status — never from how long the text is.
 */
/** how much one required item fills readiness. Monotonic by how settled it is: confirmed > confirmed but ambiguous > not confirmed
 *  (Proposed or an assumption) > «Needs Review» (0). A Proposed item used to weigh 0.7, more than a confirmed-but-ambiguous one (0.5):
 *  the ladder inverted, and confirming an item could lower the score. */
export const READINESS_WEIGHT = { settled: 1, ambiguous: 0.5, unconfirmed: 0.3 } as const;

export function calculateReadinessAndGaps(
  spec: WorkstreamSpec,
  objects: ContextObject[],
  _relationships: ContextRelationship[] = [],
  ambiguity: AmbiguityMap = {},
  now: Date | string | number = Date.now(),
  /** the ONE «قدیمی» (decisionGraph.needsReview): a truth whose base changed is not settled, and one marked and accepted again is.
   *  Without it (a test, a sample) only the stored status is read */
  reviews?: { has: (id: string) => boolean },
): ReadinessResult {
  const activeObjects = activeOf(objects, now);

  const gaps: GapItem[] = [];
  let confirmedRequiredCount = 0;
  /** required items that are really settled: Confirmed, not an assumption, not ambiguous. The weighted score above counts a
   *  Proposed or assumption (0.3) or confirmed-but-ambiguous (0.5) item partly, so a high score alone never says «all confirmed» (no false certainty) */
  let settledRequired = 0;

  // a stored «Needs Review» she accepted again (review_accepted) is truth: with `reviews`, the stored mark alone no longer counts
  const confirmedNow = (o: ContextObject) => o.status === 'Confirmed' || (!!reviews && o.status === 'Needs Review' && !reviews.has(o.id));

  // 1. Check Required Contexts
  for (const req of spec.requiredContext) {
    const found = findForRequired(req, objects, now);
    const judged = found && ambiguity[found.id]?.version === found.version ? ambiguity[found.id] : undefined;

    if (!found) {
      gaps.push({
        key: req.key,
        label: req.label,
        importance: 'required',
        nodeId: req.nodeId,
        status: 'missing',
        // the description is a phrase written for the section (a noun phrase or a question), never glued into a sentence of its own:
        // «… حساسیت داری و واکنشش چیست را می‌نویسی؟» was not Persian
        question: req.description?.trim() ? `هنوز «${req.label}» ثبت نشده است (${req.description.trim().replace(/[.؟?]+$/, '')}).` : `هنوز «${req.label}» ثبت نشده است.`,
        suggestedAnswers: [],
        dependsOn: req.dependsOn,
      });
    } else if ((reviews ? reviews.has(found.id) && (found.status === 'Confirmed' || found.status === 'Needs Review') : found.status === 'Needs Review') || judged?.ambiguous) {
      const stale = !judged?.ambiguous;
      gaps.push({
        key: req.key,
        label: req.label,
        importance: 'required',
        nodeId: req.nodeId,
        status: 'ambiguous',
        // «قدیمی» is not «مبهم»: something it rests on changed (or she marked it), so the question is whether it still holds
        question: stale ? `«${found.title}» قدیمی است: چیزی که به آن تکیه دارد عوض شده. هنوز درست است؟` : `مورد «${found.title}» مبهم است${judged?.reason ? `: ${judged.reason}` : '.'} می‌خواهی دقیق‌ترش کنی؟`,
        suggestedAnswers: [],
        dependsOn: req.dependsOn,
      });
      // a ladder that never inverts: what she confirmed (even if unclear) weighs more than what nobody confirmed yet
      if (confirmedNow(found) && !stale) {
        confirmedRequiredCount += found.assumption ? READINESS_WEIGHT.unconfirmed : READINESS_WEIGHT.ambiguous;
      }
    } else if (confirmedNow(found) && !found.assumption) {
      confirmedRequiredCount += READINESS_WEIGHT.settled;
      settledRequired += 1;
    } else {
      // Proposed, or an assumption she wrote down but did not establish (it counts like a suggestion)
      confirmedRequiredCount += READINESS_WEIGHT.unconfirmed;
    }
  }

  // 2. Check Suggested Contexts
  for (const sug of spec.suggestedContext) {
    const found = findForRequired(sug, activeObjects);
    if (!found) {
      gaps.push({
        key: sug.key,
        label: sug.label,
        importance: 'suggested',
        nodeId: sug.nodeId,
        status: 'missing',
        question: `برای نتیجهٔ بهتر، «${sug.label}» را هم بنویس: ${sug.description}`,
        suggestedAnswers: [],
      });
    }
  }

  // required first; within each group, a gap that depends on another comes after it, through any chain (A ← B ← C), and a
  // cycle never loses an item (gapOrder: a stable topological order)
  const ordered = [...gapOrder(gaps.filter((g) => g.importance === 'required')), ...gapOrder(gaps.filter((g) => g.importance !== 'required'))];

  const totalRequired = spec.requiredContext.length;
  const score = totalRequired > 0 ? Math.min(100, Math.round((confirmedRequiredCount / totalRequired) * 100)) : 100;

  const fullyConfirmed = totalRequired === settledRequired;
  let status: ReadinessResult['status'] = 'ready';
  if (score < 50) {
    status = 'blocked';
  } else if (score < 85) {
    status = 'needs_work';
  }

  const missingReqCount = gaps.filter((g) => g.importance === 'required' && g.status === 'missing').length;
  const summary =
    status === 'ready' && fullyConfirmed
      ? `آماده است: هر ${totalRequired} چیز اصلی تأیید شده است.`
      : status === 'ready'
      ? `آماده (${score}٪): ${settledRequired} از ${totalRequired} چیز اصلی تأیید شده است؛ بقیه هنوز پیشنهاد یا مبهم‌اند و تا تأییدشان نکنی نمی‌شود رویشان حساب کرد.`
      : status === 'needs_work'
      ? `آمادگی متوسط (${score}٪): ${totalRequired - missingReqCount} از ${totalRequired} چیز لازم آماده است. می‌شود ساخت، ولی نتیجه ضعیف‌تر است.`
      : `هنوز ${missingReqCount} چیز اصلی کم است. اول جاهای خالی را پر کن.`;

  return {
    score,
    status,
    fullyConfirmed,
    confirmedCount: settledRequired,
    totalRequired,
    gaps: ordered,
    summary,
  };
}

const STOP = new Set(foldList(['و', 'در', 'به', 'از', 'برای', 'با', 'را', 'یا', 'که', 'این', 'آن', 'هر', 'یک']));
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const toLatin = (t: string) => t.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d))).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
/** Latin digits written as Persian ones (a quantity is quoted as she wrote it, only its digits made Persian) */
const toFa = (s: string | number) => String(s).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
export const titleTokens = (t: string) => new Set(normalizeFa(t).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter((w) => w.length >= 2 && !STOP.has(w)));

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

interface Quantity { cls: string; value: number; text: string; /** the written unit (two durations in different units are compared with a tolerance) */ unit?: string }
const MULT: Record<string, number> = { 'هزار': 1e3, 'میلیون': 1e6, 'میلیارد': 1e9 };
const UNIT_CLASS: Record<string, { cls: string; scale: number }> = {
  'تومان': { cls: 'money', scale: 1 }, 'ریال': { cls: 'money', scale: 0.1 }, 'دلار': { cls: 'usd', scale: 1 },
  'درصد': { cls: 'percent', scale: 1 }, '%': { cls: 'percent', scale: 1 }, '٪': { cls: 'percent', scale: 1 },
  // one class for time, in hours: «۲۴ ساعت» and «۱ روز» are the same claim (a month is ~30 days, a year 365, so across units a 10% tolerance)
  'دقیقه': { cls: 'duration', scale: 1 / 60 }, 'ساعت': { cls: 'duration', scale: 1 }, 'روز': { cls: 'duration', scale: 24 }, 'هفته': { cls: 'duration', scale: 168 },
  'ماه': { cls: 'duration', scale: 720 }, 'سال': { cls: 'duration', scale: 8760 },
  'نفر': { cls: 'person', scale: 1 }, 'جلسه': { cls: 'session', scale: 1 },
};

/** the same amount: equal, or (a duration written in two different units) within 10% — «۴ هفته» and «۱ ماه» say the same */
const sameQuantity = (x: Pick<Quantity, 'cls' | 'value' | 'unit'>, y: Pick<Quantity, 'cls' | 'value' | 'unit'>): boolean =>
  x.value === y.value || (x.cls === 'duration' && x.unit !== y.unit && Math.abs(x.value - y.value) <= 0.1 * Math.max(x.value, y.value));

/** the same quantities as `extractQuantities`, with where each one is written in the text (digits mapped one to one, so the
 *  positions are the original's): «پایش» offers to replace the one that differs from the last recorded number */
export interface QuantitySpan { cls: string; value: number; index: number; length: number }

/** one character for one character, so a position in it is a position in the text: digits Latin, ي/ى/ك Persian, ۀ/ة «ه», a half-space a space */
const fold1 = (t: string) => toLatin(t).replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[ۀة]/g, 'ه').replace(/[\u200c\u200f\u200e]/g, ' ');
/**
 * A number: «۲٬۵۰۰٬۰۰۰» / «2,500,000» (thousands), «۱٫۵» (the Persian decimal sign, what formatNumber writes), «1.5» and «۱/۵» (the
 * decimal point and the slash Persian handwriting uses). A «.» or «/» before EXACTLY three digits («10.000»، «1/500») may be a
 * thousands sign or a decimal: it is not read at all (silence over a number off by a thousand). A number inside a date or a code
 * («۱۴۰۳/۰۵/۲۰») is not a quantity.
 */
const NUM = '(\\d{1,3}(?:[,٬]\\d{3})+(?:[.٫]\\d+)?|\\d+(?:[.٫/]\\d+)?)';
const MULT_RE = '(میلیارد|میلیون|هزار)';
// a unit is a whole word: «۳ روزنامه» is not three days, «۴ ماهی قرمز» not four months. Allowed after it: «ـه / ـه‌ای» («۲ ساله»،
// «۲ هفته‌ای»), and «ـی» after money only («۵۰ هزار تومانی»)
const UNIT_RE = '(تومان|ریال|دلار|درصد|%|٪|دقیقه|ساعت|روز|هفته|ماه|سال|نفر|جلسه)';
const END = '(?![\\p{L}\\p{N}])';
const AMOUNT = new RegExp(`${NUM}\\s*(?:${MULT_RE}${END})?\\s*(?:${UNIT_RE}(ه(?: ?ای)?|ی)?${END})?`, 'gu');
const MORE = new RegExp(`^\\s*و\\s*${NUM}\\s*(?:${MULT_RE}${END})?\\s*(?:${UNIT_RE}(ه(?: ?ای)?|ی)?${END})?`, 'u');

function numberOf(raw: string): number | null {
  if (/[,٬]/.test(raw)) return Number(raw.replace(/[,٬]/g, '').replace('٫', '.'));
  const m = /^(\d+)(?:([.٫/])(\d+))?$/.exec(raw);
  if (!m) return null;
  if (m[2] && m[2] !== '٫' && m[3].length === 3) return null; // «10.000» / «1/500»: a thousands sign or a decimal — not known
  return Number(m[3] ? `${m[1]}.${m[3]}` : m[1]);
}
const suffixOk = (unit: string | undefined, suffix: string | undefined) => !suffix || (suffix === 'ی' ? UNIT_CLASS[unit!]?.cls === 'money' || UNIT_CLASS[unit!]?.cls === 'usd' : UNIT_CLASS[unit!]?.cls !== 'money' && unit !== '%' && unit !== '٪');

interface Scanned { cls: string; value: number; index: number; length: number; unit?: string }
function scanQuantities(text: string): Scanned[] {
  const t = fold1(text);
  const out: Scanned[] = [];
  const re = new RegExp(AMOUNT.source, AMOUNT.flags);
  for (let m = re.exec(t); m; m = re.exec(t)) {
    if (!m[0]) { re.lastIndex++; continue; }
    const at = m.index;
    // part of a date, a code or a longer number («۱۴۰۳/۰۵/۲۰»): the characters around it continue the number
    if (/[\d.٫/,٬]$/.test(t.slice(0, at)) && /\d/.test(t[at - 2] ?? '')) continue;
    if (/^[.٫/]\d/.test(t.slice(at + m[1].length))) continue;
    const n = numberOf(m[1]);
    let mult = m[2], unit = m[3];
    if (n === null || (!mult && !unit) || !suffixOk(unit, m[4])) continue;
    let value = n * (mult ? MULT[mult] : 1);
    let end = at + m[0].length;
    // «۱ میلیون و ۵۰۰ هزار تومان»، «۲ ساعت و ۳۰ دقیقه»: one amount, written in parts that get smaller. Not after a part that is already
    // a closed adjective («۱ ساله و ۶ ماهه»: a one-year and a six-month one, or 18 months? Persian writes the one amount «۱ سال و ۶
    // ماهه»): an ambiguous reading is not read as one sum (silence over a wrong number)
    let lastScale = mult ? MULT[mult] : unit ? UNIT_CLASS[unit].scale : 1;
    for (;;) {
      if (m[4]) break;
      const k = MORE.exec(t.slice(end));
      if (!k) break;
      const n2 = numberOf(k[1]);
      if (n2 === null || !suffixOk(k[3], k[4])) break;
      if (!unit && k[2] && MULT[k[2]] < lastScale) { value += n2 * MULT[k[2]]; lastScale = MULT[k[2]]; if (k[3]) unit = k[3]; end += k[0].length; if (k[3]) break; continue; }
      if (unit && !mult && k[3] && UNIT_CLASS[k[3]].cls === UNIT_CLASS[unit].cls && UNIT_CLASS[k[3]].scale < lastScale) { value = value * UNIT_CLASS[unit].scale / UNIT_CLASS[k[3]].scale + n2 * (k[2] ? MULT[k[2]] : 1); lastScale = UNIT_CLASS[k[3]].scale; unit = k[3]; end += k[0].length; continue; }
      break;
    }
    const u = unit ? UNIT_CLASS[unit] : { cls: 'money', scale: 1 };
    out.push({ cls: u.cls, value: value * u.scale, index: at, length: t.slice(at, end).trimEnd().length, ...(unit ? { unit } : {}) });
    re.lastIndex = end;
  }
  return out;
}

export function quantitySpans(text: string): QuantitySpan[] {
  return scanQuantities(text).map(({ cls, value, index, length }) => ({ cls, value, index, length }));
}

/** Numbers that carry a unit (or a million/thousand multiplier = money): «۴ میلیون تومان», «۱۰٪», «۳۰ روز», «۱٫۵ میلیون». */
export function extractQuantities(text: string): Quantity[] {
  return scanQuantities(text).map((q) => ({ cls: q.cls, value: q.value, text: text.slice(q.index, q.index + q.length), ...(q.unit ? { unit: q.unit } : {}) }));
}

/**
 * Certain contradictions, without a model. «Certain» is measured, not assumed: bench B10 (adversarial Persian pairs, written before
 * anyone else's examples). The engine says only what it can prove from the words, by ONE rule of «the same claim» — the rule of
 * «همین را نوشته‌ای» (quickCapture.sameStatement): the same words in the same order, once the writing is folded to one spelling.
 * Nothing is dropped but the copula («است/هست/می‌باشد»), nothing is sorted. Until 1405/09/12 the claim key dropped «من/ما/از/به/با/
 * را/این/آن/برای» and sorted the words: «سهم من ۲۰ میلیون» met «سهم ما ۱۰۰ میلیون», «علی از سارا طلب دارد» met «سارا از علی طلب
 * ندارد» (B10 round 3: 23 false of 23 on main). Those words carry who, to whom and which; a fact about the text cannot drop them.
 *   1. the SAME claim with another number: the two items (title and text, the amount's place kept) are the same words in the same
 *      order, each says one amount, and the amounts differ («اجارهٔ دفتر: ماهی ۱۸ میلیون» / «اجاره دفتر: ماهی ۲۲ میلیون»). Not a
 *      point value, never compared: an amount under a bound («حداقل ۲۰»، «تا ۳ روز»، «بیش از ۵۰»، «حدود ۲۰») — two bounds can both
 *      hold — or a sentence about only some («بعضی کلاس‌ها ۲ ساعت»).
 *   2. the SAME sentence, once said and once denied («نمی‌/ندار‌»): the same words in the same order. The denying side has no number
 *      (a ban of «۵۰٪» is not a ban of every discount). «بعضی/گاهی …» is never compared: «some do» and «some do not» are both true.
 *      The item's TITLE is part of the claim whenever it adds a word the sentence does not say («سارا: قهوه نمی‌خورد» is about
 *      Sara); a denial in the first or second person («تخفیف نمی‌دهیم») that has no such title, or is a red line (whose title is
 *      a name: where it holds is its place in the tree), is denied by the same sentence said anywhere it governs («نمایشگاه: تخفیف
 *      می‌دهیم»); otherwise the two titles must be the same.
 * Not covered, by design: the same thing in other words («حضوری / آنلاین»، «گوشت قرمز / استیک»), numbers in words, a scoped
 * statement against a general one. Those need meaning (a model; contradictionCandidates.ts is that layer's input) — silence here
 * is not «no conflict», and no screen may say it is.
 * A pair counts only where both govern the same place now (coGoverning.ts: valid, same section or ancestor, «همه‌جا», exceptions).
 * Without the tree every valid pair may meet.
 */
export interface ContradictionContext extends Omit<GovernanceInput, 'objects'> {
  /** a governance check already built for these objects (the caller shares one between engines) */
  governs?: (a: ContextObject, b: ContextObject) => boolean;
}

/** the start of a «same topic, different number» reason: a group of such pairs is said as one line (ContradictionPanel) */
export const NUMBER_REASON_LEAD = 'دو مورد یک چیز را با دو عدد گفته‌اند';

// the words that carry no part of a claim's SUBJECT, for the evidence two texts share (claimTokens: a section hint's «‹واژه› در هر
// دو»). Never used for «the same claim», where every word counts
const CLAIM_STOP = new Set(foldList(['و', 'در', 'به', 'از', 'برای', 'با', 'را', 'که', 'این', 'آن', 'ما', 'من', 'است', 'هست']));
/** the copula: «X ۲۰ است» and «X ۲۰» say the same thing. The only word a claim may lose */
const COPULA = new Set(foldList(['است', 'هست']));
/** the stand-in for an amount in a claim's words: its PLACE stays part of the claim («سود ۵ میلیون از فروش» ≠ «سود از فروش ۵ میلیون») */
const AMT = 'qtyamount';
/** one sentence of an item: its words (folded, without stop words) and the original text, to quote */
const sentencesOf = (text: string): Array<{ raw: string; question: boolean }> => {
  const parts = text.split(/((?<!\d)\.|\.(?!\d)|[!؟?؛\n])/);
  const out: Array<{ raw: string; question: boolean }> = [];
  for (let i = 0; i < parts.length; i += 2) if (parts[i].trim()) out.push({ raw: parts[i].trim(), question: parts[i + 1] === '?' || parts[i + 1] === '؟' });
  return out;
};
/** the folded words of a text, in order (the sameStatement rule), its amounts as `AMT` (or out, `drop`), the copula out */
function claimSeq(text: string, drop = false, keepCopula = false): { words: string[]; amounts: Scanned[] } {
  const amounts = scanQuantities(text);
  let t = fold1(text);
  for (const q of [...amounts].reverse()) t = `${t.slice(0, q.index)} ${drop ? '' : AMT} ${t.slice(q.index + q.length)}`;
  const raw = normalizeFa(t).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean);
  const words: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if ((raw[i] === 'می' || raw[i] === 'نمی') && raw[i + 1] === 'باشد') { // «می‌باشد» is the copula too
      if (keepCopula) words.push(raw[i] === 'می' ? 'است' : 'نیست');
      i++; continue;
    }
    if (keepCopula || !COPULA.has(raw[i])) words.push(raw[i]);
  }
  return { words, amounts };
}
/** the words that carry a claim's subject (amounts, prepositions and the copula out), as a set: the evidence two texts share */
function claimWords(text: string): string[] {
  return claimSeq(text, true).words.filter((w) => !CLAIM_STOP.has(w));
}
/** does the title add a word the text does not already say? Then it is part of the claim (its subject or its scope) */
const titleAdds = (title: string[], text: string[]) => { const have = new Set(text); return title.some((w) => w !== AMT && !have.has(w)); };
/**
 * A time that only means something from the day it was written («امروز»، «این هفته»، «ماه پیش»): two items that both say «امروز»
 * were written on two days, so their two numbers (or a yes and a no) are two days, not a conflict. Such a claim is never compared.
 */
const DEICTIC_TIME = new RegExp(`(^| )(${foldList(['امروز', 'دیروز', 'فردا', 'پریروز', 'پس فردا', 'امشب', 'دیشب', 'فردا شب', 'امسال', 'پارسال', 'اکنون']).join('|')})( |$)|(^| )(این|همین) (روز|هفته|ماه|سال|فصل|ترم|روزها|هفته ها|ماه ها)( |$)|(^| )(روز|هفته|ماه|سال|فصل) (پیش|گذشته|قبل|بعد|آینده|دیگر)( |$)`);
const deictic = (text: string) => DEICTIC_TIME.test(normalizeFa(text).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' '));
/**
 * A sentence about only SOME («بعضی مشتری‌ها»، «گاهی»، «چند جلسه»، «یکی از»): logic's particular statement. «Some do» and «some do
 * not» are both true, and so are «some take 2 hours» and «some take 3»; such a sentence is never set against another. A closed class
 * of Persian words, not a list of exceptions.
 */
const PARTICULAR = new Set(foldList(['بعضی', 'برخی', 'بعضا', 'بعضاً', 'گاهی', 'گاه', 'گهگاه', 'گاهگاهی', 'گه', 'چند', 'چندتا', 'چندین', 'تعدادی', 'بخشی']));
const particular = (w: string[]) => w.some((x, i) => PARTICULAR.has(x) || (x === 'یکی' && w[i + 1] === 'از'));
/**
 * A question with no question mark («چرا تخفیف نمی‌دهیم»، «آیا جمعه‌ها باز هستیم»): asks, says nothing, like one with «؟». A sentence
 * that OPENS with a Persian question word (a closed class; «کی/چه» are left out: they open statements too, «چه خوب که …»)
 */
const ASKS = new Set(foldList(['آیا', 'چرا', 'چطور', 'چطوری', 'چگونه', 'کجا', 'کدام']));
const asks = (w: string[]) => ASKS.has(w[0] ?? '');
/**
 * An amount under a bound or an estimate is not a point value: «حداقل ۲۰ نفر» and «حداقل ۳۰ نفر», «تا ۲ روز» and «تا ۴ روز», «حدود
 * ۲۰» and «حدود ۳۰» can all hold at once. The bound words of Persian, right before or after the amount (a closed class).
 */
const BOUND_BEFORE = new Set(foldList(['حداقل', 'حداکثر', 'دستکم', 'کمینه', 'بیشینه', 'بالای', 'زیر', 'تا', 'حدود', 'حدودا', 'تقریبا', 'نزدیک', 'قریب', 'اقلا', 'لااقل', 'فوقش', 'بیشتر', 'کمتر', 'بیش', 'کم']));
const BOUND_BEFORE_OF = new Set(foldList(['بیش', 'بیشتر', 'کمتر', 'تر', 'بالاتر', 'فراتر', 'پایین', 'کم']));
const BOUND_AFTER = new Set(foldList(['بیشتر', 'کمتر', 'بیش', 'کم']));
const BOUND_AFTER_2 = new Set(foldList(['بالا', 'بالاتر', 'پایین', 'پایینتر', 'بیشتر', 'کمتر', 'بعد', 'قبل']));
function bounded(w: string[], at: number): boolean {
  const b1 = w[at - 1], b2 = w[at - 2], a1 = w[at + 1], a2 = w[at + 2];
  if (b1 && BOUND_BEFORE.has(b1)) return true;
  if (b1 === 'کم' && b2 === 'دست') return true;
  if (b1 === 'از' && b2 && BOUND_BEFORE_OF.has(b2)) return true; // «بیش از»، «کمتر از»، «بالاتر از»
  if (b1 === 'به' && (b2 === 'نزدیک' || b2 === 'قریب')) return true;
  if (a1 && BOUND_AFTER.has(a1)) return true;
  if ((a1 === 'به' || a1 === 'یا' || a1 === 'و') && a2 && BOUND_AFTER_2.has(a2)) return true; // «۲۰ به بالا»، «۲۰ یا بیشتر»
  return false;
}
const NEG_HAVE = /^ندار(م|یم|ی|ید|د|ند)$/;
const HAVE = /^دار(م|یم|ی|ید|د|ند)$/;
/** the verb itself says who (first or second person: «-م»، «-یم»، «-ی»; «دارید»). «-ید» after «می» may be a third person («می‌گوید») */
const personal = (verb: string) => /^(?:می )?\S*(م|یم)$/.test(verb) || /^(?:می )?\S*ی$/.test(verb) || /^دارید$/.test(verb);
/** a sentence with exactly one present-tense verb that can be said or denied: «(ن)می X» or «(ن)دار-». The key is the sentence in its
 *  order with the verb said positively, so «said» and «denied» meet only when every other word is the same, in the same place */
function polarOf(words: string[]): { key: string; neg: boolean; personal: boolean } | null {
  let verb: string | null = null, neg = false, at = -1, len = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let v: string | null = null, n = false, l = 1;
    if ((w === 'می' || w === 'نمی') && words[i + 1]) { v = `می ${words[i + 1]}`; n = w === 'نمی'; l = 2; }
    else if (NEG_HAVE.test(w)) { v = w.slice(1); n = true; }
    else if (HAVE.test(w)) v = w;
    if (!v) continue;
    if (verb) return null; // two verbs: which one is denied is not known
    verb = v; neg = n; at = i; len = l; i += l - 1;
  }
  if (!verb || words.length === len) return null;
  return { key: [...words.slice(0, at), `<${verb}>`, ...words.slice(at + len)].join(' '), neg, personal: personal(verb) };
}
/** «X است» and «X نیست» (or «هست»، «می‌باشد»، «نمی‌باشد»): a sentence whose only verb is the copula, said or denied. The same
 *  lossless key as `polarOf` — every other word the same, in the same place — read only when the sentence has no other verb, so a
 *  sentence `polarOf` already reads is never read twice. The copula is third person: never `personal`, so only the same scope meets */
function copulaPolar(words: string[]): { key: string; neg: boolean; personal: boolean } | null {
  const at = words.findIndex((w) => COPULA.has(w) || w === 'نیست');
  if (at < 0 || words.length === 1 || words.some((w, i) => i !== at && (COPULA.has(w) || w === 'نیست'))) return null; // two copulas: which one is denied is not known
  return { key: [...words.slice(0, at), '<است>', ...words.slice(at + 1)].join(' '), neg: words[at] === 'نیست', personal: false };
}

/**
 * «One amount of one thing»: the item's words (its title too, unless the text already says every word of it), in their order with the
 * amount's place kept, and it says exactly one amount, a point value. Two items with the same key say the same thing; their amounts
 * are the same claim or a conflict. Null when the item is not such a claim: no amount or two, a bound or an estimate on it, a sentence
 * about only some, a question, a time that depends on the day it was written, a denial. Used by the contradiction rule, by
 * «جایگزینی» in the inbox (proposalContext.ts) and by «به‌روزرسانی» of an outside answer (answerMapping.ts): the same claim with a
 * new number IS an update of it.
 */
export function valueClaim(title: string, content: string): { key: string; amount: Scanned; text: string } | null {
  const t = claimSeq(title).words, c = claimSeq(content).words;
  const whole = content.trim() && !titleAdds(t, c) ? content : `${title}\n${content}`;
  if (/[?؟]/.test(whole) || deictic(whole)) return null;
  const { words, amounts } = claimSeq(whole);
  if (!amounts.length || amounts.some((q) => q.cls !== amounts[0].cls || q.value !== amounts[0].value)) return null; // one amount
  if (words.every((w) => w === AMT) || words.some((w) => w === 'نمی' || NEG_HAVE.test(w))) return null; // a denial is the other rule's
  if (particular(words) || asks(words) || words.some((w, i) => w === AMT && bounded(words, i))) return null;
  const q = amounts[0];
  return { key: words.join(' '), amount: q, text: whole.slice(q.index, q.index + q.length) };
}

/** the words that carry a claim's subject (amounts, prepositions and the copula out): the evidence two texts share, and nothing weaker */
export const claimTokens = (text: string): Set<string> => new Set(claimWords(text));

export function detectContradictions(objects: ContextObject[], ctx: ContradictionContext = {}): Contradiction[] {
  const governs = ctx.governs ?? governanceOf({ objects, ...ctx });
  const now = ctx.now ?? Date.now();
  const active = objects.filter((o) => (o.status === 'Confirmed' || o.status === 'Proposed') && isValidKnowledge(o, now));
  const contradictions: Contradiction[] = [];
  const said = new Set<string>();
  const push = (a: ContextObject, b: ContextObject, reason: string, suggestedResolution: string) => {
    const k = [a.id, b.id].sort().join('|');
    if (a.id === b.id || said.has(k) || !governs(a, b)) return;
    said.add(k);
    contradictions.push({ id: `contra_${a.id}_${b.id}`, itemA: a, itemB: b, reason, suggestedResolution });
  };

  // 1) the same claim, another number: grouped by its words, so only items that say exactly the same thing are ever compared
  const byClaim = new Map<string, Array<{ o: ContextObject; q: Scanned; text: string }>>();
  for (const o of active) {
    const c = valueClaim(o.title, o.content);
    if (c) (byClaim.get(c.key) ?? byClaim.set(c.key, []).get(c.key)!).push({ o, q: c.amount, text: c.text });
  }
  for (const group of byClaim.values()) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const x = group[i], y = group[j];
      if (x.q.cls !== y.q.cls || sameQuantity(x.q, y.q)) continue;
      push(x.o, y.o, `${NUMBER_REASON_LEAD}: «${toFa(x.text)}» در برابر «${toFa(y.text)}».`, 'کدام عدد درست است؟ یکی را تأیید کن و دیگری را «جایگزین‌شده» کن.');
    }
  }

  // 2) the same sentence, said and denied
  type Said = { o: ContextObject; s: string; scope: string; personal: boolean };
  const byPolar = new Map<string, { yes: Said[]; no: Said[] }>();
  for (const o of active) {
    // a sentence under a lead-in («در سفر:»، «## رمضان») or in a table row means something only with that line: not read
    if (/:\s*$|^\s*#|^\s*\|/m.test(o.content)) continue;
    const title = claimSeq(o.title, true).words;
    const sentences = sentencesOf(o.content.trim() ? o.content : o.title);
    for (const { raw, question } of sentences) {
      if (question || deictic(raw)) continue;
      const { words, amounts } = claimSeq(raw, true);
      if (particular(words) || asks(words)) continue;
      const p = polarOf(words) ?? (words.some((w) => w === 'می' || w === 'نمی' || HAVE.test(w) || NEG_HAVE.test(w)) ? null : copulaPolar(claimSeq(raw, true, true).words));
      if (!p || (p.neg && amounts.length)) continue;
      const scope = titleAdds(title, words) ? title.join(' ') : '';
      const slot = byPolar.get(p.key) ?? byPolar.set(p.key, { yes: [], no: [] }).get(p.key)!;
      (p.neg ? slot.no : slot.yes).push({ o, s: raw, scope, personal: p.personal });
    }
  }
  for (const { yes, no } of byPolar.values()) {
    for (const n of no) for (const y of yes) {
      // the same title (or none that adds a word), or a denial that holds everywhere and says who in its verb: «تخفیف نمی‌دهیم»
      // is denied by «نمایشگاه: تخفیف می‌دهیم»; «سارا: قهوه نمی‌خورد» is not by «علی: قهوه می‌خورد». A RED LINE holds everywhere it
      // reaches by what it is («چه کاری را هرگز نمی‌کنی»): its title is its name, and where it holds is its place in the tree
      // (`governs`), so «مرز قیمت‌گذاری: تخفیف نداریم» is denied by «۲۰٪ تخفیف داریم» in that place. A fact's title may be its scope
      // («سفر: قهوه نمی‌خورم»), so a fact must be unscoped
      const everywhere = n.personal && (n.scope === '' || n.o.type === 'Constraint');
      if (n.scope !== y.scope && !everywhere) continue;
      const redLine = n.o.type === 'Constraint';
      push(n.o, y.o,
        redLine ? `خط قرمز می‌گوید «${toFa(n.s)}»، ولی این‌جا آمده «${toFa(y.s)}».` : `یکی می‌گوید «${toFa(n.s)}» و دیگری «${toFa(y.s)}».`,
        redLine ? 'یا خط قرمز را درست کن یا آن مورد را.' : 'کدام درست است؟ یکی را نگه دار.');
    }
  }

  return contradictions;
}
