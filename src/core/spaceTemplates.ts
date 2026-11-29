/**
 * The start templates a new space can begin from (decisions §۵۹). What the space is for (`WorkspacePurpose`) and which tree it starts
 * with are two choices: the kind picks WHICH templates are offered (a personal space is never offered a shop), the template picks the
 * tree. Every kind ends with «بدون قالب». The first template of a kind is its default, so the first-run screen can start in one tap.
 *
 * Templates are data in the one format of `startTemplate.ts`; the keys become the node ids of the brand-new space (`seedStartNodes`),
 * so the quick-start and workflow hints that name a key (`business`, `me`, `goal`, …) find their place when the key is there and fall
 * back to the default place when it is not. A grey example always names a key of ITS OWN template. Pure.
 */

import type { StartTemplate, TemplateNode, TemplateSample } from './startTemplate';
import { TEMPLATE_SCHEMA } from './startTemplate';
import { BLANK_START, DEFAULT_START, PERSONAL_START, PROJECT_START, startTemplateFor } from './specs';
import type { WorkspacePurpose } from './specs';
import { PRODUCT_SAMPLES, WORK_KIND_STARTS } from './starters';

const n = (key: string, label: string, description: string): TemplateNode => ({ key, label, description });
/** a grey example: a fact, a decision or a red line only (an assumption is a thought now, decisions §۵۸), in a node of its own template */
const ex = (type: TemplateSample['type'], node: string, title: string, content: string): TemplateSample => ({ type, node, title, content: `مثال: ${content}` });

const HEALTH_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'health', version: 1, title: 'سلامت و درمان', description: 'برای خودت یا یکی از خانواده',
  nodes: [
    n('health', 'پرونده و آزمایش‌ها', 'تشخیص‌ها، جواب آزمایش‌ها و تاریخ‌هایشان'),
    n('meds', 'داروها و حساسیت‌ها', 'چه می‌خوری، چقدر، و به چه چیزی حساسیت داری'),
    n('doctors', 'پزشک‌ها و توصیه‌ها', 'چه کسی چه گفت و قرار بعدی کی است'),
    n('habits', 'عادت‌ها و هدف‌ها', 'خواب، ورزش، غذا و آنچه می‌خواهی عوض شود'),
  ],
  samples: [
    ex('Fact', 'health', 'آخرین آزمایش', 'TSH ۲٫۱ در آزمایش ۱۰ مهر؛ در محدودهٔ طبیعی.'),
    ex('Fact', 'meds', 'داروی روزانه', 'روزی یک قرص لووتیروکسین ۵۰، صبح ناشتا.'),
    ex('Constraint', 'meds', 'حساسیت', 'پنی‌سیلین نه؛ کهیر و تنگی نفس داده است.'),
    ex('Fact', 'doctors', 'قرار بعدی', 'دکتر احمدی، غدد، ۲۰ آذر؛ آزمایش تیروئید همراه باشد.'),
    ex('Decision', 'habits', 'ورزش', 'هفته‌ای سه بار پیاده‌روی ۳۰ دقیقه‌ای، عصرها.'),
  ],
};

const MONEY_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'money', version: 1, title: 'مالی و قراردادها', description: 'پول خودت یا خانه',
  nodes: [
    n('money', 'درآمد', 'از کجا و کی می‌رسد'),
    n('spending', 'هزینه‌ها و بودجه', 'هزینه‌های ثابت، قسط‌ها و سقف هر ماه'),
    n('contracts', 'قراردادها و بیمه', 'اجاره، بیمه و تمدیدها با تاریخشان'),
    n('plans', 'هدف‌ها و تصمیم‌های مالی', 'پس‌انداز، خرید بزرگ و آنچه تصمیم گرفته‌ای'),
  ],
  samples: [
    ex('Fact', 'money', 'حقوق', 'حقوق آخر هر ماه واریز می‌شود.'),
    ex('Constraint', 'spending', 'سقف ماهانه', 'هزینه‌های غیرثابت بیش از ۸ میلیون در ماه نه.'),
    ex('Fact', 'contracts', 'بیمهٔ ماشین', 'بیمهٔ بدنه اسفند تمدید می‌شود؛ شرکت فعلی تخفیف عدم خسارت داده.'),
    ex('Fact', 'contracts', 'اجاره', 'قرارداد اجاره تا ۳۱ شهریور است؛ ودیعه ۳۰۰ میلیون.'),
    ex('Decision', 'plans', 'پس‌انداز', 'ماهی ۵ میلیون برای پیش‌پرداخت خانه کنار می‌رود.'),
  ],
};

