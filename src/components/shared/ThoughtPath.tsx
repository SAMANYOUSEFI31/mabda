/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ContextObject, Thought, ThoughtHistoryEntry, ThoughtHistoryReport } from '../../types';
import { bringable, thoughtPath } from '../../core/thoughtPath';
import { dataApi } from '../../services/dataApi';
import { Button, formatJalaliDate, formatNumber, thinkingLabel, whenSaid } from '../../ui';
import { BeforeAfter } from './BeforeAfter';
import { ClosedSection } from './ClosedSection';
import { Timeline, TimelineRow } from './Timeline';

/** what happened to an assumption while it was kept in «مبنا» (its Changes, moved word for word; decisions §۵۸) */
const TRUTH_HISTORY_FA: Record<string, string> = { created: 'ثبت شد', edited: 'ویرایش شد', status_changed: 'وضعیتش عوض شد', proposal_accepted: 'پیشنهادش تأیید شد', archived: 'بایگانی شد', superseded: 'جایگزین شد', imported: 'ثبت شد', moved_to_thinking: 'از «مبنا» به «فکر» آمد' };
/** each step in the words of what was done here. The first is «ثبت شد»: it claims no author and no source (decisions §۱۶۳), and never «فکر شد»: the day a line of a note became a thought has its own
 *  step, and thoughts from before §۱۲۰ do not have that day */
const STEP_FA: Record<ThoughtHistoryEntry['kind'], string> = {
  created: 'ثبت شد', became_thought: 'از یادداشت، فکر شد', revision: 'متنش عوض شد', reclassification: 'نوعش عوض شد', resolved: 'به نتیجه رسید', derived: 'از آن فکری ساخته شد', about_updated: 'موضوعش عوض شد',
  source_line_deleted: 'خطش از یادداشت برداشته شد', source_note_deleted: 'یادداشتش حذف شد', moved: 'به بخش دیگری رفت', working: 'رویش کار شروع شد', not_working: 'کار رویش متوقف شد',
  review_date: 'روز بازبینی گرفت', confirmed: 'بازبینی شد: درست بود', refuted: 'بازبینی شد: غلط بود', truth_history: 'وقتی در «مبنا» بود', set_aside: 'کنار گذاشته شد', kept_as_note: 'یادداشت شد', rests_on: 'آنچه به آن بسته است عوض شد', reopened: 'دوباره باز شد',
};

export interface PathLookups {
  sectionName: (nodeId: string) => string;
  /** opens the item it became, when the page has it */
  opener?: (objectId?: string) => (() => void) | undefined;
}

/** what the thought became, as it stands today: never «پیشنهاد» for what she has already settled */
const Became: React.FC<{ made?: ThoughtHistoryReport['made'][string]; onOpen?: () => void }> = ({ made, onOpen }) => {
  if (!made) return <p className="body-sm text-text-subtle">چیزی که از آن ساخته شد دیگر نیست.</p>;
  if ('section' in made) return <p className="body-sm text-text-subtle">بخش «{made.section}» شد.</p>;
  const { title, status } = made.object;
  const said = status === 'Proposed' ? `پیشنهاد «${title}» شد؛ هنوز تأییدش نکرده‌ای.`
    : status === 'Archived' ? `«${title}» شد که حالا در بایگانی است.`
      : status === 'Superseded' ? `«${title}» شد که حالا جایگزین شده است.`
        : `حالا «${title}» در «مبنا» است.`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-inline-sm">
      <p className="body-sm min-w-space-0 text-text-subtle">{said}</p>
      {onOpen && status !== 'Archived' && <Button size="sm" variant="secondary" onClick={onOpen}>{status === 'Superseded' ? 'دیدن' : 'در مبنا'}</Button>}
    </div>
  );
};

