import { useEffect, useRef, useState } from 'react';
import { cx } from './cx.ts';

/**
 * نقطه: the reed-pen diamond that says what state a piece of knowledge is in (docs/current/design/system/iconography.md «نقطه»).
 * Shape carries the meaning; colour (nuqta-* tokens) only reinforces it, so all of them read apart in black and white.
 * It is only ever about knowledge: never a bullet, «new» or decoration.
 */
export type NuqtaState = 'thought' | 'proposed' | 'truth' | 'revised' | 'stale' | 'conflict' | 'past' | 'gap' | 'brand';
export type NuqtaSize = 'sm' | 'md' | 'lg' | 'xl';

export const NUQTA_LABEL: Record<NuqtaState, string> = {
  thought: 'فکر', proposed: 'پیشنهاد', truth: 'تأییدشده', revised: 'پیش‌نویس منتظر تأیید', stale: 'قدیمی', conflict: 'تناقض', past: 'گذشته', gap: 'جای خالی', brand: 'مبدأ',
};

const COLOR: Record<NuqtaState, string> = {
  thought: 'is-pending', proposed: 'is-pending', past: 'is-pending', gap: 'is-pending', truth: 'is-truth', revised: 'is-truth', stale: 'is-stale', conflict: 'is-conflict', brand: 'is-brand',
};

const OUTLINE = 'M6 1.4 10.6 6 6 10.6 1.4 6z';
const SOLID = 'M6 .6 11.4 6 6 11.4.6 6z';
const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' as const };

/** the shape alone, for a picture that shows a state changing (Figure.tsx); everywhere else use Nuqta, which has a name and a size */
export function NuqtaShape({ state }: { state: NuqtaState }) {
  switch (state) {
    case 'truth': case 'brand': return <path d={SOLID} fill="currentColor" />;
    case 'thought': return <path d={OUTLINE} {...line} />;
    case 'proposed': return <><path d={OUTLINE} {...line} /><path d="M1.4 6h9.2L6 10.6z" fill="currentColor" /></>;
    // a truth still in force, with a new text of it waiting beside it (§۱۱۱): the solid dot, and the edge of the next one waiting under it. Not a small
    // diamond beside a large one: that is the «made by AI» sparkle of other products
    case 'revised': return <><path d="M6 0 10.3 4.3 6 8.6 1.7 4.3z" fill="currentColor" /><path d="M1.9 7.4 6 11.3l4.1-3.9" {...line} strokeWidth={1.3} /></>;
    case 'stale': return <><path d="M6 .6 10.5 5.1h-9z" fill="currentColor" /><path d="M1.5 6.9h9L6 11.4z" fill="currentColor" /></>;
    case 'conflict': return <><path d="M4.2 2.2 8 6 4.2 9.8.4 6z" fill="currentColor" /><path d="M7.8 2.9 10.9 6 7.8 9.1 4.7 6z" {...line} /></>;
    case 'past': return <><path d={OUTLINE} {...line} /><path d="M3.9 6h4.2" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" /></>;
    // the thought's outline, interrupted: eight equal strokes locked to the geometry (pathLength 16, one stroke centred on each corner
    // and each side's middle), so it is symmetric at every size; a free «2.2 1.6» dash fell on the corners unevenly (decisions §۲۳)
    case 'gap': return <path d={OUTLINE} {...line} pathLength={16} strokeDasharray="1 1" strokeDashoffset={0.5} />;
  }
}

export interface NuqtaProps {
  state: NuqtaState;
  size?: NuqtaSize;
  /** the readable name; false when the same word is already printed beside it */
  label?: string | false;
  className?: string;
}

/**
 * A dot that changes state where you are looking (motion.md «تأیید: پیشنهاد ← حقیقت»): becoming truth, it fills in from a little
 * larger and settles (`ease-settle`, the one place a small overshoot is allowed); any other change of shape is a short cross-fade;
 * turning «قدیمی» stays still (bad news wants no flourish). Never on the first render.
 */
function useChange(state: NuqtaState): { turn: number; kind?: 'settle' | 'swap' } {
  const prev = useRef(state);
  const [change, setChange] = useState<{ turn: number; kind?: 'settle' | 'swap' }>({ turn: 0 });
  useEffect(() => {
    const was = prev.current;
    if (was === state) return;
    prev.current = state;
    if (state === 'stale') { setChange((c) => ({ turn: c.turn, kind: undefined })); return; }
    setChange((c) => ({ turn: c.turn + 1, kind: state === 'truth' ? 'settle' : 'swap' }));
  }, [state]);
  return change;
}

export function Nuqta({ state, size = 'md', label, className }: NuqtaProps) {
  const name = label === false ? undefined : label ?? NUQTA_LABEL[state];
  const change = useChange(state);
  return (
    <svg key={change.turn} viewBox="0 0 12 12" className={cx('mb-nuqta', `mb-nuqta--${size}`, COLOR[state], className)} data-nuqta={state}
      data-settle={change.kind === 'settle' || undefined} data-swap={change.kind === 'swap' || undefined}
      role={name ? 'img' : undefined} aria-label={name} aria-hidden={name ? undefined : true} focusable="false">
      <NuqtaShape state={state} />
    </svg>
  );
}
