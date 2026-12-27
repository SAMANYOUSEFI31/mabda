/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { NuqtaState } from '../../ui';
import React, { useMemo, useState } from 'react';
import type { ContextChange } from '../../types';
import { ACTOR_FA, CHANGE_KIND_FA } from '../../core/changeLog';
import { draftsLabel, milestoneLabel, newestFirst, versionHistory, versionTexts } from '../../core/versionHistory';
import type { VersionHistory } from '../../core/versionHistory';
import { Badge, Nuqta, Select, formatJalaliDate, formatNumber, whenSaid } from '../../ui';
import { BeforeAfter } from '../shared/BeforeAfter';
import { ChangeDetail, hasDetail, stateAfter } from './ChangeEntry';
import { Timeline, TimelineRow } from '../shared/Timeline';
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

/** one change as one line: what happened, and by whom only when it was not her (bringing in a text is her own act); why and what changed are inside. `quiet`: a first version has no «before» to show */
const ChangeRow: React.FC<{ change: ContextChange; when: string; title?: string; state?: NuqtaState; quiet?: boolean } & Lookups> = ({ change: c, when, title = CHANGE_KIND_FA[c.kind], state = stateAfter(c), quiet, ...l }) => {
  const differs = !quiet && hasDetail(c);
  const by = c.actor === 'user' || c.actor === 'import' ? '' : ` (${ACTOR_FA[c.actor]}${c.actorLabel ? `، ${c.actorLabel}` : ''})`;
  return (
    <TimelineRow when={when} state={state} title={`${title}${by}`}>
      {(c.reason || differs) && <>
        {c.reason && <p className="body-sm text-text-default"><span className="label-sm text-text-subtle">دلیل: </span>{c.reason}</p>}
        {differs && <ChangeDetail change={c} {...l} />}
      </>}
    </TimelineRow>
  );
};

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
  const when = whenSaid(entries.map((e) => e.at));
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
      <Timeline label="تاریخچه (جدیدترین اول)">
        {entries.map((e) => {
          if (e.type === 'event') return <ChangeRow key={e.id} change={e.change} when={when(e.at)} {...l} />;
          if (e.type === 'milestone') return <ChangeRow key={e.id} change={e.changes[0]} when={when(e.at)} state="truth" title={milestoneLabel(e, formatNumber)} quiet={e.how !== 'edited'} {...l} />;
          if (e.count === 1) return <ChangeRow key={e.id} change={e.changes[0]} when={when(e.at)} state="proposed" title={draftsLabel(e, formatNumber)} quiet={e.changes[0].kind !== 'edited'} {...l} />;
          const each = whenSaid(e.changes.map((c) => c.at));
          return (
            <TimelineRow key={e.id} when={when(e.at)} state="proposed" title={draftsLabel(e, formatNumber)}>
              <p className="body-sm text-text-subtle">نسخهٔ {formatNumber(e.fromVersion)} تا {formatNumber(e.toVersion)}</p>
              <Timeline label="پیش‌نویس‌ها (جدیدترین اول)">{[...e.changes].reverse().map((c) => <ChangeRow key={c.id} change={c} when={each(c.at)} quiet={c.kind !== 'edited'} {...l} />)}</Timeline>
            </TimelineRow>
          );
        })}
      </Timeline>
    </div>
  );
};

/**
 * What came before a replacement (decisions §۵۳ ۱۰). A replacement made on the canvas («… جایگزین … است»), or by the form's
 * «جایگزین کردن» before §۶۰ folded it into «ذخیره و جایگزینی», made a new item and kept the old one with its own history;
 * for her it is one decision that changed. So the history of a replacing item goes on into the item it replaced, and the one
 * before that: each earlier item is a closed row («پیش از جایگزینی: «…»») that opens to its own versions, loaded when opened.
 */
export const EarlierLives: React.FC<{ chain: Array<{ id: string; title: string; replacedAt?: string }>; load: (id: string) => Promise<ContextChange[]>; /** what an earlier item itself came from */ originOf?: (id: string) => React.ReactNode } & Lookups> = ({ chain, load, originOf, ...l }) => {
  if (!chain.length) return null;
  return (
    <section className="flex flex-col gap-stack-xs border-t border-border-subtle pt-stack-sm" aria-label="پیش از جایگزینی" data-testid="earlier-lives">
      {chain.map((c) => (
        <ClosedSection key={c.id} title={`پیش از جایگزینی: «${c.title}»${c.replacedAt ? `، تا ${formatJalaliDate(c.replacedAt)}` : ''}`}>
          <EarlierLife id={c.id} load={load} {...l} />
          {originOf?.(c.id)}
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
