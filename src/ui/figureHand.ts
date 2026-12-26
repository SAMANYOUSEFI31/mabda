import type { FigureName } from './Figure.tsx';
import { prefersReducedMotion } from './motion.ts';

/**
 * A living figure under a hand (docs/current/design/system/figures.md «زیر دست»). There is ONE scene, the CSS animation of
 * components.css, and everything a hand does is a place in its time: the pointer over it lifts the instrument a little along its own
 * way, dragging moves it there and back (its line is written and unwritten with it), letting go lets it finish, a tap takes it back to
 * the start and it begins again. So no frame can be shown that the scene itself does not have, and nothing ever jumps.
 */

/** the instrument of each drawing: the beat that moves it, and its way in the drawing's units (degrees for the compass), which ends at 0 */
interface Grip { at: number; takes: number; way: number; stops?: Array<[share: number, remaining: number]>; along: { x: number; y: number } | { about: { x: number; y: number } } }
export const GRIP: Record<FigureName, Grip> = {
  start: { at: 0.8, takes: 1.5, way: 75, along: { x: 1, y: 0 } },
  thinking: { at: 1.2, takes: 1.7, way: 47.5, along: { x: -18 / 47.5, y: -44 / 47.5 } },
  basis: { at: 0.8, takes: 2, way: 75, along: { about: { x: 118, y: 126 } } },
  // the stops of `mb-fig-step`
  outputs: { at: 0.4, takes: 3, way: 114, stops: [[0, 114], [0.14, 76], [0.36, 76], [0.5, 38], [0.71, 38], [0.85, 0], [1, 0]], along: { x: 0, y: -1 } },
};
/** how far the instrument lifts under a pointer, in its own units */
export const LIFT = 8;
/** a press that moves less than this is a tap */
const TAP = 4;
/** `ease-hand` */
export const HAND = [0.45, 0, 0.55, 1] as const;

