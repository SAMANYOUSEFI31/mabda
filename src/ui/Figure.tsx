import { useEffect, useId, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion.ts';
import { NuqtaShape } from './Nuqta.tsx';
import { WORDS } from './figureWords.ts';

/**
 * «طرح زنده» (docs/current/design/system/figures.md): the one picture Mabda draws is a word, written by hand in نستعلیق. A person
 * who can read knows what it says with no explanation, also when it stands still; its dots are the product's own signs (Nuqta):
 * hollow for a thought, filled for knowledge. Nothing in it turns from one to the other, because only the person does that.
 *
 * It stands only in an empty main place, is written once when it is first seen, then rests; with «کاهش حرکت» it is at rest from
 * the start. It says nothing the words beside it do not, so a screen reader skips it.
 */
export type FigureName = keyof typeof WORDS;
export const STATE: Record<FigureName, 'thought' | 'truth'> = {
  start: 'thought', // the first thing written becomes a «فکر»
  thinking: 'thought',
  basis: 'truth',
};

/** the hand keeps one speed: this much way in one `--duration-write` */
const SPEED = 240;
/** in shares of `--duration-write`: the pen lifted between two pieces, and between two dots */
const LIFT = 0.1, DOT = 0.12;
/** when each piece and each dot starts; the dots come after the word, as a hand writes them */
export function timing(name: FigureName) {
  const { strokes, dots } = WORDS[name];
  let t = 0.5; // a breath first, so the page is there before anything moves
  const ink = strokes.map((s) => { const at = t, share = s.length / SPEED; t += share + LIFT; return { at, share }; });
  return { ink, dots: dots.map((_, i) => t + i * DOT) };
}

/** already played in this visit: coming back to an empty place finds the picture at rest, not a show again */
const played = new Set<FigureName>();
const vars = (v: Record<`--${string}`, number>) => v as React.CSSProperties;

export function Figure({ name, className }: { name: FigureName; className?: string }) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [state, setState] = useState<'wait' | 'run' | 'rest'>(() => (played.has(name) || prefersReducedMotion() ? 'rest' : 'wait'));
  const [turn, setTurn] = useState(0);
  const word = WORDS[name], when = timing(name);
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
    <svg ref={svg} key={turn} viewBox={`0 0 ${word.w} ${word.h}`} className={['mb-figure', className].filter(Boolean).join(' ')} style={vars({ '--w': word.w, '--h': word.h })} data-figure={name} data-state={STATE[name]} data-play={state} aria-hidden="true" focusable="false" onClick={again}>
      {word.strokes.map((s, i) => (
        <g key={i}>
          <mask id={`${id}${i}`} maskUnits="userSpaceOnUse" x="0" y="0" width={word.w} height={word.h}>
            <path className="mb-figure__way" d={s.way} pathLength={1} strokeWidth={s.reach} style={vars({ '--at': when.ink[i].at, '--share': when.ink[i].share })} />
          </mask>
          <path className="mb-figure__ink" d={s.ink} mask={`url(#${id}${i})`} />
        </g>
      ))}
      {word.dots.map(([x, y, r], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${r / 5.4}) translate(-6 -6)`}>
          <g className="mb-figure__dot" style={vars({ '--at': when.dots[i] })}><NuqtaShape state={STATE[name]} /></g>
        </g>
      ))}
    </svg>
  );
}
