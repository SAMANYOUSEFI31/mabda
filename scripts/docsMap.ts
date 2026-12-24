/**
 * What docs/README.md (the map) says about each doc: read here once, for the docs test and for the pack.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

export const MAP = 'docs/README.md';
/** two folders keep their own map, one row per file */
export const FOLDER_MAPS = ['docs/design-system/README.md', 'docs/decisions/README.md'];

const read = (f: string) => readFileSync(f, 'utf8');
export const linksOf = (f: string): string[] => [...read(f).matchAll(/\]\((?![a-z]+:|#)([^)#\s]+\.[a-z]+)(?:#[^)]*)?\)/g)].map((m) => normalize(join(dirname(f), m[1])));

export interface DocRow { file: string; status: string }
export const mapRows = (): DocRow[] => [...read(MAP).matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \|.*\| (\S+) \|$/gm)].map((m) => ({ file: `docs/${m[1]}`, status: m[2] }));

/** docs/knowledge/ is written for any project: it says nothing about Mabda that another doc does not */
const PORTABLE = 'docs/knowledge/';
const LEDGERS = ['docs/decisions/README.md', 'docs/decisions/later.md'];

/** the docs a reader needs to know Mabda as it is today, in the map's order: every live doc, the index of the decisions, and what is parked or
 *  rejected (an adviser who does not see it proposes it again) */
export function packedDocs(): string[] {
  const rows = mapRows().filter((r) => (r.status === 'جاری' || LEDGERS.includes(r.file)) && !r.file.startsWith(PORTABLE)).map((r) => r.file);
  const folder = 'docs/design-system/';
  return [...new Set(rows.flatMap((f) => (f === `${folder}README.md` ? [f, ...linksOf(f).filter((l) => l.startsWith(folder) && l.endsWith('.md'))] : [f])))];
}
