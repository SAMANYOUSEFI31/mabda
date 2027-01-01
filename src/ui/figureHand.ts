import { ACTS, type FigureName, type Beat } from './Figure.tsx';
import { prefersReducedMotion } from './motion.ts';

/**
 * A living figure under a hand (docs/current/design/system/figures.md «زیر دست»): a small desk of real things.
 *
 * Every movable thing is a body with a place, an angle and a speed. The opening act, the hand, a push in passing and the small
 * stirring at rest all move the SAME bodies, so any of them may take over from another at any moment and nothing ever jumps.
 *  - held, the point she took stays exactly under the pointer, over the whole paper; past the edge of the paper it gives way less and less
 *  - let go, it keeps its speed, slows by friction and stays where it stops; off its desk, it comes back to the edge of it. What hangs
 *    from a clip swings back
 *  - what a pencil or the compass has written stays written
 *  - a tap takes everything back the way it came: each line is taken up from its end, as its instrument goes back over it. Then the act
 *    is done again
 */
export interface Point { x: number; y: number }
export interface Pose extends Point { r: number }
type Way = 'free' | 'held' | 'turn' | 'hung' | 'slide';
interface Body {
  id: string; way: Way;
  /** what it turns about, in the drawing's units: the middle of a loose sheet, the tip of a pencil, the clip, the fixed point of the compass */
  about: Point;
  /** its solid shape at rest: lines with a thickness; a hand takes what it touches */
  shape: Array<{ from: Point; to: Point; thick: number }>;
  /** how far `about` may be from its place when let go: [least x, least y, most x, most y] */
  room: [number, number, number, number];
}
const seg = (x1: number, y1: number, x2: number, y2: number, thick: number) => ({ from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, thick });
/** a loose sheet of «فکر», half its width and height: drawn, taken and written on by the same measure */
export const LEAF = { w: 47, h: 61 };
const leaf = (id: string, x: number, y: number, room: Body['room']): Body => ({ id, way: 'free', about: { x, y }, shape: [seg(x, y + LEAF.w - LEAF.h, x, y - LEAF.w + LEAF.h, LEAF.w)], room });
const hung = (id: string): Body => ({ id, way: 'hung', about: { x: 146, y: 34 }, shape: [seg(107, 72, 107, 183, 39), seg(185, 72, 185, 183, 39)], room: [0, 0, 0, 0] });

/** the things on each desk, the topmost first */
export const DESK: Record<FigureName, Body[]> = {
  start: [{ id: 'pencil', way: 'held', about: { x: 103, y: 55 }, shape: [seg(103, 55, 224, 190, 9)], room: [-34, -26, 86, 50] }],
  notes: [hung('front'), hung('behind')],
  thinking: [
    { id: 'pencil', way: 'held', about: { x: 120, y: 146 }, shape: [seg(120, 146, 240, 210, 9)], room: [-76, -120, 30, 24] },
    leaf('last', 146, 148, [-62, -72, 62, 20]), leaf('mid', 88, 92, [-8, -14, 116, 74]), leaf('first', 204, 82, [-118, -6, 8, 82]),
  ],
  basis: [{ id: 'compass', way: 'turn', about: { x: 0, y: 0 }, shape: [seg(0, 0, 113, -71, 14), seg(62, 49, 113, -71, 14), seg(113, -71, 125, -87, 12)], room: [0, 0, 0, 0] }],
  outputs: [{ id: 'square', way: 'slide', about: { x: 136, y: 172 }, shape: [seg(44, 172, 235, 172, 13), seg(235, 140, 235, 204, 10)], room: [0, -140, 0, 26] }],
};
/** the one sheet of «خانه», which lies still: where its pencil leaves a line */
const SHEET = { x1: 60, y1: 16, x2: 212, y2: 214 };
/** how far a sheet swings about its clip under a hand (degrees), before it gives way less and less */
const SWING = 12;

const rad = Math.PI / 180;
const turned = (p: Point, r: number): Point => { const c = Math.cos(r * rad), s = Math.sin(r * rad); return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }; };
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** past its room a thing still comes along, but less and less, and never more than `give` */
export const yielding = (v: number, a: number, b: number, give = 30): number => {
  const soft = (over: number) => give * (1 - 1 / (over / give + 1));
  return v < a ? a - soft(a - v) : v > b ? b + soft(v - b) : v;
};
/** how far a pointer that went from `a` to `b` has turned a thing about its fixed point; near the point itself, where an angle would
 * leap, it is the way along the turn */
