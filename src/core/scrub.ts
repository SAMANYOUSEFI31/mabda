/**
 * What may leave a device, or be kept, about a fault or a click: the program's own words, never the person's. One rule for the page
 * (src/services/errorReport.ts), the server (server/diagnostics.ts) and the test record (activity.ts); it was written three times before
 * (decisions §۱۶۲). The page cleans before sending and the server cleans again, because it does not trust the page.
 */

/**
 * Cuts everything a pair of quote marks holds: from the first mark of a kind to the last one, so a quote inside the quote goes too (the
 * program's words between two quotes are lost instead; the session replay masks by the same rule, src/ui/privacy.tsx). A mark that never
 * closes cuts to the end. An apostrophe inside a word («couldn't») opens nothing by itself.
 */
export const cutQuoted = (s: string): string => s
  .replace(/"[^]*"|«[^]*»|“[^]*”|`[^]*`/g, '…').replace(/'[^]*'/g, '…')
  .replace(/["«“`][^]*$/, '…').replace(/(?<![A-Za-z0-9])'[^]*$/, '…');

const latinOnly = (s: string): string => s.replace(/[^\x20-\x7E]+/g, '…');

/** an error's message: no quoted part and no run of non-Latin letters (Persian text is a person's here; libraries write in English) */
export const scrubMessage = (v: unknown, max = 240): string => (typeof v !== 'string' ? ''
  : latinOnly(cutQuoted(v)).replace(/(…\s*)+/g, '… ').replace(/\s+/g, ' ').trim().slice(0, max));

/** only the code locations of a stack ("at fn (file:line:col)", "fn@file:line:col"). Browsers write the message at its head, where a line
 *  of the person's can look like a location, so `message` is taken out first */
export function scrubStack(v: unknown, message?: unknown, maxLines = 12): string | undefined {
  if (typeof v !== 'string' || !v) return undefined;
  const lines = (typeof message === 'string' && message.trim() ? v.split(message).join('') : v)
    .split('\n').map((l) => l.trim()).filter((l) => /^at\s|@/.test(l)).slice(0, maxLines)
    .map((l) => latinOnly(cutQuoted(l.replace(/[?#][^\s):]*/g, ''))).slice(0, 200));
  return lines.length ? lines.join('\n') : undefined;
}

/** a page path without query or hash (an invite code lives in the hash; search text could live in the query) */
export const scrubPath = (v: unknown): string | undefined =>
  (typeof v === 'string' && v.startsWith('/') ? latinOnly(v.split(/[?#]/)[0]).slice(0, 120) : undefined);
