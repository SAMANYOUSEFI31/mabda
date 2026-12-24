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

/** which `## ` sections of a doc go in the core pack: all of them, only some, or all but some (named by how the heading starts) */
export interface CorePart { file: string; only?: string[]; without?: string[] }
/**
 * What an AI needs in order to give sound advice on Mabda, in reading order: what it is and for whom, the rules advice is weighed by,
 * how it is built (without the folder map and the code debts, which only someone writing the code needs), what was decided, and what is
 * open, parked or rejected, so it is not proposed again.
 */
export const CORE: CorePart[] = [
  { file: 'docs/product.md' },
  { file: 'docs/product-scope.md' },
  { file: 'docs/ux/audience.md' },
  { file: 'docs/ux/identity.md' },
  { file: 'docs/rules.md' },
  { file: 'docs/design-principles.md' },
  { file: 'docs/engines.md' },
  { file: 'docs/architecture.md', without: ['۱۱. نقشهٔ پوشه‌ها', 'بدهی آگاهانه'] },
  { file: 'docs/decisions/README.md' },
  { file: 'docs/decisions/later.md', only: ['تصمیم باز', 'پارک‌شده', 'ردشده'] },
];

const headed = (section: string, names: string[]) => names.some((n) => section.startsWith(`## ${n}`));
/** the doc's text with only the sections the core takes; what comes before the first section always stays */
export function corePart({ file, only, without }: CorePart): string {
  const [head, ...sections] = read(file).split(/^(?=## )/m);
  const missing = [...(only ?? []), ...(without ?? [])].filter((n) => !sections.some((s) => headed(s, [n])));
  if (missing.length) throw new Error(`${file} has no section «${missing.join('», «')}» (scripts/docsMap.ts → CORE)`);
  return [head, ...sections.filter((s) => (only ? headed(s, only) : !headed(s, without ?? [])))].join('');
}
