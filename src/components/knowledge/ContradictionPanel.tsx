/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { restatesTitle } from '../../core/persianFold';
import { labelOf } from '../../core/nodeTree';
import { contradictionGroups, pairsOf, rivalsOf } from '../../core/contradictionGroups';
import type { ContradictionGroup } from '../../core/contradictionGroups';
import { NUMBER_REASON_LEAD } from '../../core/contextEngine';
import React, { useEffect, useRef, useState } from 'react';
import type { Contradiction, ContextObject, TreeNode } from '../../types';
import { NodePickerField } from '../structure/NodePicker';
import { TextBody, Badge, Button, Card, Dialog, Select, StatusBadge, TypeBadge, formatNumber, Caution } from '../../ui';
import { rivalsPhrase } from '../../core/displayState';
import { reachOf } from '../../core/effectiveContext';
import { Facts } from '../shared/Facts';

interface Props {
  contradictions: Contradiction[];
  nodes: TreeNode[];
  /** keep `keepId`: every pair given (all that set it against another claim) is settled in its favour, with one «واگرد» */
  onKeep: (pairs: Contradiction[], keepId: string) => Promise<void>;
  onSeparate: (c: Contradiction, moveId: string, nodeId: string) => Promise<void>;
  /** semantic check (needs an AI key and a plan with it): the button and the quiet daily meter. Absent = not available. */
  check?: { busy: boolean; onCheck: () => void; used: number | null; cap: number };
  /** one group of «منتظر تو» in «فکر»: a sub-heading like its neighbours («پیش‌نویس‌ها»، «قدیمی‌ها»), not a panel of its own */
  nested?: boolean;
  /** inside a group that already names it with its full count (Home's «منتظر تو», §۸۳): no heading of its own */
  bare?: boolean;
  /** the sentence that already stands above the claims (the row on «خانه»): not said a second time */
  said?: string;
}

/**
 * Resolve a conflict with the two claims side by side. Two ways out, neither deletes anything:
 *   «این را نگه دار»  → the other becomes «جایگزین‌شده» (history stays)
 *   «هر دو درست‌اند» → move one claim to another node so they stop competing
 */
const CheckBar: React.FC<{ check: NonNullable<Props['check']> }> = ({ check }) => (
  <div className="flex flex-wrap items-center justify-between gap-inline-md">
    <span className="body-sm text-text-subtle">
      {check.used === null ? '' : `${formatNumber(check.used)} قضاوت امروز از سقف ${formatNumber(check.cap)}`}
    </span>
    <Button variant="secondary" size="sm" iconStart="ScanSearch" loading={check.busy} onClick={check.onCheck}>بررسی تناقض</Button>
  </div>
);

export const ContradictionPanel: React.FC<Props> = ({ contradictions, nodes, onKeep, onSeparate, check, nested, bare, said }) => {
  if (contradictions.length === 0) {
    return check ? <Card padding="lg" id="contradictions" aria-label="تناقض‌ها"><CheckBar check={check} /></Card> : null;
  }
  // counted and shown by the ONE thing that disagrees, not by pair: three rents were «۳ تناقض» and three cards of two (contradictionGroups.ts).
  // No line above the cards: the buttons say both ways out, and «واگرد» + «در تاریخچه می‌ماند» come with the step itself (content.md: the
  // best explanation is none; the old paragraph read the two buttons aloud and said «این دو» over three)
  const groups = contradictionGroups(contradictions);
  // a claim that is a working assumption is reviewed pair by pair («درست بود» / «غلط بود», §۵۸); three truths or more are one card
  const items = groups.map((g) => (g.members.length > 2 && !g.members.some((o) => o.assumption)
    ? <Group key={g.id} g={g} nodes={nodes} onKeep={onKeep} said={said} />
    : g.pairs.map((c) => <Pair key={c.id} c={c} nodes={nodes} onKeep={onKeep} onSeparate={onSeparate} said={said} />)));
  if (nested) {
    return (
      <div id={bare ? undefined : 'contradictions'} className="flex flex-col gap-stack-md" role="group" aria-label="تناقض‌ها">
        {!bare && <h3 className="headline text-text-default">تناقض‌ها ({formatNumber(groups.length)})</h3>}
        {check && <CheckBar check={check} />}
        {items}
      </div>
    );
  }
  return (
    <Card panel id="contradictions" className="flex flex-col gap-stack-md" aria-label="تناقض‌ها">
      <div className="flex flex-col gap-stack-xs border-b border-border-default pb-inset-lg">
        <div className="flex items-center gap-inline-sm">
          <h2 className="title-3 text-text-default">تناقض‌ها</h2>
          <Caution>{formatNumber(groups.length)} مورد</Caution>
        </div>
      </div>
      {check && <CheckBar check={check} />}
      {items}
    </Card>
  );
};

