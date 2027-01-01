import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ARC, arcPath, bringToLife, LEAF } from './figureHand.ts';
import type { FigurePlace } from './figureHand.ts';
import { prefersReducedMotion } from './motion.ts';
import { NuqtaShape } from './Nuqta.tsx';
import type { NuqtaState } from './Nuqta.tsx';

/**
 * «طرح زنده» (docs/current/design/system/figures.md): a fine ink drawing of one instrument doing one thing, on the page's own paper.
 * The instrument says what the place is for: a pencil begins the first line (خانه), loose sheets and a pencil, all still easy to change
 * (فکر), a clip that keeps what is written as it is (یادداشت), a compass turns about a fixed point (مبنا), a straightedge rules a sheet
 * whose every line starts from such a point (خروجی‌ها).
 * What it writes with says the same as the dot beside it: pencil for a thought, which may still change; ink for what she stands on.
 * Lapis has one meaning in it: «مبنا». So it is only on that point and on what rests on it, never on a thought.
 *
 * It stands in an empty main place and at the end of one she has read to its end, moves once when it is first seen, then rests on a frame complete by itself and
 * can be taken in the hand (figureHand.ts); with «کاهش
 * حرکت» it is that frame from the start. It says nothing the words beside it do not, so a screen reader skips it.
 */
export type FigureName = 'start' | 'notes' | 'thinking' | 'basis' | 'outputs';
/** the drawing's own box, close around its ink, so its edge lines up with the words; all are drawn to one scale */
export const VIEW: Record<FigureName, { x: number; y: number; w: number; h: number }> = {
  start: { x: 50, y: 8, w: 204, h: 222 },
  notes: { x: 58, y: -2, w: 177, h: 234 },
  thinking: { x: 34, y: 12, w: 232, h: 218 },
  basis: { x: -82, y: -104, w: 212, h: 188 },
  outputs: { x: 42, y: 10, w: 204, h: 218 },
};

/** when a part of the opening act starts and how long it takes, in shares of `--duration-write`; figureHand.ts `actAt` plays them */
export interface Beat { at: number; takes: number }
export const ACTS: Record<FigureName, Beat[]> = {
  start: [{ at: 0.4, takes: 0.36 }, { at: 0.8, takes: 1.5 }],
  // the sheets go under the clip, the one behind first
  notes: [{ at: 0.4, takes: 1.3 }, { at: 1, takes: 1.6 }],
  thinking: [{ at: 0.4, takes: 1.5 }, { at: 1.2, takes: 1.7 }],
  // the points of the basis are there before anything is done and never leave: the work starts from them
  basis: [{ at: 0.4, takes: 2 }],
  // the straightedge stops three times; at each stop the line of one point is ruled along the edge
  outputs: [{ at: 0.4, takes: 3 }, ...[0, 1, 2].map((i) => ({ at: 1 + i * 1.05, takes: 0.6 }))],
};

type Vars = Record<`--${string}`, number | string>;
const vars = (v: Vars) => v as React.CSSProperties;

