import path from 'node:path';
import { htmlToMarkdown, parseHtml } from '../../src/core/htmlMarkdown.ts';
import { pdfToMarkdown, unifyPersianLetters } from './pdfText.ts';
import { BROKEN_PDF_MESSAGE, brokenText } from './textSanity.ts';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.pdf', '.docx'] as const;

/** `scan`: the file is a scan or has unreadable fonts, so an AI reading of it may help (the client offers it; never decided from the wording) */
export class FileExtractError extends Error { constructor(message: string, public readonly scan = false) { super(message); } }

/**
 * The text of a txt / md / pdf / docx file as Markdown, with the structure the file has: headings, lists and tables come through
 * as `#`, `- ` and GFM tables (the same Markdown a text box writes), so a table in a Word file or a PDF reads as a table wherever
 * the text is shown, and the importers can cut along it. One reader for every place a file is read (source files, «وارد کردن سند»,
 * «از فایل» in the text importer).
 *   · docx: Word's own structure (mammoth's HTML → src/core/htmlMarkdown.ts);
 *   · pdf: the reading order rebuilt from where the text is drawn (pdfText.ts), then checked (textSanity.ts): a PDF whose letters
 *     come out reversed or meaningless is refused with the reason, never shown wrong.
 * Throws FileExtractError with a Persian message.
 */
export async function extractText(buf: Buffer, fileName: string): Promise<string> {
  const ext = path.extname(fileName).toLowerCase();
  if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) throw new FileExtractError('فقط فایل‌های txt، md، pdf و docx پشتیبانی می‌شوند.');
  if (buf.length > MAX_FILE_BYTES) throw new FileExtractError('حجم فایل بیشتر از ۲۵ مگابایت است.');
  let text = '';
  try {
    if (ext === '.txt' || ext === '.md') text = buf.toString('utf8').replace(/^﻿/, '');
    else if (ext === '.pdf') text = await pdfToMarkdown(new Uint8Array(buf));
    else {
      const mammoth = (await import('mammoth')).default;
      const noImages = mammoth.images.imgElement(async () => ({ src: '' }));
      text = htmlToMarkdown(parseHtml((await mammoth.convertToHtml({ buffer: buf }, { convertImage: noImages })).value), { headings: 'keep' });
    }
  } catch (e) {
    if (e instanceof FileExtractError) throw e;
    throw new FileExtractError('فایل خوانده نشد؛ شاید خراب یا رمزدار باشد.');
  }
  text = unifyPersianLetters(text).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  if (!text) throw new FileExtractError(ext === '.pdf' ? 'متنی در فایل پیدا نشد؛ اگر اسکن است، اول متنش را با OCR بیرون بکش.' : 'متنی در فایل پیدا نشد.', ext === '.pdf');
  if (ext === '.pdf' && brokenText(text)) throw new FileExtractError(BROKEN_PDF_MESSAGE, true);
  return text;
}
