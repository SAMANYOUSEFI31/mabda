/**
 * Draws public/og-image.png (1200×630), the picture a shared link shows in Instagram, Telegram and WhatsApp.
 * A link preview is read in a glance, often without the page's title beside it, so the picture itself names the product and says
 * what it is: the mark, «مبدأ» and the same sentence as og:description. Paper and ink, one lapis mark (docs/current/product/identity.md).
 * Colours are the token values of the light theme, written here because this is an image, not the app.
 * Usage: node scripts/og-image.mjs
 */
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// inlined: a page set from a string may not load a file:// font
const font = `data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public/fonts/vazirmatn-arabic-var.woff2')).toString('base64')}`;
const html = `<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><style>
@font-face { font-family: V; src: url('${font}') format('woff2'); font-weight: 100 900; }
html, body { margin: 0; width: 1200px; height: 630px; background: #f9f8f5; font-family: V; }
.card { position: absolute; inset: 56px 72px; background: #fff; border: 2px solid #e7e4dd; border-radius: 40px;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; }
.mark { width: 112px; height: 112px; }
h1 { margin: 0; font-size: 104px; font-weight: 800; color: #1c2230; line-height: 1; }
p { margin: 0; font-size: 40px; font-weight: 400; color: #5b6170; }
.rule { width: 120px; height: 4px; background: #d9d4ca; border-radius: 2px; }
</style></head><body><div class="card">
<svg class="mark" viewBox="0 0 12 12"><path fill="#294aab" d="M6 .6 11.4 6 6 11.4.6 6z"/></svg>
<h1>مبدأ</h1><div class="rule"></div><p>منبع حقیقت تو، برای کار، پروژه و زندگی</p>
</div></body></html>`;

const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const p = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await p.setContent(html, { waitUntil: 'networkidle' });
await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: path.join(root, 'public/og-image.png') });
await b.close();
