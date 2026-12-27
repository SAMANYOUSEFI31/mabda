# معماری AI (پیاده‌سازی فعلی)

مرجع تصمیم‌ها: `docs/decisions/later.md` (فریز AI مولد) و `docs/decisions/README.md`؛ ریشهٔ تاریخی: `docs/archive/decisions-v3.1.md`. این سند فقط می‌گوید کد کجاست و چطور کار می‌کند.

## جریان یک درخواست
```
UI ── previewPlan ──► /api/ai/plan ─► router(decision layer) ─► plan {pattern,tier,effort,band,maxTokens,confidence,reason}
UI: حالت اجرا و دلیلش (plan.reason)                       ← قبل از اجرا نمایش داده می‌شود
UI ── generate(plan) ► /api/ai/generate (NDJSON) ─► pipeline: single | cascade | critique ─► {blocks, markdown, usage, plan}
UI ── chat ─────────► /api/ai/chat     (NDJSON) ─► stream بلوک‌به‌بلوک ─► {blocks, markdown, usage, plan}
```
- هر خروجی بلوک‌های `{id,kind,markdown,proposal?}` است و Markdown ذخیره می‌شود. `Proposed` هرگز به‌عنوان واقعیت به مدل داده نمی‌شود، و آنچه از پاسخ به مبنا می‌رود پیش‌نویس `Proposed` است.
- هیچ پاسخ ساختگی یا متن جایگزین وجود ندارد. خطا = `AiError` با `{kind, message فارسی, retryable}`؛ UI پیام + «دوباره» نشان می‌دهد.
- نبود پیکربندی AI پلتفرم = پیام روشنِ در دسترس نبودن و امکان تلاش دوباره؛ UI هیچ جریان ثبت کلید ندارد.

## فایل‌ها (`server/ai/`)
| فایل | نقش |
| --- | --- |
| `config/models.json` | **تنها** جای شناسهٔ مدل، نگاشت effort→پارامتر provider، قیمت. کامنت انتخاب مدل‌ها آنجاست. |
| `providers/provider.ts`, `providers/gemini.ts` | رابط provider (generate / generateStructured / stream) و adapter با `@google/genai` |
| `session.ts` | فقط کلید پلتفرم؛ `MABDA_MANAGED_AI` قابلیت‌های مدیریت‌شده را کنترل می‌کند و `verifyModels` شناسه‌های config را با فهرست مدل‌های کلید پلتفرم می‌سنجد |
| `decision.ts` | لایهٔ تصمیم: `decide(state, questions[]) → {choice, probability}[]`؛ پیاده‌سازی با سطح cheap؛ جایگزینی با پیاده‌کردن `DecisionLayer` |
| `router.ts` | جدول قطعی + لایهٔ تصمیم. اطمینان < ۰٫۷ یا اهمیت زیاد = یک سطح بالاتر. sensitive و tierهای `requiresExplicitSelection` فقط با انتخاب صریح |
| `pipeline.ts` | single / cascade (ارتقا یک‌بار) / critique؛ validator با معیارهای پذیرش + گاردریل (Constraintهای Confirmed) |
| `context.ts` | پیشوند ثابت: system → Core → Confirmed (ترتیب = ترتیب واقعی درخت Workspace: `nodeRank` عمق‌اول و `order` هر سطح، بعد زمان و شناسه؛ هیچ شناسهٔ گره‌ای در کد نیست و گره‌های کاربر آخر نمی‌افتند؛ برچسب گره‌ها از خود Workspace می‌آید)؛ بخش متغیر: Proposed با برچسب «تأییدنشده» |
| `runner.ts` | اجرای مرحله‌ها، timeout با AbortController، ثبت usage واقعی و هزینه |
| `blocks.ts`, `schemas.ts` | JSON schema بلوک‌ها `{id,kind,markdown,proposal?}` و parser افزایشی برای streaming |
| `routes.ts` | `/api/ai/{status,plan,chat,generate}` |
| `decommission.ts` | حذف محدود فایل‌های vault کلید شخصیِ نسخه‌های قدیمی هنگام شروع سرور |
| `testing/` | **فقط تست**: `MockProvider` و `fakeGemini` (stand-in محلی برای e2e؛ خروجی‌اش خروجی مدل نیست) |