/** every step of one thought, newest first (core/thoughtPath.ts). `onRestore`: an open thought can take back a text it had */
export const ThoughtPath: React.FC<{ report: ThoughtHistoryReport; workspaceId: string; onRestore?: (text: string) => Promise<unknown> } & PathLookups> = ({ report, workspaceId, onRestore, sectionName, opener }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const steps = useMemo(() => thoughtPath([...report.entries, ...report.derivedThoughts.map((t) => ({ kind: 'derived' as const, at: t.createdAt, actor: 'user', details: { afterText: t.text } }))].sort((a, b) => a.at.localeCompare(b.at))), [report]);
  const restore = (e: ThoughtHistoryEntry) => {
    const text = onRestore && bringable(e, report.thought.text);
    return text ? <div className="flex justify-end"><Button size="sm" variant="ghost" iconStart="Undo2" disabled={!!busy} loading={busy === e.at} onClick={async () => { setBusy(e.at); try { await onRestore(text); } finally { setBusy(null); } }}>برگرداندن متن قبلی</Button></div> : null;
  };
  /** the event in one line: a short fact is said in it, a text is only named */
  const said = (e: ThoughtHistoryEntry): React.ReactNode => {
    const d = e.details;
    if (e.kind === 'created' && report.parents.length) return `از ${formatNumber(report.parents.length)} فکر ساخته شد`;
    if (e.kind === 'moved' && d.beforeNodeId && d.afterNodeId) return `به «${sectionName(d.afterNodeId)}» رفت`;
    if (e.kind === 'reclassification') return d.beforeKind ? `از ${thinkingLabel(d.beforeKind)}، ${thinkingLabel(d.afterKind ?? null)} شد` : `${thinkingLabel(d.afterKind ?? null)} شد`;
    if ((e.kind === 'working' || e.kind === 'review_date') && d.reviewBy) return `${STEP_FA[e.kind]}: ${formatJalaliDate(d.reviewBy)}`;
    if (e.kind === 'review_date') return 'روز بازبینی‌اش برداشته شد';
    if (e.kind === 'truth_history' && d.change) return `${STEP_FA[e.kind]}: ${TRUTH_HISTORY_FA[d.change.kind] ?? 'تغییر'}`;
    return STEP_FA[e.kind];
  };
  const inside = (e: ThoughtHistoryEntry): React.ReactNode => {
    const d = e.details;
    if (e.kind === 'revision') return <><BeforeAfter before={d.beforeText} after={d.afterText ?? ''} />{restore(e)}</>;
    // the words it was first written with; not repeated when they are still the ones above
    if (e.kind === 'created' && d.sourceQuote && d.sourceQuote.trim() !== report.thought.text.trim()) return <p dir="auto" className="body-sm whitespace-pre-wrap break-words text-text-subtle">متنی که از آن آمد: «{d.sourceQuote}»</p>;
    if (e.kind === 'moved' && d.reason) return <p className="body-sm text-text-subtle">{d.reason}</p>;
    if (e.kind === 'moved' && d.beforeNodeId && d.afterNodeId) return <p className="body-sm text-text-subtle">پیش از آن در «{sectionName(d.beforeNodeId)}» بود.</p>;
    if (e.kind === 'derived') return <p dir="auto" className="body-sm text-text-subtle">«{d.afterText}»</p>;
    if (e.kind === 'truth_history' && d.change?.reason) return <p className="body-sm text-text-subtle">{d.change.reason}</p>;
    if ((e.kind === 'confirmed' || e.kind === 'refuted' || e.kind === 'resolved') && d.note) return <p className="body-sm text-text-subtle">{e.kind === 'confirmed' ? 'شاهد' : 'چرا'}: {d.note}</p>;
    return null;
  };
  const led = (e: ThoughtHistoryEntry) => (e.kind === 'confirmed' || e.kind === 'resolved' ? <Became made={e.details.objectId ? report.made[e.details.objectId] : undefined} onOpen={opener?.(e.details.objectId)} /> : undefined);
  const { parents, noteTexts } = report;
  const when = whenSaid(steps.map((x) => (x.type === 'edits' ? x.at : x.entry.at)));
  const noteWhen = whenSaid(noteTexts.map((v) => v.at));
  return (
    <div className="flex flex-col gap-stack-sm" data-testid="thought-path">
      <Timeline label="تاریخچه (جدیدترین اول)">
        {steps.map((x) => {
          if (x.type === 'event') return <TimelineRow key={x.key} when={when(x.entry.at)} title={said(x.entry)} led={led(x.entry)}>{inside(x.entry)}</TimelineRow>;
          const each = whenSaid(x.entries.map((e) => e.at));
          return (
            <TimelineRow key={x.key} when={when(x.at)} title={`متنش ${formatNumber(x.entries.length)} بار عوض شد`}>
              <Timeline label="هر ویرایش جدا (جدیدترین اول)">{x.entries.map((e, i) => <TimelineRow key={i} when={each(e.at)} title={STEP_FA.revision}>{inside(e)}</TimelineRow>)}</Timeline>
            </TimelineRow>
          );
        })}
      </Timeline>
      {parents.map((t) => <EarlierThought key={t.id} id={t.id} text={t.text} workspaceId={workspaceId} sectionName={sectionName} opener={opener} />)}
      {noteTexts.length > 0 && (
        <ClosedSection title="پیش از این، وقتی یادداشت بود" count={noteTexts.length}>
          <Timeline label="متن‌های یادداشت (جدیدترین اول)">
            {noteTexts.map((v) => { const first = shorten(v.content.trim().split('\n')[0]); return <TimelineRow key={v.id} when={noteWhen(v.at)} title={<span dir="auto">{first}</span>}>{first !== v.content.trim() && <p dir="auto" className="body whitespace-pre-wrap break-words text-text-default">{v.content}</p>}</TimelineRow>; })}
          </Timeline>
        </ClosedSection>
      )}
    </div>
  );
};

const shorten = (t: string) => (t.length > 80 ? `${t.slice(0, 80).trimEnd()}…` : t);

/** a thought that is an earlier life of something else: one closed row, read only when it is opened */
export const EarlierThought: React.FC<{ id: string; text?: Thought['text']; workspaceId: string } & PathLookups> = ({ id, text, ...l }) => {
  const short = text && shorten(text);
  return <ClosedSection title={`پیش از این، فکر${short ? ` «${short}»` : ''}`}><EarlierPath id={id} {...l} /></ClosedSection>;
};
const EarlierPath: React.FC<{ id: string; workspaceId: string } & PathLookups> = ({ id, ...l }) => {
  const [report, setReport] = useState<ThoughtHistoryReport | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; dataApi.thoughtHistory(l.workspaceId, id).then((r) => { if (live) setReport(r); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, [id, l.workspaceId]);
  if (failed) return <p className="body-sm text-text-subtle">تاریخچه‌اش نیامد. ببند و دوباره باز کن.</p>;
  if (!report) return <p className="body-sm text-text-subtle">در حال آوردن…</p>;
  return <ThoughtPath report={report} {...l} />;
};

/** opens an item by its id when the page has it */
export const openerOf = (objects: ContextObject[], open?: (o: ContextObject) => void) => (id?: string) => { const o = open && objects.find((x) => x.id === id); return o ? () => open!(o) : undefined; };
