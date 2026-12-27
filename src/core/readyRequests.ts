/**
 * «درخواست‌های آماده» (decisions §۸۰): for a new person the hardest part of «درخواست برای ابزار دیگر» is the empty line, «what do I
 * even ask?». A ready request is a request written by us: its kind, its line and its sections, all filled in the SAME request dialog
 * and all still visible and editable. It is not a fourth thing beside a saved request («درخواست‌های ذخیره‌شده») and an output: it is a saved
 * request that ships with the template the space was made from, so a shop is offered shop work and a health space health work.
 *
 * Each line ends with ASK_FIRST: when the space does not hold what the work needs, her own AI asks her first and gives her answers
 * back inside the answer template, so bringing the answer back («وارد کردن متن») is also how her first truths arrive. Nothing becomes
 * a truth here: the answer comes back as suggestions she confirms, placed only where the answer says (answerMapping's own rules).
 *
 * The sections are structure, never a guess (algorithm gates 3 and 8): a section is filled in only when the space still has the
 * template's own section, the same id AND the same name. One she renamed or deleted is left out, and with none left the request
 * reads the whole space, which is never wrong, only wider. Static text written by us, never generated. Pure.
 */

import type { TreeNode } from '../types';
import type { RequestKind } from './aiRequest';
import type { WorkspacePurpose } from './specs';
import type { TemplateNode } from './startTemplate';
import { chooseStartTemplate } from './spaceTemplates';
import { startTemplateFor } from './specs';
import { persianFold } from './persianFold';

export interface ReadyRequest {
  id: string;
  /** the name of what she gets (a noun: the label grammar's «ساختن چیزی») */
  title: string;
  /** one line: what comes back */
  gives: string;
  kind: RequestKind;
  /** the request line as it goes into the field (ASK_FIRST is added after it) */
  line: string;
  /** template keys of the sections it reads */
  sections: string[];
}

/** said at the end of every ready line: the request works in an empty space too, and her answers come back as knowledge */
export const ASK_FIRST = 'اگر چیزی که لازم است در اسناد نیست، اول تا پنج سؤال کوتاه از من بپرس؛ بعد از جوابم، پاسخ کامل را در قالب خواسته‌شده بده و آنچه در جواب‌هایم گفتم را هم طبق همان قالب جدا بنویس.';

const r = (id: string, title: string, gives: string, kind: RequestKind, line: string, sections: string[] = []): ReadyRequest => ({ id, title, gives, kind, line, sections });

