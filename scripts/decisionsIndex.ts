/**
 * The index of the decisions, built from the decision files themselves (decisions §۱۵۳): the title is the file's first line, and
 * «امروز» is what its «عوض شد» marks say. It is kept nowhere: the one-file packs carry it (scripts/docs-pack.ts), and the tests build it.
 * While it was a table in the folder's README, every pull request edited its last line, so each merge put the others in conflict.
 */
import { readFileSync, readdirSync } from 'node:fs';

export const LEDGER = 'docs/decisions/README.md';
const HEAD = '| § | تصمیم | امروز |\n| --- | --- | --- |\n';

/** one row, from a decision's text; it throws when the first line is not a decision's title */
export function indexRow(file: string, text: string): string {
  const lines = text.split('\n');
  const title = /^# (?:(§\S+)\. )?(.+)$/.exec(lines[0] ?? '');
  if (!title || (!title[1] && !file.startsWith('000-'))) throw new Error(`${file}: the first line should be «# §N. title»`);
  const today = lines.flatMap((l) => {
    const m = /^> \*\*(عوض شد|بخشی عوض شد|بسته شد):\*\* (.+)$/.exec(l);
    return m ? [(m[1] === 'بخشی عوض شد' ? '' : `${m[1]}: `) + m[2].trim().replace(/\.$/, '')] : [];
  }).join('؛ ');
  const cell = (s: string) => s.replaceAll('|', '\\|');
  return `| ${title[1] ?? ''} | [${cell(title[2].trim())}](${file}) | ${cell(today)} |`;
}

/** the folder's README with the full table under «## فهرست», in place of the lines after its first paragraph, which say where it is */
export function withIndex(ledger: string, folder = 'docs/decisions'): string {
  const files = readdirSync(folder).filter((f) => /^\d{3}.*\.md$/.test(f)).sort();
  const rows = files.map((f) => indexRow(f, readFileSync(`${folder}/${f}`, 'utf8')));
  const [before, after] = ledger.split(/^## فهرست$/m);
  if (after === undefined) throw new Error(`${LEDGER} has no «## فهرست»`);
  const next = after.search(/^## /m);
  const how = after.trim().split('\n\n')[0];
  return `${before}## فهرست\n\n${how}\n\n${HEAD}${rows.join('\n')}\n${next < 0 ? '' : `\n${after.slice(next)}`}`;
}