const bezier = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
/** the value in [0, 1] at which a rising function reaches `want` */
function solve(f: (x: number) => number, want: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (f(mid) < want) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
const ease = (x: number) => bezier(HAND[1], HAND[3], solve((s) => bezier(HAND[0], HAND[2], s), x));

/** how much of its way the instrument still has to go, `share` of its beat being over */
export function remaining(name: FigureName, share: number): number {
  const { way, stops = [[0, way], [1, 0]] } = GRIP[name];
  const x = Math.min(1, Math.max(0, share)), i = Math.max(1, stops.findIndex(([at]) => at >= x));
  const [a, from] = stops[i - 1], [b, to] = stops[i];
  return from + (to - from) * ease((x - a) / (b - a));
}
/** the moment of the scene (in shares of `duration-write`) at which that much remains, the last such one, so a hand never waits at a stop */
export function momentOf(name: FigureName, distance: number): number {
  const { at, takes, way } = GRIP[name];
  const d = Math.min(way, Math.max(0, distance));
  return at + takes * (d < 0.01 ? 1 : solve((x) => (remaining(name, x) >= d ? 0 : 1), 0.5));
}

/** a build may write 1000ms as 1s */
export const milliseconds = (time: string) => parseFloat(time) * (/[\d.]\s*s\s*$/.test(time) ? 1000 : 1);
const near = (from: number, to: number, dt: number, tau: number) => to + (from - to) * Math.exp(-dt / tau);

/** plays the scene once when `el` is first really in view, and answers the hand from then on; returns the clean-up */
export function bringToLife(el: SVGSVGElement, name: FigureName, view: { x: number; y: number; w: number }, seen: { has: () => boolean; add: () => void }): () => void {
  if (prefersReducedMotion()) return () => {};
  const grip = GRIP[name];
  let alive = true, frame = 0, last = 0;
  let unit = 1000, end = 0;
  /** where the whole scene is, and how far the instrument alone is lifted off it */
  let t = 0, lift = 0, liftTo = 0;
  let mode: 'still' | 'lift' | 'drag' | 'back' = 'still';
  let dragTo = 0, back = { from: 0, since: 0 };
  let press: { id: number; x: number; y: number; at: { x: number; y: number }; way: number; far: boolean } | null = null;
  let entered: { x: number; y: number } | null = null;

  const state = (s: 'run' | 'rest' | 'hand') => { el.dataset.play = s; if (s === 'rest') parts = []; };
  /** the moving parts, asked for while none is over: the browser no longer lists a part that has ended, yet a hand may bring it back.
   * A page that was hidden has dropped them (`idle`) and made new ones */
  let parts: Animation[] = [];
  const scene = () => { if (!parts.length || parts.some((a) => a.playState === 'idle')) parts = el.getAnimations({ subtree: true }); return parts; };
  /** the scene is taken into the hand where it stands: its animations are there, paused, and this file says their time */
  const take = () => {
    const was = el.dataset.play, now = was === 'run' ? Math.max(0, ...scene().map((a) => Number(a.currentTime ?? 0))) : 0;
    if (was !== 'hand') state('hand');
    const all = scene();
    unit = milliseconds(getComputedStyle(el).getPropertyValue('--duration-write')) || unit;
    end = Math.max(0, ...all.map((a) => Number(a.effect?.getComputedTiming().endTime ?? 0)));
    if (was === 'rest') t = end; else if (was === 'run') t = Math.min(end, now);
    draw();
  };
  const draw = () => {
    const lifted = lift > 0.01 ? momentOf(name, lift) * unit : Infinity;
    for (const a of scene()) a.currentTime = Math.abs(Number(a.effect?.getTiming().delay) - grip.at * unit) < 1 ? Math.min(t, lifted) : t;
  };
  const run = () => {
    if (lift > 0.01) t = Math.min(t, momentOf(name, lift) * unit);
    lift = liftTo = 0; mode = 'still'; scene(); state('run'); draw();
    const watch = () => {
      void Promise.all(scene().map((a) => a.finished)).then(
        () => { if (alive && el.dataset.play === 'run') { seen.add(); state('rest'); } },
        () => { if (alive && el.dataset.play === 'run') requestAnimationFrame(watch); }, // the page was hidden midway and the scene starts over: wait for that one
      );
    };
    watch();
  };
  const tick = (now: number) => {
    frame = 0;
    const dt = Math.min(64, now - last); last = now;
    if (mode === 'lift') {
      lift = near(lift, liftTo, dt, 110);
      if (liftTo === 0 && lift < 0.05) { lift = 0; mode = 'still'; state('rest'); return; }
      draw();
      if (Math.abs(lift - liftTo) < 0.02) return;
    } else if (mode === 'drag') {
      lift = near(lift, 0, dt, 60); t = near(t, dragTo, dt, 40); draw();
      if (Math.abs(t - dragTo) < 1 && lift < 0.05) return;
    } else if (mode === 'back') {
      const gone = Math.min(1, (now - back.since) / (unit * 0.8));
      t = back.from * (1 - ease(gone)); draw();
      if (gone === 1) { run(); return; }
    } else return;
    go();
  };
  const go = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const start = (m: typeof mode) => { mode = m; if (!frame) last = performance.now(); go(); };

  /** the pointer in the drawing's own units */
  const at = (e: PointerEvent) => { const r = el.getBoundingClientRect(), k = view.w / r.width; return { x: view.x + (e.clientX - r.left) * k, y: view.y + (e.clientY - r.top) * k }; };
  /** how much way a move from `a` to `b` gives back to the instrument */
  const along = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    if (!('about' in grip.along)) return (b.x - a.x) * grip.along.x + (b.y - a.y) * grip.along.y;
    const o = grip.along.about;
    if (Math.hypot(b.x - o.x, b.y - o.y) < 12) return 0; // on the pivot itself a hand has no direction
    const turn = (Math.atan2(b.y - o.y, b.x - o.x) - Math.atan2(a.y - o.y, a.x - o.x)) * (180 / Math.PI);
    return ((turn + 540) % 360) - 180;
  };
  const free = () => mode === 'still' && el.dataset.play === 'rest' || mode === 'lift';
  const raise = (to: number) => { if (el.dataset.play === 'rest') take(); liftTo = to; start('lift'); };

  const move = (e: PointerEvent) => {
    const p = at(e);
    if (press && e.pointerId === press.id) {
      const dx = Math.abs(e.clientX - press.x), dy = Math.abs(e.clientY - press.y);
      if (!press.far && (Math.hypot(dx, dy) < TAP || (e.pointerType === 'touch' && dy > dx))) return; // a finger going up or down is scrolling the page
      if (!press.far) { press.far = true; if (el.dataset.play !== 'hand') take(); press.way = remaining(name, (Math.min(t / unit, lift > 0.01 ? momentOf(name, lift) : Infinity) - grip.at) / grip.takes); el.dataset.held = ''; }
      press.way = Math.min(grip.way, Math.max(0, press.way + along(press.at, p))); press.at = p;
      dragTo = momentOf(name, press.way) * unit; start('drag');
    } else if (e.pointerType === 'mouse' && free()) {
      entered ??= p;
      raise(Math.min(LIFT, Math.max(LIFT / 4, LIFT / 2 + along(entered, p) * 0.12)));
    }
  };
  const leave = () => { entered = null; if (!press && mode === 'lift') raise(0); };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || press) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: at(e), way: 0, far: false };
    el.setPointerCapture(e.pointerId);
    if (free()) raise(LIFT);
  };
  const up = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const { far } = press; press = null; entered = null; delete el.dataset.held;
    if (far) { run(); return; } // let go: it finishes what it was doing
    if (e.type === 'pointercancel') { if (mode === 'lift') raise(0); return; } // the finger was scrolling the page
    if (el.dataset.play !== 'hand') take();
    back = { from: t, since: performance.now() }; start('back');
  };

  let watcher: IntersectionObserver | undefined;
  if (seen.has()) { // it has done its act in this visit: coming back it only settles, as a thing just put down does
    state('rest'); take(); lift = LIFT; draw(); raise(0);
  } else if (typeof IntersectionObserver === 'undefined') state('rest');
  else { watcher = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting) && el.dataset.play === 'wait') { watcher?.disconnect(); run(); } }, { threshold: 0.9 }); watcher.observe(el); }

  el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave); el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  return () => {
    alive = false; cancelAnimationFrame(frame); watcher?.disconnect();
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
  };
}