/** per start template (spaceTemplates.ts ids); a template that is not here offers only the ones for every space */
export const READY_BY_TEMPLATE: Readonly<Record<string, readonly ReadyRequest[]>> = {
  default: [
    r('default_icp', 'پروفایل مشتری', 'یک صفحه: مشتری کیست، چه می‌خواهد و چه کسی مشتری نیست', 'draft', 'یک صفحه پروفایل مشتری ایدئال بنویس: چه کسی است، چه کاری می‌خواهد انجام شود، چه چیزی او را به خرید می‌رساند و چه کسی مشتری ما نیست.', ['business']),
    r('default_posts', 'سه پست معرفی', 'سه پست با قلاب در خط اول و دعوت به اقدام', 'draft', 'سه پست اینستاگرام برای معرفی محصول بنویس، هرکدام با یک قلاب در خط اول و یک دعوت به اقدام در آخر، با لحن ثبت‌شدهٔ برند.', ['brand', 'product']),
    r('default_price', 'سنجش قیمت', 'قیمت فعلی، سنجیده با خط قرمزها و مشتری', 'audit', 'قیمت‌گذاری فعلی را با خط قرمزها و آنچه از مشتری می‌دانیم بسنج و بگو کجا ریسک دارد.', ['offer']),
  ],
  services: [
    r('services_packages', 'معرفی بسته‌ها', 'متنی برای مشتری تازه: هر بسته چه می‌دهد و چه نه', 'draft', 'متن معرفی بسته‌های خدمت را برای فرستادن به مشتری تازه بنویس: هر بسته چه می‌دهد، برای چه کسی است و چه چیزی در آن نیست.', ['packages', 'brand']),
    r('services_proposal', 'پیشنهاد کار', 'یک صفحه: دامنه، مرحله‌ها، زمان و آنچه از مشتری لازم است', 'draft', 'یک پیشنهاد کار یک‌صفحه‌ای برای مشتری تازه بنویس: دامنهٔ کار، مرحله‌ها، زمان و آنچه از مشتری لازم است.', ['packages', 'delivery']),
    r('services_replies', 'پاسخ‌های آماده', 'جواب پرسش‌های پرتکرار مشتری', 'draft', 'برای پرسش‌های پرتکرار مشتری (قیمت، زمان تحویل، تعداد بازبینی) پاسخ آماده بنویس.', ['delivery', 'brand']),
  ],
  insta_shop: [
    r('shop_captions', 'کپشن کالا', 'کپشن سه کالای اصلی با ارسال و راه سفارش', 'draft', 'برای سه کالای اصلی کپشن اینستاگرام بنویس: ویژگی، قیمت یا راه پرسیدنش، ارسال و راه سفارش.', ['product', 'brand']),
    r('shop_dm', 'پاسخ دایرکت', 'جواب پنج پرسش پرتکرار دایرکت', 'draft', 'برای پنج پرسش پرتکرار دایرکت پاسخ آماده بنویس: قیمت، ارسال، پرداخت، مرجوعی و موجودی.', ['offer', 'brand']),
    r('shop_policy', 'قوانین فروشگاه', 'ارسال، پرداخت و مرجوعی، کوتاه برای هایلایت', 'draft', 'متن قوانین ارسال، پرداخت و مرجوعی را برای هایلایت صفحه بنویس، کوتاه و روشن.', ['offer']),
  ],
  cohort_course: [
    r('course_page', 'صفحهٔ ثبت‌نام', 'وعده، مخاطب، سرفصل‌ها، زمان، قیمت و ظرفیت', 'draft', 'متن صفحهٔ ثبت‌نام دوره را بنویس: وعده، برای چه کسی است، سرفصل‌ها، زمان، قیمت و ظرفیت.', ['offer', 'brand']),
    r('course_reminders', 'پیام یادآوری', 'سه پیام تا شروع دوره', 'draft', 'سه پیام یادآوری ثبت‌نام بنویس: یک هفته، سه روز و یک روز مانده به شروع دوره.', ['content', 'offer']),
    r('course_faq', 'پرسش‌های پرتکرار', 'پیش‌نیاز، ضبط جلسه‌ها، بازگشت وجه و گواهی', 'draft', 'پرسش‌های پرتکرار دوره را با جواب بنویس: پیش‌نیاز، ضبط جلسه‌ها، بازگشت وجه و گواهی.', ['offer']),
  ],
  project: [
    r('project_brief', 'خلاصهٔ پروژه', 'یک صفحه برای کسی که تازه به پروژه می‌آید', 'draft', 'یک خلاصهٔ یک‌صفحه‌ای پروژه برای کسی که تازه به آن می‌آید بنویس: هدف، دامنه، خط قرمزها، آدم‌ها و قدم بعدی.', ['goal', 'scope', 'people']),
    r('project_plan', 'برنامهٔ دو هفته', 'قدم‌های کوچک با مسئول و تاریخ', 'free', 'برنامهٔ دو هفتهٔ آینده را به قدم‌های کوچک با مسئول و تاریخ بشکن.', ['goal', 'plan']),
    r('project_risks', 'سنجش ریسک', 'سه ریسک مهم و راه کم کردنشان', 'audit', 'برنامه و تصمیم‌های فعلی را با خط قرمزها بسنج و سه ریسک مهم را با راه کم کردنشان بگو.', ['scope', 'decisions', 'plan']),
  ],
  thesis: [
    r('thesis_brief', 'خلاصهٔ پژوهش', 'یک صفحه برای جلسه با استاد', 'draft', 'یک خلاصهٔ یک‌صفحه‌ای از پژوهش برای جلسه با استاد بنویس: پرسش، روش، یافته‌ها تا امروز و پرسش‌های باز.', ['goal', 'method', 'findings']),
    r('thesis_report', 'گزارش پیشرفت', 'چه شد، چه ماند و کجا گیر است', 'draft', 'پیش‌نویس گزارش پیشرفت برای جلسهٔ بعد با استاد بنویس: چه شد، چه ماند و کجا گیر کرده‌ام.', ['plan', 'findings']),
    r('thesis_method', 'سنجش روش', 'روش، سنجیده با پرسش و خط قرمزهای پژوهش', 'audit', 'روش پژوهش را با پرسش اصلی و خط قرمزهای اخلاق پژوهش بسنج: کجا نمی‌خواند و چه چیزی کم است؟', ['method', 'goal']),
  ],
  renovation: [
    r('build_contractor', 'پیام به پیمانکار', 'کارهای این هفته، تاریخ تحویل و شرط قسط بعد', 'draft', 'پیامی به پیمانکار بنویس که کارهای این هفته، تاریخ تحویل و شرط پرداخت قسط بعد را روشن کند.', ['people', 'plan']),
    r('build_shopping', 'فهرست خرید', 'مصالح از روی انتخاب‌ها، با جای مقدار و قیمت', 'free', 'فهرست خرید مصالح را از انتخاب‌های ثبت‌شده بساز، با جای خالی برای مقدار و قیمت هر قلم.', ['decisions', 'goal']),
    r('build_budget', 'سنجش بودجه', 'پرداخت‌ها و برنامه، سنجیده با سقف بودجه', 'audit', 'پرداخت‌ها و برنامه را با سقف بودجه بسنج و بگو کجا احتمال زدن از بودجه هست.', ['goal', 'plan']),
  ],
  personal: [
    r('personal_week', 'برنامهٔ هفته', 'هفتهٔ آینده با کارهای مهم اول', 'free', 'برنامهٔ هفتهٔ آینده‌ام را با هدف‌ها و قرارهای ثبت‌شده بچین؛ کارهای مهم را اول بگذار.', ['me', 'plans']),
    r('personal_trip', 'برنامهٔ سفر', 'مسیر، هزینه و کارهای پیش از رفتن', 'free', 'برنامهٔ سفر بعدی‌ام را با بودجه و خط قرمزهایم بچین: مسیر، هزینه و آنچه باید پیش از رفتن انجام شود.', ['plans', 'money']),
    r('personal_decision', 'سنجیدن یک تصمیم', 'گزینه‌ها، سنجیده با آنچه از خودت ثبت کرده‌ای', 'decision', 'می‌خواهم دربارهٔ یک تصمیم شخصی فکر کنم؛ گزینه‌ها را با آنچه از من ثبت شده بسنج.', ['me']),
  ],
  health: [
    r('health_visit', 'خلاصه برای پزشک', 'تشخیص‌ها، داروها، حساسیت‌ها و آخرین آزمایش‌ها', 'draft', 'یک خلاصهٔ یک‌صفحه‌ای برای ویزیت بعدی بنویس: تشخیص‌ها، داروها با دوز، حساسیت‌ها و آخرین آزمایش‌ها. فقط آنچه ثبت شده را مرتب کن و توصیهٔ درمانی نده.', ['health', 'meds']),
    r('health_questions', 'پرسش‌های ویزیت', 'آنچه باید از پزشک بپرسی', 'draft', 'فهرست پرسش‌هایی را که باید در ویزیت بعدی از پزشک بپرسم، از آنچه ثبت شده بساز. توصیهٔ درمانی نده.', ['doctors', 'health']),
    r('health_habits', 'برنامهٔ عادت', 'یک ماه، با قدم‌های کوچک هفتگی', 'free', 'برای هدف‌های عادتم (خواب، ورزش، غذا) برنامهٔ یک‌ماهه با قدم‌های کوچک هفتگی بنویس.', ['habits']),
  ],
  money: [
    r('money_budget', 'بودجهٔ ماه', 'درآمد، هزینه‌های ثابت و سقف‌ها در یک جدول', 'free', 'بودجهٔ ماه بعد را از درآمد، هزینه‌های ثابت و سقف‌های ثبت‌شده در یک جدول بچین.', ['money', 'spending']),
    r('money_renewals', 'تقویم تمدیدها', 'تاریخ قراردادها و بیمه‌ها با کار پیش از هرکدام', 'free', 'تاریخ‌های مهم قراردادها و بیمه‌ها را به ترتیب زمان فهرست کن، با کاری که پیش از هر تاریخ باید انجام شود.', ['contracts']),
    r('money_purchase', 'سنجیدن خرید بزرگ', 'خرید، سنجیده با پس‌انداز و هدف‌های مالی', 'decision', 'یک خرید بزرگ را که در نظر دارم با پس‌انداز و هدف‌های مالی‌ام بسنج.', ['plans', 'spending']),
  ],
};

