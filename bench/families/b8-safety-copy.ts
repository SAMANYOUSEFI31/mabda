/**
 * B8 — the whole-repo sweeps: (1) every write that REPLACES something she wrote (a text, a name, a list) refuses a copy older than
 * what is stored (409) instead of overwriting it in silence — checked on the server route AND on the client call that must send what
 * it saw; (2) button labels are 1–3 words (docs/current/design/system/content.md); (3) the design-token guard (check:design) passes.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { aspect, type FamilyResult } from '../lib';
import { buttonLabels } from '../buttons';

const read = (f: string) => fs.readFileSync(f, 'utf8');
/** the handler of a route: from its registration line to the next registration */
function handler(file: string, marker: string): string {
  const s = read(file);
  const at = s.indexOf(marker);
  if (at < 0) return '';
  const next = s.indexOf('router.', at + marker.length);
  return s.slice(at, next < 0 ? undefined : next);
}
const clientCall = (fn: string) => read('src/services/dataApi.ts').split('\n').filter((l) => l.trimStart().startsWith(`${fn}:`)).join('\n');

/** [what she would lose, server file, route marker, dataApi function; none = no page sends this write (only the sample builder does), and that is checked too] */
const WRITES: Array<[string, string, string, string | undefined]> = [
  ['متن دانش', 'server/db/routes/objects.ts', "router.patch('/workspaces/:wid/objects/:id'", 'updateObject'],
  ['تأیید پیش‌نویس', 'server/db/routes/objects.ts', "draft/approve'", 'approveDraft'],
  ['رد پیش‌نویس', 'server/db/routes/objects.ts', "router.delete('/workspaces/:wid/objects/:id/draft'", 'rejectDraft'],
  ['جایگزینی دانش', 'server/db/routes/objects.ts', "objects/:id/supersede'", undefined],
  ['جایگزینی با پیشنهاد', 'server/db/routes/canvas.ts', "objects/:id/replace'", 'replaceWith'],
  ['متن یادداشت', 'server/db/routes/notes-thoughts.ts', "router.patch('/workspaces/:wid/notes/:id'", 'updateNote'],
  ['متن فکر', 'server/db/routes/notes-thoughts.ts', "thoughts/:id/revise'", 'reviseThought'],
  ['نام و توضیح بخش', 'server/db/routes/nodes.ts', "router.patch('/workspaces/:wid/nodes/:id'", 'renameNode'],
  ['فهرست وابستگی‌ها', 'server/db/routes/canvas.ts', "objects/:id/dependencies'", 'setDependencies'],
  ['خروجی (نام و متن)', 'server/db/routes/outputs.ts', "deliverables/:id'", 'saveDeliverable'],
];

/** surfaces that are frozen (managed AI) or owner-only test tools: not part of the product a tester sees */
const OUT_OF_PRODUCT = ['TestDataSection', 'TestLivePanel', 'CoachPanel', 'NodeThreadPanel'];

export function runB8(): FamilyResult {
  const w = aspect('قفل ۴۰۹ روی نوشتن‌های جایگزین‌کننده');
  for (const [what, file, marker, fn] of WRITES) {
    const server = /expect/i.test(handler(file, marker));
    const client = fn ? /expected/i.test(clientCall(fn)) : !read('src/services/dataApi.ts').includes(`/${marker.replace(/^.*\/|'$/g, '')}\``);
    w.add(what, server && client ? 'right' : 'false', `server ${server ? '✓' : '✗'} client ${client ? '✓' : '✗'}`);
  }
  const b = aspect('برچسب دکمه ≤ ۳ واژه (بازشونده ≤ ۶)');
  for (const l of buttonLabels('src')) {
    if (OUT_OF_PRODUCT.some((x) => l.file.includes(x))) continue;
    b.add(`${l.file}:${l.line} ${l.label}`, l.words <= (l.disclosure ? 6 : 3) ? 'right' : 'miss', String(l.words));
  }
  const t = aspect('نگهبان توکن‌ها (check:design)');
  try { execFileSync('node', ['scripts/check-design.mjs'], { stdio: 'pipe' }); t.add('check-design', 'right'); } catch { t.add('check-design', 'false'); }
  return { code: 'B8', name: 'ایمنی نوشتن، متن دکمه‌ها و توکن‌ها', aspects: [w, b, t] };
}
