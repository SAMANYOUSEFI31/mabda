/**
 * The docs stay in step with the repository (docs/README.md): what a machine can prove, it proves here. Every doc has one place and one
 * status in the map; every link and file path is real; every § cited from the decision ledger exists; the main destinations carry the
 * names the app shows. Whether a sentence is still true is not provable here: that is the PR's author and reviewer.
 *
 * History (status «سابقه») and the ledgers («دفتر») may name files that are gone, since they tell what was; only their links are checked.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { UI_EVENTS } from '../src/core/activity';
import { KIND_ORDER, kindWord } from '../src/core/kinds';
import { buildPack, PACK_FILE } from './docs-pack';
import { CORE, FOLDER_MAPS, linksOf, mapRows, packedDocs } from './docsMap';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f));
const read = (f: string) => readFileSync(f, 'utf8');
const docs = files.filter((f) => f.startsWith('docs/') && f.endsWith('.md') && f !== 'docs/README.md');

const rows = mapRows();
const status = new Map(rows.map((r) => [r.file, r.status]));
const inFolderMap = new Set(FOLDER_MAPS.flatMap(linksOf));
const current = ['CLAUDE.md', 'README.md', 'docs/README.md', ...docs.filter((f) => status.get(f) === 'جاری' || f.startsWith('docs/design-system/'))];

test('every doc is in the map once, with a known status', () => {
  assert.deepEqual(rows.filter((r) => !['جاری', 'دفتر', 'سابقه'].includes(r.status)), []);
  assert.equal(status.size, rows.length, 'a doc has two rows');
  assert.deepEqual(docs.filter((f) => !status.has(f) && !(/^docs\/(design-system|decisions)\//.test(f) && inFolderMap.has(f))), []);
});

// README.md still said the data was in SQLite after production moved to Postgres
test('docs live in docs/: a Markdown file anywhere else only points there', () => {
  const elsewhere: Record<string, string> = {
    'README.md': 'what GitHub shows first', 'CLAUDE.md': 'what Claude Code loads by itself',
    '.github/pull_request_template.md': 'GitHub reads it from here', 'scripts/eval-intelligence/audio/README.md': 'keeps the empty folder explained',
    'src/ui/tokens/generated/reference.md': 'written by `bun run tokens`', 'server/files/fixtures/fa-source.md': 'test input',
  };
  assert.deepEqual(files.filter((f) => f.endsWith('.md') && !f.startsWith('docs/') && !(f in elsewhere)), []);
  assert.ok(read('README.md').split('\n').filter((l) => l.trim()).length <= 12, 'README.md has grown: move it to docs/');
});

// CLAUDE.md repeats on purpose what every Claude Code session must know (user, 1405/10/03); the two may never disagree
test('what CLAUDE.md repeats from docs/development.md is the same, word for word', () => {
  const sections = (f: string) => new Map(read(f).split(/^## /m).slice(1).map((s) => [s.split('\n')[0], s.trim()]));
  const [claude, dev] = [sections('CLAUDE.md'), sections('docs/development.md')];
  assert.deepEqual(['اجرا و دستورها', 'قاعده‌های کد'].filter((name) => !dev.get(name) || claude.get(name) !== dev.get(name)), []);
  const kinds = KIND_ORDER.map(kindWord).join('، ');
  for (const f of ['CLAUDE.md', 'docs/product.md']) assert.ok(read(f).includes(kinds), `${f} should name the kinds: ${kinds}`);
});

test('the full pack holds every live doc, nothing from the archive; the core is a part of it, and both sizes are as README says', () => {
  const packs = { core: buildPack('core', 'test'), full: buildPack('full', 'test') };
  const packed = packedDocs();
  assert.deepEqual(current.filter((f) => f.startsWith('docs/') && f !== 'docs/README.md' && !f.startsWith('docs/knowledge/') && !packed.includes(f)), []);
  assert.deepEqual(packed.filter((f) => f.startsWith('docs/archive/') || !packs.full.includes(`<!-- file: ${f} -->`)), []);
  assert.deepEqual(CORE.map((p) => p.file).filter((f) => !packed.includes(f)), []);
  for (const size of ['core', 'full'] as const) {
    assert.deepEqual([...packs[size].matchAll(/\]\((?!https?:|#|mailto:)[^)\s]+\)/g)].map((m) => m[0]), [], 'a link that opens only inside the repository');
    const said = Number(latin(read('README.md').match(new RegExp(`${PACK_FILE[size]}\\)[^(]*\\(حدود ([۰-۹]+) هزار نویسه`))?.[1] ?? '')) * 1000;
    assert.ok(Math.abs(packs[size].length - said) <= said * 0.1, `README says ${said} characters for ${PACK_FILE[size]}, it is ${packs[size].length}`);
  }
});

test('the path alone tells history from what is live: docs/archive/ holds all of it and nothing else', () => {
  assert.deepEqual(rows.filter((r) => (r.status === 'سابقه') !== r.file.startsWith('docs/archive/')).map((r) => r.file), []);
});

test('every link in a doc, and every docs path named in code, opens a file', () => {
  const broken = files.filter((f) => f.endsWith('.md')).flatMap((f) => linksOf(f).filter((l) => !existsSync(l)).map((l) => `${f} → ${l}`));
  const code = files.filter((f) => /\.(tsx?|mjs|css|py|ya?ml)$/.test(f) && f !== 'scripts/docs.test.ts');
  // docs/eval/ is where the evaluation script writes its report; nothing is kept there
  const cited = code.flatMap((f) => [...read(f).matchAll(/docs\/(?!eval\/)[\w./-]+\.md/g)].filter((m) => !existsSync(m[0])).map((m) => `${f} → ${m[0]}`));
  assert.deepEqual([...broken, ...cited], []);
});

test('a current doc names only files and commands that exist', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  const gone = current.flatMap((f) => [
    ...[...read(f).matchAll(/(?<![\w./-])(?:src|server|scripts|bench|docs)\/[\w./-]+\.(?:tsx?|mjs|json|css|md|py)\b/g)].map((m) => m[0]).filter((p) => !existsSync(p)),
    ...[...read(f).matchAll(/`(\.\.?\/[\w./-]+\.md)`/g)].map((m) => normalize(join(dirname(f), m[1]))).filter((p) => !existsSync(p)),
    ...[...read(f).matchAll(/bun run ([\w:-]+)/g)].map((m) => m[1]).filter((s) => !scripts[s]).map((s) => `bun run ${s}`),
  ].map((p) => `${f} → ${p}`));
  assert.deepEqual(gone, []);
});

// spine.md still named functions and constants that had left the code months before (synthesizeThoughts, NODE_ORDER, HomeTodo)
test('a current doc names only functions, components and constants that are in the code', () => {
  const words = new Set(files.filter((f) => f === '.env.example' || /^(src|server|scripts|bench)\/.*\.(tsx?|mjs|json|css|py)$/.test(f) && f !== 'scripts/docs.test.ts').flatMap((f) => [...read(f).match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [], f.split('/').pop()!.split('.')[0]]));
  // two humps or CONSTANT_CASE: a plain word in backticks may be a value, a package or English
  const isName = /^(?:[a-z]+(?:[A-Z][a-z0-9]*)+|[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+|[A-Z]+(?:_[A-Z]+)+)$/;
  const vendor = 'docs/intelligence-providers.md'; // what an outside service's own API is called
  const gone = current.filter((f) => f !== vendor).flatMap((f) => [...read(f).matchAll(/`([^`\n]+)`/g)].flatMap((m) => m[1].match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).filter((w) => isName.test(w) && !words.has(w)).map((w) => `${f} → ${w}`));
  assert.deepEqual([...new Set(gone)], []);
});

const ledger = 'docs/decisions/README.md';
const numbered = files.filter((f) => /^docs\/decisions\/\d{3}/.test(f) && !f.includes('/000-'));
const latin = (s: string) => s.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
// «§۵۹», «§۶۵ب», or «§۱۳–۱۶» for the one file that holds a range
const sectionsOf = (f: string) => {
  const [, a, b, letter] = latin(read(f)).match(/^# §(\d+)(?:–(\d+))?(ب?)\. /) ?? [];
  return Array.from({ length: Number(b ?? a) - Number(a) + 1 }, (_, i) => `${Number(a) + i}${letter}`);
};

test('a decision is one file, its § is its file number, and the index has it once', () => {
  assert.ok(numbered.length > 80);
  const all = numbered.flatMap(sectionsOf);
  assert.equal(new Set(all).size, all.length, 'a § has two files');
  assert.deepEqual(numbered.filter((f) => sectionsOf(f)[0] !== f.split('/')[2].split('-')[0].replace(/^0+/, '').replace('b', 'ب')), []);
  const listed = [...read(ledger).matchAll(/^\| §\S+ \| \[.*?\]\((\d{3}[^)]*\.md)\) \|/gm)].map((m) => `docs/decisions/${m[1]}`);
  assert.deepEqual([...listed].sort(), [...numbered].sort());
});

test('what a later decision changed is said in both places: under the old title and in the index', () => {
  const links = (s: string) => [...s.matchAll(/\((\d{3}[^)]*\.md)\)/g)].map((m) => m[1]).sort().join(' ');
  const index = new Map([...read(ledger).matchAll(/^\| §\S+ \| \[.*?\]\((\d{3}[^)]*\.md)\) \|(.*)$/gm)].map((m) => [`docs/decisions/${m[1]}`, links(m[2])]));
  const marks = (f: string) => links(read(f).split('\n').filter((l) => /^> \*\*(عوض شد|بخشی عوض شد|بسته شد):/.test(l)).join('\n'));
  assert.deepEqual(numbered.filter((f) => marks(f) !== index.get(f)), []);
});

test('every § cited from the decision ledger is in it', () => {
  const heads = new Set(numbered.flatMap(sectionsOf));
  const cites = files.filter((f) => /\.(md|tsx?|mjs|css|js)$/.test(f)).flatMap((f) => [...read(f).matchAll(/decisions(?:\.md)?`?\)?,?[ \n*]*§([۰-۹0-9]+)/g)].filter((m) => !heads.has(latin(m[1]))).map((m) => `${f} → §${m[1]}`));
  assert.deepEqual(cites, []);
});

// the third destination was renamed twice while navigation.md still said «منبع»
test('the docs name the destinations as the app does', () => {
  const app = read('src/components/shell/AppNavigation.tsx');
  const names = ['home', 'thinking', 'context', 'assets'].map((id) => app.match(new RegExp(`id: '${id}', label: '([^']+)'`))?.[1]);
  assert.ok(read('docs/design-system/navigation.md').includes(`**${names.join(' · ')}**`), `navigation.md should say ${names.join(' · ')}`);
  assert.ok(read('CLAUDE.md').includes(names.join(' · ')), `CLAUDE.md should say ${names.join(' · ')}`);
  assert.ok(names.every((n) => read('docs/product.md').includes(`| **${n}** |`)), 'product.md should have a row for each destination');
});

// what is recorded about a person is a promise: #206 added four events and the doc kept listing the old ones
test('the test-data doc lists every event the browser may send', () => {
  const doc = read('docs/test-data.md');
  assert.deepEqual(UI_EVENTS.filter((e) => !doc.includes(`\`${e}\` |`) && !doc.includes(`\`${e}\` /`) && !doc.includes(`/ \`${e}\``)), []);
});