## Timeout
گفتگو ۳۰ ثانیه، خروجی ۱۲۰ ثانیه (`models.json → timeoutsMs`)، با `AbortController`؛ کلاینت ۵ ثانیه حاشیه می‌دهد تا خطای ساختاریافتهٔ سرور برنده شود.

## Ledger
هر مرحله (decision / draft / critique / revise / validate / upgrade / chat) جدا ثبت می‌شود: توکن ورودی/cache/خروجی/thinking از metadata پاسخ، هزینه از قیمت‌های config، و `plan` (سطح، effort، الگو، دلیل). ردیف‌های تازه payer flag ندارند؛ marker قدیمی ledger فقط برای محاسبهٔ درست هزینهٔ پلتفرم خوانده می‌شود.

## متغیرهای محیطی
`MABDA_MANAGED_AI` (پیش‌فرض خاموش) · `GEMINI_API_KEY` (کلید پلتفرم) · `MABDA_GEMINI_BASE_URL` (فقط آزمون محلی)

## آزمون
`bun run test` (router، cascade با provider ماک، هزینه، parser، ledger).
e2e محلی با stand-in: دستورها بالای `scripts/e2e-ai.mjs`.

## هنوز نیست
جایگزین (fallback) بین دو شرکت برای هر سطح، ضریب ۱٫۵/۲ طول خروجی در UI، حساب کاربری سمت سرور، اندازه‌گیری واقعی ضریب effort (Alpha). انتخاب provider/model توسط کاربر و کلید شخصی عمداً خارج از MVP است.


## لایهٔ هوش غیرمولد (`server/intelligence/`) — محور کناری، جدا از همهٔ بالا

AI مولد در این سند (`server/ai/`) فریز است. لایهٔ هوش چیز دیگری است: مدل‌های **غیرمولد** (embedding، rerank، قضاوت نوع‌دار، گفتار به متن) از لیارا برای «پیشنهاد»؛ هیچ‌چیز از `server/ai/` نمی‌خواند. معماری و جنس هر بخش (متخصص، نقش، دستورپخت، قابلیت): `docs/current/engineering/architecture.md` §۸ب؛ شکل درخواست/پاسخ لیارا: `docs/current/engineering/intelligence-providers.md`؛ آزمون کیفیت: `scripts/eval-intelligence/` و `docs/eval/`.

| فایل | نقش |
| --- | --- |
| `types.ts`, `errors.ts` | قرارداد متخصص‌ها (چهار رابط ارائه‌دهنده)، `IntelligenceError` |
| `config.ts`, `config/recipes.json` | بارگذاری و اعتبارسنجی؛ دستورپخت‌ها (فقط کلید مستعار مدل). نام مدل و قیمت: `server/ai/config/models.json → intelligence` |
| `providers/liara.ts` | پیاده‌سازی لیارا با `fetch` (یک BASE_URL و یک کلید) |
| `lexical.ts`, `chunker.ts`, `math.ts` | «قاعده‌ها» (بدون مدل): BM25، تکه‌کردن بر اساس ساختار صریح و سنجش توکن، ترکیب رتبه‌ای |
| `recipes.ts` | «مرتبط‌ها»، «این چیست؟»، «کجا برود؟»، «صدا را به متن» |
| `embeddingStore.ts`, `store.ts` | نگه‌داری embedding (شناسه + نسخهٔ متن)؛ پیشنهاد و واکنش کاربر (migration 25) |
| `callLog.ts` | لاگ هر فراخوانی: مدت، توکن/ثانیهٔ واقعی، هزینهٔ تخمینی، خطا |
| `testing/` | فقط تست: متخصص‌های ساختگی |

متغیرهای محیطی: `LIARA_BASE_URL`، `LIARA_API_KEY` (هر دو لازم؛ نبودشان = خاموش بی‌خطا).

## ذخیره‌سازی، نسخه و اصالت (v3.1)

