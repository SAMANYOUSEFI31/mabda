# نقشهٔ سندها

از این‌جا شروع کن: پرسشت را پیدا کن، همان یک سند را بخوان. **همهٔ سندها همین‌جا، در `docs/`، زندگی می‌کنند**؛ `README.md` در ریشه فقط به این‌جا ارجاع می‌دهد، و `CLAUDE.md` آنچه را هر جلسهٔ Claude Code باید بداند از همین سندها تکرار می‌کند، نه چیزی که فقط آن‌جا باشد.

- **خواندن در گوشی:** همین صفحه در GitHub، راست‌به‌چپ و با پیوند به هر سند.
- **دادن به یک AI دیگر:** [هستهٔ سندها](https://github.com/SAMANYOUSEFI31/mabda/releases/download/docs-latest/mabda-core.md) برای مشورت دربارهٔ محصول، یا [همهٔ سندهای جاری](https://github.com/SAMANYOUSEFI31/mabda/releases/download/docs-latest/mabda-docs.md) برای کار با جزئیات. هر دو با هر تغییر `docs/` روی `main` از همین سندها ساخته می‌شوند (`scripts/docs-pack.ts`) و ویرایش نمی‌شوند.

هر سند یک وضعیت دارد:

- **جاری:** می‌گوید امروز چه هست یا چه قاعده‌ای برقرار است. PRی که آن را نادرست می‌کند، در همان PR درستش می‌کند.
- **دفتر:** ردیف‌های تاریخ‌دار. ردیف تازه افزوده می‌شود؛ ردیف قدیم پاک نمی‌شود، «عوض شد، ببین §…» می‌گیرد.
- **سابقه:** کار تمام‌شده یا نقشهٔ اجراشده. دلیل قدیم را نگه می‌دارد، وضع امروز را نمی‌گوید و به‌روز نمی‌شود. جایش فقط `docs/archive/` است، با همان مسیر پیشین (`ux/brief.md` شد `archive/ux/brief.md`).

`scripts/docs.test.ts` در CI نگه می‌دارد: هر سند در این جدول هست، هر پیوند، مسیر فایل و نام تابعی درست است، هر `§` در دفتر تصمیم وجود دارد، هر تصمیم یک فایل و یک ردیف فهرست دارد، نام مقصدهای اصلی با خود برنامه یکی است، و هر رویداد آزمون در سندش آمده. معنای جمله‌ها را هیچ آزمونی نمی‌سنجد؛ آن با نویسنده و بازبین همان PR است. سند تازه بیرون از `docs/` هم رد می‌شود.

## چه عوض شد، کدام سند؟

| در این PR عوض شد | این سند هم عوض می‌شود |
| --- | --- |
| تصمیمی با بیش از یک راه، یا تصمیم صاحب محصول | فایل تازه در `decisions/` و ردیفش در `decisions/README.md`؛ اگر تصمیم قبلی را عوض می‌کند، نشانش زیر عنوان همان؛ اگر چیزی پارک یا رد شد `decisions/later.md` |
| نام، واژه یا برچسب رابط | `design-system/content.md` و هر سند جاری که نام قدیم را دارد (`grep`) |
| مقصد، منو یا میان‌بر | `design-system/navigation.md` |
| جزء، الگو، آیکن، رنگ یا حرکت | سند همان موضوع در `design-system/` |
| جدول، ستون، نوع یا رابطهٔ داده | `spine.md` و `architecture.md`. **پیش از کد:** آیا اصلاً نوع تازه است: `architecture.md` §۱۰؛ روش عوض کردن دادهٔ ذخیره‌شده: §۱۲ (نوع تازه: بند ۵ب) |
| حدس، هشدار یا موتور | `engines.md` |
| بایگانی و حذف | `removal.md` |
| متغیر محیطی، پشتیبان یا استقرار | `deploy.md` و `.env.example` |
| ورود، جدایی افراد، نگه‌داری داده، یا سرویس بیرونی تازه | `security.md` |
| مقصد یا کار اصلی تازه، یا چیزی که دیگر نیست | `product.md` |
| دستور، دروازهٔ CI یا قاعدهٔ کد | `development.md` و همان بخش در `CLAUDE.md` |
| رویداد یا شاخص آزمون | `test-data.md` |
| درس تازه (از ایراد، آزمون کاربر یا ممیزی) | ریشه و شاهدش در `decisions/roots.md`؛ اگر در هر محصولی درست است، قاعده‌اش در `knowledge/universal/` |

**پیش از هر PR سه گام:**

1. نام، عدد یا قاعده‌ای را که عوض کردی در سندها `grep` کن (`git grep -n 'واژه یا ثابت' -- '*.md'`) و هر سند جاریِ نادرست را درست کن.
2. اگر سند چیزی را تکرار کرده که کد خودش می‌گوید (عدد، فرمول، فهرست)، تکرار را بردار و به نام ثابت در کد ارجاع بده.
3. در متن PR بنویس کدام سند عوض شد، یا چرا هیچ‌کدام.

رفع باگی که رفتار نوشته‌شده را عوض نمی‌کند سند نمی‌خواهد.

## قاعده و محصول

| سند | پرسشی که جواب می‌دهد | وضعیت |
| --- | --- | --- |
| [product.md](product.md) | مبدأ چیست، امروز چه می‌کند و چه نیست؟ | جاری |
| [rules.md](rules.md) | قاعده‌های ثابت چیست و کدام مقدم است؟ | جاری |
| [product-scope.md](product-scope.md) | آیا این قابلیت در محصول جا دارد؟ | جاری |
| [ux/audience.md](ux/audience.md) | محصول برای کیست؟ | جاری |
| [ux/identity.md](ux/identity.md) | هویت مبدأ چیست؟ | جاری |
| [design-principles.md](design-principles.md) | هر تغییر رابط چه استانداردی دارد؟ | جاری |
| [decisions/README.md](decisions/README.md) | چه تصمیمی گرفته شد، چرا، و چه رد شد؟ | دفتر |
| [later.md](decisions/later.md) | چه چیزی پارک، باز یا رد شده است؟ | دفتر |
| [decisions/taste-review.md](decisions/taste-review.md) | کدام انتخاب‌ها سلیقه‌ای‌اند و منتظر صاحب محصول؟ | دفتر |
| [decisions/roots.md](decisions/roots.md) | ریشهٔ ایرادهای گذشته چه بود و چطور وارسی می‌شود؟ | دفتر |

## ساخت و کد

| سند | پرسشی که جواب می‌دهد | وضعیت |
| --- | --- | --- |
| [development.md](development.md) | چطور اجرا کنم، چه باید سبز باشد، و کد چه قاعده‌هایی دارد؟ | جاری |
| [architecture.md](architecture.md) | هر چیز چه جنسی است و کجای کد؟ | جاری |
| [spine.md](spine.md) | مفهوم‌های مدل داده و ناورداهایشان چیست؟ | جاری |
| [engines.md](engines.md) | هر موتور و حدس چه ادعایی حق دارد؟ | جاری |
| [removal.md](removal.md) | بایگانی و حذف چه می‌کنند؟ | جاری |
| [ai-architecture.md](ai-architecture.md) | کد AI، بسته‌ها و درخواست کجاست؟ | جاری |
| [intelligence-providers.md](intelligence-providers.md) | قالب درخواست و پاسخ لیارا چیست؟ | جاری |
| [canvas-design.md](canvas-design.md) | بوم چه اصل‌هایی دارد؟ | جاری |

## رابط

| سند | پرسشی که جواب می‌دهد | وضعیت |
| --- | --- | --- |
| [design-system/README.md](design-system/README.md) | هر جزء، توکن، متن و الگو چطور است؟ (فهرست فایل‌های پوشه همان‌جا) | جاری |
| [ux/meaning-map.md](ux/meaning-map.md) | هر نشانهٔ دیداری چه معنایی دارد؟ | جاری |
| [ux/interaction-grammar.md](ux/interaction-grammar.md) | افزودن، ویرایش، تأیید و حذف چه گرامری دارند؟ | جاری |
| [screens/states.md](screens/states.md) | پنج حالت هر نما چیست؟ | جاری |
| [screens/README.md](screens/README.md) | تصویرها کجا هستند؟ | جاری |

## اجرا و آزمون

| سند | پرسشی که جواب می‌دهد | وضعیت |
| --- | --- | --- |
| [security.md](security.md) | چه کسی وارد می‌شود و چه می‌بیند؛ داده کجاست، تا کی، و حذف چه می‌کند؟ | جاری |
| [deploy.md](deploy.md) | چطور مستقر، پشتیبان‌گیری و بازیابی کنم؟ | جاری |
| [test-data.md](test-data.md) | از آزمون کاربران چه ثبت می‌شود؟ | جاری |
| [beta-manual-tests.md](beta-manual-tests.md) | چه چیزی را باید روی دستگاه واقعی آزمود؟ | جاری |
| [bench.md](bench.md) | حدس‌ها و الگوریتم‌ها چطور سنجیده می‌شوند؟ | جاری |
| [eval-audio.md](eval-audio.md) | نمونهٔ صوتی برای آزمون گفتار به متن چطور آماده می‌شود؟ | جاری |
| [life-sample.md](life-sample.md) | نمونهٔ «زندگی من» چطور ساخته می‌شود؟ | جاری |

## دانش قابل‌حمل

| سند | پرسشی که جواب می‌دهد | وضعیت |
| --- | --- | --- |
| [knowledge/README.md](knowledge/README.md) | از ساخت مبدأ چه یاد گرفتیم؟ (`universal/` برای هر پروژه) | جاری |
| [knowledge/universal/principles.md](knowledge/universal/principles.md) | اصل‌ها | جاری |
| [knowledge/universal/patterns.md](knowledge/universal/patterns.md) | الگو و ضدالگو | جاری |
| [knowledge/universal/checklists.md](knowledge/universal/checklists.md) | دروازه‌های ۰ تا ۱۰ هر حدس و چک‌لیست‌های دیگر | جاری |
| [knowledge/universal/playbooks.md](knowledge/universal/playbooks.md) | دستورالعمل گام‌به‌گام | جاری |
| [knowledge/universal/templates.md](knowledge/universal/templates.md) | قالب سندها | جاری |
| [knowledge/universal/field-kit.md](knowledge/universal/field-kit.md) | جعبهٔ آزمون میدانی | جاری |
| [knowledge/universal/project-starter.md](knowledge/universal/project-starter.md) | شروع پروژهٔ تازه | جاری |

## سابقه (`docs/archive/`)

سندی که کارش تمام شد در همان PR به این‌جا می‌آید. تنها ویرایش مجاز، درست کردن پیوند است.

| سند | چه بود | وضعیت |
| --- | --- | --- |
| [PRD.md](archive/PRD.md) | PRD پایهٔ MVP | سابقه |
| [decisions-v3.1.md](archive/decisions-v3.1.md) | تصمیم‌های v3.1 | سابقه |
| [ui-audit.md](archive/ui-audit.md) | راه‌های سنجیدهٔ رابط تا ۱۴۰۵/۰۹/۱۳؛ جایش را `decisions/` گرفت | سابقه |
| [spine-history.md](archive/spine-history.md) | ممیزی‌ها و مرحله‌های قدیم `spine.md` | سابقه |
| [removal-audit.md](archive/removal-audit.md) | ممیزی حذف، پیش از ساخت | سابقه |
| [audience-copy-list.md](archive/audience-copy-list.md) | متن‌هایی که از «کسب‌وکار» به شخصی و کاری رفتند | سابقه |
| [case-study.md](archive/case-study.md) | فضای نمونهٔ قهوه و گام‌های بررسی‌اش، پیش از آذر | سابقه |
| [product-scope-map.md](archive/product-scope-map.md) | نقشهٔ بازبینی پایش و خروجی‌ها | سابقه |
| [flows.md](archive/flows.md) | نقشهٔ جریان‌ها پیش و پس از تغییر آبان | سابقه |
| [jtbd.md](archive/jtbd.md) | کارهای کاربر و وضعیتشان در آبان | سابقه |
| [product-inspiration.md](archive/product-inspiration.md) | پژوهش محصول‌های دیگر | سابقه |
| [ux/brief.md](archive/ux/brief.md) | دستور کار مرحلهٔ طراحی | سابقه |
| [ux/identity-brief.md](archive/ux/identity-brief.md) | ورودی کار هویت | سابقه |
| [ux/audit-goals.md](archive/ux/audit-goals.md) | ممیزی هدف‌محور ۱۴۰۵/۰۸/۲۹ | سابقه |
| [ux/review-inbox.md](archive/ux/review-inbox.md) | نقدهای طراحی ۱۴۰۵/۰۸/۲۵ | سابقه |
| [ux/research/headers-trees-persian-type.md](archive/ux/research/headers-trees-persian-type.md) | پژوهش سربرگ، درخت و تایپ فارسی | سابقه |
| [ux/research/typing-commands.md](archive/ux/research/typing-commands.md) | پژوهش دستورهای نوشتاری | سابقه |
| [design-system/implementation-plan.md](archive/design-system/implementation-plan.md) | برنامهٔ اجرای سیستم طراحی، PR #51 (آبان ۱۴۰۵) | سابقه |
| [knowledge/lessons.md](archive/knowledge/lessons.md) | درس‌ها با شاهد، تا #185 | سابقه |
| [knowledge/timeline.md](archive/knowledge/timeline.md) | هشت دورهٔ ساخت، تا #185 | سابقه |
| [knowledge/decision-index.md](archive/knowledge/decision-index.md) | تصمیم‌ها بر اساس جنبه، تا #185 | سابقه |
| [knowledge/inventory.md](archive/knowledge/inventory.md) | شاخه‌ها و PRها در ۲۰۲۶-۱۲-۰۲ | سابقه |
| [knowledge/branches-removed.md](archive/knowledge/branches-removed.md) | شاخه‌های پاک‌شده و راه برگرداندنشان | سابقه |
