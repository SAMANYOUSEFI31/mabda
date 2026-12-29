/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The trail of one space (core/trail.ts), on this device only: ids, no text, and gone with the sign-out (core/deviceData.ts). */

import { useCallback, useEffect, useState } from 'react';
import { pushStep, readTrail } from '../../core/trail';
import type { TrailStep } from '../../core/trail';

const key = (wid: string) => `mabda.trail.${wid}`;
const read = (wid: string): TrailStep[] => { try { return readTrail(localStorage.getItem(key(wid))); } catch { return []; } };
const NONE: TrailStep[] = [];

export function useTrail(wid: string) {
  const [kept, setKept] = useState(() => ({ wid, steps: read(wid) }));
  useEffect(() => { setKept({ wid, steps: read(wid) }); }, [wid]);
  const remember = useCallback((step: TrailStep) => {
    if (!wid) return;
    // read again: another tab of the same space writes here too
    const steps = pushStep(read(wid), step);
    try { localStorage.setItem(key(wid), JSON.stringify(steps)); } catch { /* storage off: for this visit only */ }
    setKept({ wid, steps });
  }, [wid]);
  // the trail of the space she has left is never shown in this one, not even for a frame
  return { trail: kept.wid === wid ? kept.steps : NONE, remember };
}
