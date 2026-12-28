import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PAGE_FORMS, UNKNOWN, scrubMessage, scrubName, scrubPath, scrubStack } from '../src/core/scrub.ts';
import { SERVER_FORMS } from './faultForms.ts';
import { messageOf } from './diagnostics.ts';
import { openDatabase } from './db/database.ts';

/** what a person could have written, in the places a library puts it: quoted, half quoted, unquoted, in digits */
const HERS = ['my secret plan', 'she said "leave him" today', "it's 'over'", '6037997112345678', 'me@home.ir', 'راز من', 'at home I cried', 'is not a function'];

test('a message is one of the known forms, or it is not known: no word of a person passes, quoted or not', () => {
  for (const hers of HERS) {
    for (const wrap of [(s: string) => s, (s: string) => `bad value ${s}`, (s: string) => `couldn't parse '${s}'`, (s: string) => `bad value "${s}`, (s: string) => `Unexpected token 'x', "${s}"... is not valid JSON`,
      (s: string) => `${s} is not defined`, (s: string) => `Failed to execute 'setItem' on 'Storage': ${s}`, (s: string) => `invalid input syntax for type json: ${s}`, (s: string) => `UNIQUE constraint failed: ${s}`]) {
      for (const forms of [PAGE_FORMS, SERVER_FORMS]) {
        const kept = scrubMessage(wrap(hers), forms);
        // the whole of what is kept is the form's own words
        assert.ok(forms.includes(kept.replaceAll('…', '*').replace("'setItem' on 'Storage'", () => "'$' on '$'")), `${wrap(hers)} → ${kept}`);
      }
    }
  }
});

test('the variable part goes, the form stays; a number or a name of our database stays where the engine puts one', () => {
  const said: Array<[message: string, kept: string]> = [
    ['Cannot read properties of undefined (reading \'title\')', 'Cannot read properties of undefined (reading …)'],
    ['undefined is not an object (evaluating \'a.title\')', 'undefined is not an object…'],
    ['Minified React error #310; visit https://react.dev/errors/310 for the full message', 'Minified React error #310…'],
    ['UNIQUE constraint failed: thoughts.id, thoughts.user_id', 'UNIQUE constraint failed: thoughts.id, thoughts.user_id'],
    ['duplicate key value violates unique constraint "kv_pkey"', 'duplicate key value violates unique constraint "kv_pkey"'],
    ['kavenegar 400 418', 'kavenegar 400 418'],
    ['Failed to execute \'add\' on \'DOMTokenList\': The token provided (\'my secret\') contains HTML space characters', 'Failed to execute \'add\' on \'DOMTokenList\'…'],
  ];
  for (const [message, kept] of said) assert.equal(scrubMessage(message, SERVER_FORMS), kept);
  // what the page cleaned, the server reads as the same
  for (const form of SERVER_FORMS) { const once = scrubMessage(form.replace(/\*/g, 'x').replace('##', '#7').replace(/#(?!\d)/g, '7').replace(/@/g, 'a.b').replace(/\$/g, 'open'), SERVER_FORMS); assert.notEqual(once, form === UNKNOWN ? '' : UNKNOWN, form); assert.equal(scrubMessage(once, SERVER_FORMS), once, form); }
  assert.equal(scrubMessage({ secret: 1 }), UNKNOWN);
});

test('a form is quick to read: at most three open parts, so a chosen message cannot hold the server', () => {
  assert.deepEqual(SERVER_FORMS.filter((form) => form.split('*').length > 4), []);
});

test('what is not known keeps the library\'s own code of the fault', () => {
  assert.equal(messageOf({ message: 'row is too big: my secret', code: '54000' }), `${UNKNOWN} (54000)`);
  assert.equal(messageOf({ message: 'x', code: 'SQLITE_IOERR_WRITE' }), `${UNKNOWN} (SQLITE_IOERR_WRITE)`);
  for (const code of ['HELLO', 'my secret', 'راز', 12]) assert.equal(messageOf({ message: 'x', code }), UNKNOWN);
});

test('every message we throw ourselves has a form', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'server', 'server.ts'], { encoding: 'utf8' }).split('\n')
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$|testkit|\/testing\/|faultyDb/.test(f));
  const missing: string[] = [];
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/new (?:Type|Range|Syntax)?Error\((?:'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`)/g)) {
      const said = (m[1] ?? m[2]).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '7').replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
      if (scrubMessage(said, f.startsWith('src/') ? PAGE_FORMS : SERVER_FORMS) === UNKNOWN) missing.push(`${f}: ${said}`);
    }
  }
  assert.deepEqual(missing, [], 'add its form to PAGE_FORMS (src/core/scrub.ts) or SERVER_FORMS (server/faultForms.ts)');
});

