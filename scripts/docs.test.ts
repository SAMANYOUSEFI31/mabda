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

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f));
const read = (f: string) => readFileSync(f, 'utf8');
const docs = files.filter((f) => f.startsWith('docs/') && f.endsWith('.md') && f !== 'docs/README.md');
const linksOf = (f: string) => [...read(f).matchAll(/\]\((?![a-z]+:|#)([^)#\s]+\.[a-z]+)(?:#[^)]*)?\)/g)].map((m) => normalize(join(dirname(f), m[1])));

const rows = [...read('docs/README.md').matchAll(/^\| \[[^\]]+\]\(([^)]+)\) \|.*\| (\S+) \|$/gm)].map((m) => ({ file: `docs/${m[1]}`, status: m[2] }));
const status = new Map(rows.map((r) => [r.file, r.status]));
// the design system's folder keeps its own map, one row per file
const system = new Set(linksOf('docs/design-system/README.md'));
const current = ['CLAUDE.md', 'README.md', 'docs/README.md', ...docs.filter((f) => status.get(f) === 'جاری' || f.startsWith('docs/design-system/'))];

test('every doc is in the map once, with a known status', () => {
  assert.deepEqual(rows.filter((r) => !['جاری', 'دفتر', 'سابقه'].includes(r.status)), []);
  assert.equal(status.size, rows.length, 'a doc has two rows');
  assert.deepEqual(docs.filter((f) => !status.has(f) && !(f.startsWith('docs/design-system/') && system.has(f))), []);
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

test('every § cited from the decision ledger is in it', () => {
  const heads = new Set<string>();
  for (const [, a, b] of read('docs/ux/decisions.md').matchAll(/^#{2,3} §?([۰-۹]+)(?:[–-]([۰-۹]+))?/gm)) {
    const n = (s: string) => Number([...s].map((c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).join(''));
    for (let i = n(a); i <= n(b ?? a); i++) heads.add(i.toLocaleString('fa-IR', { useGrouping: false }));
  }
  const cites = files.filter((f) => /\.(md|tsx?|mjs|css)$/.test(f)).flatMap((f) => [...read(f).matchAll(/decisions\.md`?\)?,? ?§([۰-۹]+)/g)].filter((m) => !heads.has(m[1])).map((m) => `${f} → §${m[1]}`));
  assert.ok(heads.size > 80);
  assert.deepEqual(cites, []);
});

// the third destination was renamed twice while navigation.md still said «منبع»
test('the navigation doc names the destinations as the app does', () => {
  const app = read('src/components/shell/AppNavigation.tsx');
  const names = ['home', 'thinking', 'context', 'assets'].map((id) => app.match(new RegExp(`id: '${id}', label: '([^']+)'`))?.[1]);
  assert.ok(read('docs/design-system/navigation.md').includes(`**${names.join(' · ')}**`), `navigation.md should say ${names.join(' · ')}`);
});

// what is recorded about a person is a promise: #206 added four events and the doc kept listing the old ones
test('the test-data doc lists every event the browser may send', () => {
  const doc = read('docs/test-data.md');
  assert.deepEqual(UI_EVENTS.filter((e) => !doc.includes(`\`${e}\` |`) && !doc.includes(`\`${e}\` /`) && !doc.includes(`/ \`${e}\``)), []);
});
