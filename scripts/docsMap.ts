/**
 * What the two maps say about each doc: docs/current/README.md (the live docs, the folder handed to a reader or another AI) and
 * docs/README.md (the ledgers, the portable knowledge and the archive). Read here once, for the docs test and for the pack.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { LEDGER, withIndex } from './decisionsIndex';

/** every doc that says what is true today is under this folder, and nothing else is */
export const LIVE = 'docs/current/';
export const MAPS = [`${LIVE}README.md`, 'docs/README.md'];
/** three folders keep their own map, one row per file */
export const FOLDER_MAPS = [`${LIVE}flows/README.md`, `${LIVE}design/system/README.md`, 'docs/decisions/README.md'];

/** a doc's text; the index of the decisions is always the fresh one, not the copy on this branch */
export const read = (f: string): string => { const text = readFileSync(f, 'utf8'); return f === LEDGER ? withIndex(text) : text; };
export const linksOf = (f: string): string[] => [...read(f).matchAll(/\]\((?![a-z]+:|#)([^)#\s]+\.[a-z]+)(?:#[^)]*)?\)/g)].map((m) => normalize(join(dirname(f), m[1])));

export interface DocRow { file: string; status: string }
/** a map's rows: in docs/current/README.md every doc is live, so it has no status column */
export const mapRows = (): DocRow[] => MAPS.flatMap((map) => (map.startsWith(LIVE)
  ? [...read(map).matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \|/gm)].map((m) => ({ file: normalize(join(dirname(map), m[1])), status: 'جاری' }))
  : [...read(map).matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \|.*\| (\S+) \|$/gm)].map((m) => ({ file: normalize(join(dirname(map), m[1])), status: m[2] }))));

const LEDGERS = ['docs/decisions/README.md', 'docs/decisions/later.md'];

/** the docs a reader needs to know Mabda as it is today, in the map's order: every live doc, the index of the decisions, and what is parked or
 *  rejected (an adviser who does not see it proposes it again) */
export function packedDocs(): string[] {
  const live = mapRows().map((r) => r.file).filter((f) => f.startsWith(LIVE));
  const withFolder = (f: string) => (FOLDER_MAPS.includes(f) ? [f, ...linksOf(f).filter((l) => l.startsWith(`${dirname(f)}/`) && l.endsWith('.md'))] : [f]);
  return [...new Set([MAPS[0], ...live.flatMap(withFolder), ...LEDGERS])];
}

/** which `## ` sections of a doc go in the core pack: all of them, only some, or all but some (named by how the heading starts) */
export interface CorePart { file: string; only?: string[]; without?: string[] }
/**
 * What an AI needs in order to give sound advice on Mabda, in reading order: what it is and for whom, how it behaves, the rules advice is weighed by,
 * how it is built (without the folder map and the code debts, which only someone writing the code needs), what was decided, and what is
 * open, parked or rejected, so it is not proposed again.
 */
export const CORE: CorePart[] = [
  { file: 'docs/current/product/product.md' },
  { file: 'docs/current/product/product-scope.md' },
  { file: 'docs/current/product/audience.md' },
  { file: 'docs/current/product/identity.md' },
  { file: 'docs/current/product/glossary.md', without: ['نام‌های قدیمی در کد'] },
  ...['README', 'states', 'first-run-and-account', 'home', 'capture-and-thinking', 'basis', 'requests-and-outputs', 'effects', 'saving-and-offline'].map((n) => ({ file: `docs/current/flows/${n}.md` })),
  { file: 'docs/current/rules.md' },
  { file: 'docs/current/design/design-principles.md' },
  { file: 'docs/current/guarantees.md' },
  { file: 'docs/current/engineering/engines.md' },
  { file: 'docs/current/engineering/system-design.md' },
  { file: 'docs/current/engineering/patterns.md' },
  { file: 'docs/current/engineering/architecture.md', without: ['۱۱. نقشهٔ پوشه‌ها', 'بدهی آگاهانه'] },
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
