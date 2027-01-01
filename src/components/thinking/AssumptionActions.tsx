/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { TellHere } from '../../core/notStored';
import type { TreeNode } from '../../types';
import { stripAbout } from '../../core/thoughtAbout';
import { Button, DateField, Dialog, Menu, Textarea } from '../../ui';
import type { MenuItem } from '../../ui';
import { AskedPlace, askPlace } from '../shared/AddWays';

/**
 * An assumption in «فکر» (docs/decisions §۵۸): two states and a review of three ways, none of them automatic.
 *   raw              → «رویش کار می‌کنم» (an optional review date), or «بازبینی» for what is already known: «درست بود» / «غلط بود»
 *   working          → «بازبینی»: «درست بود» (a fact in «مبنا», with optional evidence) · «غلط بود» (closed, kept in history) ·
 *                      «هنوز زود است» (the next look when there can be new evidence)
 * The same words and the same dialogs on a thought's row, in «منتظر تو» and on Home.
 */
/** what she says with it: the evidence, and the section of an assumption that has none */
export interface VerdictSaid { note?: string; nodeId?: string }
export interface AssumptionHandlers {
  onWork: (thoughtId: string, input: { working?: boolean; reviewBy?: string | null }) => Promise<boolean>;
  onReview: (thoughtId: string, verdict: 'right' | 'wrong' | 'later', said?: VerdictSaid, here?: TellHere) => Promise<boolean>;
}
type Mode = 'work' | 'date' | 'right' | 'wrong';

const COPY: Record<Mode, { title: string; description: string; field: string; action: string }> = {
  work: {
    title: 'رویش کار می‌کنم',
    description: 'با آن جلو می‌روی، ولی به مبنا نمی‌رود و در «فکر» می‌ماند. در درخواست‌ها جدا و به‌عنوان فرض می‌آید.',
    field: 'تاریخ بازبینی (اختیاری)', action: 'رویش کار می‌کنم',
  },
  date: { title: 'تاریخ بازبینی', description: 'روزی که این فرض در «منتظر تو» می‌آید تا دوباره نگاهش کنی.', field: 'تاریخ بازبینی', action: 'ثبت تاریخ' },
  'right': {
    title: 'درست بود',
    description: 'در همین بخش به مبنا می‌رود. خروجی‌هایی که روی این فرض ساخته شده‌اند قدیمی می‌شوند.',
    field: 'شاهد یا توضیح (اختیاری)', action: 'ثبت: درست بود',
  },
  wrong: {
    title: 'غلط بود',
    description: 'فرض بسته می‌شود و فقط در تاریخچه می‌ماند. خروجی‌هایی که روی آن ساخته شده‌اند قدیمی می‌شوند.',
    field: 'چرا؟ (اختیاری)', action: 'ثبت: غلط بود',
  },
};

const TO_A_SECTION = 'به مبنا می‌رود؛ بگو در کدام بخش. خروجی‌هایی که روی این فرض ساخته شده‌اند قدیمی می‌شوند.';