test('real faults of the engines we run on are recognised', () => {
  const faults: Array<() => unknown> = [
    () => (undefined as never as { a: { b: 1 } }).a, () => { (null as never as { a: number }).a = 1; }, () => (({}) as { go(): void }).go(), () => { const { a } = undefined as never; return a; },
    () => { const [x] = {} as unknown as number[]; return x; }, () => new ({} as unknown as new () => unknown)(), () => JSON.parse('{"my secret'), () => JSON.parse('my secret'), () => JSON.parse(''), () => { const a: Record<string, unknown> = {}; a.a = a; return JSON.stringify(a); },
    () => new Array(-1), () => 'x'.repeat(-1), () => new Date(NaN).toISOString(), () => new RegExp('(my secret'), () => decodeURIComponent('%'), () => ([] as number[]).reduce((a, b) => a + b), () => { (Object.freeze({ a: 1 }) as { a: number }).a = 2; },
    () => { const deep = (): unknown => [deep()]; return deep(); }, () => (1).toFixed(200), () => Object.keys(undefined as never), () => structuredClone(() => 1), () => new URL('my secret'), () => BigInt('my secret'),
  ];
  const db = openDatabase(':memory:');
  db.exec('CREATE TABLE zz (id TEXT PRIMARY KEY, n TEXT NOT NULL)'); db.exec("INSERT INTO zz VALUES ('my secret','1')");
  faults.push(() => db.exec("INSERT INTO zz VALUES ('my secret','1')"), () => db.exec("INSERT INTO zz VALUES ('b',NULL)"), () => db.prepare('SELECT * FROM nowhere').all(), () => db.prepare('SELECT nothing FROM zz').all(), () => db.prepare('SELEC my secret').all());
  const lost: string[] = [];
  for (const fault of faults) {
    try { fault(); lost.push(`no fault: ${fault}`); } catch (e) { const kept = messageOf(e as Error); assert.doesNotMatch(kept, /secret/); if (kept.startsWith(UNKNOWN)) lost.push(`${(e as Error).name}: ${(e as Error).message}`); }
  }
  assert.deepEqual(lost, []);
});

test('a stack keeps places in the code only', () => {
  const stack = 'Error: bad input: write to me@home.ir\nat home I said\nmy secret (12:30)\n    at async save (https://x.ir/assets/app-1.js?q=secret:10:20)\nload@https://x.ir/assets/app-1.js:3:4\n    at div\n    at /app/server/db/repo.ts:7:1\n    at Object.run (node:internal/x:1:2)\n    at Array.map (<anonymous>)';
  assert.equal(scrubStack(stack), 'at async save (https://x.ir/assets/app-1.js:10:20)\nat load (https://x.ir/assets/app-1.js:3:4)\nat /app/server/db/repo.ts:7:1\nat Object.run (node:internal/x:1:2)');
  assert.equal(scrubStack(scrubStack(stack)), scrubStack(stack), 'the server reads what the page sent as the same places');
  assert.equal(scrubStack('Error: x'), undefined);
  assert.ok(scrubStack(new Error('x').stack), 'a real stack has places');
});

test('a page path has no query and no hash; a type is a name in code', () => {
  assert.equal(scrubPath('/w/1?q=secret#join=code'), '/w/1');
  assert.equal(scrubPath('https://x.ir/'), undefined);
  assert.equal(scrubName('TypeError'), 'TypeError');
  assert.equal(scrubName('my secret'), 'Error');
});
