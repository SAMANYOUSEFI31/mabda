import React, { useEffect } from 'react';
import { Alert, Button, formatNumber, useShownBusy, useToast } from '../../ui';
import { clipWords } from '../../core/said';
import { requestAdd } from '../../core/addRequest';
import { see, sendAgain, takeBack, useUnsent } from '../../services/unsentAdds';
import type { UnsentAdd } from '../../services/unsentAdds';

const KIND_FA = { thought: 'فکر', note: 'یادداشت' } as const;
/** `kind` absent: a box that takes both (§۱۴۴) */
type Of = Pick<UnsentAdd, 'wid'> & { kind?: UnsentAdd['kind']; nodeId?: string };
const ofBox = (of: Of) => (u: UnsentAdd) => u.wid === of.wid && (of.kind === undefined || u.kind === of.kind) && (of.nodeId === undefined || u.nodeId === of.nodeId);

/** what is known of them, and no more: one with no answer is never called «ثبت نشد» (§۱۳۵) */
function known(list: readonly UnsentAdd[], one: 'این' | 'یک'): string {
  const word = list.every((u) => u.kind === list[0].kind) ? KIND_FA[list[0].kind] : 'نوشته';
  const many = (n: number) => (list.length === 1 ? `${one} ${word}` : `${formatNumber(n)} ${word}`);
  const refused = list.filter((u) => u.state === 'refused').length, unknown = list.length - refused;
  return [refused ? `${many(refused)} ثبت نشد` : '', unknown ? `معلوم نیست ${many(unknown)} ثبت شد یا نه` : ''].filter(Boolean).join('؛ ');
}
const FIRST_THE_BOX = 'اول نوشتهٔ کادر را ثبت یا پاک کن؛ بعد می‌توانی این را به کادر برگردانی و عوضش کنی.';
const NO_ANSWER = 'جواب سرور نرسید. «دوباره» چیزی را دو بار نمی‌سازد.';

/**
 * What was sent from this box and has no «stored» yet (docs/decisions §۱۷۱): one place under the box, so the line she is writing on does
 * not move, with a row for each and one «دوباره» for all that could be taken the next time. `onEdit` is given only while the box is empty: a text never goes over, or into, another.
 */
export const UnsentAdds: React.FC<Of & { onEdit?: (text: string, kind: UnsentAdd['kind']) => void }> = ({ onEdit, ...of }) => {
  const mine = useUnsent().filter(ofBox(of)).filter((u) => u.state !== 'sending');
  if (!mine.length) return null;
  const refused = mine.filter((u) => u.state === 'refused'), mixed = refused.length > 0 && refused.length < mine.length;
  const why = [...new Set(refused.map((u) => u.why).filter(Boolean))]; if (refused.length < mine.length) why.push(NO_ANSWER);
  const busy = mine.some((u) => u.busy), again = mine.filter((u) => !u.never);
  if (!onEdit && again.length < mine.length) why.push(FIRST_THE_BOX);
  return (
    <Alert intent={refused.length ? 'danger' : 'warning'} title={known(mine, 'این')}
      action={again.length ? <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => sendAgain(again.map((u) => u.id))}>دوباره</Button> : undefined}>
      {why.map((w) => <p key={w}>{w}</p>)}
      <ul className="mt-stack-xs flex flex-col gap-stack-xs">
        {mine.map((u) => <UnsentRow key={u.id} u={u} mark={mixed && u.state === 'unknown'} onEdit={u.state === 'refused' && !u.busy ? onEdit : undefined} />)}
      </ul>
    </Alert>
  );
};

const UnsentRow: React.FC<{ u: UnsentAdd; mark: boolean; onEdit?: (text: string, kind: UnsentAdd['kind']) => void }> = ({ u, mark, onEdit }) => {
  useEffect(() => see(u.id), [u.id]);
  return (
    <li className="flex flex-wrap items-center gap-inline-xs">
      <span className="font-medium" data-testid="unsent-add">«{clipWords(u.text, 80)}»</span>
      {mark && <span className="text-text-subtle">(معلوم نیست)</span>}
      {onEdit && <Button type="button" size="sm" variant="ghost" className="ms-auto" onClick={() => { takeBack(u.id); onEdit(u.text, u.kind); }}>برگرداندن به کادر</Button>}
    </li>
  );
};

/** the line under a box that stays open: whether something is on its way, how many are stored */
export function useAddCount(of: Of, saved: number): string {
  const sending = useUnsent().some((u) => ofBox(of)(u) && u.busy);
  return useShownBusy(sending) ? 'در حال ثبت…' : saved > 0 ? `${formatNumber(saved)} مورد ثبت شد.` : '';
}

/** left the box before the answer, and it was not stored: said where she is now, with the way to it */
export function useUnsentReminder(wid: string): void {
  const toast = useToast();
  const hidden = useUnsent().filter((u) => u.wid === wid && u.state !== 'sending' && !u.busy && !u.seen);
  const message = hidden.length ? `${known(hidden, 'یک')}؛ در «افزودن» مانده است.` : '';
  useEffect(() => {
    if (!message) return;
    // the box itself may be about to show it
    const t = setTimeout(() => toast.show({ intent: 'warning', duration: 60_000, message, action: { label: 'دیدن', onClick: () => requestAdd({ kind: 'thought' }) /* the one box; no kind is asked for, so words waiting in it keep their own tick (§۱۴۴) */ } }), 300);
    return () => clearTimeout(t);
  }, [message, toast]);
}
