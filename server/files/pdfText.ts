import { itemsToPieces, pagesToMarkdown } from '../../src/core/pdfLayout.ts';
import type { PdfPiece } from '../../src/core/pdfLayout.ts';
export { cleanPiece, fixMarks, fixMirroredBrackets, groupLines, itemsToPieces, joinBreaks, lineDir, pagesToMarkdown, readLine, unifyPersianLetters } from '../../src/core/pdfLayout.ts';
export type { PdfPiece } from '../../src/core/pdfLayout.ts';

export async function pdfToMarkdown(data: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createRequire } = await import('node:module');
  const nodePath = await import('node:path');
  const root = nodePath.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
  const doc = await pdfjs.getDocument({ data, cMapUrl: `${root}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${root}/standard_fonts/`, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const pages: PdfPiece[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const tc = await page.getTextContent();
      pages.push(itemsToPieces(tc.items));
      page.cleanup();
    }
    return pagesToMarkdown(pages);
  } finally { await doc.destroy(); }
}
