/**
 * B7 — the Tehran day and the Jalali calendar, checked against an INDEPENDENT oracle (the ICU Persian calendar inside the runtime's
 * Intl), every day from 1990 to 2045; the +03:30 day boundary; month arithmetic at month ends; number input with Persian separators.
 */
import { aspect, type FamilyResult } from '../lib';
import { isoToJ, jToIso, tehranDay, addMonths, monthLength, weekdaySat } from '../../src/core/tehranDate';
import { formatNumber } from '../../src/ui/format';
import { parseNumber } from '../../src/core/metrics';

const oracle = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC' });

export function runB7(): FamilyResult {
  const cal = aspect('میلادی ↔ جلالی (هر روز ۱۹۹۰–۲۰۴۵، با ICU)');
  // one case per year so the score is not swamped by 20,000 easy days; every mismatching day still fails its year
  const years = new Map<number, boolean>();
  for (let t = Date.UTC(1990, 0, 1); t <= Date.UTC(2045, 11, 31); t += 86_400_000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    const [m, d, y] = oracle.format(new Date(t)).replace(/\s*AP/, '').split('/').map(Number);
    const j = isoToJ(iso);
    const ok = !!j && j.jy === y && j.jm === m && j.jd === d;
    years.set(y, (years.get(y) ?? true) && ok);
  }
  for (const [y, ok] of years) cal.add(String(y), ok ? 'right' : 'false');
  const leap = aspect('کبیسه و طول ماه');
  for (const jy of [1399, 1403, 1408, 1412, 1404]) {
    const want = new Date(Date.parse(`${jToIso({ jy: jy + 1, jm: 1, jd: 1 })}T00:00:00Z`) - 86_400_000);
    const [m, d] = oracle.format(want).split('/').map(Number);
    leap.add(`اسفند ${jy}`, m === 12 && monthLength(jy, 12) === d ? 'right' : 'false');
  }
  const day = aspect('مرز روز تهران (+۰۳:۳۰)');
  day.add('20:29 UTC = same day', tehranDay('2026-03-01T20:29:59Z') === '2026-03-01' ? 'right' : 'false');
  day.add('20:30 UTC = next day', tehranDay('2026-03-01T20:30:00Z') === '2026-03-02' ? 'right' : 'false');
  day.add('Nowruz moment', tehranDay('2026-03-20T20:30:00Z') === '2026-03-21' ? 'right' : 'false');
  day.add('end of month + 1 month clamps', addMonths(jToIso({ jy: 1404, jm: 6, jd: 31 }), 1) === jToIso({ jy: 1404, jm: 7, jd: 30 }) ? 'right' : 'false');
  day.add('esfand 30 of a leap year + 12 months', addMonths(jToIso({ jy: 1403, jm: 12, jd: 30 }), 12) === jToIso({ jy: 1404, jm: 12, jd: 29 }) ? 'right' : 'false');
  day.add('saturday is 0', weekdaySat('2026-11-28') === 0 ? 'right' : 'false');
  const num = aspect('ورود عدد با جداکننده‌های فارسی');
  const cases: Array<[string, number]> = [['۱٫۵', 1.5], ['۲٬۵۰۰٬۰۰۰', 2500000], ['1,250', 1250], ['۰٫۷۵', 0.75], ['١٢٣', 123]];
  for (const [s, want] of cases) num.add(s, parseNumber(s) === want ? 'right' : 'false', String(parseNumber(s)));
  num.add('round trip ۱٫۲۵', parseNumber(formatNumber(1.25, 2)) === 1.25 ? 'right' : 'false');
  return { code: 'B7', name: 'تقویم تهران/جلالی و عدد', aspects: [cal, leap, day, num] };
}
