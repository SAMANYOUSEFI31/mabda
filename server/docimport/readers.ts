/**
 * Reading a document into text, server side: server/files/extract.ts (txt / md / pdf / docx as Markdown, size cap, Persian
 * errors). Headings and list items come through as `#` and `- `: they are the measurable boundary hints of the chunker.
 */
import { createHash } from 'node:crypto';
import { FileExtractError, extractText } from '../files/extract.ts';

/** the characters of one document we accept (about 400 notes at the import budget); longer: split it */
export const MAX_DOC_CHARS = 300_000;

/** the one normal form of a document: it is what is stored, hashed, chunked and pointed into */
export const normalizeDocText = (text: string): string =>
  text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export const hashDocText = (normalized: string): string => createHash('sha256').update(normalized, 'utf8').digest('hex');

export interface ReadDoc { text: string; hash: string }

/** a pasted text or a file → its normal text and hash. Throws FileExtractError (Persian) for unreadable / empty / too long. */
export async function readDocument(input: { text?: string; file?: { name: string; buffer: Buffer } }): Promise<ReadDoc> {
  let raw: string;
  if (input.file) raw = await extractText(input.file.buffer, input.file.name);
  else raw = String(input.text ?? '');
  const text = normalizeDocText(raw);
  if (!text) throw new FileExtractError('متنی برای وارد کردن نیست.');
  if (text.length > MAX_DOC_CHARS) throw new FileExtractError('سند بیش از حد بلند است؛ آن را در چند بخش وارد کن.');
  return { text, hash: hashDocText(text) };
}
