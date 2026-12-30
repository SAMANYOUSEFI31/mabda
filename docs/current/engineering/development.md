# ساخت: اجرا، آزمون و قاعده‌های کد

> آنچه در **هر** کار لازم است؛ جزئیات در سند همان موضوع. «اجرا و دستورها» و «قاعده‌های کد» عیناً در `CLAUDE.md` هم هست، چون Claude Code آن فایل را خودکار می‌خواند. هر تغییر در هر دو نوشته می‌شود؛ `scripts/docs.test.ts` یکی بودنشان را می‌سنجد.

## پیش از این کار، این را بخوان

| کار | سند |
| --- | --- |
| هر کار: قاعده‌ها و ترتیب تقدم؛ در تعارض ملاک است | `docs/current/rules.md` |
| افزودن یا بزرگ کردن قابلیت | `docs/current/product/product-scope.md` (پنج آزمون) و `docs/decisions/later.md` |
| مفهوم یا ماژول تازه | `docs/current/engineering/architecture.md` §۱۰ (آزمون جنس) |
| migration یا هر تغییر دادهٔ ذخیره‌شده | `docs/current/engineering/architecture.md` §۱۲ |
| حدس، هشدار یا موتور | `docs/current/engineering/engines.md` |
| هر تغییر رابط | `docs/current/design/design-principles.md` و `docs/current/design/system/README.md` |
| باز کردن دوبارهٔ یک تصمیم، یا انتخاب میان چند راه | `docs/decisions/README.md` |
| انتخاب سلیقه‌ای | `docs/decisions/taste-review.md`: همان‌جا ثبت می‌شود، نه به‌عنوان تصمیم |
| ورود، دادهٔ افراد یا گزارش | `docs/current/operations/security.md` |
| پیش از هر PR | `docs/README.md`: کدام سند باید همراه این تغییر عوض شود |

## اجرا و دستورها

Node 22 و Bun لازم است: `bun install` و بعد `bun run dev`. بی هیچ تنظیمی اپ یک‌نفره و بی ورود بالا می‌آید و داده در SQLite روی دیسک است؛ با `DATABASE_URL` همان کد روی Postgres می‌رود. متغیرها: `.env.example`؛ استقرار: `docs/current/operations/deploy.md`.

| دستور | کار |
| --- | --- |
| `bun run typecheck` · `bun run test` · `bun run build` | سه دروازهٔ هر تحویل؛ هر سه سبز. typecheck قاعدهٔ قلاب‌های React، مقدارِ هر بار تازهٔ Context و درخواستِ درون حلقه را هم می‌سنجد (`oxlint`) و نام یا متغیری را که هیچ‌جا خوانده نمی‌شود رد می‌کند؛ build اول تازگی توکن‌ها و `check:design` را می‌سنجد |
| `bun run bench` | سنجهٔ حدس‌ها؛ حتی یک «غلط» رد است (`docs/current/engineering/bench.md`) |
| `bun run test:guards` | نگهبان‌های رفتار رابط در مرورگر واقعی |
| `bun run tokens` | ساختن CSS و تم از توکن‌ها |
| `bun run screens` | تصویر ۳۹۰ و ۱۲۸۰، روشن و تیره، با ممیزی خودکار (`docs/current/operations/screens.md`) |
| `bun run docs:pack` | سندهای جاری در یک فایل برای یک AI دیگر، در دو اندازه: هسته و کامل |

CI (`.github/workflows/check.yml`) سه دروازه، `bench` و `test:guards` را روی هر PR اجرا می‌کند، تست‌ها را روی Postgres و نگهبان‌ها را در موتور سافاری هم تکرار می‌کند. تست‌ها با `node:test` نوشته و با `tsx` اجرا می‌شوند.

بسته‌های بیرونی جدا بررسی می‌شوند (`.github/workflows/dependencies.yml`): هر هفته، و روی PRی که خودشان را عوض می‌کند. اگر قرمز شد، `bun audit fix` و بعد همان سه دروازه.

## کدام آزمون نگهبان چیست

هر موتور در `src/core` و هر بخش سرور آزمون خودش را کنار خودش دارد (`نام.test.ts`). این جدول آزمون‌هایی است که **از جای دیگری قرمز می‌شوند**: چیزی را عوض کرده‌ای و آزمونی می‌شکند که نامش را نشنیده‌ای.

