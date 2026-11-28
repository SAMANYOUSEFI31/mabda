/**
 * One question before a step that a toast's «واگرد» cannot take back (patterns.md §۴): `askConfirm()` from any handler, answered by the
 * one <ConfirmHost/> the app mounts. The handler waits for the answer, so every way to the same step (a page, a dialog, the canvas) asks
 * the same question in the same words. Titles and descriptions may hold her words, so the dialog is `personal` (masked in replays).
 */
import React, { useEffect, useState } from 'react';
import type { IconName } from './Icon.tsx';
import { Button } from './Button.tsx';
import { Dialog } from './Overlay.tsx';

export interface ConfirmAsk { title: string; description: string; confirmLabel: string; icon?: IconName }
type Pending = ConfirmAsk & { answer: (yes: boolean) => void };
let show: ((p: Pending) => void) | null = null;

/** resolves true on the confirm button, false on cancel / Esc / ✕; with no host mounted (tests, a page without the app) it says yes */
export function askConfirm(ask: ConfirmAsk): Promise<boolean> {
  if (!show) return Promise.resolve(true);
  return new Promise((resolve) => show!({ ...ask, answer: resolve }));
}

export const ConfirmHost: React.FC = () => {
  const [p, setP] = useState<Pending | null>(null);
  useEffect(() => { show = setP; return () => { if (show === setP) show = null; }; }, []);
  const done = (yes: boolean) => { if (!p) return; p.answer(yes); setP(null); };
  return (
    <Dialog open={!!p} onClose={() => done(false)} size="sm" personal title={p?.title ?? ''} description={p?.description}
      footer={<><Button variant="ghost" data-cancel onClick={() => done(false)}>انصراف</Button><Button variant="primary" iconStart={p?.icon ?? 'Check'} onClick={() => done(true)}>{p?.confirmLabel ?? ''}</Button></>} />
  );
};
