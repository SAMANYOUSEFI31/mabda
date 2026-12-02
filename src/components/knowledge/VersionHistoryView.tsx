/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NuqtaState } from '../../ui';
import React, { useMemo, useState } from 'react';
import type { ContextChange } from '../../types';
import { ACTOR_FA } from '../../core/changeLog';
import { draftsLabel, milestoneLabel, newestFirst, versionHistory, versionTexts } from '../../core/versionHistory';
import type { VersionHistory } from '../../core/versionHistory';
import { Badge, Nuqta, Select, formatJalaliDate, formatNumber } from '../../ui';
import { BeforeAfter } from '../shared/BeforeAfter';
import { ChangeEntry } from './ChangeEntry';
import { ClosedSection } from '../shared/ClosedSection';

interface Lookups { titleOf?: (id: string) => string; nodeLabel?: (id: string) => string }

/** «آخرین تأیید: نسخهٔ N» (+ how many drafts came after it). Nothing for an object that was never approved. */
/** `state`: the item's shown state now (displayState), so a contradicting or stale truth never wears the solid dot here */
export const ApprovalBadge: React.FC<{ history: VersionHistory; state?: NuqtaState }> = ({ history: h, state = 'truth' }) => (
  <span className="flex flex-wrap items-center gap-inline-xs">
    {h.lastApproval
      ? <span className="inline-flex items-start gap-inline-xs body-sm text-text-default"><span className="mb-lead"><Nuqta state={state} size="sm" /></span>آخرین تأیید: نسخهٔ {formatNumber(h.lastApproval.version)}، {formatJalaliDate(h.lastApproval.at)}</span>
      : <span className="inline-flex items-start gap-inline-xs body-sm text-text-subtle"><span className="mb-lead"><Nuqta state="proposed" size="sm" /></span>هنوز تأیید نشده</span>}
    {h.draftsSinceApproval > 0 && <span className="inline-flex items-start gap-inline-xs body-sm text-text-subtle"><span className="mb-lead"><Nuqta state="proposed" size="sm" /></span>{formatNumber(h.draftsSinceApproval)} پیش‌نویس {h.lastApproval ? 'پس از آن' : ''}</span>}
  </span>
);

