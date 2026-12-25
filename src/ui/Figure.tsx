import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion.ts';
import { NuqtaShape } from './Nuqta.tsx';
import type { NuqtaState } from './Nuqta.tsx';

/**
 * «طرح زنده» (docs/current/design/system/figures.md): a fine ink drawing of one instrument doing one thing, on the page's own paper.
 * The instrument says what the place is for: a pen begins a line (خانه), loose cards and a pencil, all still easy to change (فکر), a
 * compass turns about a fixed point (مبنا), a straightedge rules a sheet whose every line starts from such a point (خروجی‌ها).
 * Lapis has one meaning in it: «مبنا». So it is only on that point and on what rests on it, never on a thought.
 *
 * It stands only in an empty main place, moves once when it is first seen, then rests on a frame complete by itself; with «کاهش
 * حرکت» it is that frame from the start. It says nothing the words beside it do not, so a screen reader skips it.
 */
export type FigureName = 'start' | 'thinking' | 'basis' | 'outputs';
/** the drawing's own box, close around its ink, so its edge lines up with the words; all four are drawn to one scale */
export const VIEW: Record<FigureName, { x: number; y: number; w: number; h: number }> = {
  start: { x: 56, y: 12, w: 202, h: 220 },
  thinking: { x: 34, y: 18, w: 232, h: 212 },
  basis: { x: 32, y: 22, w: 224, h: 192 },
  outputs: { x: 42, y: 10, w: 204, h: 218 },
};

/** when a moving part starts and how long it takes, in shares of `--duration-write` */
export interface Beat { at: number; takes: number }
export const ACTS: Record<FigureName, Beat[]> = {
  start: [{ at: 0.4, takes: 0.36 }, { at: 0.8, takes: 1.5 }],
  thinking: [{ at: 0.4, takes: 1.5 }, { at: 1.2, takes: 1.7 }],
  basis: [{ at: 0.4, takes: 0.36 }, { at: 0.8, takes: 2 }],
  // the straightedge stops three times (`mb-fig-step`); at each stop a point lands and its line is ruled along the edge
  outputs: [{ at: 0.4, takes: 3 }, ...[0, 1, 2].flatMap((i) => [{ at: 0.85 + i * 1.05, takes: 0.36 }, { at: 1 + i * 1.05, takes: 0.6 }])],
};

type Vars = Record<`--${string}`, number | string>;
const vars = (v: Vars) => v as React.CSSProperties;
const act = (b: Beat, more: Vars = {}) => vars({ '--at': b.at, '--takes': b.takes, ...more });

