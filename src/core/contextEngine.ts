/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { blockedPairs } from './pairBlocking';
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
import { DEFAULT_RULE_PACK, doesIt } from './contradictionRules';
import type { RulePack } from './contradictionRules';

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
 *  2. only an object WITHOUT a slotKey (legacy data) is matched by TITLE (the item's label core).
 * Living in the same node, or mentioning the item's key in the text, never counts.
 */
export function fillsItem(req: { key?: string; label: string }, o: ContextObject): boolean {
  if (o.content.trim().length === 0) return false;
  if (o.slotKey) return !!req.key && o.slotKey === req.key;
  const title = normalizeFa(o.title);
  const core = labelCore(req.label);
  if (core.length === 0) return false;
  return title.includes(core) || normalizeFa(req.label) === title;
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
  now: Date | string | number = Date.now()
): ReadinessResult {
  const activeObjects = activeOf(objects, now);

  const gaps: GapItem[] = [];
  let confirmedRequiredCount = 0;
  /** required items that are really settled: Confirmed, not an assumption, not ambiguous. The weighted score above counts a
   *  Proposed or assumption (0.3) or confirmed-but-ambiguous (0.5) item partly, so a high score alone never says «all confirmed» (no false certainty) */
  let settledRequired = 0;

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
    } else if (found.status === 'Needs Review' || judged?.ambiguous) {
      gaps.push({
        key: req.key,
        label: req.label,
        importance: 'required',
        nodeId: req.nodeId,
        status: 'ambiguous',
        question: `مورد «${found.title}» مبهم است${judged?.reason ? `: ${judged.reason}` : ' و نیاز به بازبینی دارد.'} می‌خواهی دقیق‌ترش کنی؟`,
        suggestedAnswers: [],
        dependsOn: req.dependsOn,
      });
      // a ladder that never inverts: what she confirmed (even if unclear) weighs more than what nobody confirmed yet
      if (found.status === 'Confirmed') {
        confirmedRequiredCount += found.assumption ? READINESS_WEIGHT.unconfirmed : READINESS_WEIGHT.ambiguous;
      }
    } else if (found.status === 'Confirmed' && !found.assumption) {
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
const sameQuantity = (x: Quantity, y: Quantity): boolean =>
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
 * Deterministic, high-precision contradiction detection (no model):
 *  1. same topic (near-identical titles) but different numbers in the same unit class (price, %, days…);
 *  2. a «no discount» constraint against an object that defines a discount.
 * Semantic contradictions (different words, same claim) are the decision layer's job — it receives only
 * candidate pairs and answers one closed question; this function never invents a conflict from keywords alone.
 */
export interface ContradictionContext extends Omit<GovernanceInput, 'objects'> {
  /** the domain rules (contradictionRules.ts); default: the pricing pack */
  rules?: RulePack;
  /** a governance check already built for these objects (the caller shares one between engines) */
  governs?: (a: ContextObject, b: ContextObject) => boolean;
}

/**
 * Certain (rule-based) contradictions: same topic with different numbers, and the domain rules of a rule pack. A pair counts only
 * where both govern the same place now (coGoverning.ts: valid, same section or ancestor, «همه‌جا», exceptions). Without the tree
 * every valid pair may meet.
 */
/** the start of a «same topic, different number» reason: a group of such pairs is said as one line (ContradictionPanel) */
export const NUMBER_REASON_LEAD = 'دو مورد دربارهٔ یک موضوع عدد متفاوت دارند';

export function detectContradictions(objects: ContextObject[], ctx: ContradictionContext = {}): Contradiction[] {
  const governs = ctx.governs ?? governanceOf({ objects, ...ctx });
  const rules = ctx.rules ?? DEFAULT_RULE_PACK;
  const now = ctx.now ?? Date.now();
  const active = objects.filter((o) => (o.status === 'Confirmed' || o.status === 'Proposed') && isValidKnowledge(o, now));
  const contradictions: Contradiction[] = [];
  const tokens = new Map(active.map((o) => [o.id, titleTokens(o.title)]));
  const quantities = new Map(active.map((o) => [o.id, extractQuantities(`${o.title} ${o.content}`)]));
  const text = new Map(active.map((o) => [o.id, toLatin(normalizeFa(o.content))]));

  // only pairs that share a title word can be «the same topic»; each domain rule pairs its two small groups
  const extra: Array<[number, number]> = [];
  for (const r of rules) {
    const says = active.map((o, i) => (r.says.test(text.get(o.id)!) ? i : -1)).filter((i) => i >= 0);
    const does = active.map((o, i) => (doesIt(r, text.get(o.id)!) ? i : -1)).filter((i) => i >= 0);
    for (const x of says) for (const y of does) if (x !== y) extra.push([Math.min(x, y), Math.max(x, y)]);
  }
  const pairs = blockedPairs(active.map((o) => tokens.get(o.id)!), { extra });
  {
    for (const [i, j] of pairs) {
      const a = active[i];
      const b = active[j];
      if (!governs(a, b)) continue;

      // 1) same topic, different numbers
      if (jaccard(tokens.get(a.id)!, tokens.get(b.id)!) >= 0.6) {
        const qa = quantities.get(a.id)!;
        const qb = quantities.get(b.id)!;
        const classes = new Set(qa.map((q) => q.cls).filter((c) => qb.some((q) => q.cls === c)));
        for (const cls of classes) {
          const va = qa.filter((q) => q.cls === cls);
          const vb = qb.filter((q) => q.cls === cls);
          if (va.some((x) => vb.some((y) => sameQuantity(x, y)))) continue;
          contradictions.push({
            id: `contra_${a.id}_${b.id}`,
            itemA: a,
            itemB: b,
            reason: `${NUMBER_REASON_LEAD}: «${toFa(va[0].text)}» در برابر «${toFa(vb[0].text)}».`,
            suggestedResolution: 'کدام عدد درست است؟ یکی را تأیید کن و دیگری را «جایگزین‌شده» کن.',
          });
          break;
        }
      }

      // 2) the domain rules: one side forbids what the other does
      for (const r of rules) {
        for (const [x, y] of [[a, b], [b, a]] as const) {
          if (r.says.test(text.get(x.id)!) && doesIt(r, text.get(y.id)!) && !contradictions.some((c) => c.id === `contra_${x.id}_${y.id}`)) {
            contradictions.push({ id: `contra_${x.id}_${y.id}`, itemA: x, itemB: y, reason: r.reason, suggestedResolution: r.suggestedResolution });
          }
        }
      }
    }
  }

  return contradictions;
}
