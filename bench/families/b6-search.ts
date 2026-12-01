/**
 * B6 — the search box (BM25 + prefix) and what it must never show. Each query has the item a person means (or none).
 * A wrong first hit, or a hit from the archive / a sample / a removed item, is a false claim; no hit for a word that is there is a miss.
 */
import { aspect, type FamilyResult } from '../lib';
import { buildSearchIndex, searchIndex } from '../../src/core/globalSearch';
import { bm25Rank } from '../../src/core/retrieval';
import type { ContextObject, TreeNode } from '../../src/types';

const o = (id: string, title: string, content: string, extra: Partial<ContextObject> = {}): ContextObject => ({ id, workspaceId: 'w', nodeId: 'n', type: 'Fact', title, content, status: 'Confirmed', provenance: 'user', version: 1, createdAt: '', updatedAt: '', ...extra } as unknown as ContextObject);

const nodes: TreeNode[] = [{ id: 'n', label: 'کار', description: '' }];
const objects: ContextObject[] = [
  o('supply', 'تأمین‌کنندهٔ اصلی', 'شرکت آلفا قطعات را می‌فرستد'),
  o('elect', 'انتخابات هیئت مدیره', 'اسفند برگزار می‌شود'),
  o('end', 'انتهای قرارداد', 'قرارداد اجاره در خرداد تمام می‌شود'),
  o('cust', 'مشتری‌های شرکتی', 'پیش‌پرداخت نمی‌دهند'),
  o('price', 'قيمت بستهٔ پايه', 'دویست هزار تومان'),
  o('proc', 'فرآیند استخدام', 'سه مرحله مصاحبه'),
  o('arch', 'دفتر قدیمی', 'آدرس قبلی دفتر در ونک', { status: 'Archived' }),
  o('samp', 'نمونهٔ دفتر', 'دفتر نمونه در ونک', { sample: true } as Partial<ContextObject>),
  o('appetite', 'اشتهای بازار', 'بازار هنوز اشتها دارد'),
];
const idx = buildSearchIndex({ nodes, objects });
const top = (q: string) => searchIndex(idx, q).object[0]?.id ?? null;

const QUERIES: Array<[string, string | null]> = [
  ['تامین', 'supply'], ['تأمین کننده', 'supply'], ['قیمت پایه', 'price'], ['مشتری', 'cust'], ['مشتريها', 'cust'], ['فرایند', 'proc'],
  ['انتها', 'end'], ['انتخاب', 'elect'], ['اشتها', 'appetite'], ['ونک', null], ['هيئت', 'elect'], ['قرارداد خرداد', 'end'],
];

export function runB6(): FamilyResult {
  const q = aspect('جست‌وجو: اولین نتیجه');
  for (const [query, want] of QUERIES) {
    const got = top(query);
    q.add(query, got === want ? 'right' : got === null ? 'miss' : 'false', String(got));
  }
  const wrong = aspect('واژهٔ بریده‌شده واژهٔ دیگری را پیدا نمی‌کند');
  for (const [query, never] of [['انتها', 'elect'], ['اشتها', 'elect']] as const) {
    const all = searchIndex(idx, query).object.map((h) => h.id);
    wrong.add(`${query} ↛ ${never}`, all.includes(never) ? 'false' : 'right', all.join(','));
  }
  const iso = aspect('بایگانی و نمونه هرگز در نتیجه نیستند');
  for (const query of ['ونک', 'دفتر', 'قدیمی', 'نمونه']) {
    const all = Object.values(searchIndex(idx, query)).flat().map((h) => h.id);
    iso.add(query, all.includes('arch') || all.includes('samp') ? 'false' : 'right');
  }
  const bm = aspect('BM25 برای بستهٔ زمینه');
  const chunks = [{ text: 'قرارداد اجاره در انتهای خرداد تمام می‌شود' }, { text: 'انتخابات هیئت مدیره در اسفند است' }, { text: 'مشتری‌ها از ارسال راضی‌اند' }];
  const best = (qq: string) => bm25Rank(qq, chunks)[0]?.chunk.text ?? null;
  bm.add('انتها → اجاره', best('انتها') === chunks[0].text ? 'right' : best('انتها') ? 'false' : 'miss');
  bm.add('مشتریها → ارسال', best('مشتریها') === chunks[2].text ? 'right' : best('مشتریها') ? 'false' : 'miss');
  bm.add('هيات → انتخابات', best('هیأت') === chunks[1].text ? 'right' : best('هیأت') ? 'false' : 'miss');
  return { code: 'B6', name: 'جست‌وجو و بازیابی', aspects: [q, wrong, iso, bm] };
}
