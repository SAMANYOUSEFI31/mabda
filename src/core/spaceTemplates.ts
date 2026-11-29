/**
 * The start templates a new space can begin from (decisions §۵۸). What the space is for (`WorkspacePurpose`) and which tree it starts
 * with are two choices: the kind picks WHICH templates are offered (a personal space is never offered a shop), the template picks the
 * tree. Every kind ends with «بدون قالب». The first template of a kind is its default, so the first-run screen can start in one tap.
 *
 * Templates are data in the one format of `startTemplate.ts`; the keys become the node ids of the brand-new space (`seedStartNodes`),
 * so the quick-start and workflow hints that name a key (`business`, `me`, `goal`, …) find their place when the key is there and fall
 * back to the default place when it is not. A grey example always names a key of ITS OWN template. Pure.
 */

import type { StartTemplate, TemplateNode } from './startTemplate';
import { TEMPLATE_SCHEMA } from './startTemplate';
import { BLANK_START, DEFAULT_START, PERSONAL_START, PROJECT_START, startTemplateFor } from './specs';
import type { WorkspacePurpose } from './specs';
import { PRODUCT_SAMPLES, WORK_KIND_STARTS } from './starters';

const n = (key: string, label: string, description: string): TemplateNode => ({ key, label, description });

const HEALTH_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'health', version: 1, title: 'سلامت و درمان', description: 'برای سلامت خودت یا یکی از خانواده.',
  nodes: [
    n('health', 'پرونده و آزمایش‌ها', 'تشخیص‌ها، جواب آزمایش‌ها و تاریخ‌هایشان'),
    n('meds', 'داروها و حساسیت‌ها', 'چه می‌خوری، چقدر، و به چه چیزی حساسیت داری'),
    n('doctors', 'پزشک‌ها و توصیه‌ها', 'چه کسی چه گفت و قرار بعدی کی است'),
    n('habits', 'عادت‌ها و هدف‌ها', 'خواب، ورزش، غذا و آنچه می‌خواهی عوض شود'),
  ],
  samples: [],
};

const MONEY_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'money', version: 1, title: 'مالی و قراردادها', description: 'برای پول خودت یا خانه.',
  nodes: [
    n('money', 'درآمد', 'از کجا و کی می‌رسد'),
    n('spending', 'هزینه‌ها و بودجه', 'هزینه‌های ثابت، قسط‌ها و سقف هر ماه'),
    n('contracts', 'قراردادها و بیمه', 'اجاره، بیمه و تمدیدها با تاریخشان'),
    n('plans', 'هدف‌ها و تصمیم‌های مالی', 'پس‌انداز، خرید بزرگ و آنچه تصمیم گرفته‌ای'),
  ],
  samples: [],
};

const THESIS_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'thesis', version: 1, title: 'پایان‌نامه و پژوهش', description: 'برای یک پژوهش با پرسش، منبع و یافته.',
  nodes: [
    n('goal', 'پرسش و هدف', 'پرسش پژوهش و این‌که کی تمام است'),
    n('sources', 'منابع و خوانده‌ها', 'آنچه خوانده‌ای و از هر کدام چه برداشتی'),
    n('method', 'روش', 'روش، داده و آنچه نباید کرد'),
    n('findings', 'یافته‌ها', 'آنچه تا امروز معلوم شده'),
    n('plan', 'برنامه و جلسه‌ها', 'قدم‌ها، مهلت‌ها و قرارهای جلسه با استاد'),
  ],
  samples: [],
};

const BUILD_START: StartTemplate = {
  schema: TEMPLATE_SCHEMA, id: 'renovation', version: 1, title: 'ساخت و بازسازی', description: 'برای بازسازی خانه، اسباب‌کشی یا یک ساخت.',
  nodes: [
    n('goal', 'هدف و بودجه', 'چه می‌خواهی، تا کی و با چه بودجه‌ای'),
    n('people', 'پیمانکارها و آدم‌ها', 'چه کسی چه کاری را با چه قراری انجام می‌دهد'),
    n('decisions', 'انتخاب‌ها', 'مصالح، رنگ‌ها و آنچه انتخاب شد و چرا'),
    n('plan', 'زمان‌بندی و پرداخت‌ها', 'مرحله‌ها، تاریخ‌ها و پرداخت هر مرحله'),
  ],
  samples: [],
};

/** the default work tree, offered as «کسب‌وکار محصولی» with its own examples */
const PRODUCT_START: StartTemplate = { ...DEFAULT_START, title: 'کسب‌وکار محصولی', description: 'محصول نرم‌افزاری یا فیزیکی با قیمت و نسخه‌های مشخص.', samples: PRODUCT_SAMPLES };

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

/** the branches a template makes, as plain rows for a preview: name and depth, in reading order */
export function templatePreview(t: StartTemplate): Array<{ label: string; depth: number }> {
  const out: Array<{ label: string; depth: number }> = [];
  const walk = (list: TemplateNode[], depth: number) => { for (const x of list) { out.push({ label: x.label, depth }); if (x.children) walk(x.children, depth + 1); } };
  walk(t.nodes, 0);
  return out;
}
