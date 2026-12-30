/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { BeforeAfter } from './BeforeAfter';
import { ClosedSection } from './ClosedSection';
import type { TextOwner, TextVersion } from '../../types';
import { Button, Dialog, Markdown, Spinner, formatJalaliDate, formatJalaliDateTime, useToast } from '../../ui';
import { copyText } from '../../services/clipboard';
import { dataApi } from '../../services/dataApi';
import { markdownPlain } from '../../core/markdownPlain';
import { tellApart } from '../../core/textDiff';

interface Props {
  workspaceId: string;
  of: { kind: TextOwner; id: string };
  /** the output's name; a note has none */
  name?: string;
  /** the text it has now */
  today: string;
  onClose: () => void;
  /** brings that text back: a save like any other, so the text of today joins this list */
  onRestore: (v: TextVersion) => Promise<boolean>;
  onClear: () => Promise<boolean>;
}

/** «نسخه‌های قبلی» of a note or an output (decisions §۱۱۷): one list, one look. The texts are read when it opens, never with the space */
export const TextVersionsDialog: React.FC<Props> = ({ workspaceId, of, name, today, onClose, onRestore, onClear }) => {
  const [list, setList] = useState<TextVersion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    let live = true;
    setList(null); setFailed(false);
    dataApi.textVersions(workspaceId, of.kind, of.id).then((r) => { if (live) setList(r.versions); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [workspaceId, of.kind, of.id, again]);
  const run = async (key: string, act: () => Promise<boolean>) => {
    setBusy(key);
    try { if (await act()) onClose(); } finally { setBusy(null); }
  };
  const copy = async (v: TextVersion) => {
    if (!(await copyText(v.content))) { toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن.' }); return; }
    setCopied(v.id); setTimeout(() => setCopied(null), 2000);
  };
  // two texts of one day are told apart by the hour; a day known without its hour (a text found in that day's backup) says only the day
  const day = (v: TextVersion) => (v.at.length > 10 ? formatJalaliDateTime(v.at) : formatJalaliDate(v.at));
  // several saves of one minute have one label, so each row also says its first words that the text after it does not have
  const apart = useMemo(() => {
    const plain = of.kind === 'output' ? markdownPlain : (x: string) => x;
    return (list ?? []).map((v, i) => tellApart(plain(v.content), plain(i ? list![i - 1].content : today)));
  }, [list, today, of.kind]);
  const title = (v: TextVersion, i: number) => {
    const a = apart[i];
    return <>{day(v)}{a && <span dir="auto" className="body-sm block break-words text-text-subtle">{a.missing ? `بدون «${a.words}»` : a.words}</span>}</>;
  };
  return (
    <Dialog open onClose={() => { if (!busy) onClose(); }} size="lg" title={name ? `نسخه‌های قبلی «${name}»` : 'نسخه‌های قبلی یادداشت'}
      description="هر کدام را برگردانی، متن فعلی هم این‌جا می‌ماند."
      footer={<>
        {!!list?.length && <Button variant="ghost" iconStart="Trash2" disabled={!!busy} loading={busy === 'clear'} onClick={() => void run('clear', onClear)}>پاک کردن نسخه‌ها</Button>}
        <Button variant="secondary" data-cancel disabled={!!busy} onClick={onClose}>بستن</Button>
      </>}>
      {failed ? (
        <div className="flex flex-wrap items-center justify-between gap-inline-sm">
          <p className="body text-text-default">نسخه‌ها نیامدند.</p>
          <Button variant="secondary" size="sm" iconStart="RefreshCw" onClick={() => setAgain((n) => n + 1)}>دوباره</Button>
        </div>
      ) : !list ? <div className="flex justify-center p-inset-lg"><Spinner size="md" /></div>
        : !list.length ? <p className="body text-text-subtle">نسخهٔ دیگری نمانده است.</p> : (
          <div className="flex flex-col gap-stack-sm" data-testid="text-versions">
            {list.map((v, i) => (
              <ClosedSection key={v.id} title={title(v, i)} defaultOpen={i === 0}>
                <div className="flex flex-col gap-stack-sm">
                  {of.kind === 'output' ? <Markdown variant="output">{v.content}</Markdown> : <p dir="auto" className="body whitespace-pre-wrap break-words text-text-default">{v.content}</p>}
                  {!!v.output?.removedSources && <p className="body-sm text-text-subtle">تکیه‌گاه حذف شده است</p>}
                  <ClosedSection title="فرقش با متن فعلی"><BeforeAfter before={v.content} after={today} labels={['این نسخه', 'متن فعلی']} /></ClosedSection>
                  <div className="flex flex-wrap justify-end gap-inline-xs">
                    <Button size="sm" variant="ghost" iconStart="Copy" onClick={() => void copy(v)}>{copied === v.id ? 'کپی شد' : 'کپی'}</Button>
                    <Button size="sm" variant="secondary" iconStart="Undo2" disabled={!!busy} loading={busy === v.id} onClick={() => void run(v.id, () => onRestore(v))}>برگرداندن</Button>
                  </div>
                </div>
              </ClosedSection>
            ))}
          </div>
        )}
    </Dialog>
  );
};
