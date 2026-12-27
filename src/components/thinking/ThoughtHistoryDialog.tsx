/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Facts } from '../shared/Facts';
import { BeforeAfter } from '../shared/BeforeAfter';
import type { ContextObject, ThoughtHistoryReport } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { Button, Dialog, Spinner, thinkingLabel, formatNumber } from '../../ui';
import { formatJalaliDate } from '../../ui/format';
import { dataApi } from '../../services/dataApi';

/** what happened to an assumption while it was kept in «حقیقت» (its Changes, moved word for word; decisions §۵۸) */
const TRUTH_HISTORY_FA: Record<string, string> = { created: 'نوشته شد', edited: 'ویرایش شد', status_changed: 'وضعیتش عوض شد', proposal_accepted: 'پیشنهادش تأیید شد', archived: 'بایگانی شد', superseded: 'جایگزین شد', imported: 'وارد شد', moved_to_thinking: 'از «مبنا» به «فکر» آمد' };

interface Props { item: NoteThinkingItem; workspaceId: string; sectionName: (nodeId: string) => string; onClose: () => void; /** opens the item it became, when it is among `objects` (this window closes first) */ onOpenObject?: (o: ContextObject) => void; objects: ContextObject[] }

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

/** where a thought came from and every wording it had: open or closed, the same history */
export const ThoughtHistoryDialog: React.FC<Props> = ({ item, workspaceId, sectionName, onClose, onOpenObject, objects }) => {
  const opener = (id?: string) => { const o = onOpenObject && objects.find((x) => x.id === id); return o ? () => { onClose(); onOpenObject(o); } : undefined; };
  const [report, setReport] = useState<ThoughtHistoryReport | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setReport(null); setLoading(true);
    // without an answer the thought itself is still shown
    void (item.id && workspaceId ? dataApi.thoughtHistory(workspaceId, item.id) : Promise.resolve(null)).catch(() => null)
      .then((r) => { if (live) { setReport(r); setLoading(false); } });
    return () => { live = false; };
  }, [item.id, workspaceId]);
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="تاریخچهٔ فکر"
      description="این فکر از کجا آمد و چطور عوض شد."
      footer={<Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>}
    >
      {loading ? (
        <div className="flex justify-center p-inset-lg"><Spinner size="md" /></div>
      ) : (
        <div className="flex flex-col gap-stack-md">
          <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md">
            <p className="body text-text-default">{report?.thought.text ?? item.text}</p>
            <Facts first={(report ? report.thought.status === 'resolved' : item.status === 'resolved') ? 'بسته' : 'باز'} thought={report?.thought.kind ?? item.kind} sections={[sectionName(item.nodeId)].filter(Boolean)} labels={item.facets} />
          </div>

          {report?.entries && report.entries.length > 0 && (
            <div className="flex flex-col gap-stack-xs">
              <h4 className="label-sm text-text-default">رخدادهای ثبت‌شده ({formatNumber(report.entries.length)})</h4>
              <ul className="flex flex-col gap-stack-xs">
                {report.entries.map((entry, idx) => (
                  <li key={idx} className="flex flex-col gap-stack-xxs rounded-control-sm border border-border-subtle bg-surface-page p-inset-sm">
                    <span className="flex items-center justify-between gap-inline-xs">
                      <span className="label-xs text-text-subtle">
                        {entry.kind === 'created' ? 'ایجاد اولیه'
                          : entry.kind === 'revision' ? 'بازنگری متن'
                          : entry.kind === 'reclassification' ? 'تغییر نوع'
                          : entry.kind === 'resolved' ? 'به نتیجه رسیدن'
                          : entry.kind === 'derived' ? 'اشتقاق'
                          : entry.kind === 'source_line_deleted' ? 'خط از یادداشت حذف شد'
                          : entry.kind === 'source_note_deleted' ? 'یادداشت حذف شد'
                          : entry.kind === 'moved' ? 'جابه‌جایی بخش'
                          : entry.kind === 'working' ? 'رویش کار می‌کنم'
                          : entry.kind === 'not_working' ? 'دیگر رویش کار نمی‌کنم'
                          : entry.kind === 'review_date' ? 'تاریخ بازبینی'
                          : entry.kind === 'confirmed' ? 'بازبینی: درست بود'
                          : entry.kind === 'refuted' ? 'بازبینی: غلط بود'
                          : entry.kind === 'truth_history' ? 'از وقتی در «مبنا» نگه داشته می‌شد'
                          : entry.kind === 'set_aside' ? 'کنار گذاشته شد'
                          : entry.kind === 'kept_as_note' ? 'یادداشت شد'
                          : entry.kind === 'rests_on' ? 'آنچه به آن بسته است عوض شد'
                          : entry.kind === 'reopened' ? 'دوباره باز شد'
                          : 'به‌روزرسانی'}
                      </span>
                      <span className="caption text-text-subtle">{formatJalaliDate(entry.at)}</span>
                    </span>
                    {/* the same «قبل / بعد» as a truth's versions: only the words that changed are marked (decisions §۵۱) */}
                    {entry.kind === 'revision' && entry.details.beforeText && (
                      <BeforeAfter before={entry.details.beforeText} after={entry.details.afterText ?? ''} />
                    )}
                    {entry.kind === 'moved' && entry.details.beforeNodeId && entry.details.afterNodeId && (
                      <p className="body-sm text-text-subtle">از «{sectionName(entry.details.beforeNodeId)}» به «{sectionName(entry.details.afterNodeId)}»</p>
                    )}
                    {entry.kind === 'reclassification' && entry.details.beforeKind !== entry.details.afterKind && (
                      <p className="body-sm text-text-subtle">
                        از {thinkingLabel(entry.details.beforeKind ?? null)} به {thinkingLabel(entry.details.afterKind ?? null)}
                      </p>
                    )}
                    {entry.kind === 'created' && entry.details.sourceQuote && (
                      <p className="body-sm text-text-subtle">
                        متنی که از آن آمد: «{entry.details.sourceQuote}»
                      </p>
                    )}
                    {(entry.kind === 'working' || entry.kind === 'review_date') && entry.details.reviewBy && <p className="body-sm text-text-subtle">بازبینی {formatJalaliDate(entry.details.reviewBy)}</p>}
                    {(entry.kind === 'confirmed' || entry.kind === 'refuted') && entry.details.note && <p className="body-sm text-text-subtle">{entry.kind === 'confirmed' ? 'شاهد' : 'چرا'}: {entry.details.note}</p>}
                    {(entry.kind === 'confirmed' || entry.kind === 'resolved') && <Became made={entry.details.objectId ? report.made[entry.details.objectId] : undefined} onOpen={opener(entry.details.objectId)} />}
                    {entry.kind === 'truth_history' && entry.details.change && <p className="body-sm text-text-subtle">{entry.details.change.reason ?? TRUTH_HISTORY_FA[entry.details.change.kind] ?? 'تغییر'}</p>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report?.derivedThoughts && report.derivedThoughts.length > 0 && (
            <div className="flex flex-col gap-stack-xs">
              <h4 className="label-sm text-text-default">فکرهای مشتق‌شده ({formatNumber(report.derivedThoughts.length)})</h4>
              <ul className="flex flex-col gap-stack-xs">
                {report.derivedThoughts.map((dt) => (
                  <li key={dt.id} className="flex items-center justify-between gap-inline-xs rounded-control-sm border border-border-subtle bg-surface-page p-inset-sm">
                    <span className="body-sm text-text-default">{dt.text}</span>
                    {dt.kind && <Facts thought={dt.kind} className="shrink-0" />}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report?.proposedObject && !report.made[report.proposedObject.id] && (
            <div className="flex flex-col gap-stack-xxs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-sm">
              <Became made={{ object: report.proposedObject }} onOpen={opener(report.proposedObject.id)} />
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
};