/** what keeping one side does to the other, in words: a truth leaves «مبنا»; a working assumption is closed in «فکر» (§۵۸) */
const keepDescription = ({ keep, other, otherOrdinal }: { keep: ContextObject; other: ContextObject; otherOrdinal: string }) =>
  other.assumption
    ? `فرض «${other.title}» (${otherOrdinal}) «غلط بود» می‌شود و بسته می‌شود، ولی در تاریخچه می‌ماند.`
    : keep.assumption
      ? `فرض «${keep.title}» «درست بود» می‌شود و به «مبنا» می‌رود. «${other.title}» (${otherOrdinal}) «جایگزین‌شده» می‌شود و در تاریخچه می‌ماند.`
      : `«${other.title}» (${otherOrdinal}) جایش را به این می‌دهد؛ پاک نمی‌شود و در تاریخچه می‌ماند.`;

const Pair: React.FC<{ c: Contradiction; nodes: TreeNode[]; onKeep: Props['onKeep']; onSeparate: Props['onSeparate']; said?: string }> = ({ c, nodes, onKeep, onSeparate, said }) => {
  const globalRule = [c.itemA, c.itemB].find((o) => o.type === 'Constraint' && reachOf(o) === 'global');
  const excepting = globalRule ? (globalRule.id === c.itemA.id ? c.itemB : c.itemA) : null;
  const separationNote = excepting?.assumption
    ? 'برای کنار گذاشتن خط قرمز در این بخش، ابتدا فرض را به مبنا ببر.'
    : globalRule && (globalRule.status === 'Proposed' || excepting?.status === 'Proposed')
      ? 'برای تغییر کاربرد خط قرمز، ابتدا پیشنهادها را تأیید کن.'
      : excepting && reachOf(excepting) === 'global'
        ? 'ابتدا کاربرد مورد دیگر را به همین بخش تغییر بده؛ دو مورد همه‌جا با جابه‌جایی جدا نمی‌شوند.'
        : null;
  const [moveId, setMoveId] = useState(excepting?.id ?? c.itemB.id);
  const [target, setTarget] = useState(excepting && excepting.nodeId !== globalRule?.nodeId ? excepting.nodeId : '');
  // the rarer answer («both are true») is one quiet button until chosen: its two fields were always open, under every pair, and
  // took more height than the claims themselves (progressive disclosure; the frequent answer, «keep this one», stays one tap)
  const [both, setBoth] = useState(false);
  const bothRef = useRef<HTMLDivElement>(null);
  // the button that opened the fields is gone: focus goes to the first of them, not to the page
  useEffect(() => { if (both) bothRef.current?.querySelector<HTMLElement>('select, button')?.focus(); }, [both]);
  const [busy, setBusy] = useState<string | null>(null);
  // «نگه داشتن این» between two truths is one tap with «واگرد» in the toast (patterns.md §۴: undo over asking; the server writes the
  // step down and undoes exactly it). With an assumption it is that assumption's review («درست بود» / «غلط بود»), which is asked
  // everywhere: the question names which one goes, because the two often share a title
  const [keepAsk, setKeepAsk] = useState<{ keep: ContextObject; other: ContextObject; ordinal: string; otherOrdinal: string } | null>(null);
  const label = (id: string) => labelOf(nodes, id, id);
  const moving = moveId === c.itemA.id ? c.itemA : c.itemB;
  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  const column = (o: ContextObject, ordinal: string) => (
    <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
      <div className="flex flex-wrap items-center justify-between gap-inline-sm">
        <span className="label text-text-default">{ordinal}: {o.title}</span>
        {/* a working assumption is a thought of «فکر», checked against the truth (decisions §۵۸): never shown with a truth's type */}
        <span className="flex items-center gap-inline-xs">{o.assumption ? <Badge intent="neutral" icon={false}>فرض، رویش کار می‌کنی</Badge> : <><TypeBadge value={o.type} /><StatusBadge value={o.status} /></>}</span>
      </div>
      <Facts sections={[label(o.nodeId)]} labels={o.facets} rest={[o.assumption ? 'در «فکر»' : `نسخهٔ ${formatNumber(o.version)}`]} />
      {!restatesTitle(o.title, o.content) && <TextBody text={o.content} />}
      {/* the two claims sit side by side in a grid that makes them equally tall; the action belongs to the card's foot, so both
          buttons share one line however long either text is (decisions §۴۹). Its own width at every size: the touch height already
          meets Fitts on a phone, and full width is for a sheet's footer, not a button inside a card (research round 4: Divar, Digikala,
          GitHub, Wikipedia diff) */}
      <div className="mt-auto pt-stack-xs">
        <Button variant="secondary" size="sm" iconStart="Check" loading={busy === `keep:${o.id}`} onClick={() => !(c.itemA.assumption || c.itemB.assumption) ? void run(`keep:${o.id}`, () => onKeep([c], o.id)) : setKeepAsk(o.id === c.itemA.id ? { keep: c.itemA, other: c.itemB, ordinal: 'مورد اول', otherOrdinal: 'مورد دوم' } : { keep: c.itemB, other: c.itemA, ordinal: 'مورد دوم', otherOrdinal: 'مورد اول' })}>{o.assumption ? 'فرض درست بود' : (c.itemA.assumption || c.itemB.assumption) ? 'فرض غلط بود' : 'نگه داشتن این'}</Button>
      </div>
    </div>
  );
  return (
    <div className="mb-group-rule mb-pair flex flex-col gap-stack-md">
      {c.reason !== said && <p className="label text-text-default">{c.reason}</p>}
      {/* side by side only when the PAIR has room (≥40rem), not the screen: at 768 beside the rail two 300px columns made each claim
          a narrow strip; Wikipedia's diff does the same, one column on a narrow width, earlier at the start */}
      <div className="mb-pair__sides grid gap-inline-lg">
        {column(c.itemA, 'مورد اول')}
        {column(c.itemB, 'مورد دوم')}
      </div>
      {/* a disclosure, not a one-way door (round 4): the same button opens and closes the fields, its chevron says which */}
      <div>
        {separationNote ? <p className="body-sm text-text-subtle">{separationNote}</p> : <Button variant="ghost" size="sm" iconStart={both ? 'ChevronUp' : 'ChevronDown'} aria-expanded={both} aria-controls={`both-${c.id}`} onClick={() => setBoth((v) => !v)}>{globalRule ? 'هر دو درست‌اند؟ اینجا اعمال نشود' : 'هر دو درست‌اند؟ جدا کردن'}</Button>}
      </div>
      {both && <div id={`both-${c.id}`} className="flex flex-col gap-inline-sm lg:flex-row lg:items-end" data-testid="contradiction-both" ref={bothRef}>
        {!globalRule && <div className="lg:flex-1">
          {/* the two claims of a contradiction often share a title («بودجهٔ سفر نوروز» twice): the choice names them as the columns above do */}
          <Select label="کدام را جابه‌جا کنیم" value={moveId} onChange={(e) => setMoveId(e.target.value)} options={[{ value: c.itemA.id, label: `مورد اول: ${c.itemA.title}` }, { value: c.itemB.id, label: `مورد دوم: ${c.itemB.title}` }]} />
        </div>}
        <div className="lg:flex-1">
          <NodePickerField label={globalRule ? 'خط قرمز در کدام بخش اعمال نشود؟' : 'به این بخش'} nodes={nodes} value={target} onChange={setTarget} placeholder="انتخاب کن…" disabledIds={new Set([globalRule?.nodeId ?? moving.nodeId])} disabledReason={globalRule ? 'جای خود خط قرمز' : 'همین‌جاست'} />
          {globalRule && <p className="body-sm text-text-subtle">«{excepting?.title}» در این بخش می‌ماند یا به آن می‌رود؛ خط قرمز فقط برای این بخش و زیربخش‌هایش کنار گذاشته می‌شود.</p>}
        </div>
        <Button variant="secondary" iconStart="Split" disabled={!target} loading={busy === 'sep'} onClick={() => run('sep', () => onSeparate(c, moveId, target))}>{globalRule ? 'اینجا اعمال نشود' : 'جدا کردن بخش‌ها'}</Button>
      </div>}
      <Dialog
        open={!!keepAsk} onClose={() => setKeepAsk(null)} size="sm" personal
        title={keepAsk ? `${keepAsk.ordinal} نگه داشته شود؟` : ''}
        description={keepAsk ? keepDescription(keepAsk) : undefined}
        footer={<><Button variant="ghost" data-cancel onClick={() => setKeepAsk(null)}>انصراف</Button><Button variant="primary" iconStart="Check" onClick={() => { const a = keepAsk; setKeepAsk(null); if (a) void run(`keep:${a.keep.id}`, () => onKeep([c], a.keep.id)); }}>{keepAsk?.ordinal === 'مورد اول' ? 'نگه داشتن اولی' : 'نگه داشتن دومی'}</Button></>}
      />
    </div>
  );
};

