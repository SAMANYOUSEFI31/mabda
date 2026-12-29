# سندهای مبدأ

**همهٔ سندها همین‌جا، در `docs/`، زندگی می‌کنند** و پوشه می‌گوید هر سند چه وضعی دارد:

| پوشه | چه چیزی | چطور نگه داشته می‌شود |
| --- | --- | --- |
| [current/](current/README.md) | **کل محصول، همان‌طور که امروز هست.** از این‌جا شروع کن | PRی که سندی را نادرست می‌کند، در همان PR درستش می‌کند |
| [decisions/](decisions/README.md) | چرا این‌طور شد: تصمیم‌ها، پارک‌شده و ردشده‌ها، درس‌ها | ردیف تازه افزوده می‌شود؛ قدیم پاک نمی‌شود، «عوض شد، ببین §…» می‌گیرد |
| [knowledge/](knowledge/README.md) | درس‌هایی که در هر پروژه‌ای به کار می‌آیند | مثل سند جاری |
| `archive/` | کار تمام‌شده؛ دلیل قدیم را می‌گوید، نه وضع امروز | به‌روز نمی‌شود |

`docs/screens/` سند نیست: اسکریپت‌ها تصویرهایشان را آن‌جا می‌سازند.

- **دادن به یک AI دیگر:** خود پوشهٔ `docs/current/`، یا همان در یک فایل: [هستهٔ سندها](https://github.com/SAMANYOUSEFI31/mabda/releases/download/docs-latest/mabda-core.md) برای مشورت دربارهٔ محصول، و [همهٔ سندهای جاری](https://github.com/SAMANYOUSEFI31/mabda/releases/download/docs-latest/mabda-docs.md) برای کار با جزئیات. هر دو فایل فهرست تصمیم‌ها و ردشده‌ها را هم دارند، با هر تغییر `docs/` روی `main` ساخته می‌شوند (`scripts/docs-pack.ts`) و ویرایش نمی‌شوند.
- **خواندن در گوشی:** [current/README.md](current/README.md) در GitHub، راست‌به‌چپ و با پیوند به هر سند.
- **در ریشهٔ مخزن** فقط `README.md` هست که به این‌جا ارجاع می‌دهد، و `CLAUDE.md` که آنچه را هر جلسهٔ Claude Code باید بداند از همین سندها تکرار می‌کند، نه چیزی که فقط آن‌جا باشد.

`scripts/docs.test.ts` در CI نگه می‌دارد: هر سند در نقشه هست و در پوشهٔ درست، هر پیوند، مسیر فایل و نام تابعی درست است، هر `§` در دفتر تصمیم وجود دارد، هر تصمیم یک فایل و یک ردیف فهرست دارد، نام مقصدهای اصلی و سقف‌ها با خود برنامه یکی است، سند جریان‌ها بی نام کد خوانده می‌شود، و هر رویداد آزمون در سندش آمده. معنای جمله‌ها را هیچ آزمونی نمی‌سنجد؛ آن با نویسنده و بازبین همان PR است.

## چه عوض شد، کدام سند؟

مسیرها زیر `docs/current/`اند، جز `decisions/` و `knowledge/`.

| در این PR عوض شد | این سند هم عوض می‌شود |
| --- | --- |
| کاری که کاربر می‌کند، پاسخی که می‌گیرد، یا اثری که جای دیگر می‌گذارد | همان جریان در `flows/`؛ اثر بین بخش‌ها در `flows/effects.md` |
| تصمیمی با بیش از یک راه، یا تصمیم صاحب محصول | فایل تازه در `decisions/`؛ فهرست از خود فایل‌ها ساخته می‌شود؛ اگر تصمیم قبلی را عوض می‌کند، نشانش زیر عنوان همان؛ اگر چیزی پارک یا رد شد `decisions/later.md` |
| قاعده‌ای که چند جای محصول از آن پیروی می‌کنند | `product/domain-rules.md` |
| نام، واژه یا برچسب رابط | `design/system/content.md`، معنایش در `product/glossary.md`، و هر سند جاری که نام قدیم را دارد (`grep`) |
| مقصد، منو یا میان‌بر | `design/system/navigation.md` و `flows/README.md` |
| جزء، الگو، آیکن، رنگ یا حرکت | سند همان موضوع در `design/system/` |
| جدول، ستون، نوع یا رابطهٔ داده | `engineering/data-model.md` و `engineering/architecture.md`. **پیش از کد:** آیا اصلاً نوع تازه است: `architecture.md` §۱۰؛ روش عوض کردن دادهٔ ذخیره‌شده: §۱۲ (نوع تازه: بند ۵ب) |
| حدس، هشدار یا موتور | `engineering/engines.md` |
| بایگانی و حذف | `product/removal.md` |
| متغیر محیطی یا استقرار | `operations/deploy.md` و `.env.example` |
| پشتیبان و برگرداندن · درگاه پایگاه | `operations/backup-restore.md` · `operations/database-move.md` |
| ورود، جدایی افراد، نگه‌داری داده، یا سرویس بیرونی تازه | `operations/security.md` |
| مقصد یا کار اصلی تازه، یا چیزی که دیگر نیست | `product/product.md` |
| راهی که یک کار تکراری همه‌جا با آن انجام می‌شود | `engineering/patterns.md` |
| تکه‌های سیستم، جهت لایه‌ها، یا انتخابی با بها و شرط بازبینی | `engineering/system-design.md` |
| چیزی که ثابت شد، نقض شد، یا دیگر آزمون ندارد | `guarantees.md` |
| دستور، دروازهٔ CI یا قاعدهٔ کد | `engineering/development.md` و همان بخش در `CLAUDE.md` |
| رویداد یا شاخص آزمون | `operations/test-data.md` |
| درس تازه (از ایراد، آزمون کاربر یا ممیزی) | ریشه و شاهدش در `decisions/roots.md`؛ اگر در هر محصولی درست است، قاعده‌اش در `knowledge/universal/` |

**پیش از هر PR سه گام:**

1. نام، عدد یا قاعده‌ای را که عوض کردی در سندها `grep` کن (`git grep -n 'واژه یا ثابت' -- '*.md'`) و هر سند جاریِ نادرست را درست کن.
2. اگر سند چیزی را تکرار کرده که کد خودش می‌گوید (عدد، فرمول، فهرست)، تکرار را بردار و به نام ثابت در کد ارجاع بده.
3. در متن PR بنویس کدام سند عوض شد، یا چرا هیچ‌کدام.

رفع باگی که رفتار نوشته‌شده را عوض نمی‌کند سند نمی‌خواهد.

## دفترها

| سند | پرسشی که جواب می‌دهد | وضعیت |
| --- | --- | --- |
| [decisions/README.md](decisions/README.md) | چه تصمیمی گرفته شد، چرا، و چه رد شد؟ | دفتر |
| [later.md](decisions/later.md) | چه چیزی پارک، باز یا رد شده است؟ | دفتر |
| [decisions/taste-review.md](decisions/taste-review.md) | کدام انتخاب‌ها سلیقه‌ای‌اند و منتظر صاحب محصول؟ | دفتر |
| [decisions/roots.md](decisions/roots.md) | ریشهٔ ایرادهای گذشته چه بود و چطور وارسی می‌شود؟ | دفتر |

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
| [spine-history.md](archive/spine-history.md) | ممیزی‌ها و مرحله‌های قدیم `spine.md` (امروز `data-model.md`) | سابقه |
| [architecture-history.md](archive/architecture-history.md) | پیشنهاد اولیهٔ معماری، تقسیم فایل‌های بزرگ و طبقه‌بندی یک ممیزی | سابقه |
| [release-gate-1405-09-13.md](archive/release-gate-1405-09-13.md) | دروازهٔ انتشار پس از ممیزی آذر | سابقه |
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
