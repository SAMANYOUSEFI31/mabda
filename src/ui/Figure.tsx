import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion.ts';
import { NuqtaShape } from './Nuqta.tsx';
import type { NuqtaState } from './Nuqta.tsx';

/**
 * «طرح زنده» (docs/current/design/system/figures.md): a fine ink drawing of one instrument doing one thing, on the page's own paper.
 * The instrument says what the place is for: a pen begins a line (خانه), a scale is still weighing (فکر), a compass turns about a
 * fixed point (مبنا), a sheet whose every line starts from such a point (خروجی‌ها).
 * Lapis has one meaning in it: «مبنا». So it is only on that point and on what rests on it, never on a thought.
 *
 * It stands only in an empty main place, moves once when it is first seen, then rests on a frame complete by itself; with «کاهش
 * حرکت» it is that frame from the start. It says nothing the words beside it do not, so a screen reader skips it.
 */
export type FigureName = 'start' | 'thinking' | 'basis' | 'outputs';
/** the drawing's own box, close around its ink, so its edge lines up with the words; all four are drawn to one scale */
export const VIEW: Record<FigureName, { x: number; y: number; w: number; h: number }> = {
  start: { x: 56, y: 12, w: 202, h: 220 },
  thinking: { x: 17, y: 6, w: 286, h: 228 },
  basis: { x: 32, y: 22, w: 224, h: 192 },
  outputs: { x: 64, y: 12, w: 194, h: 214 },
};

/** when a moving part starts and how long it takes, in shares of `--duration-write` */
export interface Beat { at: number; takes: number }
export const ACTS: Record<FigureName, Beat[]> = {
  start: [{ at: 0.4, takes: 0.36 }, { at: 0.8, takes: 1.5 }],
  thinking: [{ at: 0.4, takes: 3.4 }],
  basis: [{ at: 0.4, takes: 0.36 }, { at: 0.8, takes: 2 }],
  // the sheet opens; then each line starts from its own point
  outputs: [{ at: 0.4, takes: 1.5 }, ...[0, 1, 2].flatMap((i) => [{ at: 1.5 + i * 0.35, takes: 0.36 }, { at: 1.75 + i * 0.35, takes: 0.8 }])],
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

/** a pan hangs from 0,0; it stays level while the beam tips, so it turns back by as much */
const Pan = ({ beat, card }: { beat: Beat; card: number }) => (
  <g data-act="hang" style={act(beat)}>
    <path className="is-fine" d="M0 4V84" />
    <g transform={`translate(0 92) rotate(${card})`}><path className="is-solid" d="M-19-34H19V18H-19z" /><Dot x={0} y={-12} r={6.5} state="thought" /></g>
    <path className="is-solid" d="M-42 96C-34 116-18 121 0 121S34 116 42 96C30 105 14 107 0 107S-30 105-42 96z" />
    <path className="is-line" d="M-42 96C-42 91-32 88-23 87M42 96C42 91 32 88 23 87" />
    <path className="is-fine" d="M0 4-42 96M0 4 42 96" />
    <circle className="is-solid" cx="0" cy="2" r="3.2" />
  </g>
);

function Thinking([swing]: Beat[]) {
  return (
    <>
      <path className="is-solid" d="M112 213C112 224 134 232 160 232S208 224 208 213V208H112z" />
      <ellipse className="is-solid" cx="160" cy="208" rx="48" ry="12.5" />
      <path className="is-solid" d="M126 203C126 209 141 213 160 213S194 209 194 203C184 199 170 200 167 186H153C150 200 136 199 126 203z" />
      <path className="is-solid" d="M154.5 60H165.5V187H154.5z" />
      <path className="is-fine" d="M162.4 70V178" />
      <path className="is-solid" d="M151 185H169V190H151zM151.5 74H168.5V79H151.5z" />
      <g transform="translate(160 48)"><g data-act="swing" style={act(swing)}>
        <path className="is-solid" d="M-7-6C-40-5-70-1-101 2A3 3 0 0 0-101 7C-70 7-40 7-7 7H7C40 7 70 7 101 7A3 3 0 0 0 101 2C70-1 40-5 7-6z" />
        <path className="is-fine" d="M-88 4C-60 3-36 2-14 2M88 4C60 3 36 2 14 2" />
        <g transform="translate(-99 5)"><Pan beat={swing} card={-7} /></g>
        <g transform="translate(99 5)"><Pan beat={swing} card={6} /></g>
      </g></g>
      <path className="is-solid" d="M152 37H168V62H152z" />
      <path className="is-solid" d="M154 37C154 32 157 31 157 28C152 24 157 15 160 8C163 15 168 24 163 28C163 31 166 32 166 37z" />
      <circle className="is-solid" cx="160" cy="49" r="4" />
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

function Outputs([open, ...beats]: Beat[]) {
  return (
    <>
      <g transform="translate(78 14)"><path className="is-solid" data-act="unroll" style={act(open)} vectorEffect="non-scaling-stroke" d="M0 0H164V186H0z" /></g>
      <path className="is-ink" d="M218 38H166" />
      {[0, 1, 2].map((i) => {
        const y = 76 + i * 38, [dot, line] = beats.slice(i * 2);
        return (
          <g key={i}>
            <Dot x={216} y={y} r={7} state="brand" beat={dot} />
            <path className="is-line" data-act="draw" d={`M198 ${y}H${[102, 122, 110][i]}`} pathLength={1} style={act(line)} />
          </g>
        );
      })}
      <g data-act="lower" style={act(open)}>
        <path className="is-solid" d="M74 196H246V224H74A14 14 0 0 1 74 196z" />
        <path className="is-fine" d="M88 218H232" />
        <ellipse className="is-solid" cx="246" cy="210" rx="8" ry="14" /><path className="is-fine" d="M246 202C250 203.500 250.500 216 246 217.500C242.500 216.500 243 208 246 207.500" />
      </g>
    </>
  );
}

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
