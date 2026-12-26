/**
 * The Mabda benchmark: `bun run bench` (or `npx tsx bench/run.ts`). Prints a score per family and aspect, and every false claim.
 * `--json <file>` also writes the full result. Exit code 1 when any family has a false claim (✗), or when an
 * aspect has more true-but-out-of-place offers (نابجا) than its own limit; a miss (~) is reported, never gated
 * (the product's rule: precise or silent; docs/current/engineering/bench.md «آستانه»).
 * Principles and scoring: docs/current/engineering/bench.md.
 */
import fs from 'node:fs';
import { aspectScore, familyScore, type FamilyResult } from './lib';
import { runB1 } from './families/b1-normalize';
import { runB2 } from './families/b2-add';
import { runB3 } from './families/b3-quantities';
import { runB4 } from './families/b4-answer';
import { runB5 } from './families/b5-graph';
import { runB6 } from './families/b6-search';
import { runB7 } from './families/b7-calendar';
import { runB8 } from './families/b8-safety-copy';
import { runB9 } from './families/b9-canvas';
import { runB10 } from './families/b10-contradictions';
import { runB11 } from './families/b11-defaults';
import { runB12 } from './families/b12-heldout';

export function runAll(): FamilyResult[] {
  return [runB1(), runB2(), runB3(), runB4(), runB5(), runB6(), runB7(), runB8(), runB9(), runB10(), runB11(), runB12()];
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('bench/run.ts')) {
  const families = runAll();
  const verbose = process.argv.includes('--verbose');
  let fail = false;
  const rows: string[] = [];
  for (const f of families) {
    const s = familyScore(f);
    const wrong = f.aspects.reduce((t, a) => t + aspectScore(a).false, 0);
    const missed = f.aspects.reduce((t, a) => t + aspectScore(a).miss, 0);
    const stray = f.aspects.reduce((t, a) => t + aspectScore(a).stray, 0);
    if (wrong > 0 || f.aspects.some((a) => aspectScore(a).stray > (a.strayLimit ?? 0))) fail = true;
    rows.push(`${f.code}  ${s.toFixed(1).padStart(5)}  ${f.name}  [${wrong ? `✗ ${wrong} غلط` : 'بی‌غلط'}${stray ? `، ${stray} نابجا` : ''}${missed ? `، ${missed} جاافتاده` : ''}]`);
    for (const a of f.aspects) {
      const x = aspectScore(a);
      rows.push(`      ${x.score.toFixed(1).padStart(5)}  ${a.name}  (${x.right}✓ ${x.miss}~ ${x.false}✗ / ${x.n})${x.stray || a.strayLimit ? `  نابجا: ${x.stray} از سقف ${a.strayLimit ?? 0}${x.stray > (a.strayLimit ?? 0) ? '  ✗ بیش از سقف' : ''}` : ''}`);
      for (const c of a.cases) if (c.outcome === 'false' || c.outcome === 'stray' || (verbose && c.outcome === 'miss')) rows.push(`             ${c.outcome === 'false' ? '✗' : c.outcome === 'stray' ? 'نابجا' : '~'} ${c.id}${c.note ? `  → ${c.note}` : ''}`);
    }
  }
  const overall = families.reduce((t, f) => t + familyScore(f), 0) / families.length;
  rows.push(`\nکل: ${overall.toFixed(1)}`);
  console.log(rows.join('\n'));
  const j = process.argv.indexOf('--json');
  if (j > 0 && process.argv[j + 1]) fs.writeFileSync(process.argv[j + 1], JSON.stringify(families.map((f) => ({ ...f, score: familyScore(f), aspects: f.aspects.map((a) => ({ ...a, ...aspectScore(a) })) })), null, 1));
  process.exitCode = fail ? 1 : 0;
}