/** the product's own knowledge sign, inside a drawing */
const Dot = ({ x, y, r, state, beat }: { x: number; y: number; r: number; state: NuqtaState; beat?: Beat }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 5.4}) translate(-6 -6)`}>
    <g className={['mb-figure__dot', state === 'brand' && 'is-basis'].filter(Boolean).join(' ')} style={beat && act(beat)} data-act={beat && 'settle'}><NuqtaShape state={state} /></g>
  </g>
);

/** a dip pen, its tip at 0,0, lying down the page */
const Pen = () => (
  <g>
    <path className="is-solid" d="M-8 110C-8.4 140-4.4 172-3 197Q0 201.5 3 197C4.4 172 8.4 140 8 110z" />
    <path className="is-solid" d="M-5.5 56C-9.4 63-8 74-7 85C-6.3 95-8 102-8 110H8C8 102 6.3 95 7 85C8 74 9.4 63 5.5 56z" />
    <path className="is-solid" d="M0 0C-1.6 10-7.4 19-7.4 30C-7.4 38-5 44-4.6 50H4.6C5 44 7.4 38 7.4 30C7.4 19 1.6 10 0 0z" />
    <path className="is-solid" d="M-6 50H6V56H-6z" />
    <path className="is-fine" d="M0 3V26M3.6 64C5 72 4 82 3.4 92M4.4 118C4.6 142 2.4 168 1.4 186" />
    <circle className="is-fine" cx="0" cy="28.5" r="2.2" />
  </g>
);

function Start([dot, line]: Beat[]) {
  return (
    <>
      <path className="is-solid" d="M70 30 216 14 238 214 92 230z" />
      <path className="is-solid" d="M58 14H214V216H58z" />
      <path className="is-rule" d="M78 92H176M78 116H194M78 140H194M78 164H194M78 188H194" />
      <Dot x={194} y={56} r={6.5} state="thought" beat={dot} />
      <path className="is-ink" data-act="draw" d="M178 56H104" pathLength={1} style={act(line)} />
      <g transform="translate(103 55)"><g data-act="glide" style={act(line, { '--x': '75px' })}><g transform="rotate(-50)"><Pen /></g></g></g>
    </>
  );
}

/** a loose card, one thought on it */
const Card = ({ line }: { line: number }) => (
  <g><path className="is-solid" d="M-64-42H64V42H-64z" /><Dot x={44} y={-20} r={6.5} state="thought" /><path className="is-line" d={`M28-20H${28 - line}`} /></g>
);
/** a pencil, its tip at 0,0: what it writes can still be rubbed out */
const Pencil = () => (
  <g>
    <path className="is-solid" d="M0 0-9 26H9z" /><path className="is-solid is-ink-fill" d="M0 0-2.8 8H2.8z" />
    <path className="is-solid" d="M-9 26Q-6 21-3.2 26Q0 21 3.2 26Q6 21 9 26V150H-9z" /><path className="is-fine" d="M-3.2 28V150M3.2 28V150" />
    <path className="is-solid" d="M-9 150H9V164H-9z" /><path className="is-fine" d="M-9 154.5H9M-9 159.5H9" />
    <path className="is-solid" d="M-9 164H9V176Q9 184 0 184T-9 176z" />
  </g>
);

/** the pencil lies on the last card, so the two are put down together */
function Thinking([first, second]: Beat[]) {
  return (
    <>
      <g transform="translate(192 70) rotate(11)"><Card line={44} /></g>
      <g data-act="drift" style={act(first, { '--x': '24px', '--y': '-30px', '--turn': '-14deg' })}><g transform="translate(104 98) rotate(-12)"><Card line={58} /></g></g>
      <g data-act="drift" style={act(second, { '--x': '-18px', '--y': '-44px', '--turn': '13deg' })}><g transform="translate(172 160) rotate(3)"><Card line={70} /></g><g transform="translate(124 164) rotate(-66) scale(.8)"><Pencil /></g></g>
    </>
  );
}

const Leg = ({ lead }: { lead?: boolean }) => (
  <g>
    <path className={lead ? 'is-solid is-ink-fill' : 'is-solid'} d="M0 0-2.6-15H2.6z" />
    <path className="is-solid" d="M-4.6-15-5-44-5.8-132H5.8L5-44 4.6-15z" />
    <path className="is-fine" d="M2.4-46 2.8-124" />
    <path className="is-solid" d="M-5.4-44H5.4V-38H-5.4z" />
    <circle className="is-solid" cx="0" cy="-26" r="5" /><circle className="is-fine" cx="0" cy="-26" r="1.4" />
  </g>
);

function Basis([dot, turn]: Beat[]) {
  return (
    <g transform="translate(118 126)">
      <circle className="is-rule" r="84" strokeDasharray="2 7" />
      <path className="is-ink" data-act="draw" d="M-32.8 77.3A84 84 0 0 0 66.2 51.7" pathLength={1} style={act(turn)} />
      <Dot x={0} y={0} r={9} state="brand" beat={dot} />
      <g data-act="turn" style={act(turn, { '--turn': '75deg' })}>
        <g transform="rotate(38)">
          <path className="is-solid" d="M38-160H46V-140H38z" /><path className="is-fine" d="M40.7-157V-143M43.4-157V-143" />
          <g transform="translate(84 0) rotate(-17.8)"><Leg lead /></g>
          <g transform="rotate(17.8)"><Leg /></g>
          <path className="is-solid" d="M10-68H74V-64H10z" />
          <path className="is-solid" d="M37-76H47V-56H37z" /><path className="is-fine" d="M40.4-75V-57M43.7-75V-57" />
          <circle className="is-solid" cx="8" cy="-66" r="3.4" /><circle className="is-solid" cx="76" cy="-66" r="3.4" />
          <circle className="is-solid" cx="42" cy="-131" r="13" /><circle className="is-line" cx="42" cy="-131" r="6" />
        </g>
      </g>
    </g>
  );
}

function Outputs([slide, ...beats]: Beat[]) {
  return (
    <>
      <path className="is-solid" d="M70 12H222V226H70z" />
      <path className="is-ink" d="M206 36H156" />
      {[0, 1, 2].map((i) => {
        const y = 72 + i * 38, [dot, line] = beats.slice(i * 2);
        return (
          <g key={i}>
            <Dot x={200} y={y} r={7} state="brand" beat={dot} />
            <path className="is-line" data-act="draw" d={`M182 ${y}H${[92, 112, 100][i]}`} pathLength={1} style={act(line)} />
          </g>
        );
      })}
      <g data-act="step" style={act(slide)}>
        <path className="is-solid" d="M44 160H228V184H44z" /><path className="is-fine" d={TICKS} />
        <circle className="is-solid" cx="52" cy="170" r="3.6" />
        <path className="is-solid" d="M226 134H244V210H226z" /><circle className="is-fine" cx="235" cy="164" r="1.6" /><circle className="is-fine" cx="235" cy="180" r="1.6" />
      </g>
    </>
  );
}
/** the marks on the straightedge's lower edge, every fifth one longer */
const TICKS = Array.from({ length: 21 }, (_, i) => `M${60 + i * 8} 184V${i % 5 ? 179 : 175}`).join('');

const DRAW: Record<FigureName, (beats: Beat[]) => React.ReactNode> = { start: Start, thinking: Thinking, basis: Basis, outputs: Outputs };

/** already played in this visit: coming back to an empty place finds the picture at rest, not a show again */
const played = new Set<FigureName>();

export function Figure({ name, className }: { name: FigureName; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const [state, setState] = useState<'wait' | 'run' | 'rest'>(() => (played.has(name) || prefersReducedMotion() ? 'rest' : 'wait'));
  const [turn, setTurn] = useState(0);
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
  const v = VIEW[name];
  return (
    <svg ref={svg} key={turn} viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} className={['mb-figure', className].filter(Boolean).join(' ')} style={vars({ '--w': v.w, '--h': v.h })} data-figure={name} data-play={state} aria-hidden="true" focusable="false" onClick={again}>
      {DRAW[name](ACTS[name])}
    </svg>
  );
}