/** what the claims of a group disagree on, in one sentence */
export function groupReason(g: ContradictionGroup): string {
  const n = formatNumber(g.members.length);
  const reasons = [...new Set(g.pairs.map((c) => c.reason))];
  if (reasons.length === 1) return reasons[0];
  return g.pairs.every((c) => c.reason.startsWith(NUMBER_REASON_LEAD)) ? `${n} مورد یک چیز را با عددهای متفاوت گفته‌اند.` : `${n} مورد با هم نمی‌خوانند.`;
}

/** one card for three claims or more that disagree on one thing: each claim with its own «نگه داشتن این»; keeping one steps aside exactly
 *  the claims that disagree with IT (all of them when every claim differs, as three rents do). «جدا کردن» stays a two-claim step: with
 *  three, which two to separate is a question of its own, so it waits until the group is down to a pair */
const Group: React.FC<{ g: ContradictionGroup; nodes: TreeNode[]; onKeep: Props['onKeep']; said?: string }> = ({ g, nodes, onKeep, said }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const label = (id: string) => labelOf(nodes, id, id);
  const n = g.members.length;
  const everyone = g.pairs.length === (n * (n - 1)) / 2;
  const reason = groupReason(g);
  const keep = async (id: string) => { setBusy(id); try { await onKeep(pairsOf(g, id), id); } finally { setBusy(null); } };
  return (
    <div className="mb-group-rule flex flex-col gap-stack-md" data-testid="contradiction-group">
      {reason !== said && <p className="label text-text-default">{reason}</p>}
      <ul className="flex flex-col gap-stack-sm">
        {g.members.map((o) => (
          <li key={o.id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
            <div className="flex flex-wrap items-center justify-between gap-inline-sm">
              <span className="label text-text-default">{o.title}</span>
              <span className="flex items-center gap-inline-xs"><TypeBadge value={o.type} /><StatusBadge value={o.status} /></span>
            </div>
            <Facts sections={[label(o.nodeId)]} labels={o.facets} rest={[`نسخهٔ ${formatNumber(o.version)}`]} />
            {!restatesTitle(o.title, o.content) && <TextBody text={o.content} />}
            {/* not everyone against everyone: say whom this one disagrees with, since keeping it steps aside only those */}
            {!everyone && <span className="body-sm text-text-subtle">{rivalsPhrase(rivalsOf(g, o.id), o.title)} نمی‌خواند.</span>}
            <div className="pt-stack-xs">
              <Button variant="secondary" size="sm" iconStart="Check" loading={busy === o.id} disabled={!!busy && busy !== o.id} onClick={() => void keep(o.id)}>نگه داشتن این</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};
