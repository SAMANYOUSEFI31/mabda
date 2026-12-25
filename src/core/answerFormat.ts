/**
 * The ONE answer template every prompt Mabda hands to the person's own AI ends with, and the headings the import dialog reads
 * (answerParser.ts). Three prompts use it: «درخواست برای ابزار دیگر» (aiRequest.ts), the Context pack (contextPack.ts) and the
 * «جمع‌بندی گفتگو» prompt below, which she sends at the END of a chat she had freely in her own tool. Pure and deterministic.
 *
 * The split the template asks for is the split of Mabda itself (docs/decisions §۵۸): what was settled goes to «حقیقت»
 * as a suggestion (Decision / Fact / Observation / Constraint / Principle); what is not settled yet goes to «فکر» as hers (Assumption / Idea / Open decision /
 * Question). The headings and marks are in HER language, because she reads them in the other tool's answer; the parser reads the English ones too, so an
 * answer to an older request still comes back (§۹۳). An AI never makes anything true: every item comes back as a suggestion or a thought, and she decides.
 */

import type { TreeNode } from '../types';
import { pathTo } from './nodeFocus';

/** the thoughts a request was made from: written into the request so the answer can be tied back to them (ImportAnswerDialog) */
export const THOUGHTS_MARKER = (ids: string[]) => `<!-- mabda-thoughts:${ids.join(',')} -->`;
export const THOUGHTS_MARKER_RE = /<!--\s*mabda-thoughts:([A-Za-z0-9_,\s-]+?)\s*-->/;
export const thoughtsOfMarker = (text: string): string[] => (text.match(THOUGHTS_MARKER_RE)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** the line that keeps a rejected option of a decision (answerMapping.extractRejected reads it) */
export const REJECTED_LINE_HINT = 'ردشده: گزینه — دلیل رد';

const SETTLED = [
  '## تصمیم: عنوان کوتاه',
  'تصمیمی که گرفته شد (یک تا سه جمله). هر گزینه‌ای را که بررسی و رد شد در خطی جدا بنویس:',
  REJECTED_LINE_HINT,
  '',
  '## واقعیت: عنوان کوتاه',
  'واقعیتی که کاربر گفت یا با منبع روشن شد (منبع را در متن بیاور)',
  '',
  '## مشاهده: عنوان کوتاه',
  'چیزی که در یک روز مشخص دیده شد یا رخ داد (روزش را اگر گفته شده در متن بیاور؛ حدس نزن)',
  '',
  '## خط قرمز: عنوان کوتاه',
  'مرز یا خط قرمزی که نباید شکسته شود',
  '',
  '## اصل: عنوان کوتاه',
  'راهنمای همیشگی انتخاب‌ها که با دلیل روشن می‌شود از آن گذشت',
];
const OPEN = [
  '## فرض: عنوان کوتاه',
  'چیزی که درست فرضش کردیم ولی هنوز آزموده نشده؛ بنویس چه چیزی آن را تأیید یا رد می‌کند',
  '',
  '## تصمیم باز: عنوان کوتاه',
  'تصمیمی که هنوز گرفته نشده؛ گزینه‌ها را زیرش هر کدام در یک خط با «- » بنویس',
  '',
  '## ایده: عنوان کوتاه',
  'ایدهٔ خامی که ارزش فکر کردن دارد',
  '',
  '## سؤال: سؤال',
  'پرسشی که هنوز جواب ندارد',
];
const ASSET = ['## خروجی: عنوان خروجی', 'متن کامل خروجی به Markdown؛ تیترهای درون آن از سطح سه (###) شروع شوند'];

/** the rule that separates the two halves; said in every template */
export const SPLIT_RULE = 'فقط چیزی که قطعی شد زیر تصمیم، واقعیت، مشاهده، خط قرمز یا اصل می‌آید. هر چه هنوز آزموده یا گرفته نشده (فرض، ایدهٔ خام، تصمیمِ بین چند گزینه، پرسش بی‌جواب) را زیر فرض، تصمیم باز، ایده یا سؤال بنویس، نه واقعیت.';

const MARKS = 'اگر یک مورد به‌روزرسانی یکی از دانش‌های بالاست، اولین خطِ متنش را «مرجع: شناسه@نسخه» بنویس؛ شناسه را عیناً از اسناد بردار و هرگز نساز. اگر می‌دانی کجای ساختار می‌نشیند، خط بعدی را «بخش: مسیر بخش» بنویس. اگر مطمئن نیستی، هیچ‌کدام را ننویس.';

/** `assetFirst`: a request answers with its output first; a pack (and a chat summary) with the knowledge first */
export function answerTemplate(o: { lead: string; assetFirst?: boolean; marks?: string }): string {
  const body = o.assetFirst ? [...ASSET, '', ...SETTLED, '', ...OPEN] : [...SETTLED, '', ...OPEN, '', ...ASSET];
  return ['## قالب پاسخ (الزامی)', o.lead, '', SPLIT_RULE, '', o.marks ?? MARKS, '```', ...body, '```'].join('\n');
}

/** at most this many section paths go into the chat summary prompt (a big tree: the first two levels) */
export const SUMMARY_MAX_PATHS = 120;

/** the person's sections as paths («کسب‌وکار / آفر / قیمت»), in tree order — names only, never what is written in them */
export function sectionPaths(nodes: TreeNode[], max = SUMMARY_MAX_PATHS): { paths: string[]; cut: boolean } {
  const kids = new Map<string, TreeNode[]>();
  for (const n of nodes) { const k = n.parentId ?? ''; kids.set(k, [...(kids.get(k) ?? []), n]); }
  for (const list of kids.values()) list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label));
  const all: Array<{ path: string; depth: number }> = [];
  const walk = (parent: string, depth: number, seen: Set<string>) => {
    for (const n of kids.get(parent) ?? []) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      all.push({ path: pathTo(nodes, n.id).map((x) => x.label.replace(/\s+/g, ' ').trim()).join(' / '), depth });
      walk(n.id, depth + 1, seen);
    }
  };
  walk('', 1, new Set());
  if (all.length <= max) return { paths: all.map((x) => x.path), cut: false };
  return { paths: all.filter((x) => x.depth <= 2).slice(0, max).map((x) => x.path), cut: true };
}