const NEAR = 26;
export const turnOf = (a: Point, b: Point): number => {
  if (Math.min(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y)) < NEAR) return cross(a, minus(b, a)) / NEAR ** 2 / rad;
  const d = (Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x)) / rad;
  return ((d + 540) % 360) - 180;
};
/** how much a sheet turns when it is pulled by `pull` at a point `arm` away from its middle: its middle trails behind the hand */
export const trail = (arm: Point, pull: Point): number => cross({ x: -arm.x, y: -arm.y }, { x: -pull.x, y: -pull.y }) / (arm.x ** 2 + arm.y ** 2 + 34 ** 2) / rad;

/** the circle of the compass, where on it its pen rests, and how far from there it begins its act (degrees) */
export const ARC = { radius: 79, rest: 38, from: 75 };
/** the arc gone over from `a` to `b`, counted from the resting place of its pen */
export const arcPath = (a: number, b: number): string => {
  const { radius: R, rest } = ARC, p = (deg: number) => `${(R * Math.cos((rest + deg) * rad)).toFixed(2)} ${(R * Math.sin((rest + deg) * rad)).toFixed(2)}`;
  if (b - a < 0.3) return '';
  return b - a >= 359.5 ? `M${p(0)}A${R} ${R} 0 0 1 ${p(180)}A${R} ${R} 0 0 1 ${p(0)}` : `M${p(a)}A${R} ${R} 0 ${b - a > 180 ? 1 : 0} 1 ${p(b)}`;
};

const smooth = (x: number) => { const v = clamp(x, 0, 1); return v * v * v * (v * (v * 6 - 15) + 10); };
/** where the straightedge is in its act: four places, a stop at each to rule a line */
const STOPS: Array<[share: number, up: number]> = [[0, 114], [0.14, 76], [0.36, 76], [0.5, 38], [0.71, 38], [0.85, 0], [1, 0]];
const stepUp = (share: number) => { const i = Math.max(1, STOPS.findIndex(([s]) => s >= share)); const [a, from] = STOPS[i - 1], [b, to] = STOPS[i]; return from + (to - from) * smooth((share - a) / (b - a)); };

const done = (b: Beat, t: number) => clamp((t - b.at) / b.takes, 0, 1);
const REST: Pose = { x: 0, y: 0, r: 0 };
/** the opening act at the time `t` (in shares of `duration-write`): where each body is, and how much of each mark is there */
export function actAt(name: FigureName, t: number): { poses: Record<string, Pose>; marks: number[] } {
  const beats = ACTS[name], to = (b: Beat, from: Pose): Pose => { const k = 1 - smooth(done(b, t)); return { x: from.x * k, y: from.y * k, r: from.r * k }; };
  if (name === 'start') return { poses: { pencil: to(beats[1], { x: 75, y: 0, r: 0 }) }, marks: [done(beats[0], t), smooth(done(beats[1], t))] };
  if (name === 'notes') return { poses: { behind: to(beats[0], { x: 6, y: 18, r: 7 }), front: to(beats[1], { x: -6, y: 24, r: -8 }) }, marks: [] };
  if (name === 'thinking') { const last = to(beats[1], { x: -18, y: -44, r: 13 }); return { poses: { mid: to(beats[0], { x: 20, y: -12, r: -14 }), last, pencil: along(last), first: REST }, marks: [] }; }
  if (name === 'basis') return { poses: { compass: to(beats[0], { x: 0, y: 0, r: ARC.from }) }, marks: [] };
  return { poses: { square: { x: 0, y: -stepUp(done(beats[0], t)), r: 0 } }, marks: beats.slice(1).map((b) => smooth(done(b, t))) };
}
/** the pencil lies on the last sheet and goes with it */
const along = (p: Pose): Pose => { const [pencil, last] = DESK.thinking; const arm = turned(minus(pencil.about, last.about), p.r); return { x: last.about.x + arm.x + p.x - pencil.about.x, y: last.about.y + arm.y + p.y - pencil.about.y, r: p.r }; };

