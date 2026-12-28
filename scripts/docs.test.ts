/**
 * The docs stay in step with the repository (docs/README.md, docs/current/README.md): what a machine can prove, it proves here. Every doc has one place and one
 * status in a map; every link and file path is real; every § cited from the decision ledger exists; the main destinations carry the
 * names the app shows. Whether a sentence is still true is not provable here: that is the PR's author and reviewer.
 *
 * History (status «سابقه») and the ledgers («دفتر») may name files that are gone, since they tell what was; only their links are checked.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { LIMITS } from '../src/core/limits';
import { UI_EVENTS } from '../src/core/activity';
import { KIND_ORDER, kindWord } from '../src/core/kinds';
import { openDatabase } from '../server/db/database';
import { indexRow } from './decisionsIndex';
import { buildPack, PACK_FILE } from './docs-pack';
import { CORE, FOLDER_MAPS, linksOf, LIVE, mapRows, MAPS, packedDocs, read } from './docsMap';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => f && existsSync(f));
const docs = files.filter((f) => f.startsWith('docs/') && f.endsWith('.md') && !MAPS.includes(f));

const latin = (s: string) => s.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));

const rows = mapRows();
const status = new Map(rows.map((r) => [r.file, r.status]));
const inFolderMap = new Set(FOLDER_MAPS.flatMap(linksOf));
const current = ['CLAUDE.md', 'README.md', ...MAPS, ...docs.filter((f) => status.get(f) === 'جاری' || f.startsWith(LIVE))];

test('every doc is in the map once, with a known status', () => {
  assert.deepEqual(rows.filter((r) => !['جاری', 'دفتر', 'سابقه'].includes(r.status)), []);
  assert.equal(status.size, rows.length, 'a doc has two rows');
  assert.deepEqual(docs.filter((f) => !status.has(f) && !inFolderMap.has(f)), []);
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
test('what CLAUDE.md repeats from docs/current/engineering/development.md is the same, word for word', () => {
  const sections = (f: string) => new Map(read(f).split(/^## /m).slice(1).map((s) => [s.split('\n')[0], s.trim()]));
  const [claude, dev] = [sections('CLAUDE.md'), sections('docs/current/engineering/development.md')];
  assert.deepEqual(['اجرا و دستورها', 'قاعده‌های کد'].filter((name) => !dev.get(name) || claude.get(name) !== dev.get(name)), []);
  const kinds = KIND_ORDER.map(kindWord).join('، ');
  for (const f of ['CLAUDE.md', 'docs/current/product/product.md']) assert.ok(read(f).includes(kinds), `${f} should name the kinds: ${kinds}`);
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

// the owner hands docs/current/ to another AI: what is live is there and only there, so the folder is the whole product (decisions §۸۸)
test('the path alone tells what is live: docs/current/ holds all of it, docs/archive/ all history, and only the map is loose in docs/', () => {
  assert.deepEqual(docs.filter((f) => /^docs\/[^/]+$/.test(f)), []);
  assert.deepEqual(rows.filter((r) => (r.status === 'سابقه') !== r.file.startsWith('docs/archive/')).map((r) => r.file), []);
  assert.deepEqual(rows.filter((r) => r.status === 'جاری' && !r.file.startsWith(LIVE) && !r.file.startsWith('docs/knowledge/')).map((r) => r.file), []);
});

// handed over without the code: the flows must make sense on their own
test('a flow doc names no file and no code', () => {
  const flows = docs.filter((f) => f.startsWith(`${LIVE}flows/`));
  assert.ok(flows.length >= 8);
  assert.deepEqual(flows.flatMap((f) => (read(f).match(/`[^`]*`/g) ?? []).filter((c) => !/^`(N|@|\?|Ctrl\/⌘\+[A-Z])`$/.test(c)).map((c) => `${f} → ${c}`)), []);
});

// a number in a doc is a copy: this one is worth having (a person asks for it), so it is checked
test('the limits the docs tell are the real ones', () => {
  const said = latin(read(`${LIVE}flows/saving-and-offline.md`)).replace(/٬/g, '');
  for (const text of [`${LIMITS.workspaces} فضا`, `${LIMITS.maxObjects} مورد فعال`, `${LIMITS.storedTextPerPerson / 1e6} میلیون نویسه`, `${LIMITS.importTextChars / 1e3} هزار نویسه`]) assert.ok(said.includes(text), text);
  const security = latin(read(`${LIVE}operations/security.md`));
  const days = (file: string, name: string) => read(file).match(new RegExp(`${name} = (\\d+)`))?.[1];
  for (const text of [`${days('server/auth/accounts.ts', 'SESSION_IDLE_DAYS')} روز بی‌استفاده`, `حداکثر ${days('server/auth/accounts.ts', 'SESSION_MAX_DAYS')} روز`, `${days('server/backup.ts', 'KEEP_DAYS')} نسخهٔ آخر`]) assert.ok(security.includes(text), text);
});

test('every link in a doc, and every docs path named in code, opens a file', () => {
  const broken = files.filter((f) => f.endsWith('.md')).flatMap((f) => linksOf(f).filter((l) => !existsSync(l)).map((l) => `${f} → ${l}`));
  const code = files.filter((f) => /\.(tsx?|mjs|css|py|ya?ml)$/.test(f) && f !== 'scripts/docs.test.ts');
  // a released migration's name is recorded in every live database, so it keeps the path it was released with
  const source = (f: string) => (f === 'server/db/migrations.ts' ? read(f).replace(/^\s*name: .*$/gm, '') : read(f));
  // docs/eval/ is where the evaluation script writes its report; nothing is kept there
  const cited = code.flatMap((f) => [...source(f).matchAll(/docs\/(?!eval\/)[\w./-]+\.md/g)].filter((m) => !existsSync(m[0])).map((m) => `${f} → ${m[0]}`));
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
  const vendor = 'docs/current/engineering/intelligence-providers.md'; // what an outside service's own API is called
  const gone = current.filter((f) => f !== vendor).flatMap((f) => [...read(f).matchAll(/`([^`\n]+)`/g)].flatMap((m) => m[1].match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []).filter((w) => isName.test(w) && !words.has(w)).map((w) => `${f} → ${w}`));
  assert.deepEqual([...new Set(gone)], []);
});

const ledger = 'docs/decisions/README.md';
const numbered = files.filter((f) => /^docs\/decisions\/\d{3}/.test(f) && !f.includes('/000-'));
// «§۵۹», «§۶۵ب», or «§۱۳–۱۶» for the one file that holds a range
const sectionsOf = (f: string) => {
  const [, a, b, letter] = latin(read(f)).match(/^# §(\d+)(?:–(\d+))?(ب?)\. /) ?? [];
  return Array.from({ length: Number(b ?? a) - Number(a) + 1 }, (_, i) => `${Number(a) + i}${letter}`);
};

test('a decision is one file, its § is its file number, and none is shared', () => {
  assert.ok(numbered.length > 80);
  const all = numbered.flatMap(sectionsOf);
  assert.equal(new Set(all).size, all.length, 'a § has two files');
  assert.deepEqual(numbered.filter((f) => sectionsOf(f)[0] !== f.split('/')[2].split('-')[0].replace(/^0+/, '').replace('b', 'ب')), []);
});

// it was written by hand, and every open pull request edited its last line: each merge put the others in conflict (decisions §۱۵۳)
test('the index of the decisions is built from their files: the title, and what a later decision changed', () => {
  const at = (n: string) => read(ledger).split('\n').find((l) => l.startsWith('| §') && l.split(' | ')[1]?.includes(`](${n}-`)) ?? '';
  assert.match(at('085'), /^\| §۸۵ \| \[نام تب سوم: «مبنا» .*\]\(085-third-tab-name\.md\) \| .*\[§۹۳\]\(093-/);
  assert.match(at('021'), /\| بسته شد: راه A ماند/);
  assert.equal(numbered.filter((f) => !read(ledger).includes(`](${f.split('/')[2]})`)).length, 0);
  assert.throws(() => indexRow('200-x.md', 'بی عنوان'), /first line/);
  // the first thing under the title, so whoever opens the file sees at once what no longer holds
  const isMark = (l: string) => /^>? ?\*\*(عوض شد|بخشی عوض شد|بسته شد)/.test(l);
  assert.deepEqual(numbered.filter((f) => { const under = read(f).split('\n').slice(1).filter((l) => l.trim() && l.trim() !== '>'); const marks = under.filter(isMark).length; return !under.slice(0, marks).every(isMark); }), []);
  // a mark in another shape would silently stay out of the index
  assert.deepEqual(numbered.filter((f) => read(f).split('\n').some((l) => /^>? ?\*\*(عوض شد|بخشی عوض شد|بسته شد)/.test(l) && !/^> \*\*(عوض شد|بخشی عوض شد|بسته شد):\*\* .*\[§[^\]]+\]\(\d{3}/.test(l))), []);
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
  assert.ok(read('docs/current/design/system/navigation.md').includes(`**${names.join(' · ')}**`), `navigation.md should say ${names.join(' · ')}`);
  assert.ok(read('CLAUDE.md').includes(names.join(' · ')), `CLAUDE.md should say ${names.join(' · ')}`);
  assert.ok(names.every((n) => read('docs/current/product/product.md').includes(`| **${n}** |`)), 'product.md should have a row for each destination');
});

// what is recorded about a person is a promise: #206 added four events and the doc kept listing the old ones
test('the test-data doc lists every event the browser may send', () => {
  const doc = read('docs/current/operations/test-data.md');
  assert.deepEqual(UI_EVENTS.filter((e) => !doc.includes(`\`${e}\` |`) && !doc.includes(`\`${e}\` /`) && !doc.includes(`/ \`${e}\``)), []);
});

// data-model.md explained the concepts and nowhere said what is stored: a reader could not see every table and what it hangs on
test('the data-model doc has a row for every table, and none that is gone', () => {
  const db = openDatabase(':memory:', {});
  const said = [...read('docs/current/engineering/data-model.md').split('## مفهوم‌ها')[0].matchAll(/^\| (`[^|]+) \|/gm)].flatMap((m) => [...m[1].matchAll(/`(\w+)`/g)].map((x) => x[1]));
  assert.deepEqual([...said].sort(), db.tables().filter((n) => !n.startsWith('sqlite_')).sort());
  db.close();
});

const glossary = (name: string) => read('docs/current/product/glossary.md').split(/^## /m).find((s) => s.startsWith(`${name}\n`)) ?? '';
const cells = (section: string) => section.split('\n').filter((l) => l.startsWith('| ')).slice(2).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));

// notes and thoughts overlapped for weeks because neither said what it is NOT (decisions §۱۱۵): a concept with no neighbour has no boundary
test('every concept in the glossary says what sort it is, what it is, and how it differs from its nearest neighbour', () => {
  const words = [...glossary('واژه‌ها').matchAll(/^\| \*\*([^*]+)\*\* \|/gm)].flatMap((m) => m[1].split(' · '));
  const sorts = ['چیز', 'ویژگی', 'یک نوع مبنا', 'حالتِ مورد', 'حالتِ مورد و خروجی', 'رویداد', 'رابطه', 'کار', 'نما'];
  const rows = cells(glossary('بقیهٔ مفهوم‌ها'));
  assert.ok(rows.length >= 15);
  assert.deepEqual(rows.filter((r) => r.length !== 4 || !sorts.includes(r[1]) || r.some((c) => !c)).map((r) => r[0]), []);
  const [head, ...four] = [glossary('چهار چیز').split('\n').find((l) => l.startsWith('| |'))!.split('|').slice(2, -1).map((c) => c.trim()), ...cells(glossary('چهار چیز'))];
  assert.deepEqual(head, ['فکر', 'مبنا (مورد)', 'خروجی', 'یادداشت']);
  assert.deepEqual(four.filter((r) => r.length !== 5 || r.some((c) => !c)).map((r) => r[0]), []);
  // a view and an act have their own names on the screen, not a row among the words
  const named = rows.filter((r) => !['نما', 'کار', 'رویداد', 'ویژگی'].includes(r[1])).map((r) => r[0].replace(/\*/g, ''));
  assert.deepEqual(named.filter((n) => !words.includes(n)), []);
});

