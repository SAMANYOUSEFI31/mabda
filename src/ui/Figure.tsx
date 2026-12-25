import { useEffect, useId, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion.ts';
import { NuqtaShape } from './Nuqta.tsx';
import { bowl, deep, place, reed, wayLine } from './reed.ts';
import type { Way } from './reed.ts';

/**
 * «طرح زنده» (docs/current/design/system/figures.md): the one picture Mabda draws, written with the pen its letters come from.
 * A letter with no dot could be ب، پ، ت or ث; the dot settles which. So a thought is a stroke whose dot is still hollow, and
 * knowledge is the same stroke with the dot filled: the product's own signs (Nuqta), never a new one.
 *
 * It stands only in an empty main place, plays once when it is first seen, then rests on a frame that is complete by itself;
 * with «کاهش حرکت» it is that frame from the start. It says nothing the words beside it do not, so a screen reader skips it.
 */
export type FigureName = 'start' | 'thinking' | 'basis' | 'outputs';

/** beats (`--duration-beat`): `at` it is written, `dot` its hollow dot lands, `sure` the dot fills and the ink darkens */
export interface Stroke { way: Way; nib: number; at: number; dot?: { x: number; y: number; r: number; at: number; sure?: number; from?: readonly [number, number] } }
export interface Scene { strokes: Stroke[]; /** a ruled line or a leaf: paper, there from the first moment */ paper?: string }

export const VIEW = { w: 320, h: 128 } as const;

export const SCENES: Record<FigureName, Scene> = {
  // the first thing she writes: a stroke, a dot that is not sure yet, then sure
  start: { strokes: [{ way: place(bowl(256, 1.3), 54, 8), nib: 21, at: 1, dot: { x: 182, y: 111, r: 14, at: 7, sure: 13 } }] },
  // سیاه‌مشق: a practice sheet, strokes at every angle, nothing settled
  thinking: {
    strokes: [
      { way: place(bowl(148, 0.78), 163, 20, -7), nib: 13, at: 1, dot: { x: 227, y: 76, r: 7.5, at: 5 } },
      { way: place(deep(0.92), 84, 1, 8), nib: 12.5, at: 6, dot: { x: 113, y: 24, r: 7.5, at: 9 } },
      { way: place(bowl(166, 0.72), 22, 62, 3), nib: 13, at: 10, dot: { x: 98, y: 121, r: 7.5, at: 14 } },
      { way: place(deep(0.74), 259, 72, -11), nib: 10.5, at: 15, dot: { x: 285, y: 87, r: 6.5, at: 18 } },
    ],
  },
  // one ruled line, the same strokes in order on it, every dot filled: «بُن», the root a thing stands on
  basis: {
    paper: 'M2 88H318',
    strokes: [
      { way: place(bowl(186, 1), 126, 24), nib: 17, at: 1, dot: { x: 218, y: 108, r: 11, at: 5, sure: 8 } },
      { way: place(deep(1.2), 22, 6), nib: 17, at: 10, dot: { x: 60, y: 32, r: 11, at: 13, sure: 16 } },
    ],
  },
  // what is sure (right) and a leaf made of it (left): each line on the leaf carries the dot of what it rests on
  outputs: {
    paper: 'M34 3H134a6 6 0 0 1 6 6V119a6 6 0 0 1-6 6H34a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6z',
    strokes: [
      { way: place(bowl(114, 0.54), 200, 4), nib: 10, at: 1, dot: { x: 256, y: 52, r: 6.5, at: 5, sure: 5 } },
      { way: place(bowl(114, 0.54), 200, 70), nib: 10, at: 4, dot: { x: 256, y: 118, r: 6.5, at: 8, sure: 8 } },
      { way: place(bowl(68, 0.32), 42, 30), nib: 6, at: 13, dot: { x: 124, y: 40, r: 5, at: 10, sure: 10, from: [256, 52] } },
      { way: place(bowl(68, 0.32), 42, 78), nib: 6, at: 18, dot: { x: 124, y: 88, r: 5, at: 15, sure: 15, from: [256, 118] } },
    ],
  },
};

const FULL = 256; // the widest stroke; a shorter one takes its share of `--duration-write`, so the hand keeps one speed
const DRAWN = Object.fromEntries(Object.entries(SCENES).map(([k, s]) => [k, s.strokes.map((x) => {
  const xs = x.way.map((p) => p[0]);
  return { ink: reed(x.way, x.nib), line: wayLine(x.way, x.nib), share: Math.max(0.3, (Math.max(...xs) - Math.min(...xs)) / FULL) };
})])) as unknown as Record<FigureName, { ink: string; line: string; share: number }[]>;

/** already played in this visit: coming back to an empty place finds the picture at rest, not a show again */
const played = new Set<FigureName>();
const beat = (v: number) => ({ '--at': v }) as React.CSSProperties;

export function Figure({ name, className }: { name: FigureName; className?: string }) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [state, setState] = useState<'wait' | 'run' | 'rest'>(() => (played.has(name) || prefersReducedMotion() ? 'rest' : 'wait'));
  const [turn, setTurn] = useState(0);
  const scene = SCENES[name];
  // it waits until it is really in view (below the fold on a small phone nobody would see it play)
  useEffect(() => {
    const el = svg.current;
    if (state !== 'wait' || !el) return;
    if (typeof IntersectionObserver === 'undefined') { setState('rest'); return; }
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setState('run'); }, { threshold: 0.9 });
    o.observe(el);
    return () => o.disconnect();
  }, [state, turn]);
  useEffect(() => {
    const el = svg.current;
    if (state !== 'run' || !el) return;
    let on = true;
    const watch = () => {
      void Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(
        () => { if (on) { played.add(name); setState('rest'); } },
        () => { if (on) requestAnimationFrame(watch); }, // the page was hidden midway and the scene starts over: wait for that one
      );
    };
    watch();
    return () => { on = false; };
  }, [state, turn, name]);
  const again = () => { if (state === 'rest' && !prefersReducedMotion()) { setTurn((t) => t + 1); setState('wait'); } };
  return (
    <svg ref={svg} key={turn} viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} className={['mb-figure', className].filter(Boolean).join(' ')} data-figure={name} data-play={state} aria-hidden="true" focusable="false" onClick={again}>
      {scene.paper && <path className="mb-figure__paper" d={scene.paper} />}
      {scene.strokes.map((s, i) => {
        const d = DRAWN[name][i]; const dot = s.dot; const sure = dot?.sure !== undefined;
        return (
          <g key={i}>
            <mask id={`${id}${i}`} maskUnits="userSpaceOnUse" x="0" y="0" width={VIEW.w} height={VIEW.h}>
              <path className="mb-figure__way" d={d.line} pathLength={1} strokeWidth={s.nib * 1.7} style={{ ...beat(s.at), '--share': d.share } as React.CSSProperties} />
            </mask>
            <g mask={`url(#${id}${i})`}>
              <path className="mb-figure__ink" d={d.ink} />
              {sure && <path className="mb-figure__dark" d={d.ink} style={beat(Math.max(dot!.sure!, dot!.at))} />}
            </g>
            {dot && (
              <g transform={`translate(${dot.x} ${dot.y}) scale(${dot.r / 5.4}) translate(-6 -6)`}>
                {dot.from
                  ? <g className="mb-figure__come" style={{ ...beat(dot.at), '--x': `${(dot.from[0] - dot.x) * 5.4 / dot.r}px`, '--y': `${(dot.from[1] - dot.y) * 5.4 / dot.r}px` } as React.CSSProperties}><NuqtaShape state="truth" /></g>
                  : <>
                    {dot.sure !== dot.at && <g className="mb-figure__dot" style={beat(dot.at)}><NuqtaShape state="thought" /></g>}
                    {sure && <g className="mb-figure__dot is-sure" style={beat(dot.sure!)}><NuqtaShape state="truth" /></g>}
                  </>}
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
