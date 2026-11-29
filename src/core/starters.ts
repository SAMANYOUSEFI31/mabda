/**
 * Start templates for four kinds of work, offered when a WORK space is made (src/core/spaceTemplates.ts). Each one is a tree
 * shaped for that kind of work plus, if she asks for them, grey examples. An example is a SAMPLE: «نمونه» in the UI, invisible
 * to every AI path and engine (repo.listObjects), until she writes her own over it. Texts are examples of the SHAPE of a good answer.
 *
 * Every example names a node key OF ITS OWN TEMPLATE, so it lands exactly where it belongs: the tree is brand new when they are
 * placed (no guessing at the ids of a tree she may have changed; the old «اسکلت شروع» did, decisions §۵۸). The root key is
 * `business` and the keys `brand`, `content`, `product`, `offer` mean what they mean in the default work tree, so the workflow
 * and quick-start hints that name them still find their place.
 */

import type { ContextType } from '../types';
import { TEMPLATE_SCHEMA } from './startTemplate';
import type { StartTemplate, TemplateNode, TemplateSample } from './startTemplate';

const s = (type: ContextType, nodeId: string, title: string, content: string, slotKey?: string, facets?: string[]): TemplateSample => ({ type, node: nodeId, title, content: `مثال: ${content}`, ...(slotKey ? { slotKey } : {}), ...(facets ? { facets } : {}) });
const n = (key: string, label: string, description: string, children?: TemplateNode[]): TemplateNode => ({ key, label, description, ...(children ? { children } : {}) });

/** the examples for the default work tree («کسب‌وکار محصولی», specs.ts DEFAULT_START): its nodes, these samples */
export const PRODUCT_SAMPLES: TemplateSample[] = [
  s('Fact', 'business', 'حوزهٔ محصول', 'اپلیکیشن مدیریت وظیفه برای تیم‌های دورکار.', 'domain_field'),
  s('Decision', 'business', 'مخاطب اصلی', 'مدیر تیم‌های ۵ تا ۱۵ نفره در شرکت‌های نرم‌افزاری.', 'target_audience', ['مخاطب اصلی']),
  s('Fact', 'business', 'مسئلهٔ مخاطب', 'پیگیری کارها در چند ابزار پراکنده است و جلسهٔ هماهنگی زیاد.', 'core_problem'),
  s('Decision', 'product', 'وعدهٔ اصلی', 'یک جا ببین کی چه کاری را تا کجا برده، بدون جلسه.', 'core_promise'),
  s('Decision', 'offer', 'مدل قیمت', 'رایگان تا ۵ نفر، بعد از آن ماهانه برای هر عضو.', 'price_point'),
  s('Constraint', 'product', 'حریم خصوصی', 'داده‌ها فقط روی سرور داخل کشور نگه‌داری می‌شود.'),
  s('Decision', 'content', 'کانال اصلی', 'وبلاگ آموزشی و جامعهٔ مدیران محصول.', 'launch_channel'),
  s('Fact', 'brand', 'لحن', 'ساده، بدون اصطلاح فنی غیرضروری.', 'voice_dimensions'),
];