- **پایگاه:** Postgres با `DATABASE_URL` (production)، وگرنه SQLite در `server/data/mabda.sqlite` (`MABDA_DB_PATH`)؛ مهاجرت‌های نسخه‌دار در `server/db/migrations.ts`؛ همهٔ جدول‌ها `user_id` و `workspace_id` دارند. فرانت فقط از `/api` می‌خواند (`src/services/dataApi.ts`)؛ دادهٔ localStorage قدیمی یک‌بار با `POST /api/bootstrap` وارد می‌شود.
- **نسخه:** `ContextObject.version` با ویرایش عنوان/متن/نوع زیاد می‌شود (تغییر وضعیت یا جابه‌جایی گره نه). `supersede` شمارهٔ نسخه را ادامه می‌دهد و رابطهٔ `supersedes` می‌سازد.
- **اصالت:** `GeneratedDeliverable.usedContext = [{id, version}]` دقیقاً همان چیزی است که در prompt تزریق شد (`injectedRefs` در `server/ai/context.ts`). برای خروجی‌ها = Contextهای مرتبط با گره هدف (زنجیرهٔ والدها) + همهٔ Constraintهای تأییدشده؛ برای گفتگو = همهٔ Contextهای محدودهٔ گفتگو.
- **اثر تغییر:** `src/core/impactEngine.ts` (`computeStaleAssets`, `newlyStale`).
- **گره‌ها:** قوانین در `src/core/nodeTree.ts`؛ هیچ گره‌ای قفل نیست (همه تغییر نام، جابه‌جایی و حذف می‌شوند؛ حذف گرهٔ پُر فقط با انتقال محتوا؛ آخرین ریشه حذف نمی‌شود). «جای پیش‌فرض» (`defaultNodeId`) = اولین ریشهٔ درخت، نه شناسهٔ ثابت. هدف تولید خروجی = کل Workspace (`'*'`). **یادداشت** هرگز تزریق نمی‌شود؛ «استخراج» فقط Proposed می‌سازد.
- **فایل:** `server/files/*` — txt/md/pdf/docx ≤ ۲۵MB، پردازش یک‌بارِ cheap (`AiService.extract`)، قطعه‌های ~۸۰۰ توکنی، بازیابی BM25 (`src/core/retrieval.ts`) فقط از فایل‌های `ready` و در بودجهٔ ۳۰۰۰ توکن؛ سهمیهٔ ماهانهٔ توکن برای همه یکسان (`LIMITS.fileTokensPerMonth`)؛ بیش از آن پردازش تا ماه بعد صبر می‌کند (`fileQuotaCheck`)، نه اعتبار و نه خرید.
- **سناریوی کامل:** `node scripts/scenario-impact.mjs` (سرور واقعی + stand-in Gemini) → `docs/screens/impact-*.png`.


## محتوای بیرونی: بستهٔ Context و واردکردن پاسخ

- اتصال مستقیم و مسیر MCP در MVP وجود ندارد. برای AI بیرونی، کاربر بستهٔ Context را کپی می‌کند و پاسخ را خودش وارد می‌کند.
- **صندوق پیشنهادها** = همهٔ Objectهای `Proposed` با `source`؛ تأیید = تغییر وضعیت به Confirmed (تنها راه تبدیل پیشنهاد AI به واقعیت)، رد = Archived.
- **بستهٔ Context** (`src/core/contextPack.ts`): Markdown فشرده؛ سرور می‌سازد و `context_packs` را با refs (id+version) ذخیره می‌کند تا پاسخ چسبانده‌شده اصالت داشته باشد. نشانگر `<!-- mabda-pack:ID -->` بالای بسته است.
- **وارد کردن پاسخ** (`src/core/answerParser.ts`): اول سرتیترهای سطح دو (رایگان)، بعد `AiService.parseExternal` (cheap)، بعد یک بلوک خام؛ هرگز ساختار ساختگی. محتوای بیرونی تا تأیید کاربر واقعیت نیست.
- سناریوی قابل اجرا: `scripts/scenario-paste.mjs`.
- **سازگاری تاریخی:** migration v22 همهٔ tokenهای قدیمی را باطل می‌کند و رکوردهایشان را نگه می‌دارد. منشأهای `mcp` ذخیره‌شده همچنان به‌عنوان منشأ تاریخی خوانده می‌شوند؛ هیچ route یا UI برای ساخت/مدیریت آن‌ها فعال نیست. فایل‌های vault کلید شخصی با شروع سرور پاک می‌شوند.


## Change، گراف تصمیم و Asset