/** the product's own knowledge sign, inside a drawing; `lands` when the act puts it there */
const Dot = ({ x, y, r, state, lands }: { x: number; y: number; r: number; state: NuqtaState; lands?: boolean }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 5.4}) translate(-6 -6)`}>
    <g className={['mb-figure__dot', state === 'brand' && 'is-basis'].filter(Boolean).join(' ')} data-mark={lands ? 'dot' : undefined}><NuqtaShape state={state} /></g>
  </g>
);
/** short strokes along the shaded side of a round thing, as an engraver shows that it is round; only where they are large enough to be lines */
const hatch = (from: number, to: number, step: number, line: (y: number, i: number) => string) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => line(from + i * step, i)).join('');

/** a pencil, its tip at 0,0: what it writes can still be rubbed out */
const Pencil = () => (
  <g>
    <path className="is-solid" d="M0 0-9 27H9z" /><path className="is-solid is-ink-fill" d="M0 0-2.7 8H2.7z" />
    <path className="is-solid" d="M-9 27Q-6 21.5-3.2 27Q0 21.5 3.2 27Q6 21.5 9 27V148H-9z" /><path className="is-fine" d="M-3.2 28V148M3.2 28V148" />
    <path className="is-hair" d={hatch(34, 142, 4.5, (y) => `M8 ${y}l-3.6 2`)} />
    <path className="is-solid" d="M-9 148H9V163H-9z" /><path className="is-fine" d="M-9 152H9M-9 155.5H9M-9 159H9" />
    <path className="is-solid" d="M-8.6 163H8.6V175Q8.6 182 0 182T-8.6 175z" /><path className="is-hair" d="M6 166V177M3.5 166V179" />
  </g>
);

/** a sheet whose one corner is turned up */
function Start() {
  return (
    <>
      <path className="is-solid" d="M70 28 214 13 236 212 92 228z" />
      <path className="is-solid" d="M56 12H196L214 30V216H56z" /><path className="is-solid" d="M196 12V30H214z" />
      <path className="is-rule" d="M76 92H176M76 116H194M76 140H194M76 164H194M76 188H194" />
      <Dot x={194} y={56} r={6.5} state="thought" lands />
      <path className="is-lead" data-mark="line" d="M178 56H104" pathLength={1} />
      <path className="is-lead" data-trail="" />
      <g data-body="pencil"><g transform="translate(103 55) rotate(-42)"><Pencil /></g></g>
    </>
  );
}

/** sheets under a clip: what is written on them stays as it is. They give a little in the hand and hang straight again */
function Notes() {
  return (
    <>
      <g data-body="behind"><path className="is-solid" d="M78 26 233 40 216 228 60 214z" /></g>
      <g data-body="front">
        <path className="is-solid" d="M68 32H224V222H92L68 198z" /><path className="is-solid" d="M68 198H92V222z" />
        <path className="is-line" d="M206 76H88M206 100H102M206 124H92M206 148H88M206 172H148" />
      </g>
      <path className="is-line" d="M131 26C131 18 137 17 137 10A9 9 0 0 1 155 10C155 17 161 18 161 26" />
      <path className="is-solid" d="M120 52 126 26H166L172 52z" /><path className="is-fine" d="M121.4 46H170.6" /><path className="is-hair" d="M151 30l5 12M156 30l5 12M161 30l5 12" />
    </>
  );
}

/** a loose sheet, one thought on it and room for more; what the pencil writes on it goes with it */
const Sheet = ({ id, x, y, turn, line }: { id: string; x: number; y: number; turn: number; line: number }) => (
  <g data-body={id} data-turn={turn}>
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <path className="is-solid" d={`M${-LEAF.w}${-LEAF.h}H${LEAF.w}V${LEAF.h}H${-LEAF.w}z`} />
      <Dot x={32} y={-42} r={6.5} state="thought" /><path className="is-lead" d={`M19-42h${-line}`} />
      <path className="is-lead" data-trail="" />
    </g>
  </g>
);

function Thinking() {
  return (
    <>
      <Sheet id="first" x={204} y={82} turn={10} line={34} />
      <Sheet id="mid" x={88} y={92} turn={-11} line={44} />
      <Sheet id="last" x={146} y={148} turn={3} line={52} />
      <g data-body="pencil"><g transform="translate(120 146) rotate(-62) scale(.76)"><Pencil /></g></g>
    </>
  );
}

/** one leg of the compass, its point at 0,0, up to the hinge: a needle, or the two blades of a ruling pen that hold the ink between them */
const Leg = ({ ink }: { ink?: boolean }) => (
  <g>
    <path className="is-solid" d="M-5-50-6.2-138H6.2L5-50z" /><path className="is-fine" d="M-2.4-56-3-130" />
    <path className="is-hair" d={hatch(-128, -58, 4.5, (y) => `M5.2 ${y}l-3.4 1.8`)} />
    {!ink && <path className="is-line" d="M0 0V-20" />}
    <path className="is-solid" d="M-4-15H4L5-44H-5z" /><path className="is-solid" d="M-6.4-50H6.4V-43H-6.4z" />
    <path className="is-solid" d="M4.6-33H11V-25H4.6z" /><path className="is-hair" d="M6.6-33V-25M8.8-33V-25" />
    {ink && <><path className="is-solid" d="M0 0C-1-4-5.4-10-5-17H5C5.4-10 1-4 0 0z" /><path className="is-fine" d="M0-1V-12" /><path className="is-solid" d="M-7.6-15.6H7.6V-11.6H-7.6z" /></>}
  </g>
);

/** a bow compass on its fixed point; figureHand.ts draws the arc its pen has gone over */
function Basis() {
  return (
    <>
      <circle className="is-rule" r={ARC.radius} strokeDasharray="2 7" />
      <path className="is-ink" data-arc="" d={arcPath(0, ARC.from)} />
      <Dot x={0} y={0} r={9} state="brand" />
      <g data-body="compass">
        <g transform={`rotate(${ARC.rest})`}>
          <path className="is-solid" d="M35-158H44V-144H35z" /><path className="is-fine" d="M37.25-157V-145M39.5-157V-145M41.75-157V-145" />
          <g transform={`translate(${ARC.radius} 0) rotate(-16.7)`}><Leg ink /></g>
          <g transform="rotate(16.7)"><Leg /></g>
          <path className="is-solid" d="M12-76.5H67V-73H12z" /><path className="is-hair" d="M16-76.5V-73M20-76.5V-73M24-76.5V-73M55-76.5V-73M59-76.5V-73M63-76.5V-73" />
          <circle className="is-solid" cx="39.5" cy="-74.75" r="10" /><path className="is-fine" d="M32.5-81.5V-68M36-84V-65.5M39.5-84.5V-65M43-84V-65.5M46.5-81.5V-68" />
          <circle className="is-solid" cx="39.5" cy="-131" r="14" /><circle className="is-line" cx="39.5" cy="-131" r="8" /><path className="is-line" d="M34.5-134.5 44.5-127.5" />
        </g>
      </g>
    </>
  );
}

/** the marks on the straightedge's lower edge, every fifth and tenth one longer */
const TICKS = Array.from({ length: 37 }, (_, i) => `M${58 + i * 4.5} 184V${i % 10 === 0 ? 174 : i % 5 === 0 ? 177 : 180.5}`);

function Outputs() {
  return (
    <>
      <path className="is-solid" d="M70 12H222V226H70z" />
      <path className="is-ink" d="M206 36H156" />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <Dot x={200} y={72 + i * 38} r={7} state="brand" />
          <path className="is-line" data-mark="line" d={`M182 ${72 + i * 38}H${[92, 112, 100][i]}`} pathLength={1} />
        </g>
      ))}
      <g data-body="square">
        <path className="is-solid" d="M44 158H228V184H44z" /><path className="is-fine" d="M44 162.5H228" />
        <path className="is-fine" d={TICKS.filter((_, i) => i % 5 === 0).join('')} /><path className="is-hair" d={TICKS.filter((_, i) => i % 5).join('')} />
        <circle className="is-solid" cx="52" cy="172" r="3.6" />
        <path className="is-solid" d="M225 134Q225 131 228 131H241Q244 131 244 134V208Q244 211 241 211H228Q225 211 225 208z" />
        <path className="is-hair" d={hatch(136, 204, 4.5, (y) => `M242.5 ${y}l-4 2`)} />
        {[163, 171, 179].map((y) => <circle key={y} className="is-fine" cx="234" cy={y} r="1.7" />)}
      </g>
    </>
  );
}

const DRAW: Record<FigureName, () => React.ReactNode> = { start: Start, notes: Notes, thinking: Thinking, basis: Basis, outputs: Outputs };

/** already played in this visit: coming back to an empty place finds the picture at rest, not a show again */
const played = new Set<string>();

export function Figure({ name, place = 'empty', className }: { name: FigureName; /** where it stands: the few things that differ are one table, LIFE in figureHand.ts */ place?: FigurePlace; className?: string }) {
  const key = `${place}-${name}`;
  const svg = useRef<SVGSVGElement>(null);
  const [first] = useState(() => (played.has(key) || prefersReducedMotion() ? 'rest' : 'wait'));
  const v = VIEW[name];
  // from here on `data-play` belongs to the scene (figureHand.ts): React never writes it again
  useLayoutEffect(() => { const el = svg.current; if (!el) return; return bringToLife(el, name, VIEW[name], { has: () => played.has(key), add: () => played.add(key) }, place); }, [name, key, place]);
  return (
    <svg ref={svg} key={name} viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} className={['mb-figure', className].filter(Boolean).join(' ')} style={vars({ '--w': v.w, '--h': v.h })} data-figure={name} data-play={first} aria-hidden="true" focusable="false">
      {DRAW[name]()}
    </svg>
  );
}

/**
 * The end of a page (figures.md «پایان صفحه»): under the last thing written, the place's own drawing, the same one an empty place has. It
 * says «that is all of it», so a list that is narrowed has none. And it is something she comes to, never something that stands beside her
 * words all day: it is there only when its place begins below the first screen (measured here). The home has none: its drawing is about the
 * first line.
 */
export function PageEnd({ figure, whole }: { figure: Exclude<FigureName, 'start'>; /** something is listed, and nothing of it is left out: by a filter, a search, a chosen section, a section's own page or rows still on their way */ whole: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  useEffect(() => {
    const end = el.current, page = end?.closest<HTMLElement>('.mb-page'); if (!end || !page || typeof ResizeObserver === 'undefined') return;
    // the layout's height, not innerHeight: a phone's address bar coming and going moves nothing below the screen
    const measure = () => {
      const last = page.getBoundingClientRect().top + window.scrollY + page.offsetHeight - parseFloat(getComputedStyle(page).paddingBottom) - end.offsetHeight; // where her last line ends
      setBelow(last >= document.documentElement.clientHeight && !page.querySelector('.mb-empty--figure'));
    };
    const watch = new ResizeObserver(measure); watch.observe(page); window.addEventListener('resize', measure);
    return () => { watch.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  return <div ref={el} className="mb-page-end">{below && whole && <Figure name={figure} place="end" />}</div>;
}