const THESIS_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'thesis', version: 1, title: 'پایان‌نامه و پژوهش', description: 'پرسش، منبع، روش و یافته',
  nodes: [
    n('goal', 'پرسش و هدف', 'پرسش پژوهش و این‌که کی تمام است'),
    n('sources', 'منابع و خوانده‌ها', 'آنچه خوانده‌ای و از هر کدام چه برداشتی'),
    n('method', 'روش', 'روش، داده و آنچه نباید کرد'),
    n('findings', 'یافته‌ها', 'آنچه تا امروز معلوم شده'),
    n('plan', 'برنامه و جلسه‌ها', 'قدم‌ها، مهلت‌ها و قرارهای جلسه با استاد'),
  ],
  samples: [
    ex('Decision', 'goal', 'پرسش اصلی', 'اثر دورکاری بر رضایت شغلی کارمندان شرکت‌های نرم‌افزاری.'),
    ex('Fact', 'sources', 'منبع اصلی', 'مقالهٔ مرور نظام‌مند ۲۰۲۲ دربارهٔ دورکاری؛ چارچوب نظری از همین‌جاست.'),
    ex('Decision', 'method', 'روش', 'پرسش‌نامهٔ آنلاین، دست‌کم ۲۰۰ پاسخ از پنج شرکت.'),
    ex('Constraint', 'method', 'اخلاق پژوهش', 'نام شرکت و پاسخ‌دهنده در هیچ گزارشی نمی‌آید.'),
    ex('Fact', 'plan', 'جلسهٔ بعد', 'جلسه با استاد راهنما ۱۵ مهر؛ فصل دوم باید آماده باشد.'),
  ],
};

const BUILD_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'renovation', version: 1, title: 'ساخت و بازسازی', description: 'خانه، اسباب‌کشی یا یک ساخت',
  nodes: [
    n('goal', 'هدف و بودجه', 'چه می‌خواهی، تا کی و با چه بودجه‌ای'),
    n('people', 'پیمانکارها و آدم‌ها', 'چه کسی چه کاری را با چه قراری انجام می‌دهد'),
    n('decisions', 'انتخاب‌ها', 'مصالح، رنگ‌ها و آنچه انتخاب شد و چرا'),
    n('plan', 'زمان‌بندی و پرداخت‌ها', 'مرحله‌ها، تاریخ‌ها و پرداخت هر مرحله'),
  ],
  samples: [
    ex('Decision', 'goal', 'دامنه و بودجه', 'آشپزخانه و حمام، تا آخر تابستان، با سقف ۴۰۰ میلیون.'),
    ex('Fact', 'people', 'پیمانکار', 'آقای کریمی، لوله‌کشی و کاشی؛ با قرارداد مکتوب.'),
    ex('Decision', 'decisions', 'کاشی آشپزخانه', 'طوسی مات؛ چون لک آب رویش دیده نمی‌شود.'),
    ex('Constraint', 'decisions', 'دیوار باربر', 'دیوار بین آشپزخانه و پذیرایی تخریب نمی‌شود.'),
    ex('Fact', 'plan', 'قسط دوم', 'قسط دوم پیمانکار بعد از تحویل لوله‌کشی پرداخت می‌شود.'),
  ],
};

/** the default work tree, offered as «کسب‌وکار محصولی» with its own examples */
const PRODUCT_START: StartTemplate = { ...DEFAULT_START, title: 'کسب‌وکار محصولی', description: 'محصول با قیمت و نسخهٔ مشخص', samples: PRODUCT_SAMPLES };

const BY_PURPOSE: Record<WorkspacePurpose, StartTemplate[]> = {
  personal: [PERSONAL_START, HEALTH_START, MONEY_START],
  work: [PRODUCT_START, ...WORK_KIND_STARTS],
  project: [PROJECT_START, THESIS_START, BUILD_START],
  other: [],
};

/** the templates offered for a kind of space, default first, «بدون قالب» last */
export const templatesFor = (purpose: WorkspacePurpose | undefined): StartTemplate[] => [...BY_PURPOSE[purpose ?? 'work'], BLANK_START];