| چه عوض شد | چه قرمز می‌شود | یعنی |
| --- | --- | --- |
| مسیر `/api` | `server/db/routes.manifest.test.ts` | فهرست و ترتیب مسیرها قرارداد است؛ `routes.manifest.json` و ردیفش در `src/core/contract.ts` را همراهش عوض کن |
| هر دستور SQL | `server/db/userScope.test.ts` | بی شرط `user_id` است. برای درگاه پایگاه، آزمون‌ها را روی Postgres هم اجرا کن |
| جدول یا ستون دارای متن کاربر | `server/db/purgeTrace.test.ts` · `server/db/workspaceBackup.test.ts` | حذف دائمی ردی می‌گذارد، یا پشتیبان فضا آن را برنمی‌گرداند |
| ستون `…_id` تازه، یا هر حذف و جابه‌جایی | `server/db/links.test.ts` · همهٔ آزمون‌های سرور | پیوندی به چیزی می‌رسد که دیگر نیست. پیام: `an act leaves a link to nothing` |
| نوع مورد یا فهرست بسته | `server/db/kindsCompat.test.ts` · `src/core/kinds.test.ts` | نسخهٔ قدیمی‌ترِ باز، نوع تازه را نمی‌شناسد |
| حالت یک مورد (قدیمی، گذشته، پیشنهاد) | `src/core/oneState.test.ts` · `src/core/decisionPlace.test.ts` | دو جای برنامه دربارهٔ یک چیز دو حرف می‌زنند |
| حدس یا هشدار | `src/core/heuristicPrecision.test.ts` · `bun run bench` | یک «غلط» هم رد است ([bench.md](bench.md)) |
| متن یا نام دکمه | `src/ui/language.test.ts` · `src/ui/labelGrammar.test.ts` | واژهٔ ممنوع، یا فعل امری ([متن رابط](../design/system/content.md)) |
| توکن، رنگ یا فاصله | `src/ui/tokens.test.ts` · `check:design` در build | خروجی ساخته‌شده کهنه است (`bun run tokens`)، یا کنتراست یا مقدار خام |
| شنوندهٔ `window` یا `document` در یک جزء | `src/ui/listeners.test.ts` | پس از هر رسم دیر دوباره گذاشته می‌شود، پس فشارِ درست پس از تغییر، جواب صفحهٔ قبل را می‌گیرد |
| آیکن | `src/ui/iconMeaning.test.ts` | یک آیکن دو معنا گرفته |
| پنجره یا متن تازه در رابط | `src/ui/clarityPrivacy.test.ts` · `src/core/activity.test.ts` | متن کاربر ممکن است به ضبط یا رویداد برسد |
| چیدمان، فوکوس یا جریان یک صفحه | `bun run test:guards` | تصمیمی از دفتر عوض شده؛ پیام همان نگهبان می‌گوید کدام |
| ورودی (`import`) میان لایه‌ها | `scripts/layers.test.ts` | یک لایه از لایهٔ بالاتر می‌خواند، یا قاعده‌ای در `src/core` به شبکه، پایگاه یا صفحه دست می‌زند ([لایه‌ها](system-design.md#لایهها)) |
| سند، یا نامی که سندها می‌گویند | `scripts/docs.test.ts` | پیوند، نام تابع، جدول، واژه یا سقف با کد نمی‌خواند |

قرمز شدن یعنی «این قرارداد دارد عوض می‌شود»، نه «برگردان»: اگر عمدی است، اول دلیل و سندش، بعد آزمون.

- **یک آزمون تنها:** `npx tsx --test src/core/kinds.test.ts`.
- **نگهبان‌های مرورگر** Chromium می‌خواهند؛ اگر Playwright آن را پیدا نکرد، نشانی‌اش را در `CHROMIUM_PATH` بده. درگاه ۳۱۲۱ باید آزاد باشد. هر نگهبان حد زمان دارد (`scripts/limits.mjs`): آنچه منتظر چیزی بماند که هرگز نمی‌آید، با نام خودش قرمز می‌شود و بقیه اجرا می‌شوند. نگهبان به کاری که کاربر می‌کند تکیه کند، نه به نشانی درخواستش. CI آن‌ها را در دو نیمه کنار هم اجرا می‌کند (`PART=1` و `PART=2`)؛ بی `PART` همه اجرا می‌شوند و هیچ نیمه‌ای به دیگری تکیه ندارد.
- **روی Postgres:** `MABDA_TEST_DATABASE_URL` ([deploy.md](../operations/deploy.md)، «محلی»).

## قاعده‌های کد

1. رابط فارسی و راست‌به‌چپ است، و هر تغییرش در روشن و تیره دیده می‌شود (`useTheme`).
2. رابط فقط از `src/ui` و توکن‌های معنایی ساخته می‌شود: بی hex، پالت خام، مقدار دلخواه Tailwind یا `left/right`. `src/ui/tokens/generated/` دستی ویرایش نمی‌شود. در هر نما حداکثر یک دکمهٔ `primary`.
3. هیچ پاسخ ساختگی یا از پیش‌نوشتهٔ AI نشان داده نمی‌شود. خطا یعنی پیام روشن و «دوباره»، و نوشتهٔ کاربر سر جایش می‌ماند.
4. شناسهٔ مدل فقط در `server/ai/config/models.json` است (`cost.test.ts`).
5. هر عدد سقف فقط در `src/core/limits.ts` است و پیامش راهی از خود کاربر می‌دهد، نه خرید. پلن، قیمت، اعتبار یا «ارتقا» در کد و رابط نیست (`limits.test.ts`).
6. مصرف AI مدیریت‌شده فقط وقتی `MABDA_MANAGED_AI` روشن است دیده می‌شود (`useAiStatus`)، با سهمیه و هزینهٔ واقعی.
7. موتورهای `src/core` تست دارند.
8. نوع Constraint در رابط فقط «خط قرمز» است (`src/ui/bannedWords.json`).
9. عدد و تاریخ از `src/ui/format.ts` می‌آیند (`formatNumber`، `formatJalaliDate`، `toLatinDigits`).
10. کامیت‌ها کوچک‌اند و پیامشان می‌گوید چه و چرا.
