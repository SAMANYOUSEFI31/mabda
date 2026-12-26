/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThoughtKindPicker } from './ThoughtKindPicker';
import React, { useMemo, useState } from 'react';
import { BeforeAfter } from '../shared/BeforeAfter';
import type { ContextObject, ThoughtHistoryReport, ThoughtKind, TreeNode } from '../../types';
import { convertedTo } from '../../core/thinkingMarkers';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { promotionTypesForThought, THINKING_FA, THOUGHT_KINDS } from '../../core/thoughts';
import { aboutTargets, stripAbout } from '../../core/thoughtAbout';
import { hasMarkdown } from '../../core/answerStructure';
import type { AboutTarget } from '../../core/thoughtAbout';
import { AboutPicker } from './AboutPicker';
import { NodePickerField } from '../structure/NodePicker';
import { AssumptionActions } from './AssumptionActions';
import type { AssumptionHandlers } from './AssumptionActions';
import { Badge, Button, Checkbox, Dialog, IconButton, Markdown, Menu, SegmentedControl, Spinner, Textarea, ThinkingBadge, thinkingLabel, formatNumber, Nuqta, cx, useLeaving, typeMeta } from '../../ui';
import { kindWord } from '../../core/kinds';
import { formatJalaliDate } from '../../ui/format';
import { dataApi } from '../../services/dataApi';
import { DELETED_SECTION } from '../../core/nodeTree';
import { labelsOf, sameLabels } from '../../core/labels';
import { LabelField, useLabelDraft } from '../shared/LabelField';

/** what happened to an assumption while it was kept in «حقیقت» (its Changes, moved word for word; decisions §۵۸) */
const TRUTH_HISTORY_FA: Record<string, string> = { created: 'نوشته شد', edited: 'ویرایش شد', status_changed: 'وضعیتش عوض شد', proposal_accepted: 'پیشنهادش تأیید شد', archived: 'بایگانی شد', superseded: 'جایگزین شد', imported: 'وارد شد', moved_to_thinking: 'از «مبنا» به «فکر» آمد' };

interface Props {
  items: NoteThinkingItem[];
  objects: ContextObject[];
  /** show the node an item lives in (home) */
  nodes?: TreeNode[];
  workspaceId?: string;
  onConvert: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onGoToNode?: (nodeId: string) => void;
  /** «ساخت بخش»: the thought becomes a section of the tree (she picks the name and the parent) */
  onToSection?: (item: NoteThinkingItem) => void;
  /** `about`: what the thought is about, when she changed it (§۵۳ ۱۱: it was set only when the thought was made) */
  onRevise?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[]) => Promise<boolean>;
  /** every label of the space, offered in the thought's «برچسب» field */
  knownLabels?: string[];
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onDerive?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null) => Promise<boolean>;
  /** «کنار گذاشتن»: an open thought she no longer needs leaves the list (kept in history; the toast undoes it) */
  onSetAside?: (item: NoteThinkingItem) => void;
  selectedIds?: string[];
  onToggleSelection?: (id: string, selected: boolean) => void;
  /** an open decision: its options side by side (the count is how many it has) */
  onOptions?: (item: NoteThinkingItem) => void;
  /** «درخواست برای ابزار دیگر» with this one thought (the same as ticking it and using the selection bar) */
  onThinkWithAi?: (ids: string[]) => void;
  optionCount?: (item: NoteThinkingItem) => number;
  /** the titles of an open decision's options (shown under it) */
  optionTitles?: (item: NoteThinkingItem) => string[];
  empty?: string;
  /** an assumption: «رویش کار می‌کنم» and its review (decisions §۵۸); `inlineReview`: the three ways as buttons («منتظر تو») */
  assumption?: AssumptionHandlers;
  inlineReview?: boolean;
}

/**
 * Persisted Thoughts are presented in the existing compact list; promotion always requires an explicit Knowledge type.
 */
