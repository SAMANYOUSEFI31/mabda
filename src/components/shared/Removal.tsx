/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Names } from './Names';
import React, { useEffect, useState } from 'react';
import type { ContextObject } from '../../types';
import { dataApi, DataApiError } from '../../services/dataApi';
import type { PurgeImpactInfo, PurgePicks } from '../../services/dataApi';
import { Alert, Button, Checkbox, Dialog, Spinner, TextField, formatNumber } from '../../ui';

/** what every permanent delete says about the copies it cannot reach (rules R1; server/backup.ts keeps 14 days). The two dialogs of this
 *  file say it by themselves, so no caller can forget it or promise more */
const BACKUPS_KEEP = `یک نسخه تا ${formatNumber(14)} روز در پشتیبان‌های روزانهٔ سرور می‌ماند و بعد خودبه‌خود پاک می‌شود؛ نسخه‌ای که صاحب مبدأ قبلاً دانلود کرده، تا خودش پاکش نکند می‌ماند.`;

/**
 * ONE confirm for the big removals (docs/current/product/removal.md): what will happen, said in plain words; a tick («می‌دانم برنمی‌گردد») or typed
 * words for the biggest; a danger button that says exactly what it does. Small removals do not use this: they happen at once and
 * offer «واگرد».
 */
export const DangerDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<unknown> | void;
  /** the user must type these exact words (a workspace name, the words of «حذف همهٔ داده‌ها») */
  typed?: { phrase: string; label: string };
  /** a tick the user must give: «می‌دانم که برنمی‌گردد» */
  ack?: string;
  /** made-up data (the sample space): there is nothing of hers to say about the backups */
  madeUp?: boolean;
  cancelLabel?: string;
}> = ({ open, onClose, title, description, children, confirmLabel, onConfirm, typed, ack, madeUp = false, cancelLabel = 'انصراف' }) => {
  const [text, setText] = useState('');
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setText(''); setTicked(false); } }, [open]);
  const ready = (!typed || text.trim() === typed.phrase) && (!ack || ticked);
  return (
    <Dialog
      alert size="sm" open={open} onClose={onClose} title={title} description={description}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{cancelLabel}</Button>
          <Button variant="danger" iconStart="Trash2" disabled={!ready} loading={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>{confirmLabel}</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-stack-md">
        {children}
        {!madeUp && <p className="body-sm text-text-subtle">{BACKUPS_KEEP}</p>}
        {typed && <TextField personal label={typed.label} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" hint={<span>برای تأیید دقیقاً بنویس: <b className="text-text-default">{typed.phrase}</b></span>} />}
        {ack && <Checkbox label={ack} checked={ticked} onChange={(e) => setTicked(e.target.checked)} />}
      </div>
    </Dialog>
  );
};

/** a place that has the same words: `label` beside its tick (what would go from it), `place` where it is only named */
interface Copy { kind: keyof PurgePicks; id: string; sure: boolean; label: string; place: string }
const copiesOf = ({ notes, thoughts, deliverables, items, sessions }: PurgeImpactInfo['copies']): Copy[] => [
  ...notes.map((n) => ({ kind: 'notes' as const, id: n.id, sure: n.sure, place: `یادداشت بخش «${n.nodeLabel}»`, label: `یادداشت بخش «${n.nodeLabel}»: فقط خط‌هایی که این را می‌گویند (${[n.lines && `${formatNumber(n.lines)} خط`, n.earlier && `${formatNumber(n.earlier)} نسخهٔ قبلی`].filter(Boolean).join('، ')})` })),
  ...thoughts.map((t) => { const place = `فکر ${t.status === 'open' ? 'باز' : 'بستهٔ'} بخش «${t.nodeLabel}»`; return { kind: 'thoughts' as const, id: t.id, sure: t.sure, place, label: `کل ${place}، با تاریخچه‌اش${t.origin ? `، و نقل آن در «${t.origin}» که از همین فکر آمده` : ''}` }; }),
  ...deliverables.map((d) => (d.now
    ? { kind: 'deliverables' as const, id: d.id, sure: d.sure, place: `خروجی «${d.title}»`, label: `کل خروجی «${d.title}»` }
    : { kind: 'deliverables' as const, id: d.id, sure: d.sure, place: `نسخه‌های قبلی خروجی «${d.title}»`, label: `نسخه‌های قبلی خروجی «${d.title}»: فقط خط‌هایی که این را می‌گویند` })),
  ...items.map((o) => ({ kind: 'items' as const, id: o.id, sure: false, place: `نسخه‌ها و تاریخچهٔ «${o.title}»`, label: `نسخه‌ها و تاریخچهٔ «${o.title}»: فقط خط‌هایی که این را می‌گویند؛ متن امروزش دست نمی‌خورد` })),
  ...sessions.map((c) => ({ kind: 'sessions' as const, id: c.id, sure: false, place: `گفتگوی «${c.title}»`, label: `کل گفتگوی «${c.title}»` })),
];
const STAYS: Record<PurgeImpactInfo['copies']['stays'][number]['kind'], (name: string) => string> = {
  item: (n) => `«${n}»، که خودش امروز همین را می‌گوید`, template: (n) => `قالب «${n}»`, request: (n) => `درخواست ذخیره‌شدهٔ «${n}»`, section: (n) => `بخش «${n}»`, number: (n) => `عدد «${n}»`, record: () => '',
};
/** what keeps the words whatever she ticks, and why she has to go there herself */
const staysOf = ({ files, stays }: PurgeImpactInfo['copies']): string[] => {
  const records = stays.filter((x) => !x.name).length;
  return [...stays.flatMap((x) => (x.name ? [STAYS[x.kind](x.name)] : [])), ...files.map((f) => `فایل «${f.name}»`), ...(records ? [`${formatNumber(records)} سابقهٔ دیگر در همین فضا`] : [])];
};
const NONE: PurgePicks = { notes: [], thoughts: [], sessions: [], deliverables: [], items: [] };
const Lines: React.FC<{ of: string[]; testid?: string }> = ({ of, testid }) => <ul className="body flex list-disc flex-col gap-stack-xs ps-inset-lg text-text-default" data-testid={testid}>{of.map((x) => <li key={x}>{x}</li>)}</ul>;

/**
 * «حذف دائمی» of one item, in two steps (§۱۱۸). 1) what goes with it, and every other place in this space that has the same words, each with a
 * tick that says exactly what would go from it; 2) the last word: what goes, and what still has the words. Nothing outside this is erased.
 */
export const PurgeDialog: React.FC<{ workspaceId: string; object: ContextObject | null; onClose: () => void; onDone: (r: Awaited<ReturnType<typeof dataApi.purgeObject>>) => void }> = ({ workspaceId, object, onClose, onDone }) => {
  const [impact, setImpact] = useState<PurgeImpactInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [picked, setPicked] = useState<PurgePicks>(NONE);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  /** the list is asked for again when it was out of date at the last press; the message that says so stays above it */
  const [look, setLook] = useState<{ of?: string }>({});
  const objectId = object?.id;
  useEffect(() => {
    if (!objectId) { setError(null); return undefined; }
    let live = true;
    setImpact(null); setStep(1); setAck(false);
    if (look.of !== objectId) setError(null);
    dataApi.purgeImpact(workspaceId, objectId).then((r) => {
      if (!live) return;
      setImpact(r.impact);
      const sure = (k: Copy['kind']) => copiesOf(r.impact.copies).filter((c) => c.kind === k && c.sure).map((c) => c.id);
      setPicked({ notes: sure('notes'), thoughts: sure('thoughts'), sessions: sure('sessions'), deliverables: sure('deliverables'), items: sure('items') });
    }).catch((e) => { if (live) setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); });
    return () => { live = false; };
  }, [workspaceId, objectId, look]);
  if (!object) return null;
  const toggle = (k: Copy['kind'], id: string) => setPicked((p) => ({ ...p, [k]: p[k].includes(id) ? p[k].filter((x) => x !== id) : [...p[k], id] }));
  const run = async () => {
    if (!impact) return;
    setBusy(true); setError(null);
    try { onDone(await dataApi.purgeObject(workspaceId, object.id, picked, impact.seen)); } catch (e) { setError(e instanceof DataApiError ? e.message : 'حذف نشد؛ دوباره امتحان کن.'); if (e instanceof DataApiError && e.code === 'conflict') setLook({ of: object.id }); } finally { setBusy(false); }
  };
  const copies = impact ? copiesOf(impact.copies) : [];
  const idsOf = (k: Copy['kind']) => copies.filter((c) => c.kind === k).map((c) => c.id);
  const on = (c: Copy) => picked[c.kind].includes(c.id);
  const always = impact ? staysOf(impact.copies) : [];
  const left = [...copies.filter((c) => !on(c)).map((c) => c.place), ...always];
  return (
    <Dialog
      alert size="md" open onClose={onClose} title={step === 1 ? `حذف دائمی «${object.title}»` : `«${object.title}» برای همیشه پاک شود؟`}
      description={step === 1 ? 'خودش، نسخه‌ها و تاریخچه‌اش پاک می‌شود و برنمی‌گردد.' : 'در «تغییرهای مبنا» فقط یک خط بی‌محتوا می‌ماند: «یک مورد حذف دائمی شد».'}
      footer={step === 1
        ? <><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="secondary" disabled={!impact} onClick={() => setStep(2)}>ادامه</Button></>
        : <><Button variant="ghost" onClick={() => setStep(1)}>برگشت</Button><Button variant="danger" iconStart="Trash2" disabled={!ack} loading={busy} onClick={run}>حذف دائمی</Button></>}
    >
      <div className="flex flex-col gap-stack-md">
        {error && <Alert intent="danger">{error}</Alert>}
        {!impact && !error && <div className="flex items-center gap-inline-sm text-text-subtle"><Spinner label="در حال بررسی" /><span className="body-sm">در حال بررسی…</span></div>}
        {impact && step === 1 && (
          <>
            <ul className="body flex list-disc flex-col gap-stack-xs ps-inset-lg text-text-default" data-testid="purge-effects">
              <li>{formatNumber(impact.versions)} نسخه و {formatNumber(impact.changes)} ردّ تغییر (قبل و بعد) پاک می‌شود.</li>
              {impact.monitor && <li>پایش آن و {formatNumber(impact.monitor.numbers)} عدد ثبت‌شده‌اش هم پاک می‌شود.</li>}
              {impact.relationships > 0 && <li>{formatNumber(impact.relationships)} رابطه با موردهای دیگر برداشته می‌شود.</li>}
              <li>اگر پیش‌نویسی دارد، همراهش می‌رود.</li>
              {impact.pointers.thoughtsAbout + impact.pointers.thoughtsConverted > 0 && <li>{formatNumber(impact.pointers.thoughtsAbout + impact.pointers.thoughtsConverted)} فکر دربارهٔ آن بوده یا به آن تبدیل شده؛ می‌مانند ولی منبعشان «حذف‌شده» نشان داده می‌شود.</li>}
              {impact.usedIn.length > 0 && <li>در {formatNumber(impact.usedIn.length)} خروجی استفاده شده (<Names names={impact.usedIn.map((d) => d.title)} />). {impact.usedIn.length === 1 ? 'آن خروجی متن خودش را نگه می‌دارد' : 'آن خروجی‌ها متن خودشان را نگه می‌دارند'}{impact.usedIn.some((d) => impact.copies.deliverables.some((c) => c.now && c.id === d.id)) ? '، مگر پایین‌تر انتخابش کنی،' : ''} و منبعش «حذف‌شده» نشان داده می‌شود.</li>}
            </ul>
            {copies.length > 0 && (
              <section className="flex flex-col gap-stack-sm rounded-control border border-border-default p-inset-lg" aria-label="جاهای دیگری که همین متن هست" data-testid="purge-copies">
                <h3 className="label text-text-default">همین متن این‌جاها هم هست. از کدام پاک شود؟</h3>
                {copies.length > 1 && <Checkbox label="همه" checked={copies.every(on)} onChange={() => setPicked(copies.every(on) ? NONE : { notes: idsOf('notes'), thoughts: idsOf('thoughts'), sessions: idsOf('sessions'), deliverables: idsOf('deliverables'), items: idsOf('items') })} />}
                {copies.map((c) => <Checkbox key={`${c.kind}${c.id}`} label={c.label} checked={on(c)} onChange={() => toggle(c.kind, c.id)} />)}
              </section>
            )}
            {always.length > 0 && (
              <section className="flex flex-col gap-stack-xs" aria-label="جاهایی که این متن می‌ماند" data-testid="purge-stays">
                <h3 className="label text-text-default">این‌جاها می‌ماند، مگر خودت همان‌جا عوضش کنی</h3>
                <Lines of={always} />
              </section>
            )}
          </>
        )}
        {impact && step === 2 && (
          <>
            <Lines testid="purge-summary" of={[`«${object.title}»، با همهٔ نسخه‌ها و تاریخچه‌اش، پاک می‌شود.`, ...copies.filter(on).map((c) => `پاک می‌شود: ${c.label}.`)]} />
            {left.length > 0 && (
              <section className="flex flex-col gap-stack-xs" aria-label="جاهایی که این متن می‌ماند" data-testid="purge-left">
                <h3 className="label text-text-default">این متن هنوز می‌ماند در</h3>
                <Lines of={left} />
              </section>
            )}
            <p className="body-sm text-text-subtle">{BACKUPS_KEEP}</p>
            <Checkbox label="می‌دانم که این کار برنمی‌گردد" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          </>
        )}
      </div>
    </Dialog>
  );
};
