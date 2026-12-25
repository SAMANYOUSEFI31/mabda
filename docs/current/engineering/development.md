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
| `bun run typecheck` · `bun run test` · `bun run build` | سه دروازهٔ هر تحویل؛ هر سه سبز. build اول تازگی توکن‌ها و `check:design` را می‌سنجد |
| `bun run bench` | سنجهٔ حدس‌ها؛ حتی یک «غلط» رد است (`docs/current/engineering/bench.md`) |
| `bun run test:guards` | نگهبان‌های رفتار رابط در مرورگر واقعی |
| `bun run tokens` | ساختن CSS و تم از توکن‌ها |
| `bun run screens` | تصویر ۳۹۰ و ۱۲۸۰، روشن و تیره، با ممیزی خودکار (`docs/current/operations/screens.md`) |
| `bun run docs:pack` | سندهای جاری در یک فایل برای یک AI دیگر، در دو اندازه: هسته و کامل |

CI (`.github/workflows/check.yml`) سه دروازه، `bench` و `test:guards` را روی هر PR اجرا می‌کند و تست‌ها را روی Postgres هم تکرار می‌کند. تست‌ها با `node:test` نوشته و با `tsx` اجرا می‌شوند.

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