// a new table is where a new concept enters unnoticed: it is one the glossary defines, or it is named here as no concept of hers
test('every table holds a concept the glossary defines, or something she never meets as a thing', () => {
  const concept: Record<string, string> = {
    workspaces: 'فضا', tree_nodes: 'بخش', context_objects: 'مورد', context_object_versions: 'مورد', context_changes: 'تغییر', context_relationships: 'وابسته به',
    notes: 'یادداشت', note_earlier_texts: 'یادداشت', thoughts: 'فکر', thought_revisions: 'فکر', thought_events: 'فکر', thought_derivations: 'فکر', thought_about: 'فکر',
    files: 'فایل', file_chunks: 'فایل', deliverables: 'خروجی', text_versions: 'نسخهٔ قبلی', context_packs: 'درخواست', saved_packs: 'درخواست ذخیره‌شده', templates: 'قالب', metrics: 'پایش', measurements: 'پایش',
  };
  const noConcept = ['file_usage', 'specs', 'canvas_view_items', 'removal_batches', 'contradiction_judgments', 'context_judgments', 'intelligence_embeddings', 'intelligence_suggestions', 'intelligence_reactions',
    'accounts', 'auth_sessions', 'auth_codes', 'activity_events', 'client_errors', 'usage_events', 'chat_sessions', 'ledger', 'daily_usage', 'mcp_tokens', 'done_acts', 'kv', 'schema_migrations'];
  const db = openDatabase(':memory:', {});
  assert.deepEqual(db.tables().filter((n) => !n.startsWith('sqlite_')).sort(), [...Object.keys(concept), ...noConcept].sort());
  db.close();
  const page = read('docs/current/product/glossary.md');
  assert.deepEqual([...new Set(Object.values(concept))].filter((c) => !page.includes(`**${c}**`)), []);
});

// the glossary says what a word means, content.md which word the interface writes: content.md once named the state of an outdated output with a word the app did not use
test('the glossary and the interface words name each concept the same, and none of them is a banned word', () => {
  const terms = [...glossary('واژه‌ها').matchAll(/^\| \*\*([^*]+)\*\* \|/gm)].flatMap((m) => m[1].split(' · '));
  const concepts = read('docs/current/design/system/content.md').split('### مفهوم‌ها')[1].split('###')[0];
  const written = [...concepts.matchAll(/^\| [^|]+ \| ([^|]+) \|/gm)].flatMap((m) => [...m[1].matchAll(/\*\*([^*]+)\*\*/g)].map((x) => x[1]));
  assert.ok(written.length > 15);
  assert.deepEqual(written.filter((w) => !terms.includes(w)), []);
  const banned: Array<{ pattern: string; flags: string }> = JSON.parse(read('src/ui/bannedWords.json'));
  assert.deepEqual(terms.filter((w) => banned.some((b) => new RegExp(b.pattern, b.flags).test(w))), []);
});