export const AssumptionActions: React.FC<{
  thought: { id?: string; text?: string; nodeId?: string; workingSince?: string; reviewBy?: string };
  nodes: TreeNode[];
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  handlers: AssumptionHandlers;
  /** its day has come (Home): the three ways as buttons, not under «بازبینی», whether she worked on it or only dated it */
  inline?: boolean;
}> = ({ thought, nodes, onCreateSection, handlers, inline }) => {
  const [mode, setMode] = useState<Mode | null>(null);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [place, setPlace] = useState('');
  const [placeMissing, setPlaceMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const id = thought.id;
  if (!id) return null;
  /** «درست بود» stores a confirmed item: with no section it asks for one, as «به مبنا» does (§۱۹۰) */
  const asksPlace = mode === 'right' && !thought.nodeId;
  const open = (m: Mode) => { setNote(''); setPlace(''); setPlaceMissing(false); setDate(m === 'work' || m === 'date' ? thought.reviewBy ?? '' : ''); setMode(m); };
  const run = async (key: string, fn: () => Promise<boolean>) => { setBusy(key); try { if (await fn()) setMode(null); } finally { setBusy(null); } };
  const submit = () => {
    if (!mode) return;
    if (mode === 'work') return void run('work', () => handlers.onWork(id, { working: true, reviewBy: date || null }));
    if (mode === 'date') return void run('date', () => handlers.onWork(id, { reviewBy: date || null }));
    if (asksPlace && !place) { setPlaceMissing(true); askPlace('assumption-place'); return; }
    return void run(mode, () => handlers.onReview(id, mode, { note, ...(asksPlace ? { nodeId: place } : {}) }));
  };
  const later = () => void run('later', () => handlers.onReview(id, 'later'));
  const copy = mode ? COPY[mode] : null;
  const verdicts: MenuItem[] = [{ label: 'درست بود…', icon: 'Check', onSelect: () => open('right') }, { label: 'غلط بود…', icon: 'X', onSelect: () => open('wrong') }];
  const review = (items: MenuItem[]) => (
    <Menu label="بازبینی فرض" align="end" items={items}
      trigger={<Button size="sm" variant="secondary" iconStart="ClipboardCheck" iconEnd="ChevronDown" loading={busy === 'later'}>بازبینی</Button>} />
  );
  return (
    <>
      {!thought.workingSince && !inline
        // a raw assumption: work on it, or say what is already known. The answers are the ones under «بازبینی»
        // of a worked-on one: with «درست بود» alone, one that proved wrong had to be worked on first, or set aside with no word of why (§۵۸)
        ? (
          <span className="flex flex-wrap gap-inline-xs">
            <Button size="sm" variant="secondary" iconStart="CircleDot" onClick={() => open('work')}>رویش کار می‌کنم</Button>
            {review(verdicts)}
          </span>
        )
        : inline
          ? (
            <span className="flex flex-wrap gap-inline-xs">
              <Button size="sm" variant="secondary" iconStart="Check" onClick={() => open('right')}>درست بود</Button>
              <Button size="sm" variant="secondary" iconStart="X" onClick={() => open('wrong')}>غلط بود</Button>
              <Button size="sm" variant="ghost" iconStart="Hourglass" loading={busy === 'later'} onClick={later}>هنوز زود است</Button>
            </span>
          )
          : (
            review([
              ...verdicts,
              { label: 'هنوز زود است', icon: 'Hourglass', onSelect: later },
              { label: 'تاریخ بازبینی…', icon: 'CalendarDays', onSelect: () => open('date') },
              { label: 'دیگر رویش کار نمی‌کنم', icon: 'Undo2', onSelect: () => void run('stop', () => handlers.onWork(id, { working: false })) },
            ])
          )}
      {mode && copy && (
        <Dialog
          open
          onClose={busy !== null ? undefined : () => setMode(null)}
          dirty={(mode === 'right' || mode === 'wrong') && Boolean(note.trim())}
          size="sm"
          title={copy.title}
          description={asksPlace ? TO_A_SECTION : copy.description}
          footer={<><Button variant="ghost" disabled={busy !== null} onClick={() => setMode(null)}>انصراف</Button><Button variant="primary" loading={busy === mode} onClick={submit}>{copy.action}</Button></>}
        >
          <div className="flex flex-col gap-stack-md">
            {thought.text && (
              <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-sm">
                <span className="caption text-text-subtle">متن فرض:</span>
                <p className="body-sm whitespace-pre-wrap text-text-default">{stripAbout(thought.text) || thought.text}</p>
              </div>
            )}
            {mode === 'work' || mode === 'date'
              ? <DateField label={copy.field} value={date} required={mode === 'date'} onValueChange={setDate} hint={mode === 'work' ? 'روزی که برسد، در «منتظر تو» می‌آید. بدون تاریخ هم می‌شود.' : undefined} />
              : <Textarea label={copy.field} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
            {asksPlace && <AskedPlace id="assumption-place" missing={placeMissing} nodes={nodes} value={place} onChange={(v) => { setPlace(v); setPlaceMissing(false); }} onCreate={onCreateSection} />}
          </div>
        </Dialog>
      )}
    </>
  );
};
