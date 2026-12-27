/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { emptyHeadings } from '../../core/emptyPlaces';
import { takenFromChanged } from '../../core/outputParts';
import { staleTexts } from '../../core/staleTexts';
import type { StaleReason } from '../../core/impactEngine';
import type { ContextChange, ContextObject, GeneratedDeliverable } from '../../types';
import { Alert, Button, Checkbox, Dialog, TextField } from '../../ui';
import { BeforeAfter } from '../shared/BeforeAfter';
import { MentionTextarea } from '../shared/MentionTextarea';
import { Names } from '../shared/Names';

interface Props {
  /** the output as it is stored now */
  output: GeneratedDeliverable;
  /** why it is «به‌روز نیست», when it is */
  reasons: StaleReason[];
  objects: ContextObject[];
  /** the change log: with it each change shows its words, before and now */
  changes?: ContextChange[];
  onClose: () => void;
  onSave: (base: GeneratedDeliverable, edit: { title: string; content: string }, matches: StaleReason[]) => Promise<'saved' | 'changed' | 'failed'>;
}

/**
 * Correcting an output by hand (decisions §۱۱۹). When it is «به‌روز نیست», each change is a line she can tick: whether the text matches it now
 * is hers to say, so a save alone never makes it current. The text it replaces stays in «نسخه‌های قبلی» (§۱۱۷).
 */
export const OutputEditDialog: React.FC<Props> = ({ output, reasons, objects, changes = [], onClose, onSave }) => {
  const [base, setBase] = useState(output);
  const [title, setTitle] = useState(output.title);
  const [content, setContent] = useState(output.content);
  const [ticked, setTicked] = useState<string[]>([]);
  /** the changes whose words are open */
  const [shown, setShown] = useState<string[]>([]);
  const flip = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  // she came to the words, so writing starts there and not in the name. On a touch screen nothing is focused: the keyboard would cover the
  // changes that say what to correct
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) words.current?.querySelector('textarea')?.focus({ preventScroll: true }); }, []);
  const [busy, setBusy] = useState(false);
  /** saved elsewhere while she wrote: the copy she had been writing on */
  const [clash, setClash] = useState<GeneratedDeliverable | null>(null);
  const keyOf = (r: StaleReason) => `${r.objectId} ${r.kind} ${r.message}`;
  const matches = reasons.filter((r) => ticked.includes(keyOf(r)));
  const dirty = title.trim() !== base.title || content !== base.content || matches.length > 0;
  const save = async () => {
    if (busy || !dirty || !title.trim() || !content.trim()) return;
    setBusy(true);
    try {
      const r = await onSave(base, { title, content }, matches);
      if (r === 'saved') onClose(); else if (r === 'changed') setClash(base);
    } finally { setBusy(false); }
  };
  // the stored copy came: the next save is on top of it, and its text joins the earlier ones; a name she did not touch follows it
  useEffect(() => {
    if (!clash || output.updatedAt === base.updatedAt) return;
    if (title === base.title) setTitle(output.title);
    setBase(output);
  }, [clash, output]); // eslint-disable-line react-hooks/exhaustive-deps
  const taken = useMemo(() => takenFromChanged(output.id, base.content, content, objects), [output.id, base.content, content, objects]);
  // only the parts that were empty when she came (§۱۲۹): a heading she has just typed is one she is about to write under
  const cameEmpty = useMemo(() => new Set(emptyHeadings(output.content)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const empty = useMemo(() => [...new Set(emptyHeadings(content))].filter((h) => cameEmpty.has(h)), [content, cameEmpty]);
  return (
    <Dialog open onClose={busy ? undefined : onClose} dirty={dirty} size="lg" title="ویرایش خروجی"
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!dirty || !title.trim() || !content.trim()} onClick={() => void save()}>ذخیره</Button></>}>
      <div className="flex flex-col gap-stack-lg">
        {clash && <Alert intent="warning">{base.content !== clash.content
          ? 'متن این خروجی جای دیگری هم عوض شده بود. متن تو همین‌جاست؛ با «ذخیره» می‌ماند و آن یکی به «نسخه‌های قبلی» می‌رود.'
          : 'این خروجی جای دیگری هم ذخیره شده بود. متن تو همین‌جاست؛ یک بار دیگر «ذخیره» را بزن.'}</Alert>}
        <TextField label="نام" value={title} personal onChange={(e) => setTitle(e.target.value)} />
        {/* above the text: it says what to correct, and under it a phone's «ذخیره» would come before the question was seen */}
        {reasons.length > 0 && (
          <fieldset className="flex min-w-space-0 flex-col gap-stack-sm" data-testid="edit-matches">
            <legend className="label mb-stack-xs text-text-default">چه عوض شده؟</legend>
            <p className="body-sm text-text-subtle">هر کدام را که متن حالا با آن می‌خواند بزن؛ وگرنه خروجی «به‌روز نیست» می‌ماند.</p>
            {reasons.map((r) => {
              const k = keyOf(r), texts = staleTexts(r, base, objects, changes), open = shown.includes(k);
              return (
                <div key={k} className="flex flex-col gap-stack-xs">
                  <Checkbox label={r.message} checked={ticked.includes(k)} onChange={() => setTicked((t) => flip(t, k))} />
                  {texts && <div><Button type="button" size="sm" variant="ghost" iconStart={open ? 'ChevronUp' : 'ChevronDown'} aria-expanded={open} onClick={() => setShown((s) => flip(s, k))}>{`متن «${texts.title}»`}</Button></div>}
                  {texts && open && (texts.now === undefined
                    ? <p dir="auto" className="body whitespace-pre-wrap break-words border-s border-border-default ps-inset-md text-text-default">{texts.was}</p>
                    : <BeforeAfter before={texts.was} after={texts.now} labels={['قبلاً', 'حالا']} />)}
                </div>
              );
            })}
          </fieldset>
        )}
        <div ref={words}><MentionTextarea label="متن" structure="full" rows={12} value={content} onValueChange={setContent} objects={[]} /></div>
        {empty.length > 0 && <p className="body-sm text-text-subtle" data-testid="edit-empty">زیر <Names names={empty} noun="تیتر" /> چیزی نوشته نشده.</p>}
        {taken.length > 0 && <p className="body-sm text-text-default" role="status" data-testid="edit-taken">از جایی که عوض کردی <Names names={taken.map((o) => o.title)} /> به مبنا رفته و آن‌جا همان که بود می‌ماند.</p>}
      </div>
    </Dialog>
  );
};
