/**
 * B3 — numbers with units and the «two items, one topic, different numbers» contradiction.
 * A number read wrong is a false claim twice over: «پایش» offers to replace it and the contradiction engine accuses two items.
 * Cases: the Persian decimal separator «٫» (what formatNumber itself writes) and «/», the Arabic thousands separator «٬», compound
 * amounts («۱ میلیون و ۵۰۰ هزار»), years, minutes, units glued to other words («۳ روزنامه», «۴ ماهی قرمز»), dates, clock times.
 */
import { aspect, type FamilyResult } from '../lib';
import { extractQuantities, quantitySpans, detectContradictions } from '../../src/core/contextEngine';
import type { ContextObject } from '../../src/types';

/** text → [class, value] of every quantity it states (values in the class's base unit: toman, hours, percent, persons) */
export const AMOUNTS: Array<[string, Array<[string, number]>]> = [
  ['۱٫۵ میلیون تومان', [['money', 1.5e6]]],
  ['۱/۵ میلیون تومان', [['money', 1.5e6]]],
  ['1.5 میلیون تومان', [['money', 1.5e6]]],
  ['۲٬۵۰۰٬۰۰۰ تومان', [['money', 2.5e6]]],
  ['2,500,000 تومان', [['money', 2.5e6]]],
  ['۱ میلیون و ۵۰۰ هزار تومان', [['money', 1.5e6]]],
  ['۳ میلیارد و ۲۰۰ میلیون تومان', [['money', 3.2e9]]],
  ['۵۰۰ هزار ریال', [['money', 5e4]]],
  ['۰٫۵ درصد', [['percent', 0.5]]],
  ['۲۰٪', [['percent', 20]]],
  ['۱ سال', [['duration', 8760]]],
  ['۲ ساله', [['duration', 17520]]],
  ['۳۰ دقیقه', [['duration', 0.5]]],
  ['۲ هفته', [['duration', 336]]],
  ['۱۰ روزه', [['duration', 240]]],
  ['۵ میلیون نفر', [['person', 5e6]]],
  ['۱۸ میلیون', [['money', 1.8e7]]],
  ['۵۰ هزار تومانی', [['money', 5e4]]],
  // one amount in parts («۱ سال و ۶ ماه»، closed by an adjective at the END) vs two adjectives («۱ ساله و ۶ ماهه»: two things, or 18
  // months? Persian writes the one amount «۱ سال و ۶ ماهه»): the second is two quantities, never one invented sum
  ['۱ سال و ۶ ماه', [['duration', 8760 + 6 * 720]]],
  ['قرارداد ۱ سال و ۶ ماهه', [['duration', 8760 + 6 * 720]]],
  ['قراردادهای ۱ ساله و ۶ ماهه داریم', [['duration', 8760], ['duration', 6 * 720]]],
  // «ۀ» (one letter: ه + ی of ezafe) is a «ه»: «۲ سالۀ» is «۲ ساله»
  ['دورهٔ ۲ سالۀ آموزشی', [['duration', 17520]]],
  // no quantity here (or none that can be read with certainty)
  ['۳ روزنامه خریدیم', []],
  ['۴ ماهی قرمز خریدیم', []],
  ['جلسه ساعت ۱۰ صبح است', []],
  ['تاریخ ۱۴۰۳/۰۵/۲۰', []],
  ['کد ۱۲/۴۵۶ را بزن', []],
];

let seq = 0;
const obj = (title: string, content: string): ContextObject => ({
  id: `o${++seq}`, workspaceId: 'w', nodeId: 'n', type: 'Fact', title, content, status: 'Confirmed', provenance: 'user', version: 1,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
} as unknown as ContextObject);

/** two items on one topic → is there really a contradiction between their numbers */
export const PAIRS: Array<[[string, string], [string, string], boolean]> = [
  [['اجارهٔ دفتر', 'ماهی ۱۸ میلیون تومان'], ['اجاره دفتر', 'ماهی ۱۸٬۰۰۰٬۰۰۰ تومان'], false],
  [['هزینهٔ طراحی', '۱٫۵ میلیون تومان'], ['هزینه طراحی', '۱ میلیون و ۵۰۰ هزار تومان'], false],
  [['مدت قرارداد', '۱ سال'], ['مدت قرارداد', '۱۲ ماه'], false],
  [['مدت ارسال', '۲ روز'], ['مدت ارسال', '۴۸ ساعت'], false],
  [['هزینهٔ پیامک', '۵۰۰ هزار ریال'], ['هزینه پیامک', '۵۰ هزار تومان'], false],
  [['زمان جلسه', '۳۰ دقیقه'], ['زمان جلسه', 'نیم ساعت (۳۰ دقیقه)'], false],
  [['هزینهٔ طراحی', '۱٫۵ میلیون تومان'], ['هزینه طراحی', '۵ میلیون تومان'], true],
  [['هزینهٔ طراحی', '۱/۵ میلیون تومان'], ['هزینه طراحی', '۵ میلیون تومان'], true],
  [['مدت قرارداد', '۲ سال'], ['مدت قرارداد', '۱۸ ماه'], true],
  [['مدت ارسال', '۲ روز'], ['مدت ارسال', '۳ روز'], true],
  [['تخفیف همکاران', '۲۰ درصد'], ['تخفیف همکاران', '۲۵ درصد'], true],
];

export function runB3(): FamilyResult {
  const ex = aspect('خواندن عدد و واحد');
  for (const [text, want] of AMOUNTS) {
    const got = extractQuantities(text).map((q) => [q.cls, Math.round(q.value * 1000) / 1000]);
    const ok = JSON.stringify(got) === JSON.stringify(want);
    // reading nothing where something is stated is a miss; reading a wrong number (or one that is not there) is a false claim
    ex.add(text, ok ? 'right' : got.length === 0 ? 'miss' : 'false', JSON.stringify(got));
  }
  const sp = aspect('جای عدد در متن (پایش)');
  for (const [text, want] of AMOUNTS) {
    const got = quantitySpans(text).map((q) => [q.cls, Math.round(q.value * 1000) / 1000]);
    const ok = JSON.stringify(got) === JSON.stringify(want);
    const covers = quantitySpans(text).every((q) => /^[\d۰-۹٠-٩]/.test(text.slice(q.index)));
    sp.add(text, ok && covers ? 'right' : got.length === 0 ? 'miss' : 'false', JSON.stringify(got));
  }
  const con = aspect('تناقض عددی');
  for (const [a, b, want] of PAIRS) {
    const found = detectContradictions([obj(...a), obj(...b)]).length > 0;
    con.add(`${a[1]} | ${b[1]}`, found === want ? 'right' : found ? 'false' : 'miss');
  }
  return { code: 'B3', name: 'عدد، واحد و تناقض', aspects: [ex, sp, con] };
}