/**
 * «دستور جمع‌بندی گفتگو»: she talked freely with her own AI and now wants the results in Mabda. She sends this as the LAST message of
 * that chat; the answer comes back through «افزودن › پاسخ ابزار». It carries the names of her sections (so the AI can say where each
 * item goes, or name a new section under the closest one) and nothing else of hers.
 */
export function sessionSummaryPrompt(nodes: TreeNode[], source: 'chat' | 'file' = 'chat'): string {
  const { paths, cut } = sectionPaths(nodes);
  // «file»: a file Mabda cannot read (a scan, a photo, a messy document) goes to HER tool with this; the same headings come back
  const file = source === 'file';
  return [
    file ? '# بیرون کشیدن دانش از این فایل برای دفتر دانش من (مبدأ)' : '# جمع‌بندی این گفتگو برای دفتر دانش من (مبدأ)',
    file
      ? 'فایلی را که همراه این پیام فرستادم بخوان (اگر عکس یا اسکن است، متنش را با دقت بخوان) و آنچه در آن هست را مرتب کن تا در دفتر دانشم بچسبانم. فقط چیزی را بنویس که واقعاً در فایل آمده؛ چیزی اضافه نکن و حدس را واقعیت ننویس.'
      : 'گفتگوی بالا را جمع‌بندی کن تا آن را در دفتر دانشم بچسبانم. فقط چیزی را بنویس که در همین گفتگو واقعاً گفته شد یا به آن رسیدیم؛ چیزی اضافه نکن و حدس را واقعیت ننویس.',
    '',
    '## قواعد',
    '- هر مورد فقط یک چیز است: عنوان کوتاه و متن یک تا سه جمله.',
    file
      ? '- هر چه در فایل قطعی آمده، تصمیم، واقعیت یا خط قرمز است؛ هر چه پرسش، احتمال یا پیشنهاد است، سؤال، فرض یا ایده است.'
      : '- هر چه کاربر تصمیم گرفت یا تأیید کرد، تصمیم یا واقعیت است؛ هر چه فقط تو پیشنهاد دادی و کاربر نپذیرفت، ایده یا فرض است.',
    `- برای هر مورد، اولین خطِ متنش را «بخش: مسیر» بنویس و مسیر را عیناً از فهرست «بخش‌های من» بردار. اگر هیچ‌کدام جور نیست، مسیر یک بخش تازه را زیر نزدیک‌ترین بخش بنویس (مثل «${paths[0] ?? 'کار'} / نام بخش تازه»). اگر مطمئن نیستی، این خط را ننویس.`,
    file ? '- تکراری ننویس: اگر چیزی در فایل چند بار آمده، یک بار بنویس.' : '- تکراری ننویس: اگر چیزی در گفتگو چند بار عوض شد، فقط آخرین حالتش را بنویس.',
    '',
    '## بخش‌های من',
    ...(paths.length ? paths.map((p) => `- ${p}`) : ['(هنوز بخشی نساخته‌ام؛ خط «بخش:» را ننویس.)']),
    ...(cut ? ['- … (بخش‌های عمیق‌تر هم هست؛ اگر لازم شد مسیر کامل را حدس نزن و فقط تا همین سطح بنویس.)'] : []),
    '',
    answerTemplate({ lead: 'پاسخ را فقط با این سرتیترهای سطح دو بده (هر کدام را فقط اگر چیزی برایش هست) و بیرون از آن‌ها چیزی ننویس:', marks: 'خط «بخش: مسیر» را همان‌طور که در قواعد آمد اول هر مورد بنویس.' }),
  ].join('\n') + '\n';
}