/** which body is at `p`, given where they are now; a finger or a hurried mouse may miss it by `miss` */
export function touched(bodies: Body[], poses: Record<string, Pose>, p: Point, miss: number): Body | undefined {
  let best: Body | undefined, least = miss;
  for (const b of bodies) {
    const q = poses[b.id], back = turned({ x: p.x - b.about.x - q.x, y: p.y - b.about.y - q.y }, -q.r), at = { x: back.x + b.about.x, y: back.y + b.about.y };
    const off = Math.min(...b.shape.map(({ from, to, thick }) => {
      const d = minus(to, from), k = clamp(((at.x - from.x) * d.x + (at.y - from.y) * d.y) / (d.x ** 2 + d.y ** 2), 0, 1);
      return Math.hypot(at.x - from.x - d.x * k, at.y - from.y - d.y * k) - thick;
    }));
    if (off <= 0) return b;
    if (off < least) { least = off; best = b; }
  }
  return best;
}

/** a press that moves less than this, in pixels, and is this short is a tap */
const TAP = 5, TAP_MS = 400;
/** how far from a thing, in pixels, it may still be taken. A finger that takes a thing does not scroll the page; `touch: -Infinity` gives the whole figure back to scrolling */
const MISS = { mouse: 30, touch: 18 };
/** how a thing slows once it is let go (the time its speed takes to fall to a third) */
const SLOWS: Record<Way, number> = { free: 170, held: 90, turn: 620, hung: 230, slide: 230 };
/** taking everything back goes this much faster than it was done; a longer arc takes its own time (degrees in one `duration-write`) */
const BACK = { faster: 3, arc: 300 };
/** small stirs, then it is still: life without an endless motion beside words */
export const STIRS = { first: 5000, every: 9000 };
/** where a drawing stands. It is one drawing with one hand in both; this table is ALL that differs (figures.md «زندگی در هر جا»):
 *  · an empty place: two lines beside it and nothing else to do, so it stirs a few times to say it can be taken, and a finger on it holds it;
 *  · the end of a long page: her own words stand over it, so it does its act on arrival and is then still; and she came by scrolling, so
 *    a finger that goes up or down is the page's. One that goes sideways takes the thing, and a tap starts it again. */
export type FigurePlace = 'empty' | 'end';
export const LIFE: Record<FigurePlace, { stirs: number; scrolls: boolean }> = { empty: { stirs: 3, scrolls: false }, end: { stirs: 0, scrolls: true } };

/** a build may write 1000ms as 1s */
export const milliseconds = (time: string) => parseFloat(time) * (/[\d.]\s*s\s*$/.test(time) ? 1000 : 1);

