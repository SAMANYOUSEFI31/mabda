/**
 * B1 — Persian normalization, stemming, and one normalizer for every matcher («anti-split-brain»).
 * Independent of src/core/heuristicFixtures.ts: the cases below are written for this benchmark only.
 *   • fold variants: two spellings of ONE word must compare equal (a mismatch is a miss: two copies are not seen as one)
 *   • fold collisions: two DIFFERENT words must stay different (a collision is a false claim: «same» where they are not)
 *   • stemming: a plural loses its suffix; a word that only ENDS like a plural is never cut (a cut word finds other words)
 *   • one normalizer: every matcher (titles, search, duplicates, related proposals) treats the same variants alike
 */
import { aspect, type FamilyResult } from '../lib';
import { persianFold } from '../../src/core/persianFold';
import { tokenize } from '../../src/core/retrieval';
import { titleTokens } from '../../src/core/contextEngine';
import { normalizeForDuplicate } from '../../src/core/quickCapture';
import { titleSimilarity } from '../../src/core/textDiff';

const key = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();

/** one word, two spellings people really type (keyboard layouts, old/new orthography, pasted Arabic text) */
const VARIANTS: Array<[string, string]> = [
  ['كتاب', 'کتاب'], ['علي', 'علی'], ['خانهٔ', 'خانه'], ['خانة', 'خانه'], ['می‌روم', 'می روم'], ['۱۴۰۳', '1403'], ['١٢٣', '123'],
  ['کتــاب', 'کتاب'], ['کِتاب', 'کتاب'], ['تأمین', 'تامین'], ['فرآیند', 'فرایند'], ['مؤلفه', 'مولفه'], ['رأی', 'رای'],
  ['إسلام', 'اسلام'], ['پائیز', 'پاییز'], ['مصطفى', 'مصطفی'], ['تأثیر', 'تاثیر'], ['مسئول', 'مسوول'], ['جرأت', 'جرات'],
  ['هیئت', 'هیأت'], ['آیین‌نامه', 'آیین نامه'], ['ي', 'ی'],
];
/** different words that a careless fold would make equal */
const DIFFERENT: Array<[string, string]> = [
  ['جزء', 'جز'], ['سال', 'ساله'], ['۱۲', '۲۱'], ['ملک', 'ملکه'], ['بها', 'بهار'], ['رای', 'ریا'], ['۱٫۵', '۱۵'], ['مأمور', 'مأمن'],
];

/** retrieval/search words: a plural is found from its singular; a word that only ends in «ها» stays whole */
const STEMS: Array<[string, string]> = [
  ['مشتری‌ها', 'مشتری'], ['کتابها', 'کتاب'], ['هفته‌های', 'هفته'], ['قراردادهایی', 'قرارداد'], ['دوستها', 'دوست'],
  ['انتها', 'انتها'], ['اشتها', 'اشتها'], ['اژدها', 'اژدها'], ['تنها', 'تنها'], ['گرانبها', 'گرانبها'], ['خونبها', 'خونبها'], ['منتها', 'منتها'],
];

/** the same title written two ways; every matcher must call them the same */
const SAME_TITLES: Array<[string, string]> = [
  ['اجارهٔ ماهانه', 'اجاره ماهانه'], ['برنامه‌ریزی فصل ۲', 'برنامه ریزی فصل 2'], ['تأمین‌کنندهٔ اصلی', 'تامین کننده اصلی'],
  ['كيفيت خدمات', 'کیفیت خدمات'], ['فرآیند استخدام', 'فرایند استخدام'],
];

export function runB1(): FamilyResult {
  const fold = aspect('یکسان‌سازی شکل‌های یک واژه');
  for (const [a, b] of VARIANTS) fold.add(`${a}=${b}`, key(a) === key(b) ? 'right' : 'miss');
  const coll = aspect('یکی نشدن واژه‌های متفاوت');
  for (const [a, b] of DIFFERENT) coll.add(`${a}≠${b}`, key(a) !== key(b) ? 'right' : 'false');
  const stem = aspect('ریشه‌یابی جمع (بی‌بریدن واژهٔ سالم)');
  for (const [w, want] of STEMS) {
    const got = tokenize(w).join(' ');
    const wantT = w === want ? persianFold(want) : tokenize(want).join(' ');
    // a plural not reduced is a miss (still found by prefix); a whole word cut is a false claim (it then matches other words)
    stem.add(w, got === wantT ? 'right' : w === want ? 'false' : 'miss', `${got} ← ${wantT}`);
  }
  const one = aspect('یک نرمال‌ساز برای همهٔ تطبیق‌دهنده‌ها');
  const eqSet = (x: Set<string>, y: Set<string>) => x.size === y.size && [...x].every((t) => y.has(t));
  for (const [a, b] of SAME_TITLES) {
    one.add(`titleTokens ${a}`, eqSet(titleTokens(a), titleTokens(b)) ? 'right' : 'miss');
    one.add(`retrieval ${a}`, tokenize(a).join(' ') === tokenize(b).join(' ') ? 'right' : 'miss');
    one.add(`duplicate ${a}`, normalizeForDuplicate(a) === normalizeForDuplicate(b) ? 'right' : 'miss');
    one.add(`titleSimilarity ${a}`, titleSimilarity(a, b) === 1 ? 'right' : 'miss');
  }
  return { code: 'B1', name: 'زبان فارسی و یک نرمال‌ساز', aspects: [fold, coll, stem, one] };
}
