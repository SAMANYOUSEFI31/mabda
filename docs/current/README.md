# مبدأ، همان‌طور که امروز هست

این پوشه کل محصول را معرفی می‌کند: چیست، برای کیست، چطور کار می‌کند، چه شکلی است و چطور ساخته و اداره می‌شود. برای فهمیدن محصول کد لازم نیست. هرچه این‌جاست **جاری** است؛ دلیل تصمیم‌ها در [decisions](../decisions/README.md) و سابقه در `docs/archive/` است.

**ترتیب خواندن برای کسی که تازه می‌رسد، آدم یا AI:** [محصول](product/product.md)، [واژه‌نامه](product/glossary.md)، [جریان‌ها](flows/README.md)، [قاعده‌های دامنه](product/domain-rules.md). **برای ممیزی:** اول [تضمین‌ها](guarantees.md)، بعد [طراحی سیستم](engineering/system-design.md)؛ هیچ‌کدام کد لازم ندارد. بقیه را وقتی پرسشش پیش آمد بخوان. `rules.md`، `engineering/` و `operations/` برای کسی است که محصول را می‌سازد یا اداره می‌کند.

## محصول

| سند | پرسشی که جواب می‌دهد |
| --- | --- |
| [product/product.md](product/product.md) | مبدأ چیست، امروز چه می‌کند و چه نیست؟ |
| [product/glossary.md](product/glossary.md) | هر چیز چیست، چه نیست، و در کد چه نامی دارد؟ آیا این مفهوم تازه است؟ |
| [product/domain-rules.md](product/domain-rules.md) | چه قاعده‌ای همه‌جای محصول یکسان است؟ |
| [product/removal.md](product/removal.md) | بایگانی و حذف چه می‌کنند؟ |
| [product/product-scope.md](product/product-scope.md) | آیا این قابلیت در محصول جا دارد؟ |
| [product/audience.md](product/audience.md) | محصول برای کیست؟ |
| [product/identity.md](product/identity.md) | هویت مبدأ چیست؟ |

## جریان‌ها

| سند | پرسشی که جواب می‌دهد |
| --- | --- |
| [flows/README.md](flows/README.md) | کاربر چه می‌کند، محصول چه می‌کند، و هر کار جاهای دیگر چه اثری دارد؟ (فهرست فایل‌های پوشه همان‌جا) |

## قاعدهٔ کار

| سند | پرسشی که جواب می‌دهد |
| --- | --- |
| [rules.md](rules.md) | قاعده‌های ثابت چیست و کدام مقدم است؟ |
| [guarantees.md](guarantees.md) | چه چیزی را ساختار نگه می‌دارد، چه چیزی را آزمون، و چه چیزی فقط قصد است؟ چطور ممیزی‌اش کنم؟ |

## طراحی

| سند | پرسشی که جواب می‌دهد |
| --- | --- |
| [design/design-principles.md](design/design-principles.md) | هر تغییر رابط چه استانداردی دارد؟ |
| [design/interaction-grammar.md](design/interaction-grammar.md) | افزودن، ویرایش، تأیید و حذف چه گرامری دارند؟ |
| [design/meaning-map.md](design/meaning-map.md) | هر نشانهٔ دیداری چه معنایی دارد؟ |
| [design/states.md](design/states.md) | پنج حالت هر نما چیست؟ |
| [design/canvas-design.md](design/canvas-design.md) | بوم چه اصل‌هایی دارد؟ |
| [design/system/README.md](design/system/README.md) | هر جزء، توکن، متن و الگو چطور است؟ (فهرست فایل‌های پوشه همان‌جا) |

## ساخت

| سند | پرسشی که جواب می‌دهد |
| --- | --- |
| [engineering/development.md](engineering/development.md) | چطور اجرا کنم، چه باید سبز باشد، کدام آزمون نگهبان چیست، و کد چه قاعده‌هایی دارد؟ |
| [engineering/system-design.md](engineering/system-design.md) | از چه تکه‌هایی ساخته شده، هر انتخاب چرا، با چه بهایی، و چه بازش می‌کند؟ چقدر سریع است؟ |
| [engineering/patterns.md](engineering/patterns.md) | در هر بخش چه الگویی به کار رفته، برای چه، به جای چه، و شکستنش چطور دیده می‌شود؟ |
| [engineering/architecture.md](engineering/architecture.md) | هر چیز چه جنسی است و کجای کد؟ دادهٔ ذخیره‌شده چطور عوض می‌شود؟ |
| [engineering/data-model.md](engineering/data-model.md) | چه چیزی ذخیره می‌شود، به چه وصل است، و ناورداهایش چیست؟ |
| [engineering/engines.md](engineering/engines.md) | هر موتور و حدس چه ادعایی حق دارد؟ |
| [engineering/bench.md](engineering/bench.md) | حدس‌ها و الگوریتم‌ها چطور سنجیده می‌شوند؟ |
| [engineering/ai-architecture.md](engineering/ai-architecture.md) | کد AI، بسته‌ها و درخواست کجاست؟ |
| [engineering/intelligence-providers.md](engineering/intelligence-providers.md) | قالب درخواست و پاسخ لیارا چیست؟ |
| [engineering/eval-audio.md](engineering/eval-audio.md) | نمونهٔ صوتی برای آزمون گفتار به متن چطور آماده می‌شود؟ |

## اداره و آزمون

| سند | پرسشی که جواب می‌دهد |
| --- | --- |
| [operations/security.md](operations/security.md) | چه کسی وارد می‌شود و چه می‌بیند؛ داده کجاست، تا کی، و حذف چه می‌کند؟ |
| [operations/deploy.md](operations/deploy.md) | چطور مستقر کنم و کدام تنظیم میزبان چه می‌کند؟ |
| [operations/backup-restore.md](operations/backup-restore.md) | داده گم یا خراب شد؛ چطور برش گردانم؟ |
| [operations/database-move.md](operations/database-move.md) | چطور پایگاه را عوض کنم یا به قبلی برگردم؟ |
| [operations/test-data.md](operations/test-data.md) | از آزمون کاربران چه ثبت می‌شود و هنگام دعوت چه بگوییم؟ |
| [operations/beta-manual-tests.md](operations/beta-manual-tests.md) | چه چیزی را باید روی دستگاه واقعی آزمود؟ |
| [operations/life-sample.md](operations/life-sample.md) | نمونهٔ «زندگی من» چطور ساخته می‌شود؟ |
| [operations/screens.md](operations/screens.md) | تصویرها کجا هستند؟ |
