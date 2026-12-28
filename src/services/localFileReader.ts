import { htmlToMarkdown, parseHtml } from '../core/htmlMarkdown';
import { itemsToPieces, pagesToMarkdown, unifyPersianLetters } from '../core/pdfLayout';
import type { PdfPiece } from '../core/pdfLayout';
import { BROKEN_PDF_MESSAGE, brokenText } from '../core/textSanity';
import { dataApi, DataApiError } from './dataApi';
import { LIMITS, documentLimitMessage, localFileLimitMessage } from '../core/limits';


export class LocalFileError extends Error {
  constructor(message: string, public readonly suggestAi = false) { super(message); this.name = 'LocalFileError'; }
}
const normalizeExtracted = (raw: string): string =>
  unifyPersianLetters(raw.replace(/^\uFEFF/, '')).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();

async function readDocxLocally(buf: ArrayBuffer): Promise<string> {
  const mod = await import('mammoth');
  const mammoth = ('default' in mod && mod.default ? mod.default : mod) as typeof import('mammoth');
  const noImages = mammoth.images.imgElement(async () => ({ src: '' }));
  const html = (await mammoth.convertToHtml({ arrayBuffer: buf }, { convertImage: noImages })).value;
  const root = typeof DOMParser !== 'undefined' ? new DOMParser().parseFromString(html, 'text/html').body : parseHtml(html);
  return htmlToMarkdown(root, { headings: 'keep' });
}

let workerConfigured = false;
async function readPdfLocally(buf: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const gwo = (pdfjs as unknown as { GlobalWorkerOptions?: { workerSrc?: string } }).GlobalWorkerOptions;
  if (gwo && !workerConfigured) { const b = (import.meta as { env?: Record<string, string> }).env?.VITE_MABDA_BUILD; gwo.workerSrc = b ? `/vendor/pdfjs/pdf.worker.mjs?v=${encodeURIComponent(b)}` : '/vendor/pdfjs/pdf.worker.mjs'; workerConfigured = true; }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), cMapUrl: '/vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/vendor/pdfjs/standard_fonts/', isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const pages: PdfPiece[][] = [];
    // stop as soon as the text is past the cap: a long PDF is never read to the end only to be refused (a phone's memory)
    let chars = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      // eslint-disable-next-line no-await-in-loop -- reads one page at a time, nothing is stored
      const page = await doc.getPage(n);
      // eslint-disable-next-line no-await-in-loop -- the same page
      const tc = await page.getTextContent();
      const pieces = itemsToPieces(tc.items); page.cleanup();
      chars += pieces.reduce((t, p) => t + p.str.length, 0);
      if (chars > LIMITS.importTextChars) throw new LocalFileError(documentLimitMessage(), false);
      pages.push(pieces);
    }
    return pagesToMarkdown(pages);
  } finally { await doc.destroy(); }
}

export async function readLocalFile(file: File, workspaceId?: string): Promise<string> {
  const lower = file.name.trim().toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot) : '';
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic|svg)$/.test(ext)) throw new LocalFileError('متن عکس این‌جا خوانده نمی‌شود.', true);
  if (ext === '.doc') throw new LocalFileError('فرمت قدیمی doc مستقیم خوانده نمی‌شود؛ فایل را در Word با پسوند docx ذخیره کن.', false);
  if (!['.txt', '.md', '.pdf', '.docx'].includes(ext)) throw new LocalFileError('فقط فایل‌های txt، md، pdf و docx پشتیبانی می‌شوند.', false);
  if (file.size > LIMITS.localFileBytes) throw new LocalFileError(localFileLimitMessage(), false);
  let raw = '';
  try {
    if (ext === '.txt' || ext === '.md') raw = await file.text();
    else if (ext === '.docx') raw = await readDocxLocally(await file.arrayBuffer());
    else raw = await readPdfLocally(await file.arrayBuffer());
  } catch (err) {
    if (err instanceof LocalFileError) throw err;
    if (workspaceId && file.size <= LIMITS.serverReadBytes) {
      try { return (await dataApi.previewDocument(workspaceId, { file })).text; }
      catch (srvErr) { if (srvErr instanceof DataApiError && srvErr.status === 422) throw new LocalFileError(srvErr.message, srvErr.code === 'unreadable_scan'); }
    }
    throw new LocalFileError('فایل خوانده نشد؛ شاید خراب یا رمزدار باشد.', false);
  }
  const text = normalizeExtracted(raw);
  if (!text) throw new LocalFileError(ext === '.pdf' ? 'متنی در این PDF پیدا نشد؛ احتمالاً اسکن یا تصویر است.' : 'متنی در فایل پیدا نشد.', ext === '.pdf');
  if (ext === '.pdf' && brokenText(text)) throw new LocalFileError(BROKEN_PDF_MESSAGE, true);
  if (text.length > LIMITS.importTextChars) throw new LocalFileError(documentLimitMessage(), false);
  return text;
}