/** for every space, whatever its template */
export const READY_FOR_ALL: readonly ReadyRequest[] = [
  r('all_summary', 'جمع‌بندی وضع فعلی', 'چه می‌دانی، چه تصمیم گرفته‌ای و چه باز است', 'free', 'یک جمع‌بندی یک‌صفحه‌ای از وضع فعلی بنویس: چه می‌دانیم، چه تصمیم گرفته‌ایم و چه هنوز باز است.'),
  r('all_next', 'قدم‌های بعدی', 'سه قدم بعدی، هرکدام با دلیلش', 'free', 'از آنچه ثبت شده، سه قدم بعدی را پیشنهاد کن و برای هرکدام بگو بر کدام سند تکیه دارد.'),
  r('all_questions', 'پرسش‌های باز', 'پنج پرسش مهمی که هنوز جواب ندارد', 'free', 'از آنچه ثبت شده، پنج پرسش مهمی را پیدا کن که هنوز جواب ندارد و هرکدام را زیر Question بنویس.'),
];

/** the full line that goes into the request field */
export const readyLine = (x: Pick<ReadyRequest, 'line'>): string => `${x.line} ${ASK_FIRST}`;

export interface ReadyOffer extends ReadyRequest { scopeNodeIds: string[] }
/**
 * A group says what its requests are ABOUT, in the words she met when she made the space. «برای این فضا» read as «made from what I
 * wrote here», and nothing in a ready request is (decisions §۱۰۴): it comes with the template she picked. The general template of a
 * kind is called by the kind («کسب‌وکار», not «کسب‌وکار محصولی»): it also stands in for a space with no template.
 */
