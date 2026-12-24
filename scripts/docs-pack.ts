/**
 * All live docs as one Markdown file, to hand to another AI (`bun run docs:pack [out]`). It is built from the docs every time and
 * never committed, so it cannot become a second copy: .github/workflows/docs-pack.yml rebuilds it on every change of `main`.
 * Relative links become GitHub addresses, so they still open outside the repository.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packedDocs } from './docsMap';

const REPO = 'https://github.com/SAMANYOUSEFI31/mabda/blob/main';
const absolute = (f: string, text: string) => text.replace(/\]\((?![a-z]+:|#)([^)\s]+)\)/g, (_, to: string) => `](${REPO}/${normalize(join(dirname(f), to))})`);

export function buildPack(version: string): string {
  const docs = packedDocs();
  return [
    `# سندهای مبدأ (Mabda)، همه در یک فایل\n\nساخته‌شده از \`docs/\` در نسخهٔ ${version}؛ ویرایش نمی‌شود. سندهای جاری، فهرست تصمیم‌ها و فهرست پارک‌شده و ردشده‌ها این‌جاست؛ متن هر تصمیم و سابقه در [مخزن](${REPO}/docs/README.md) است.\n\n${docs.map((f, i) => `${i + 1}. \`${f}\``).join('\n')}`,
    ...docs.map((f) => `<!-- file: ${f} -->\n\n${absolute(f, readFileSync(f, 'utf8')).trim()}`),
  ].join('\n\n---\n\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2] ?? '.pack/mabda-docs.md';
  const version = execFileSync('git', ['log', '-1', '--format=%h، %cs'], { encoding: 'utf8' }).trim();
  const text = buildPack(version);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`${out}: ${packedDocs().length} docs, ${Math.round(text.length / 1000)}k characters`);
}
