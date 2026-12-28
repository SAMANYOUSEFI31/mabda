/**
 * Which part of the code may import which (docs/current/engineering/system-design.md «لایه‌ها»). The rules of the product stay in src/core,
 * apart from the screen and the server, only as long as nothing pulls them in: one import the wrong way and a rule can no longer be
 * tested, or reused by the other side, on its own. Red means a dependency was added in a new direction: move the code to the layer both
 * sides may read, or change the table and the doc with a reason.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'server'], { encoding: 'utf8' }).split('\n')
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && existsSync(f));

/** from the top: src/app wires the screens, src/components draws them; both sides end in src/core and src/types */
const layerOf = (f: string) => {
  if (f.startsWith('server/')) return 'server';
  if (f === 'src/types.ts' || f.startsWith('src/types/')) return 'types';
  return /^src\/(core|ui|services|components|app)\//.exec(f)?.[1] ?? 'root';
};
const may: Record<string, string[]> = {
  types: ['core'],
  core: ['types'],
  ui: ['core', 'types'],
  services: ['core', 'types'],
  components: ['ui', 'services', 'core', 'types'],
  app: ['components', 'ui', 'services', 'core', 'types'],
  root: ['app', 'components', 'ui', 'services', 'core', 'types'],
  server: ['core', 'types'],
};
/** the crossings there are, each with its reason; a new one is a decision, not a line to add */
const allowed: Record<string, string> = {
  'core → src/ui/format.ts': 'numbers and dates are written one way, in the sentences of the engines too',
  'server → src/ui/format.ts': 'the same words and digits in a message of the server',
  'components → src/app/shell/SessionGate.tsx': 'who is signed in',
};

const resolve = (from: string, spec: string) => {
  const base = normalize(join(dirname(from), spec));
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((p) => existsSync(p) && statSync(p).isFile());
};
const imports = files.flatMap((from) => [...readFileSync(from, 'utf8').matchAll(/(?:\bfrom|\bimport\(|\bimport)\s*['"](\.[^'"]+)['"]/g)].map((m) => ({ from, to: resolve(from, m[1]) })));

test('every import goes down the layers, or is a crossing with a reason', () => {
  assert.ok(imports.filter((i) => i.to).length > 1000, 'the imports are not being read');
  const crossings = imports.flatMap(({ from, to }) => {
    if (!to) return [];
    const [a, b] = [layerOf(from), layerOf(to)];
    return a === b || may[a].includes(b) ? [] : [{ from, to, key: `${a} → ${to}` }];
  });
  assert.deepEqual(crossings.filter((c) => !(c.key in allowed)).map((c) => `${c.from} → ${c.to}`), []);
  assert.deepEqual(Object.keys(allowed).filter((k) => !crossings.some((c) => c.key === k)), [], 'a crossing that is gone: take its line away');
});

test('the engines ask nothing of the world: no server, no storage, no request, no React', () => {
  const core = files.filter((f) => f.startsWith('src/core/'));
  assert.ok(core.length > 100);
  // whether single-letter shortcuts are on: a choice of this device, read by the shortcut table itself
  const own = ['src/core/shortcuts.ts → localStorage'];
  const asked = core.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/from\s*['"]((?:react|react-dom|express|pg|better-sqlite3|node:[^'"]+)(?:\/[^'"]*)?)['"]|\b(fetch)\(|\b(localStorage|sessionStorage)\./g)].map((m) => `${f} → ${m[1] ?? m[2] ?? m[3]}`));
  assert.deepEqual([...new Set(asked)], own);
});