export interface ReadyGroup { id: 'space' | 'all'; title: string; items: ReadyOffer[] }

const KIND_WORDS: Readonly<Record<string, string>> = { default: 'کسب‌وکار', personal: 'زندگی روزمره', project: 'پروژه' };

const k = (s: string) => persianFold(s).replace(/\s+/g, ' ').trim();

/** the template's own sections, by key (any depth) */
function templateLabels(list: TemplateNode[], out = new Map<string, string>()): Map<string, string> {
  for (const n of list) { out.set(n.key, n.label); if (n.children) templateLabels(n.children, out); }
  return out;
}

/**
 * What a space is offered: its template's ready requests first, then the ones for every space. A section is filled in only while
 * the space still has the template's own section (same id, same name); see the header.
 */
export function readyRequestsFor(purpose: WorkspacePurpose | undefined, templateId: string | undefined, nodes: TreeNode[]): ReadyGroup[] {
  const t = chooseStartTemplate(purpose, templateId);
  const own = templateLabels(t.nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const resolve = (x: ReadyRequest): ReadyOffer => ({
    ...x,
    scopeNodeIds: x.sections.filter((key) => { const n = byId.get(key), label = own.get(key); return !!n && !!label && k(n.label) === k(label); }),
  });
  // a space made «بدون قالب» (or from a template with none of its own) is still offered the work of its KIND: a blank work space gets
  // the work ones. Its sections are the blank tree's, never the template's, so `resolve` fills none in and they read the whole space
  // (never wrong, only wider). Only a space of kind «دیگر» has no kind to go by: it gets the ones for every space
  const mine = (READY_BY_TEMPLATE[t.id] ?? READY_BY_TEMPLATE[startTemplateFor(purpose).id] ?? []).map(resolve);
  const about = READY_BY_TEMPLATE[t.id] ? KIND_WORDS[t.id] ?? t.title : KIND_WORDS[startTemplateFor(purpose).id];
  return [
    ...(mine.length ? [{ id: 'space' as const, title: `برای ${about}`, items: mine }] : []),
    { id: 'all' as const, title: 'برای هر موضوع', items: READY_FOR_ALL.map(resolve) },
  ];
}

/** one ready request by id, resolved for this space (the request dialog's «شروع از») */
export function readyRequestById(groups: ReadyGroup[], id: string): ReadyOffer | undefined {
  for (const g of groups) { const x = g.items.find((i) => i.id === id); if (x) return x; }
  return undefined;
}
