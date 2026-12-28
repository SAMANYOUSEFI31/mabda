import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parseSync } from 'vite';
import { clearOnceSaved, saveThenClose } from './saveFlow';

test('a saved form closes after the save and its follow-ups', async () => {
  const order: string[] = [];
  const r = await saveThenClose(async () => { order.push('save'); return { id: 'a' }; }, () => order.push('close'), async (v) => { order.push(`after:${v.id}`); });
  assert.deepEqual(order, ['save', 'after:a', 'close']);
  assert.equal(r.ok, true);
});

test('a 409 (the caller shows the error and returns nothing) keeps the dialog open: her text is not lost', async () => {
  let closed = false;
  const r = await saveThenClose(async () => undefined, () => { closed = true; });
  assert.equal(closed, false);
  assert.equal(r.ok, false);
});

test('a thrown error keeps the dialog open too', async () => {
  let closed = false;
  const r = await saveThenClose(async () => { throw new Error('409'); }, () => { closed = true; });
  assert.equal(closed, false);
  assert.equal(r.ok, false);
});

test('the dialog does not close before the server answers', async () => {
  let release!: (v: { id: string }) => void;
  let closed = false;
  const p = saveThenClose(() => new Promise<{ id: string }>((res) => { release = res; }), () => { closed = true; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(closed, false, 'still open while the request is on its way');
  release({ id: 'x' });
  await p;
  assert.equal(closed, true);
});

test('clearOnceSaved: the box empties only after `true`; a failure or a thrown error leaves what she typed (docs/decisions §۱۳۵)', async () => {
  const box = { text: 'نوشتهٔ او' };
  const clear = () => { box.text = ''; };
  assert.equal(await clearOnceSaved(async () => false, clear), false);
  assert.equal(box.text, 'نوشتهٔ او');
  // a handler that hides its failure does not compile; one that slips through a cast still clears nothing
  assert.equal(await clearOnceSaved((async () => undefined) as unknown as () => Promise<boolean>, clear), false);
  assert.equal(box.text, 'نوشتهٔ او');
  await assert.rejects(clearOnceSaved(async () => { throw new Error('409'); }, clear));
  assert.equal(box.text, 'نوشتهٔ او');
  assert.equal(await clearOnceSaved(async () => true, clear), true);
  assert.equal(box.text, '');
});

/** what tells her «done»: a success message, a step for «واگرد», a box that empties itself or closes */
const TELLS_DONE = /intent: 'success'|\bpush\(\{|\b(?:onClose|closeAll|p\.onClose)\(\)|\bset[A-Z]\w*\((?:''|null|\[\]|\{\})\)/;
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [`${dir}/${e.name}`] : []));
type N = { type: string; start: number; end: number; [k: string]: unknown };
/** the act awaited by this statement, when its answer is dropped (`await onSave(x);`) or only kept in a name (`const r = await attempt(…);`) */
const actOf = (s: N, text: string, act: RegExp): { name?: string } | undefined => {
  const called = (e?: N | null) => {
    if (e?.type !== 'AwaitExpression') return false;
    let c = e.argument as N;
    if (c.type === 'ChainExpression') c = c.expression as N;
    const callee = c.type === 'CallExpression' ? (c.callee as N) : undefined;
    return !!callee && act.test(text.slice(callee.start, callee.end).split(/\??\./).at(-1)!);
  };
  if (s.type === 'ExpressionStatement') return called(s.expression as N) ? {} : undefined;
  if (s.type !== 'VariableDeclaration') return undefined;
  const d = (s.declarations as N[])[0];
  return called(d.init as N | null) ? { name: text.slice((d.id as N).start, (d.id as N).end) } : undefined;
};
/** places that tell her «done» after an act without having looked at its answer */
function untested(file: string, text: string, act: RegExp): string[] {
  const parsed = parseSync(file, text);
  assert.deepEqual(parsed.errors, [], file);
  const out: string[] = [];
  const at = (n: N) => text.slice(n.start, n.end);
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (!n || typeof n !== 'object') return;
    const node = n as N;
    if (node.type === 'BlockStatement') (node.body as N[]).forEach((s, i, all) => {
      const a = actOf(s, text, act);
      if (!a) return;
      for (const next of all.slice(i + 1)) {
        if (a.name && next.type === 'IfStatement' && new RegExp(`\\b${a.name}\\b`).test(at(next.test as N))) return; // looked at
        if (TELLS_DONE.test(at(next))) { out.push(`${file}:${text.slice(0, s.start).split('\n').length}`); return; }
      }
    });
    Object.values(node).forEach(walk);
  };
  walk(parsed.program);
  return out;
}

test('nowhere in the interface is «done» said, or a box emptied, after an act whose answer nobody looked at', () => {
  // the check itself sees the faults it is here for
  assert.equal(untested('x.tsx', "async () => { await p.onConnect(c); toast.show({ intent: 'success', message: 'وصل شد' }); }", /^on[A-Z]/).length, 1);
  assert.equal(untested('x.tsx', "async () => { await onRecord(id, n); setRaw(''); }", /^on[A-Z]/).length, 1);
  assert.equal(untested('x.ts', "async () => { const r = await setStatus(id, 'Archived'); if (r) show(r); }", /^setStatus$/).length, 0);
  assert.equal(untested('x.ts', "async () => { const r = await setStatus(id, 'Archived'); toast.show({ intent: 'success' }); }", /^setStatus$/).length, 1);
  const found = [
    ...sources('src/components').flatMap((f) => untested(f, readFileSync(f, 'utf8'), /^on[A-Z]/)),
    ...sources('src/app').flatMap((f) => untested(f, readFileSync(f, 'utf8'), /^(attempt|setStatus|handle[A-Z]\w*|on[A-Z]\w*)$/)),
  ];
  assert.deepEqual(found, []);
});
