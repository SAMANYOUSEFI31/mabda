/**
 * The live docs in one Markdown file, to hand to another AI (`bun run docs:pack [folder]`), in two sizes: the core (what is needed
 * to advise on Mabda) and the full set. Both are built from the docs every time and never committed, so they cannot become a second
 * copy: .github/workflows/docs-pack.yml rebuilds them on every change of `main`. Relative links become GitHub addresses, so they still
 * open outside the repository.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CORE, corePart, packedDocs } from './docsMap';

const REPO = 'https://github.com/SAMANYOUSEFI31/mabda/blob/main';
const absolute = (f: string, text: string) => text.replace(/\]\((?![a-z]+:|#)([^)\s]+)\)/g, (_, to: string) => `](${REPO}/${normalize(join(dirname(f), to))})`);

export type PackSize = 'core' | 'full';
export const PACK_FILE: Record<PackSize, string> = { core: 'mabda-core.md', full: 'mabda-docs.md' };
const TITLE: Record<PackSize, string> = { core: 'مبدأ (Mabda): هستهٔ سندها', full: 'مبدأ (Mabda): همهٔ سندهای جاری' };
const SCOPE: Record<PackSize, string> = {
  core: 'آنچه برای مشورت دادن دربارهٔ مبدأ لازم است؛ از بعضی سندها فقط بخش‌های لازم آمده.',
  full: 'سندهای جاری، فهرست تصمیم‌ها و فهرست پارک‌شده و ردشده‌ها.',
};

export function buildPack(size: PackSize, version: string): string {
  const docs = size === 'core' ? CORE.map((p) => ({ file: p.file, text: corePart(p) })) : packedDocs().map((file) => ({ file, text: readFileSync(file, 'utf8') }));
  return [
    `# ${TITLE[size]}\n\nساخته‌شده از \`docs/\` در نسخهٔ ${version}؛ ویرایش نمی‌شود. ${SCOPE[size]} متن کامل، متن هر تصمیم و سابقه در [مخزن](${REPO}/docs/README.md) است.\n\n${docs.map((d, i) => `${i + 1}. \`${d.file}\``).join('\n')}`,
    ...docs.map((d) => `<!-- file: ${d.file} -->\n\n${absolute(d.file, d.text).trim()}`),
  ].join('\n\n---\n\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2] ?? '.pack';
  const version = execFileSync('git', ['log', '-1', '--format=%h، %cs'], { encoding: 'utf8' }).trim();
  mkdirSync(folder, { recursive: true });
  for (const size of ['core', 'full'] as const) {
    const text = buildPack(size, version);
    writeFileSync(join(folder, PACK_FILE[size]), text);
    console.log(`${PACK_FILE[size]}: ${Math.round(text.length / 1000)}k characters`);
  }
}