/** The path from the first draft to the approval, newest first: drafts are one closed row («N پیش‌نویس»), an approval is a milestone. */
export const VersionHistoryView: React.FC<{ changes: ContextChange[] } & Lookups> = ({ changes, ...l }) => {
  const history = useMemo(() => versionHistory(changes), [changes]);
  const entries = newestFirst(history);
  const texts = useMemo(() => versionTexts(changes), [changes]);
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  if (!entries.length) return <p className="body text-text-subtle">هنوز تغییری ثبت نشده است.</p>;
  const a = texts.find((t) => t.version === (from ?? texts[texts.length - 2]?.version));
  const b = texts.find((t) => t.version === (to ?? texts[texts.length - 1]?.version));
  // the newest draft group is open: the last change is seen without a hunt
  const newestDrafts = entries.find((e) => e.type === 'drafts')?.id;
  const opts = texts.map((t) => ({ value: String(t.version), label: `نسخهٔ ${formatNumber(t.version)}، ${formatJalaliDate(t.at)}` }));
  return (
    <div className="flex flex-col gap-stack-sm">
      {texts.length >= 2 && (
        <ClosedSection title="مقایسهٔ دو نسخه">
          <div className="flex flex-col gap-stack-sm" data-testid="compare-versions">
            <div className="grid grid-cols-1 gap-inline-sm sm:grid-cols-2">
              <Select label="از نسخهٔ" value={String(a?.version ?? '')} options={opts} onChange={(e) => setFrom(Number(e.target.value))} />
              <Select label="تا نسخهٔ" value={String(b?.version ?? '')} options={opts} onChange={(e) => setTo(Number(e.target.value))} />
            </div>
            {a && b && <>
              {a.title !== b.title && <BeforeAfter before={a.title} after={b.title} />}
              <BeforeAfter before={a.content} after={b.content} />
            </>}
          </div>
        </ClosedSection>
      )}
      <ol className="flex flex-col gap-stack-sm" aria-label="مسیر نسخه‌ها (جدیدترین اول)">
        {entries.map((e) => {
          if (e.type === 'event') return <ChangeEntry key={e.id} change={e.change} {...l} />;
          if (e.type === 'milestone') {
            return (
              <li key={e.id} className="flex flex-col gap-stack-xs border-s border-border-bold ps-inset-md py-inset-xs">
                <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                  <span className="inline-flex items-start gap-inline-xs label text-text-default"><span className="mb-lead"><Nuqta state="truth" size="sm" /></span>{milestoneLabel(e, formatNumber)}</span>
                  <span className="body-sm text-text-subtle">{ACTOR_FA[e.actor]}{e.actorLabel ? ` (${e.actorLabel})` : ''}، {formatJalaliDate(e.at)}</span>
                </div>
                {e.reason && <p className="body-sm text-text-default"><span className="label-sm text-text-subtle">دلیل: </span>{e.reason}</p>}
                {e.how === 'edited' && <ul className="flex flex-col gap-stack-xs">{e.changes.map((c) => <ChangeEntry key={c.id} bare change={{ ...c, reason: undefined }} {...l} />)}</ul>}
              </li>
            );
          }
          return (
            <li key={e.id} className="border-s border-border-default ps-inset-md py-inset-xs">
              <details open={e.id === newestDrafts || undefined}>
                <summary className="flex min-h-touch cursor-pointer flex-wrap items-center justify-between gap-inline-sm">
                  <span className="inline-flex items-start gap-inline-xs body text-text-default"><span className="mb-lead"><Nuqta state="proposed" size="sm" /></span>{draftsLabel(e, formatNumber)}</span>
                  <span className="body-sm text-text-subtle">نسخهٔ {formatNumber(e.fromVersion)} تا {formatNumber(e.toVersion)}، {formatJalaliDate(e.at)}</span>
                </summary>
                <ul className="mt-stack-sm flex flex-col gap-stack-xs" aria-label="پیش‌نویس‌ها (جدیدترین اول)">
                  {[...e.changes].reverse().map((c) => <ChangeEntry key={c.id} change={c} {...l} />)}
                </ul>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

/**
 * What came before a replacement (decisions.md §۵۳ ۱۰). A replacement made on the canvas («… جایگزین … است»), or by the form's
 * «جایگزین کردن» before §۶۰ folded it into «ذخیره و جایگزینی», made a new item and kept the old one with its own history;
 * for her it is one decision that changed. So the history of a replacing item goes on into the item it replaced, and the one
 * before that: each earlier item is a closed row («پیش از جایگزینی: «…»») that opens to its own versions, loaded when opened.
 */
export const EarlierLives: React.FC<{ chain: Array<{ id: string; title: string; replacedAt?: string }>; load: (id: string) => Promise<ContextChange[]> } & Lookups> = ({ chain, load, ...l }) => {
  if (!chain.length) return null;
  return (
    <section className="flex flex-col gap-stack-xs border-t border-border-subtle pt-stack-sm" aria-label="پیش از جایگزینی" data-testid="earlier-lives">
      {chain.map((c) => (
        <ClosedSection key={c.id} title={`پیش از جایگزینی: «${c.title}»${c.replacedAt ? `، تا ${formatJalaliDate(c.replacedAt)}` : ''}`}>
          <EarlierLife id={c.id} load={load} {...l} />
        </ClosedSection>
      ))}
    </section>
  );
};
const EarlierLife: React.FC<{ id: string; load: (id: string) => Promise<ContextChange[]> } & Lookups> = ({ id, load, ...l }) => {
  const [changes, setChanges] = useState<ContextChange[] | null>(null);
  const [failed, setFailed] = useState(false);
  React.useEffect(() => { let live = true; load(id).then((c) => { if (live) setChanges(c); }).catch(() => { if (live) setFailed(true); }); return () => { live = false; }; }, [id, load]);
  if (failed) return <p className="body-sm text-text-subtle">تاریخچه‌اش نیامد. ببند و دوباره باز کن.</p>;
  if (!changes) return <p className="body-sm text-text-subtle">در حال آوردن…</p>;
  return <VersionHistoryView changes={changes} {...l} />;
};