export const ThinkingList: React.FC<Props> = ({ items, objects, nodes, workspaceId, onConvert, onGoToNode, onToSection, onRevise, onCreateSection, onDerive, onSetAside, onOptions, onThinkWithAi, optionCount, optionTitles, empty, selectedIds = [], onToggleSelection, assumption, inlineReview, knownLabels }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [manage, setManage] = useState<{ item: NoteThinkingItem; mode: 'revise' | 'derive' } | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftKind, setDraftKind] = useState<ThoughtKind | null>(null);
  const [draftAbout, setDraftAbout] = useState<AboutTarget[]>([]);
  const [draftNodeId, setDraftNodeId] = useState('');
  const known = useMemo(() => knownLabels ?? labelsOf(objects, items), [knownLabels, objects, items]);
  const labels = useLabelDraft(undefined, known);
  const labelsChanged = (it: NoteThinkingItem) => !sameLabels(labels.final(), it.facets);
  const [historyItem, setHistoryItem] = useState<NoteThinkingItem | null>(null);
  const [historyReport, setHistoryReport] = useState<ThoughtHistoryReport | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const label = (id: string) => nodes?.find((n) => n.id === id)?.label ?? DELETED_SECTION;
  const run = async (item: NoteThinkingItem, type: ContextObject['type']) => { setBusy(item.key); try { await onConvert(item, type); } finally { setBusy(null); } };
  // only a change she made is sent: an untouched picker must not turn the words of the text into stored links
  const aboutChanged = (it: NoteThinkingItem) => { const was = nodes ? aboutTargets(it.text, objects, nodes, it) : []; const k = (l: AboutTarget[]) => l.map((t) => `${t.kind}:${t.id}`).sort().join('|'); return k(was) !== k(draftAbout); };
  const runManage = async () => {
    if (!manage || !manage.item.id || !draftText.trim()) return;
    setBusy(manage.item.key);
    try {
      const saved = manage.mode === 'revise'
        ? await onRevise?.(manage.item, draftText, draftKind, aboutChanged(manage.item) ? draftAbout : undefined, draftNodeId, labelsChanged(manage.item) ? labels.final() : undefined)
        : await onDerive?.(manage.item, draftText, draftKind);
      if (saved) setManage(null);
    } finally { setBusy(null); }
  };

  const openHistory = async (it: NoteThinkingItem) => {
    if (!it.id) return;
    setHistoryItem(it);
    setHistoryReport(null);
    setHistoryLoading(true);
    try {
      const wid = workspaceId || objects[0]?.workspaceId || '';
      if (wid) {
        const report = await dataApi.thoughtHistory(wid, it.id);
        setHistoryReport(report);
      }
    } catch {
      // Fallback: report remains null and simple card is shown
    } finally {
      setHistoryLoading(false);
    }
  };

  // a thought that leaves this list (made into a proposal, deleted, moved) fades and its gap closes; one just captured comes in
  const { rows, rowRef } = useLeaving(items, (it) => it.key);
  if (rows.length === 0) return empty ? <p className="body-sm text-text-subtle">{empty}</p> : null;
  return (
    <ul className="flex flex-col gap-stack-xs" aria-label="مورد فکری" data-selecting={selectedIds.length > 0 || undefined}>
      {rows.map(({ item: it, entering }) => {
        const done = !!convertedTo(it, objects);
        return (
          <li key={it.key} id={it.id ? `thought-${it.id}` : undefined} tabIndex={-1} ref={rowRef(it.key)} data-knowledge={done ? 'past' : 'thought'} data-lead="body" className={cx('doc-anchor', entering && 'mb-appear', 'mb-knowledge mb-card--pad-md flex flex-col gap-stack-sm sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-inline-sm')}>
            <Nuqta state={done ? 'past' : 'thought'} className="mb-knowledge__nuqta" />
            <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
              {/* a table or a list pasted from an answer reads as one; a plain thought stays plain text (no Markdown engine for it) */}
              {!done && hasMarkdown(stripAbout(it.text) || it.text)
                ? <Markdown>{stripAbout(it.text) || it.text}</Markdown>
                : <span className={`body whitespace-pre-wrap ${done ? 'text-text-subtle line-through' : 'text-text-default'}`}>{stripAbout(it.text) || it.text}</span>}
              <span className="body-sm text-text-subtle">
                {thinkingLabel(it.kind)}{it.kind === 'assumption' && it.workingSince ? '، رویش کار می‌کنم' : ''}{done ? '، به مبنا رفت' : ''}{nodes ? `، ${label(it.nodeId)}` : ''}
                {it.kind === 'assumption' && it.workingSince && it.reviewBy ? `، بازبینی ${formatJalaliDate(it.reviewBy)}` : ''}
                {nodes && (() => { const t = aboutTargets(it.text, objects, nodes, it); return t.length ? `، دربارهٔ ${t.map((x) => x.label).join('، ')}` : ''; })()}
                {it.facets?.length ? `، برچسب: ${it.facets.join('، ')}` : ''}
              </span>
              {/* UX-STR-01: an open decision shows what it is choosing between, not only how many */}
              {!done && it.kind === 'open_decision' && (optionTitles?.(it).length ?? 0) > 0 && (
                <ul className="flex flex-col gap-stack-xs" aria-label="گزینه‌ها">
                  {optionTitles!(it).map((t, i) => <li key={i} className="body-sm flex items-start gap-inline-xs text-text-default"><span aria-hidden className="text-text-subtle">–</span><span className="line-clamp-1">{t}</span></li>)}
                </ul>
              )}
              {it.sourceState === 'line_deleted' && <Badge intent="neutral" icon="Info">خط از یادداشت حذف شد؛ فکر می‌ماند</Badge>}
              {it.sourceState === 'note_deleted' && <Badge intent="neutral" icon="Info">یادداشتش حذف شد؛ فکر می‌ماند</Badge>}
              {it.resolvedRemoved && <Badge intent="neutral" icon="FileX">منبع حذف‌شده</Badge>}
            </div>
            {/* beside the thought, level with its first line (layout.md «تراز»); under it on a phone */}
            <span className="mb-row-actions body flex flex-wrap items-center gap-inline-xs">
              {/* §۵۴ ۱۵: a box on every open thought, no «انتخاب» mode first. Quiet on a desk until the row is pointed at or focused, or
                  something is ticked; always visible on touch (nothing is hover-only) */}
              {onToggleSelection && it.id && !done && <span className="think-pick"><Checkbox aria-label={`انتخاب فکر «${stripAbout(it.text).slice(0, 40)}»`} label={<span className="sr-only">{`انتخاب فکر «${stripAbout(it.text).slice(0, 40)}»`}</span>} checked={selectedIds.includes(it.id)} onChange={(e) => { if (it.id) onToggleSelection(it.id, e.target.checked); }} /></span>}
              {!done && onOptions && it.kind === 'open_decision' && (it.id || it.noteId) && <Button size="sm" variant="secondary" iconStart="ListTree" onClick={() => onOptions(it)}>{optionCount?.(it) ? `گزینه‌ها (${formatNumber(optionCount(it))})` : 'گزینه‌ها'}</Button>}
              {!done && it.kind === 'assumption' && assumption && <AssumptionActions thought={it} handlers={assumption} inline={inlineReview} />}
              {/* an assumption reaches «حقیقت» only by its review («درست بود», §۵۸): it has no promotion types */}
              {!done && promotionTypesForThought(it.kind).length > 0 && (
                <Menu
                  label="انتقال فکر به مبنا"
                  align="end"
                  trigger={<Button size="sm" variant="secondary" iconStart="BookUp" loading={busy === it.key}>به مبنا</Button>}
                  items={promotionTypesForThought(it.kind).map((type) => ({
                    // her pick IS the confirmation (decisions §۶۴), so where it lands is said, not assumed: the thought's section
                    label: type === 'Observation' ? 'مشاهده…' : `${kindWord(type)}${nodes ? ` در «${label(it.nodeId)}»` : ''}`,
                    icon: typeMeta(type).icon,
                    onSelect: () => void run(it, type),
                  }))}
                />
              )}
              {(it.id || (!done && onToSection && it.noteId)) && (
                <Menu
                  label="کارهای بیشتر برای فکر"
                  align="end"
                  trigger={<IconButton icon="Ellipsis" size="sm" label="کارهای بیشتر برای فکر" />}
                  items={[
                    // a short menu: two groups told apart by a line only, then the quiet way out (overlays.md «منو»); the words are what it does,
                    // the thought is the menu's own context. First what changes the thought or makes something from it
                    ...(!done && onRevise ? [{ label: 'بازنگری', icon: 'Pencil' as const, onSelect: () => { setDraftText(it.text); setDraftKind(it.kind); setDraftNodeId(it.nodeId); labels.setLabels(it.facets ?? []); labels.setDraft(''); setDraftAbout(nodes ? aboutTargets(it.text, objects, nodes, it) : []); setManage({ item: it, mode: 'revise' }); } }] : []),
                    ...(!done && onDerive ? [{ label: 'فکر تازه از این', icon: 'CopyPlus' as const, onSelect: () => { setDraftText(''); setDraftKind(null); setManage({ item: it, mode: 'derive' }); } }] : []),
                    // «ساخت بخش» is used now and then: under «بیشتر», not on every row
                    ...(!done && onToSection && it.noteId ? [{ label: 'ساخت بخش', icon: 'FolderPlus' as const, onSelect: () => onToSection(it) }] : []),
                    // then where it is seen or sent: the way back to where the thought lives in the truth (Thinking → Truth), another tool, its history
                    { divider: true },
                    ...(onGoToNode && it.nodeId ? [{ label: 'دیدن در مبنا', icon: 'BookOpen' as const, onSelect: () => onGoToNode(it.nodeId) }] : []),
                    ...(!done && it.id && onThinkWithAi ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen' as const, onSelect: () => { if (it.id) onThinkWithAi([it.id]); } }] : []),
                    ...(it.id ? [{ label: 'تاریخچه', icon: 'History' as const, onSelect: () => void openHistory(it) }] : []),
                    // the quiet way out of the list for a thought that no longer matters (an assumption has its own: «غلط بود»)
                    ...(!done && it.id && onSetAside && it.kind !== 'assumption' ? [{ divider: true as const }, { label: 'کنار گذاشتن', icon: 'Archive' as const, onSelect: () => onSetAside(it) }] : []),
                  ]}
                />
              )}
            </span>
          </li>
        );
      })}
      {manage && (
        <Dialog
          open
          onClose={busy !== null ? undefined : () => setManage(null)}
          dirty={manage.mode === 'derive'
            ? Boolean(draftText.trim())
            : draftText !== manage.item.text || draftKind !== manage.item.kind || draftNodeId !== manage.item.nodeId || aboutChanged(manage.item) || labelsChanged(manage.item)}
          size="md"
          title={manage.mode === 'revise' ? 'بازنگری فکر' : 'ساخت فکر تازه از این'}
          description={manage.mode === 'revise' ? 'همین فکر ویرایش می‌شود و تغییر متن یا بخشش در تاریخچه می‌ماند.' : 'یک فکر تازه ساخته می‌شود و به این فکر وصل می‌ماند؛ این فکر دست نمی‌خورد.'}
          footer={<><Button variant="ghost" data-cancel disabled={busy !== null} onClick={() => setManage(null)}>انصراف</Button><Button variant="primary" loading={busy === manage.item.key} disabled={!draftText.trim()} onClick={() => void runManage()}>{manage.mode === 'revise' ? 'ذخیرهٔ بازنگری' : 'ساخت فکر مشتق'}</Button></>}
        >
          <div className="flex flex-col gap-stack-md">
            {manage.mode === 'derive' && (
              <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-sunken p-inset-sm">
                <span className="flex items-center gap-inline-xs">
                  <span className="caption text-text-subtle">از این فکر:</span>
                  <ThinkingBadge kind={manage.item.kind} />
                </span>
                <p className="body-sm whitespace-pre-wrap text-text-default">{stripAbout(manage.item.text) || manage.item.text}</p>
              </div>
            )}
            <Textarea label="متن فکر" pasteShape="box" rows={4} value={draftText} onChange={(e) => setDraftText(e.target.value)} />
            <ThoughtKindPicker value={draftKind} onChange={setDraftKind} />
            {manage.mode === 'revise' && nodes && nodes.length > 0 && <NodePickerField label="بخش" nodes={nodes} value={draftNodeId} onChange={setDraftNodeId} onCreate={onCreateSection} />}
            {manage.mode === 'revise' && manage.item.id && nodes && <AboutPicker objects={objects} nodes={nodes} value={draftAbout} onChange={setDraftAbout} />}
            {manage.mode === 'revise' && manage.item.id && <LabelField value={labels} />}
          </div>
        </Dialog>
      )}

      {historyItem && (
        <Dialog
          open
          onClose={() => setHistoryItem(null)}
          size="md"
          title="تاریخچهٔ فکر"
          description="این فکر از کجا آمد و چطور عوض شد."
          footer={<Button variant="ghost" data-cancel onClick={() => setHistoryItem(null)}>بستن</Button>}
        >
          {historyLoading ? (
            <div className="flex justify-center p-inset-lg"><Spinner size="md" /></div>
          ) : (
            <div className="flex flex-col gap-stack-md">
              <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md">
                <span className="flex items-center gap-inline-xs">
                  <ThinkingBadge kind={historyReport?.thought.kind ?? historyItem.kind} />
                  <span className="caption text-text-subtle">وضعیت: {historyReport?.thought.status === 'resolved' ? 'بسته' : 'باز'}</span>
                </span>
                <p className="body text-text-default">{historyReport?.thought.text ?? historyItem.text}</p>
              </div>

              {historyReport?.entries && historyReport.entries.length > 0 && (
                <div className="flex flex-col gap-stack-xs">
                  <h4 className="label-sm text-text-default">رخدادهای ثبت‌شده ({formatNumber(historyReport.entries.length)})</h4>
                  <ul className="flex flex-col gap-stack-xs">
                    {historyReport.entries.map((entry, idx) => (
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
                          <p className="body-sm text-text-subtle">از «{label(entry.details.beforeNodeId)}» به «{label(entry.details.afterNodeId)}»</p>
                        )}
                        {entry.kind === 'reclassification' && entry.details.beforeKind !== entry.details.afterKind && (
                          <p className="body-sm text-text-subtle">
                            از {thinkingLabel(entry.details.beforeKind ?? null)} به {thinkingLabel(entry.details.afterKind ?? null)}
                          </p>
                        )}
                        {entry.kind === 'created' && entry.details.sourceQuote && (
                          <p className="body-sm text-text-subtle">
                            برگرفته از نقل یادداشت: «{entry.details.sourceQuote}»
                          </p>
                        )}
                        {(entry.kind === 'working' || entry.kind === 'review_date') && entry.details.reviewBy && <p className="body-sm text-text-subtle">بازبینی {formatJalaliDate(entry.details.reviewBy)}</p>}
                        {(entry.kind === 'confirmed' || entry.kind === 'refuted') && entry.details.note && <p className="body-sm text-text-subtle">{entry.kind === 'confirmed' ? 'شاهد' : 'چرا'}: {entry.details.note}</p>}
                        {entry.kind === 'confirmed' && <p className="body-sm text-text-subtle">حالا در «مبنا» است.</p>}
                        {entry.kind === 'truth_history' && entry.details.change && <p className="body-sm text-text-subtle">{entry.details.change.reason ?? TRUTH_HISTORY_FA[entry.details.change.kind] ?? 'تغییر'}</p>}
                        {entry.kind === 'resolved' && (
                          <p className="body-sm text-text-subtle">
                            تبدیل به پیشنهاد یا بخش در درخت
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {historyReport?.derivedThoughts && historyReport.derivedThoughts.length > 0 && (
                <div className="flex flex-col gap-stack-xs">
                  <h4 className="label-sm text-text-default">فکرهای مشتق‌شده ({formatNumber(historyReport.derivedThoughts.length)})</h4>
                  <ul className="flex flex-col gap-stack-xs">
                    {historyReport.derivedThoughts.map((dt) => (
                      <li key={dt.id} className="flex items-center justify-between gap-inline-xs rounded-control-sm border border-border-subtle bg-surface-page p-inset-sm">
                        <span className="body-sm text-text-default">{dt.text}</span>
                        {dt.kind && <ThinkingBadge kind={dt.kind} />}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {historyReport?.proposedObject && (
                <div className="flex flex-col gap-stack-xxs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-sm">
                  <span className="label-xs text-text-subtle">پیشنهادهای ایجادشده:</span>
                  <span className="body text-text-default">{historyReport.proposedObject.title}</span>
                </div>
              )}
            </div>
          )}
        </Dialog>
      )}
    </ul>
  );
};