- **`context_changes`** (migration v9): هر مسیر تغییر Object در `server/db/repo.ts` در همان تراکنش یک Change می‌نویسد؛ actor از `source` استنباط می‌شود (گفتگو/مربی/ورود یا یک برچسب تاریخی)، وگرنه کاربر. `reason` فقط در Change است و به هیچ prompt یا بستهٔ Context نمی‌رود. رکوردهای قدیمی از `context_object_versions` بازسازی و «[دلیل جایگزینی: …]» از متن‌ها جدا شد (migration مستقل از `src/core`).
- **`ContextType`** پنج نوع مبناست (`src/core/kinds.ts`) و Asset یکی از آن‌ها نیست (migration v8: Asset قدیمی → Fact). «پیشنهاد دانش از این خروجی» از `AiService.extract` Proposed با `provenance: Asset Derived` و نقل تأییدشده می‌سازد.
- **`src/core/decisionGraph.ts`**: لایه‌ها/دستهٔ همزمان (SCC)/وابسته‌های تراگذری/`needsReview` (مشتق از Changeها؛ مبنا = آخرین نوشتن یا بازبینی خود مورد). `impactEngine` با دلیل `dependency_changed` فقط تغییرهایی را می‌شمرد که **بعد از ساخت دارایی** رخ داده‌اند (بازسازی آن را تسویه می‌کند).
- مسیر/اعتبارسنج/اعتبار AI در این تغییر دست نخورده است.

## «تفاوت»، ترتیب تصمیم‌ها و نقشه

- **تفاوت (قبل/بعد):** `src/core/textDiff.ts` (کلمه‌به‌کلمه، سازگار با نیم‌فاصله و متن دوجهته) → `BeforeAfter`. زبانهٔ «تاریخچه» در جزئیات Object، صندوق پیشنهادها (هر پیشنهاد یک «تغییر پیشنهادی»: `proposalContext` مورد قابل‌جایگزینی یا موارد مرتبط را پیدا می‌کند؛ پذیرش/ردّ/جایگزینی هرکدام یک Change با «دلیل» اختیاری می‌نویسد) و «چه چیزی عوض شد» (`changeDigest`، از جدول Change، گروه‌بندی عامل).
- **ترتیب** (در «پیشنهادها»ی خانه و «فکرهای باز»، `decisionOrder.decisionRuns`: هر زنجیره جدا): `decisionGraph.waitingDecisions` (آمادهٔ تصمیم / بلاک‌شده / همزمان) و `flipFlops` (تصمیمی که ≥۳ بار جایگزین شده؛ هشدار نرم).
- **نقشه** (`mapModel.ts` خالص؛ امروز بوم `src/components/canvas/ContextCanvas.tsx` آن را می‌کشد): کتابخانهٔ آماده استفاده نشد. `@xyflow/react` (MIT، حدود ۱٫۲MB بسته) جهت RTL ندارد، CSS پیش‌فرضش رنگ و left/right فیزیکی دارد و بدون مجازی‌سازی سنگین است؛ `dagre` (MIT) برای ۸۰۰۰ گره در مرورگر کند است و `elkjs` مجوز EPL/GPL دارد. به‌جای آن: چیدمان لایه‌ایِ خودمان (SCC + طولانی‌ترین مسیر، ترتیب سطرها بر اساس درخت و میانگین همسایه‌ها، لایهٔ اول سمت راست)، **جمع‌شدن بر اساس گره** (یال‌های بین گروه‌ها با شمار ادغام می‌شوند) و **برش دید** (فقط کارت‌های داخل دید کشیده می‌شوند). جابه‌جایی با `transform` و `will-change`. ۸۰۰۰ مورد: چیدمان ≈۲۵ms (جمع‌شده) و ≈۱۴۰ms (همه باز)، حرکت ≈۲۰ms.
- **N² حذف شد:** `unresolvedContradictions` و `candidatePairs` روی ۸۰۰۰ مورد چند دقیقه طول می‌کشید (همهٔ جفت‌ها)؛ حالا با `pairBlocking.ts` فقط جفت‌های هم‌واژه مقایسه می‌شوند (۸۰ms).

## «درخواست برای AI» (پرامپت اصولی برای هر AI بیرونی)

`src/core/aiRequest.ts` (خالص، قطعی، تست‌شده) از نوع کار + یک خط یک متن می‌چیند؛ هیچ مدلی صدا زده نمی‌شود. ترتیب خروجی (راهنمای Anthropic برای متن بلند: داده اول، پرسش آخر):