/** the template a new space starts from: the one she chose if it belongs to that kind, else the kind's default (never trusts the id) */
export const chooseStartTemplate = (purpose: WorkspacePurpose | undefined, id: unknown): StartTemplate =>
  templatesFor(purpose).find((t) => t.id === id) ?? startTemplateFor(purpose);

/** every template of every kind (for tests and the backup reader) */
export const ALL_START_TEMPLATES: StartTemplate[] = [...new Set((['personal', 'work', 'project', 'other'] as const).flatMap((p) => templatesFor(p)))];

/**
 * A ready template brought into a space that already has its tree («قالب‌های بخش»): ONE section, so it never scatters four new
 * sections among hers. A template with one root (the work trees) is that already; a flat one goes under a section named after it.
 */
export function asSection(t: StartTemplate): StartTemplate {
  if (t.nodes.length === 1) return t;
  return { ...t, nodes: [{ key: `${t.id}__section`, label: t.title, description: t.description, children: t.nodes }] };
}

/** the branches a template makes, as plain rows for a preview: name and depth, in reading order */
export function templatePreview(t: StartTemplate): Array<{ label: string; depth: number }> {
  const out: Array<{ label: string; depth: number }> = [];
  const walk = (list: TemplateNode[], depth: number) => { for (const x of list) { out.push({ label: x.label, depth }); if (x.children) walk(x.children, depth + 1); } };
  walk(t.nodes, 0);
  return out;
}

/**
 * What a brand-new space's Home offers as its first step (decisions §۵۹, research: Hoosha and Notion open on starting points, not a
 * blank page): one example sentence that fits THIS template, and the template's first sections as places to write the first thought.
 * Static text written by us, never generated; a section she already deleted is not offered, one she renamed is offered by HER name.
 */
const FIRST_EXAMPLE: Record<string, string> = {
  personal: '«به پنی‌سیلین حساسیت دارم» یا «تا آخر سال برای سفر پس‌انداز می‌کنم»',
  health: '«روزی یک قرص لووتیروکسین ۵۰، ناشتا» یا «به پنی‌سیلین حساسیت دارم»',
  money: '«اجاره هر ماه پنجم واریز می‌شود» یا «بیمهٔ ماشین اسفند تمدید می‌شود»',
  default: '«مشتری اصلی ما تیم‌های ۵ تا ۱۵ نفره‌اند» یا «تخفیف بیش از ۲۰ درصد نمی‌دهیم»',
  services: '«هر بسته دو دور بازبینی دارد» یا «پیام مشتری تا یک روز کاری جواب می‌گیرد»',
  insta_shop: '«ارسال با پست پیشتاز است» یا «سفارش سفارشی تا ده روز قبل از مناسبت»',
  cohort_course: '«هر دوره حداکثر ۲۰ نفر» یا «جلسه‌ها پنجشنبه‌ها ساعت ۱۸ است»',
  project: '«پروژه تا پایان خرداد تمام می‌شود» یا «بودجه ۲۰۰ میلیون است»',
  thesis: '«پرسش اصلی: اثر دورکاری بر رضایت شغلی» یا «جلسهٔ بعد با استاد ۱۵ مهر است»',
  renovation: '«کاشی آشپزخانه طوسی مات است» یا «قسط دوم پیمانکار بعد از لوله‌کشی»',
  blank: '«جلسه‌های تیم سه‌شنبه‌هاست» یا «به پنی‌سیلین حساسیت دارم»',
};

export function firstSteps(purpose: WorkspacePurpose | undefined, templateId: string | undefined, nodeNames: Map<string, string>): { example: string; sections: Array<{ id: string; label: string }> } {
  const t = chooseStartTemplate(purpose, templateId);
  // one root with branches (the work trees): its branches are the places; a flat tree: its sections
  const level = t.nodes.length === 1 && t.nodes[0].children?.length ? t.nodes[0].children : t.nodes;
  return {
    example: FIRST_EXAMPLE[t.id] ?? FIRST_EXAMPLE.blank,
    sections: level.length > 1 ? level.filter((n) => nodeNames.has(n.key)).slice(0, 4).map((n) => ({ id: n.key, label: nodeNames.get(n.key) ?? n.label })) : [],
  };
}
