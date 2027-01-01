/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { isPastStatus } from '../../core/contextStatus';
import React from 'react';
import type { ContextChange } from '../../types';
import { STATUS_META, formatJalaliDate, formatNumber } from '../../ui';
import { VERDICT_FA } from '../../core/metricsText';
import { DELETED_SECTION } from '../../core/nodeTree';
import type { NuqtaState } from '../../ui';
import { BeforeAfter } from '../shared/BeforeAfter';
import type { TrackedField } from '../../core/changeLog';
import { REACH_WORD, kindWord } from '../../core/kinds';
import { joinNames, listNames } from '../../core/said';

// every field a Change can carry has a name here: a field without one used to print its raw key and value («overrides: ← dm_…»,
// decisions §۴۹). A value is always said in words (a title, a date, a label), never as an id
const FIELD_FA: Record<string, string> = {
  type: 'نوع', title: 'عنوان', content: 'متن', nodeId: 'بخش', slotKey: 'جایگاه', status: 'وضعیت', dependsOn: 'وابسته به',
  supersededById: 'جایگزین', supersedes: 'جایگزین‌کنندهٔ', overrides: 'در بخش خودش کنار می‌گذارد', overridesWaiting: 'با تأیید، در بخش خودش کنار می‌گذارد', reach: 'کجا به کار برود', validUntil: 'اعتبار تا',
  assumption: 'فرض', reviewBy: 'بازبینی فرض در', record: 'روند تصمیم', facets: 'برچسب‌ها', examples: 'مثال‌ها', verdict: 'داوری', observedOn: 'تاریخ مشاهده', alsoIn: 'بخش‌های دیگر', effectNodeIds: 'در کدام بخش اثر دارد',
} satisfies Record<Exclude<TrackedField, 'provenance'>, string> & Record<string, string>;
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const TEXT_FIELDS = new Set(['title', 'content']);
/** a record, never said: it is no act of hers and claims who wrote the text (§۱۶۴) */
const UNSAID = new Set(['provenance']);

interface Lookups { titleOf?: (id: string) => string; nodeLabel?: (id: string) => string }

/** a short human value for a non-text field */
function shown(field: string, v: unknown, l: Lookups): string {
  if (field === 'effectNodeIds') return !Array.isArray(v) ? 'همان بخش نگهداری' : v.length ? listNames(ids(v).map((id) => l.nodeLabel?.(id) ?? DELETED_SECTION)) : 'هیچ بخشی';
  if (v === null || v === undefined || v === '') return 'خالی';
  if (field === 'type') return kindWord(String(v));
  if (field === 'status') return STATUS_META[v as keyof typeof STATUS_META]?.label ?? String(v);
  if (field === 'nodeId') return l.nodeLabel?.(String(v)) ?? DELETED_SECTION; // a deleted section is named so, never by its id
  const title = (id: string) => `«${l.titleOf?.(id) ?? 'موردی که دیگر نیست'}»`;
  if (field === 'dependsOn' || field === 'overrides' || field === 'overridesWaiting') return ids(v).length ? joinNames(ids(v).map(title)) : 'هیچ‌چیز';
  if (field === 'supersededById' || field === 'supersedes') return title(String(v));
  if (field === 'alsoIn') return ids(v).length ? listNames(ids(v).map((id) => l.nodeLabel?.(id) ?? DELETED_SECTION)) : 'هیچ بخش دیگری';
  if (field === 'reach') return REACH_WORD[v === 'global' ? 'global' : 'position'];
  if (field === 'validUntil' || field === 'reviewBy') return formatJalaliDate(String(v));
  if (field === 'assumption') return v ? 'بله' : 'نه';
  if (field === 'verdict') return VERDICT_FA[v as keyof typeof VERDICT_FA] ?? 'ثبت شد';
  if (field === 'facets') return ids(v).length ? listNames(ids(v)) : 'هیچ';
  if (field === 'examples') return Array.isArray(v) ? (v.length ? `${formatNumber(v.length)} مثال` : 'هیچ') : 'عوض شد';
  // a structured or unknown value (a decision record, a slot key) is not shown raw: only that it changed
  if (typeof v === 'object' || field === 'record' || field === 'slotKey' || !(field in FIELD_FA)) return 'عوض شد';
  return String(v);
}

/** the knowledge state a change leaves its item in, when the change says it */
export function stateAfter(c: ContextChange): NuqtaState | undefined {
  const st = (c.after as Record<string, unknown> | undefined)?.status;
  if (st === 'Confirmed') return 'truth';
  if (st === 'Proposed') return 'proposed';
  if (st === 'Needs Review') return 'stale';
  if (isPastStatus(st)) return 'past';
  if (c.kind === 'superseded' || c.kind === 'archived' || c.kind === 'proposal_rejected') return 'past';
  if (c.kind === 'proposal_accepted' || c.kind === 'review_accepted' || c.kind === 'contradiction_resolved') return 'truth';
  return undefined;
}

/** the texts a change replaced, and its other fields */
const parts = (c: ContextChange) => {
  const all = Object.keys(c.after ?? {}).filter((f) => !UNSAID.has(f));
  return { texts: all.filter((f) => TEXT_FIELDS.has(f) && f in (c.before ?? {})), other: all.filter((f) => !TEXT_FIELDS.has(f)) };
};
export const hasDetail = (c: ContextChange): boolean => { const p = parts(c); return p.texts.length + p.other.length > 0; };

/** what one change changed, before and after; who, when and why are on its row in the history */
export const ChangeDetail: React.FC<{ change: ContextChange } & Lookups> = ({ change: c, ...l }) => {
  const { texts: textFields, other } = parts(c);
  return (
    <>
      {textFields.map((f) => (
        <div key={f} className="flex flex-col gap-stack-xs">
          <span className="label-sm text-text-subtle">{FIELD_FA[f]}</span>
          <BeforeAfter before={String(c.before?.[f] ?? '')} after={String(c.after?.[f] ?? '')} />
        </div>
      ))}
      {other.map((f) => (
        <p key={f} className="body-sm text-text-default">
          <span className="label-sm text-text-subtle">{FIELD_FA[f] ?? 'جزئیات'}: </span>
          {f in (c.before ?? {}) && shown(f, c.before?.[f], l) !== 'عوض شد' ? <>{shown(f, c.before?.[f], l)} ← </> : null}{shown(f, c.after?.[f], l)}
        </p>
      ))}
    </>
  );
};