1. نشانگر بسته (`<!-- mabda-pack:ID -->`) و یک سطر مقدمه
2. `<documents>`: «واقعیت‌ها و مشاهده‌ها»، «خط قرمزها»، «تصمیم‌ها»، «اصل‌ها»، «گزینه‌های ردشده»، «فرض‌های فعال، تأییدنشده»، «اندازه‌گیری‌ها»، و فقط برای بازبینی تغییر «تغییرهای اخیر (قبل ← بعد)» و «بخش‌های خالی»: بخش‌هایی که خودش برای درخواست انتخاب کرده و چیزی ندارند، و در ممیزیِ کل فضا همهٔ بخش‌های خالی (`src/core/emptyPlaces.ts`). هر سند: `<document id="id@vN" type node source>`، و هر جا لازم است `also_in`، `applies="همه‌جا"` و `except` (بخش‌هایی که در آن‌ها کنار گذاشته شده)؛ `REACH_RULE` معنی‌شان را می‌گوید
3. «قواعد این کار»: قواعد مشترک + قاعدهٔ همان نوع (ثابت‌های `COMMON_RULES` و `KIND_RULES`) + اگر دادهٔ بلند باشد (`> 1500` توکن) `QUOTES_RULE`: «اول نقل‌قول‌های مرتبط را بیاور»
4. «درخواست من» (آخرین بخش از دستورها)
5. «قالب پاسخ» (`AI_RESPONSE_FORMAT`): همان سرتیترهای `answerParser` — پاسخ با `import` برمی‌گردد و با نشانگر به همین بسته (اصالت) وصل می‌شود.
   یک قالب برای سه دستور (`src/core/answerFormat.ts`): درخواست، بستهٔ Context و «دستور جمع‌بندی گفتگو» (برای آخرِ گفتگوی آزاد کاربر در ابزار خودش، با نقشهٔ مسیر بخش‌ها). نیمهٔ قطعی (پنج نوع: Decision / Fact / Observation / Principle / Constraint) پیشنهاد حقیقت می‌شود؛ نیمهٔ باز (Assumption / Open decision / Idea / Question) فکرِ او. درخواستی که از فکرها ساخته شده نشانگر `mabda-thoughts` و شناسهٔ هر فکر را دارد؛ پاسخِ آن با `Ref: شناسهٔ فکر` می‌تواند آن فکر را ببندد (همان تبدیل «فکر»، با تأیید او) یا فکر مشتق از آن بسازد. گزینه‌های ردشدهٔ تصمیم (`Rejected:`) در `record.options` می‌نشینند.

| نوع | قاعدهٔ مخصوص (خلاصه) |
| --- | --- |
| سؤال | فقط از تأییدشده؛ نبود پاسخ = «نمی‌دانم» + چه چیزی کم است؛ فرض‌ها اصلاً نمی‌آیند |
| ممیزی | سنجش با قیدها (رعایت/نقض/نامشخص)، فرض‌ها جدا، بخش‌های خالی، تناقض با تصمیم‌ها |
| پیش‌نویس | اصول و لحن ثبت‌شده؛ جای خالی `[نیاز به اطلاعات: …]`؛ گزینهٔ ردشده برنگردد |
| تصمیم | معیارها از قیدها و تصمیم‌ها؛ گزینهٔ ردشده دوباره پیشنهاد نشود؛ فرضِ توصیه جدا؛ توصیه زیر `## تصمیم:` (فقط پیشنهاد) |
| بازبینی تغییر | قبل/بعد هر تغییر (۳۰ روز، حداکثر ۱۰)، تناقض و چیزهای نیازمند بازبینی؛ بدون نتیجهٔ علّی؛ `reason` هرگز نمی‌آید |
| آزاد | فقط قواعد مشترک |

**انتخاب مرتبط** (بودجهٔ پیش‌فرض ۴۰۰۰ توکن برای دادهٔ اسناد): همیشه قیدها و تصمیم‌های سراسری (حتی بیش از بودجه؛ `overBudget`)، بعد موارد دستی و (برای بازبینی) موارد تغییرکرده، بعد BM25 (`retrieval.ts`) روی «درخواست + برچسب گرهٔ دامنه» با متن سند = عنوان + متن + برچسب‌ها + مسیر گره؛ هم‌امتیاز: مال خود گره اول؛ بی‌امتیازها فقط اگر **همه** جا شوند (فضای کوچک)، وگرنه «بی‌ربط». نمونه، Proposed، Needs Review، منقضی و استثناشده هرگز نمی‌آیند. مسیر `POST /workspaces/:wid/ai-requests` (`record: true` فقط هنگام «کپی»، بسته را برای اصالت ذخیره می‌کند).
