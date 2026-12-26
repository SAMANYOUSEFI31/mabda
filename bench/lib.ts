/**
 * The scoring rules of the Mabda benchmark (docs/current/engineering/bench.md). One case = one input with the answer a careful person would give.
 * Every case ends in one of four outcomes:
 *   right — what it did or said is right (including staying quiet where nothing should be said)
 *   miss  — it stayed quiet (or did not match) where it could have helped: safe, but incomplete
 *   stray — what it offered is true but out of place: nothing was done and no word of it is untrue, but a careful person would not have
 *           offered it. Its own number, never folded into «miss», with a ceiling per aspect (`strayLimit`) that fails the run
 *   false — it DID or SAID something wrong (a wrong kind set, a «duplicate» that is not one, a wrong number, a route under a card)
 * Score of an aspect = 100 × (right + ½·miss) / (cases + 2·false): a false claim costs three times a case, so precision dominates
 * (the identity: trusted for precision). Precision of an aspect = claims that were right / claims made.
 */
export type Outcome = 'right' | 'miss' | 'stray' | 'false';

export interface CaseResult { id: string; outcome: Outcome; note?: string }

export interface AspectResult { name: string; cases: CaseResult[]; /** how many «stray» this aspect may have (0 unless said); lower it when a rule gets better, never raise it to pass */ strayLimit?: number }

export interface FamilyResult { code: string; name: string; aspects: AspectResult[] }

export function aspectScore(a: AspectResult): { score: number; right: number; miss: number; stray: number; false: number; n: number } {
  let right = 0, miss = 0, stray = 0, f = 0;
  for (const c of a.cases) { if (c.outcome === 'right') right++; else if (c.outcome === 'miss') miss++; else if (c.outcome === 'stray') stray++; else f++; }
  const n = a.cases.length;
  const score = n ? (100 * (right + 0.5 * miss)) / (n + 2 * f) : 100;
  return { score, right, miss, stray, false: f, n };
}

/** a family's score: its aspects weighted by their number of cases */
export function familyScore(f: FamilyResult): number {
  let num = 0, den = 0;
  for (const a of f.aspects) { const s = aspectScore(a); num += s.score * s.n; den += s.n; }
  return den ? num / den : 100;
}

/** a small builder: `check(id, outcome, note?)` */
export function aspect(name: string, strayLimit = 0): AspectResult & { add: (id: string, outcome: Outcome, note?: string) => void } {
  const cases: CaseResult[] = [];
  return { name, cases, strayLimit, add: (id, outcome, note) => cases.push({ id, outcome, ...(note ? { note } : {}) }) };
}

/** for a function with one right answer (a fold, a date, a number): equal → right, else false */
export const exact = (got: unknown, want: unknown): Outcome => (JSON.stringify(got) === JSON.stringify(want) ? 'right' : 'false');

/** a deterministic pseudo-random generator (mulberry32), so a property run is the same every time */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