export const WORK_KIND_STARTS: StartTemplate[] = [
  {
    id: 'services', title: 'خدمات و مشاوره', description: 'کار پروژه‌ای یا مشاوره برای مشتری‌های مشخص.', schema: TEMPLATE_SCHEMA, version: 2,
    nodes: [n('business', 'کسب‌وکار', 'حوزهٔ کار، مشتری ایدئال و این‌که کی سراغت می‌آید', [
      n('packages', 'بسته‌های خدمت', 'بسته‌ها، حد تغییرات و قیمت'),
      n('delivery', 'روند کار با مشتری', 'شروع، تحویل، زمان پاسخ و قرارها'),
      n('brand', 'برند و اعتماد', 'لحن، نمونه‌کار و مدرک اعتماد'),
      n('content', 'جذب مشتری', 'کانال‌ها و محتوایی که مشتری را می‌آورد'),
    ])],
    samples: [
      s('Fact', 'business', 'حوزهٔ خدمت', 'طراحی و اجرای کمپین محتوا برای کسب‌وکارهای کوچک.', 'domain_field'),
      s('Decision', 'business', 'مشتری ایدئال', 'صاحب کسب‌وکار ۵ تا ۲۰ نفره که تیم بازاریابی ندارد.', 'target_audience', ['مخاطب اصلی']),
      s('Fact', 'business', 'جرقهٔ خرید', 'وقتی فروش ماه‌به‌ماه بالا و پایین می‌شود و کسی مسئول بازاریابی نیست.', 'buying_trigger'),
      s('Decision', 'packages', 'بسته‌های خدمت', 'سه بسته: پایه، رشد، شریک؛ هرکدام با خروجی ماهانهٔ مشخص.', 'core_promise'),
      s('Constraint', 'packages', 'حد تغییرات', 'دو دور بازبینی در هر خروجی؛ بیشتر از آن جداگانه حساب می‌شود.'),
      s('Decision', 'packages', 'قیمت', 'ماهانه و بدون قرارداد بلندمدت.', 'price_point'),
      s('Constraint', 'delivery', 'زمان پاسخ', 'پاسخ به پیام مشتری حداکثر ظرف یک روز کاری.', 'response_time'),
      s('Fact', 'brand', 'مدرک اعتماد', 'سه مشتری فعال با نتیجهٔ قابل‌ذکر.', 'social_proof'),
    ],
  },
  {
    id: 'insta_shop', title: 'فروشگاه آنلاین', description: 'فروش مستقیم از صفحه یا سایت، با ارسال پستی.', schema: TEMPLATE_SCHEMA, version: 2,
    nodes: [n('business', 'فروشگاه', 'چه می‌فروشی و به چه کسی', [
      n('product', 'کالاها', 'کالاها، جنس، اندازه و موجودی'),
      n('offer', 'سفارش، ارسال و پرداخت', 'قیمت، ارسال، مرجوعی و سفارش سفارشی'),
      n('content', 'صفحه و محتوا', 'ستون‌های محتوا و آنچه در صفحه می‌گذاری'),
      n('brand', 'لحن و اعتماد', 'لحن، نظر مشتری‌ها و آنچه نباید گفت'),
    ])],
    samples: [
      s('Fact', 'business', 'حوزهٔ فروشگاه', 'لوازم دست‌ساز چوبی برای آشپزخانه.', 'domain_field'),
      s('Decision', 'business', 'مخاطب اصلی', 'خانم‌های ۲۵ تا ۴۰ ساله که برای خانهٔ جدید یا هدیه می‌خرند.', 'target_audience', ['مخاطب اصلی']),
      s('Decision', 'content', 'ستون‌های محتوا', 'پشت‌صحنهٔ ساخت، ایدهٔ استفاده، و نظر مشتری‌ها.', 'content_pillars'),
      s('Decision', 'offer', 'ارسال', 'ارسال با پست پیشتاز؛ هزینه با مشتری و بسته‌بندی رایگان.'),
      s('Constraint', 'offer', 'سفارش سفارشی', 'سفارش سفارشی فقط تا ۱۰ روز قبل از مناسبت.'),
      s('Constraint', 'product', 'پاسخ به پیام', 'پیام خصوصی حداکثر ظرف ۴ ساعت در ساعات کاری جواب داده می‌شود.', 'response_time'),
      s('Fact', 'brand', 'مدرک اعتماد', 'صد عکس از بسته‌های رسیده در هایلایت «مشتری‌ها».', 'social_proof'),
      s('Constraint', 'brand', 'لحن', 'گرم و خودمانی؛ بدون «تخفیف باورنکردنی».'),
    ],
  },
  {
    id: 'cohort_course', title: 'دوره و آموزش', description: 'آموزش گروهی با شروع و پایان مشخص و ظرفیت محدود.', schema: TEMPLATE_SCHEMA, version: 2,
    nodes: [n('business', 'دوره', 'حوزهٔ آموزش، مخاطب و مسئله‌اش', [
      n('offer', 'ساختار، ظرفیت و قیمت', 'جلسه‌ها، تمرین‌ها، ظرفیت و شرایط ثبت‌نام'),
      n('content', 'جذب و ثبت‌نام', 'کانال‌ها، وبینار و محتوای معرفی'),
      n('brand', 'لحن و وعده', 'لحن و آنچه وعده می‌دهی و نمی‌دهی'),
    ])],
    samples: [
      s('Fact', 'business', 'حوزهٔ آموزش', 'آموزش طراحی محصول به طراحان تازه‌کار.', 'domain_field'),
      s('Decision', 'business', 'مخاطب اصلی', 'طراحان با ۱ تا ۳ سال سابقه که می‌خواهند مسیر ارشد شوند.', 'target_audience', ['مخاطب اصلی']),
      s('Fact', 'business', 'مسئلهٔ مخاطب', 'نمونه‌کار دارند ولی نمی‌دانند چطور تصمیم طراحی را برای مدیر محصول توجیه کنند.', 'core_problem'),
      s('Decision', 'offer', 'ساختار دوره', 'هشت هفته، هفته‌ای یک جلسهٔ زنده و یک تمرین با بازخورد.', 'core_promise'),
      s('Constraint', 'offer', 'ظرفیت', 'هر دوره حداکثر ۲۰ نفر؛ بیشتر از آن بازخورد فردی ممکن نیست.'),
      s('Decision', 'offer', 'قیمت', 'یک قیمت ثابت برای کل دوره و پرداخت دو قسطی.', 'price_point'),
      s('Decision', 'content', 'کانال جذب', 'پست‌های آموزشی کوتاه در لینکدین و یک وبینار رایگان.', 'launch_channel'),
      s('Constraint', 'brand', 'لحن', 'صمیمی و عملی؛ بدون وعدهٔ «ارشد شدن در هشت هفته».'),
    ],
  },
];