/** plays the act once when `el` is first really in view, and from then on it is in the hand; returns the clean-up */
export function bringToLife(el: SVGSVGElement, name: FigureName, view: { x: number; y: number; w: number; h: number }, seen: { has: () => boolean; add: () => void }, place: FigurePlace = 'empty'): () => void {
  if (prefersReducedMotion()) return () => {};
  const bodies = DESK[name], beats = ACTS[name], length = Math.max(...beats.map((b) => b.at + b.takes));
  const unit = milliseconds(getComputedStyle(el).getPropertyValue('--duration-write')) || 1000;
  const node = Object.fromEntries(bodies.map((b) => [b.id, el.querySelector<SVGGElement>(`[data-body=${b.id}]`)!]));
  const marks = [...el.querySelectorAll<SVGElement>('[data-mark]')], arc = el.querySelector<SVGPathElement>('[data-arc]');
  const poses: Record<string, Pose> = Object.fromEntries(bodies.map((b) => [b.id, { ...REST }]));
  const speed: Record<string, Pose> = Object.fromEntries(bodies.map((b) => [b.id, { ...REST }]));
  /** a push in passing: off its place and back, over whatever else it does */
  const sway: Record<string, Pose & { vx: number; vy: number; vr: number }> = Object.fromEntries(bodies.map((b) => [b.id, { ...REST, vx: 0, vy: 0, vr: 0 }]));
  let shown = marks.map(() => 1), swept: [number, number] = [0, ARC.from];
  let phase: 'still' | 'act' | 'back' = 'still', t = 0, frame = 0, last = 0;
  /** where everything was when she tapped, and how far back it has come (0 to 1) */
  let back = { gone: 0, takes: 1, off: {} as Record<string, Pose>, shown, swept };
  let held: { body: Body; id: number; arm: Point; at: Point; want: Point; start: Point; since: number; moved: boolean; way: number; turn: number } | null = null;
  /** the pencil lying on a sheet goes with it, also after she lets go */
  let rider: { on: Body; arm: Point; r: number } | null = null;
  /** how much of what she wrote is there: a tap takes it up, a hand that comes in between lets it come back */
  let kept = 1, stirs = 0, timer = 0, busy = 0;

  /* ---- what is on the paper ---- */
  const ink = new Map<SVGPathElement, string[]>();
  let pen: { path: SVGPathElement; from: Point } | null = null;
  const write = (body: Body) => {
    const tip = { x: body.about.x + poses[body.id].x, y: body.about.y + poses[body.id].y };
    let path: SVGPathElement | null = null, p = tip;
    if (name === 'start') { if (tip.x > SHEET.x1 && tip.x < SHEET.x2 && tip.y > SHEET.y1 && tip.y < SHEET.y2) path = el.querySelector('[data-trail]'); }
    else {
      // the topmost sheet under the point: what is written goes with that sheet from then on
      for (const c of [...el.querySelectorAll<SVGGElement>('[data-body]')].reverse()) {
        const b = bodies.find((x) => x.id === c.dataset.body)!; if (b.way !== 'free') continue;
        const q = poses[b.id], on = turned({ x: tip.x - b.about.x - q.x, y: tip.y - b.about.y - q.y }, -q.r - Number(c.dataset.turn));
        if (Math.abs(on.x) < LEAF.w - 2 && Math.abs(on.y) < LEAF.h - 2) { path = c.querySelector('[data-trail]'); p = on; break; }
      }
    }
    if (!path) { pen = null; return; }
    const n = (v: number) => v.toFixed(1);
    if (pen?.path !== path) { pen = { path, from: p }; return; }
    if (Math.hypot(p.x - pen.from.x, p.y - pen.from.y) < 1.2) return;
    const steps = ink.get(path) ?? [], join = steps.at(-1)?.endsWith(`L${n(pen.from.x)} ${n(pen.from.y)}`);
    if (steps.length < 2000) { steps.push(`${join ? '' : `M${n(pen.from.x)} ${n(pen.from.y)}`}L${n(p.x)} ${n(p.y)}`); ink.set(path, steps); path.setAttribute('d', steps.join('')); }
    pen = { path, from: p };
  };
  /** what was written last goes first */
  const unwrite = (share: number) => { for (const [path, steps] of ink) path.setAttribute('d', steps.slice(0, Math.ceil(steps.length * share)).join('')); if (share <= 0) ink.clear(); };
  const drawArc = () => arc?.setAttribute('d', arcPath(...swept));

  const put = () => {
    for (const b of bodies) {
      const p = poses[b.id], s = sway[b.id];
      node[b.id].setAttribute('transform', `translate(${(p.x + s.x).toFixed(3)} ${(p.y + s.y).toFixed(3)}) rotate(${(p.r + s.r).toFixed(3)} ${b.about.x} ${b.about.y})`);
    }
    marks.forEach((m, i) => {
      const k = shown[i];
      if (m.dataset.mark === 'line') { m.style.strokeDashoffset = String(1 - k); m.style.visibility = k > 0.004 ? '' : 'hidden'; }
      else { const grow = k >= 1 ? 1 : k <= 0 ? 0 : 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; m.style.scale = String(grow); m.style.opacity = String(Math.min(1, k * 3)); }
    });
    drawArc();
  };
  const state = (s: 'run' | 'rest' | 'hand') => { if (el.dataset.play !== s) el.dataset.play = s; };

  const toAct = (at: number) => { const a = actAt(name, at); for (const id in a.poses) Object.assign(poses[id], a.poses[id]); shown = a.marks; if (arc) swept = [a.poses.compass.r, ARC.from]; };
  /** in the hand a thing goes anywhere over the paper of the drawing; only let go does it come back to its own desk (`room`) */
  const paper = (b: Body): Body['room'] => [view.x - b.about.x, view.y - b.about.y, view.x + view.w - b.about.x, view.y + view.h - b.about.y];
  const settleIn = (v: number, sp: number, a: number, b: number, dt: number): [number, number] => { // outside its room: a soft pull back in, no bounce
    const to = clamp(v, a, b); if (to === v) return [v, sp];
    const w = 0.016, off = v - to, c = sp + w * off, e = Math.exp(-w * dt); return [to + (off + c * dt) * e, (sp - w * c * dt) * e];
  };

  const step = (dt: number): boolean => {
    let moving = false;
    if (phase === 'act') {
      t += dt / unit; toAct(Math.min(t, length)); moving = true;
      if (t >= length) { phase = 'still'; seen.add(); plan(); }
    } else if (phase === 'back') {
      back.gone = Math.min(1, back.gone + dt / unit / back.takes);
      const stays = 1 - smooth(back.gone), a = actAt(name, length * stays); // the act itself, from its end to its beginning
      if (arc) { const to = (v: number) => ARC.from + (v - ARC.from) * stays; poses.compass.r = to(back.off.compass.r); swept = [to(back.swept[0]), to(back.swept[1])]; }
      else for (const id in a.poses) for (const c of ['x', 'y', 'r'] as const) poses[id][c] = a.poses[id][c] + back.off[id][c] * stays;
      shown = a.marks.map((k, i) => Math.min(k, back.shown[i])); kept = stays; unwrite(kept);
      moving = true;
      if (back.gone === 1) { kept = 1; rider = null; phase = 'act'; t = 0; toAct(0); }
    } else {
      // an act cut short by a hand: what was being drawn is still finished
      shown = shown.map((k) => { if (k < 1) moving = true; return Math.min(1, k + dt / 420); });
      if (kept < 1) { kept = Math.min(1, kept + dt / 200); unwrite(kept); moving = true; }
      for (const b of bodies) {
        const p = poses[b.id], v = speed[b.id];
        if (rider && b.id === 'pencil') continue; // the card it lies on says where it is
        if (held?.body === b) {
          const was = { ...p }, [x1, y1, x2, y2] = paper(b);
          if (b.way === 'turn') { p.r += held.way; held.way = 0; }
          else if (b.way === 'hung') { held.turn += held.way; held.way = 0; p.r = yielding(held.turn, -SWING, SWING, 10); [p.x] = settleIn(p.x, 0, 0, 0, dt); [p.y] = settleIn(p.y, 0, 0, 0, dt); }
          else if (b.way === 'slide') { p.y = yielding(held.want.y - held.arm.y - b.about.y, y1, y2); p.x = yielding(held.want.x - held.start.x, 0, 0, 7); }
          else {
            const pull = minus(held.want, held.at);
            if (b.way === 'free') p.r += trail(turned(held.arm, p.r), pull);
            else p.r += (clamp(v.x * 16, -9, 9) - p.r) * (1 - Math.exp(-dt / 90));
            const arm = turned(held.arm, p.r);
            p.x = yielding(held.want.x - arm.x - b.about.x, x1, x2); p.y = yielding(held.want.y - arm.y - b.about.y, y1, y2);
            if (b.way === 'held') write(b);
          }
          held.at = held.want;
          const f = 1 - Math.exp(-dt / 36); // its speed over the last moments, which it keeps when let go
          for (const a of ['x', 'y', 'r'] as const) v[a] += ((p[a] - was[a]) / dt - v[a]) * f;
          moving = true;
        } else if (held?.body !== b) {
          const f = Math.exp(-dt / SLOWS[b.way]), [x1, y1, x2, y2] = b.room;
          for (const a of ['x', 'y', 'r'] as const) { p[a] += v[a] * dt; v[a] *= f; }
          if (b.way !== 'turn') { [p.x, v.x] = settleIn(p.x, v.x, x1, x2, dt); [p.y, v.y] = settleIn(p.y, v.y, y1, y2, dt); }
          if (b.way === 'hung') [p.r, v.r] = settleIn(p.r, v.r, 0, 0, dt);
          if (b.way === 'held' && p.r) p.r = Math.abs(p.r) < 0.02 ? 0 : p.r * Math.exp(-dt / 120);
          if (Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.r) > 0.002 || (b.way === 'held' && p.r)) moving = true; else v.x = v.y = v.r = 0;
        }
        if (rider?.on === b) { const o = turned(rider.arm, p.r), q = poses.pencil; q.x = b.about.x + p.x + o.x - bodies[0].about.x; q.y = b.about.y + p.y + o.y - bodies[0].about.y; q.r = p.r + rider.r; speed.pencil = { ...REST }; }
        if (b.way === 'turn') swept = [Math.max(Math.min(swept[0], p.r), swept[1] - 360), Math.max(swept[1], p.r)];
      }
    }
    for (const b of bodies) {
      const s = sway[b.id];
      for (const [a, va] of [['x', 'vx'], ['y', 'vy'], ['r', 'vr']] as const) {
        const w = 0.0125, z = 0.34; let left = dt; // a light spring that swings two or three times and is still
        while (left > 0) { const h = Math.min(8, left); s[va] += (-w * w * s[a] - 2 * z * w * s[va]) * h; s[a] += s[va] * h; left -= h; }
        if (Math.abs(s[a]) > 0.02 || Math.abs(s[va]) > 0.0005) moving = true; else s[a] = s[va] = 0;
      }
    }
    return moving;
  };
  const tick = (now: number) => {
    frame = 0;
    if (el.closest('[inert]')) { last = 0; timer = window.setTimeout(go, 200); return; } // a dialog is open: it waits
    const dt = last ? Math.min(48, now - last) : 16; last = now;
    const moving = step(dt); put();
    if (moving) { state(phase === 'still' ? 'hand' : 'run'); go(); } else { state('rest'); last = 0; }
  };
  const go = () => { if (!frame) frame = requestAnimationFrame(tick); };

  /* ---- a stir of its own ---- */
  const push = (b: Body, x: number, y: number, r: number) => { const s = sway[b.id]; s.vx = clamp(s.vx + x, -0.06, 0.06); s.vy = clamp(s.vy + y, -0.06, 0.06); s.vr = clamp(s.vr + r, -0.06, 0.06); go(); };
  const plan = () => { clearTimeout(timer); if (stirs < LIFE[place].stirs) timer = window.setTimeout(stir, stirs ? STIRS.every : STIRS.first); };
  const stir = () => {
    if (held || phase !== 'still' || document.hidden || el.closest('[inert]') || performance.now() - busy < 3000) { plan(); return; }
    stirs++; const b = bodies[(stirs - 1) % bodies.length];
    if (b.way === 'slide') push(b, 0, -0.045, 0); else push(b, 0, b.way === 'free' ? -0.02 : 0, b.way === 'turn' ? 0.045 : -0.05);
    plan();
  };
  const work = () => { busy = performance.now(); };

  /* ---- the hand ---- */
  const at = (e: { clientX: number; clientY: number }): Point => { const r = el.getBoundingClientRect(), k = view.w / r.width; return { x: view.x + (e.clientX - r.left) * k, y: view.y + (e.clientY - r.top) * k }; };
  const px = () => view.w / el.getBoundingClientRect().width;
  const find = (e: { clientX: number; clientY: number }, miss: number) => touched([...bodies].sort((a, b) => order(b) - order(a)), poses, at(e), miss * px());
  const order = (b: Body) => [...node[b.id].parentNode!.children].indexOf(node[b.id]);
  let over: Point | null = null;
  /** where the page scrolls: a finger is on it, and it is not known yet whether it goes sideways (its own) or up and down (the browser then cancels it) */
  let waiting: { id: number; x: number; y: number; since: number } | null = null;
  const move = (e: PointerEvent) => {
    if (waiting && e.pointerId === waiting.id && Math.hypot(e.clientX - waiting.x, e.clientY - waiting.y) >= TAP) {
      const sideways = Math.abs(e.clientX - waiting.x) > Math.abs(e.clientY - waiting.y);
      waiting = null; if (sideways) take(e);
    }
    const p = at(e);
    if (held && e.pointerId === held.id) {
      if (Math.hypot(p.x - held.start.x, p.y - held.start.y) / px() >= TAP) held.moved = true;
      if (held.body.way === 'turn' || held.body.way === 'hung') held.way += turnOf(minus(held.want, held.body.about), minus(p, held.body.about));
      held.want = p; go();
    } else if (!held && e.pointerType === 'mouse') {
      const b = find(e, 6); el.toggleAttribute('data-over', !!b);
      if (b && over && phase === 'still') { // brushed in passing: it gives a little the way the pointer went
        const d = minus(p, over), arm = minus(p, { x: b.about.x + poses[b.id].x, y: b.about.y + poses[b.id].y });
        const spin = clamp(cross(arm, d) / (arm.x ** 2 + arm.y ** 2 + 900) / rad, -8, 8) * 0.0035;
        if (b.way === 'slide') push(b, 0, clamp(d.y, -12, 12) * 0.003, 0); else if (b.way === 'free') push(b, clamp(d.x, -12, 12) * 0.0018, clamp(d.y, -12, 12) * 0.0018, spin); else push(b, 0, 0, spin);
      }
      over = p;
    }
  };
  const leave = () => { over = null; el.removeAttribute('data-over'); };
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || held) return;
    if (LIFE[place].scrolls && e.pointerType !== 'mouse') { if (find(e, MISS.touch)) waiting = { id: e.pointerId, x: e.clientX, y: e.clientY, since: performance.now() }; return; }
    take(e);
  };
  const take = (e: PointerEvent) => {
    const body = find(e, e.pointerType === 'mouse' ? MISS.mouse : MISS.touch); if (!body) return;
    const p = at(e), q = poses[body.id], s = sway[body.id];
    for (const a of ['x', 'y', 'r'] as const) q[a] += s[a]; // caught just where it is, in the middle of whatever it was doing
    sway[body.id] = { ...REST, vx: 0, vy: 0, vr: 0 }; phase = 'still'; seen.add(); el.dataset.held = '';
    const arm = turned(minus(p, { x: body.about.x + q.x, y: body.about.y + q.y }), body.way === 'slide' ? 0 : -q.r);
    held = { body, id: e.pointerId, arm, at: p, want: p, start: p, since: performance.now(), moved: false, way: 0, turn: q.r };
    speed[body.id] = { ...REST }; stirs = LIFE[place].stirs; clearTimeout(timer);
    el.setPointerCapture(e.pointerId);
    if (body.id === 'pencil' || body.way === 'free') rider = null;
    if (body.way === 'free') {
      const pencil = bodies[0], tip = { x: pencil.about.x + poses.pencil.x, y: pencil.about.y + poses.pencil.y }; // the pencil on it comes along
      if (touched([body], poses, tip, 0)) rider = { on: body, arm: turned(minus(tip, { x: body.about.x + q.x, y: body.about.y + q.y }), -q.r), r: poses.pencil.r - q.r };
      node.pencil.parentNode!.insertBefore(node[body.id], node.pencil);
    }
  };
  /** a tap: everything goes back the way it came, and the act is done again */
  const again = () => {
    for (const b of bodies) speed[b.id] = { ...REST };
    const turns = arc ? Math.round(((swept[0] + swept[1]) / 2 - ARC.from) / 360) * 360 : 0; // round more than once, it goes back once
    if (arc) { swept = [swept[0] - turns, swept[1] - turns]; poses.compass.r = swept[0] + ((((poses.compass.r - swept[0]) % 360) + 360) % 360); }
    back = { gone: 0, takes: Math.max(length / BACK.faster, arc ? (swept[1] - swept[0]) / BACK.arc : 0), off: Object.fromEntries(bodies.map((b) => [b.id, { ...poses[b.id] }])), shown: [...shown], swept };
    phase = 'back'; go();
  };
  const up = (e: PointerEvent) => {
    if (waiting?.id === e.pointerId) { const quick = performance.now() - waiting.since < TAP_MS; waiting = null; if (e.type === 'pointerup' && quick) again(); return; }
    if (!held || e.pointerId !== held.id) return;
    const { moved, since, body } = held; held = null;
    if (body.way === 'hung') { const q = poses[body.id], v = speed[body.id]; Object.assign(sway[body.id], { r: q.r, vr: clamp(v.r, -0.2, 0.2) }); q.r = v.r = 0; } // it swings back under its clip
    pen = null; delete el.dataset.held;
    go(); if (moved) return;
    if (e.type === 'pointerup' && performance.now() - since < TAP_MS) again();
  };
  /** a finger on the instrument moves it; anywhere else on the picture it scrolls the page */
  const touch = (e: TouchEvent) => { if (e.touches.length === 1 && find(e.touches[0], MISS.touch)) e.preventDefault(); };

  let watcher: IntersectionObserver | undefined;
  const open = () => { phase = 'act'; go(); };
  if (seen.has() || typeof IntersectionObserver === 'undefined') { state('rest'); plan(); }
  else {
    toAct(0); put();
    watcher = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { watcher?.disconnect(); open(); } }, { threshold: 0.9 }); watcher.observe(el);
  }
  el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave); el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); if (!LIFE[place].scrolls) el.addEventListener('touchstart', touch, { passive: false });
  document.addEventListener('keydown', work); document.addEventListener('scroll', work, true);
  return () => {
    cancelAnimationFrame(frame); clearTimeout(timer); watcher?.disconnect();
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('touchstart', touch);
    document.removeEventListener('keydown', work); document.removeEventListener('scroll', work, true);
  };
}
