/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ThoughtKindPicker } from './ThoughtKindPicker';
import { onlyWords } from '../../core/noteRecord';
import React, { useMemo, useState } from 'react';
import { ThoughtHistoryDialog } from './ThoughtHistoryDialog';
import type { ContextObject, ContextRelationship, ThoughtKind, TreeNode } from '../../types';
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
import { Badge, Button, Checkbox, DateField, Dialog, IconButton, Markdown, Menu, SegmentedControl, Textarea, ThinkingBadge, thinkingLabel, formatNumber, Nuqta, cx, useLeaving, typeMeta } from '../../ui';
import { kindWord } from '../../core/kinds';
import { formatJalaliDate } from '../../ui/format';
import { DELETED_SECTION } from '../../core/nodeTree';
import { dueTest } from '../../core/thinkingSpace';
import { labelsOf, sameLabels } from '../../core/labels';
import { Facts } from '../shared/Facts';
import { RunHeads, inRun } from '../shared/RunHeads';
import { RelationPicker } from '../knowledge/RelationPicker';
import type { DecisionRuns } from '../../core/decisionOrder';
import { livingRelations, restCandidates, thoughtTitle } from '../../core/openDecisions';
import { LabelField, useLabelDraft } from '../shared/LabelField';
import { joinMarked, joinNames } from '../../core/said';

interface Props {
  items: NoteThinkingItem[];
  objects: ContextObject[];
  /** show the node an item lives in (home) */
  nodes?: TreeNode[];
  workspaceId?: string;
  onConvert: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  onGoToNode?: (nodeId: string) => void;
  /** opens the item a thought became, from its history */
  onOpenObject?: (o: ContextObject) => void;
  /** «ساخت بخش»: the thought becomes a section of the tree (she picks the name and the parent) */
  onToSection?: (item: NoteThinkingItem) => void;
  /** `about`: what the thought is about, when she changed it (§۵۳ ۱۱: it was set only when the thought was made) */
  onRevise?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[], reviewBy?: string | null) => Promise<boolean>;
  /** every label of the space, offered in the thought's «برچسب» field */
  knownLabels?: string[];
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onDerive?: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null) => Promise<boolean>;
  /** «کنار گذاشتن»: an open thought she no longer needs leaves the list (kept in history; the toast undoes it) */
  onSetAside?: (item: NoteThinkingItem) => void;
  /** a thought that was only text to keep: it becomes a note (decisions §۱۱۰) */
  onKeepAsNote?: (item: NoteThinkingItem) => void;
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
  /** an assumption: «رویش کار می‌کنم» and its review (decisions §۵۸), and «هنوز زود است» of any thought whose day came (§۱۲۴); `inlineReview`: an assumption's three ways as buttons («منتظر تو») */
  assumption?: AssumptionHandlers;
  inlineReview?: boolean;
  /** the orders among these thoughts (decisionOrder.decisionRuns, §۱۱۴): `items` already stand in it */
  runs?: Pick<DecisionRuns, 'place' | 'together' | 'waitsFor'>;
  /** what an open decision rests on: the relations of the space, and the way to change them (§۱۱۴) */
  relationships?: ContextRelationship[];
  onSetRest?: (item: NoteThinkingItem, dependsOn: string[]) => Promise<boolean>;
  /** every thought of the space, when `items` is only what is shown */
  allThoughts?: NoteThinkingItem[];
}

/**
 * Persisted Thoughts are presented in the existing compact list; promotion always requires an explicit Knowledge type.
 */
export const ThinkingList: React.FC<Props> = ({ items, objects, nodes, workspaceId, onConvert, onGoToNode, onOpenObject, onToSection, onRevise, onCreateSection, onDerive, onSetAside, onKeepAsNote, onOptions, onThinkWithAi, optionCount, optionTitles, empty, selectedIds = [], onToggleSelection, assumption, inlineReview, knownLabels, runs, relationships = [], onSetRest, allThoughts }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [manage, setManage] = useState<{ item: NoteThinkingItem; mode: 'revise' | 'derive' } | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftKind, setDraftKind] = useState<ThoughtKind | null>(null);
  const [draftAbout, setDraftAbout] = useState<AboutTarget[]>([]);
  const [draftNodeId, setDraftNodeId] = useState('');
  /** the day she wants to look at it again (decisions §۱۲۴): any thought's, asked only here */
  const [draftReview, setDraftReview] = useState('');
  const reviewChanged = (it: NoteThinkingItem) => draftReview !== (it.reviewBy ?? '');
  const isDue = dueTest();
  const known = useMemo(() => knownLabels ?? labelsOf(objects, items), [knownLabels, objects, items]);
  const labels = useLabelDraft(undefined, known);
  // «بر چه تکیه دارد؟» of an open decision: another open thought that has an answer to come, or an item of «مبنا»
  const [draftRest, setDraftRest] = useState<string[]>([]);
  const thoughtsAll = allThoughts ?? items;
  const restOf = (it: NoteThinkingItem) => livingRelations(relationships, thoughtsAll).filter((r) => r.type === 'depends_on' && r.sourceId === it.id).map((r) => r.targetId);
  const restChanged = (it: NoteThinkingItem) => !!onSetRest && draftKind === 'open_decision' && restOf(it).sort().join('|') !== [...draftRest].sort().join('|');
  const nameOf = (id: string) => { const t = thoughtsAll.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)}: ${thoughtTitle(t)}` : objects.find((o) => o.id === id)?.title ?? 'موردی که دیگر نیست'; };
  const waitName = (id: string) => { const t = thoughtsAll.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)} «${thoughtTitle(t)}»` : `«${nameOf(id)}»`; };
  const restOptions = useMemo(() => (manage?.mode === 'revise' ? restCandidates(manage.item.id, objects, thoughtsAll).map((c) => (c.thought ? { ...c, title: `${thinkingLabel(c.thought)}: ${c.title}` } : c)) : []), [manage, objects, thoughtsAll]);
  const labelsChanged = (it: NoteThinkingItem) => !sameLabels(labels.final(), it.facets);
  const [historyItem, setHistoryItem] = useState<NoteThinkingItem | null>(null);

  const label = (id: string) => nodes?.find((n) => n.id === id)?.label ?? DELETED_SECTION;
  const run = async (item: NoteThinkingItem, type: ContextObject['type']) => { setBusy(item.key); try { await onConvert(item, type); } finally { setBusy(null); } };
  // only a change she made is sent: an untouched picker must not turn the words of the text into stored links
  const aboutChanged = (it: NoteThinkingItem) => { const was = nodes ? aboutTargets(it.text, objects, nodes, it) : []; const k = (l: AboutTarget[]) => l.map((t) => `${t.kind}:${t.id}`).sort().join('|'); return k(was) !== k(draftAbout); };
  const runManage = async () => {
    if (!manage || !manage.item.id || !draftText.trim()) return;
    setBusy(manage.item.key);
    try {
      const saved = manage.mode === 'revise'
        ? await onRevise?.(manage.item, draftText, draftKind, aboutChanged(manage.item) ? draftAbout : undefined, draftNodeId, labelsChanged(manage.item) ? labels.final() : undefined, reviewChanged(manage.item) ? draftReview || null : undefined)
        : await onDerive?.(manage.item, draftText, draftKind);
      if (saved && manage.mode === 'revise' && restChanged(manage.item) && !(await onSetRest!(manage.item, draftRest))) return;
      if (saved) setManage(null);
    } finally { setBusy(null); }
  };

  // a thought that leaves this list (made into a proposal, deleted, moved) fades and its gap closes; one just captured comes in
  const { rows, rowRef } = useLeaving(items, (it) => it.key);
  if (rows.length === 0) return empty ? <p className="body-sm text-text-subtle">{empty}</p> : null;
  return (
    <ul className="flex flex-col gap-stack-xs" aria-label="مورد فکری">
      {rows.map(({ item: it, entering, leaving }) => {
        const done = !!convertedTo(it, objects);
        const place = it.id && !leaving ? runs?.place[it.id] : undefined;
        return (
          <React.Fragment key={it.key}>
          {place && <RunHeads place={place} sections={place.startsRun && nodes ? items.filter((x) => x.id && runs!.place[x.id]?.run === place.run).map((x) => label(x.nodeId)) : []} />}
          {it.id && runs?.together[it.id] && <li className={cx(inRun(place), 'body-sm text-text-subtle')} data-testid="concurrent-unit">{formatNumber(runs.together[it.id])} موردِ بعدی به هم تکیه دارند و با هم روشن می‌شوند.</li>}
          <li id={it.id ? `thought-${it.id}` : undefined} tabIndex={-1} ref={rowRef(it.key)} data-knowledge={done ? 'past' : 'thought'} data-lead="body" className={cx('doc-anchor', inRun(place), entering && 'mb-appear', 'mb-knowledge mb-card--pad-md flex flex-col gap-stack-sm sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-inline-sm')}>
            <Nuqta state={done ? 'past' : 'thought'} className="mb-knowledge__nuqta" />
            <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
              {/* a table or a list pasted from an answer reads as one; a plain thought stays plain text (no Markdown engine for it) */}
              {!done && hasMarkdown(stripAbout(it.text) || it.text)
                ? <Markdown>{stripAbout(it.text) || it.text}</Markdown>
                : <span className={`body whitespace-pre-wrap ${done ? 'text-text-subtle line-through' : 'text-text-default'}`}>{stripAbout(it.text) || it.text}</span>}
              <Facts thought={it.kind ?? undefined} sections={nodes ? [label(it.nodeId)].filter(Boolean) : []} labels={it.facets} rest={[
                it.kind === 'assumption' && it.workingSince && 'رویش کار می‌کنم',
                !done && it.reviewBy && `بازبینی ${formatJalaliDate(it.reviewBy)}`,
                !done && it.id && !!runs?.waitsFor[it.id]?.length && `منتظر ${joinMarked(runs.waitsFor[it.id].map(waitName))}`,
                done && 'به مبنا رفت',
                nodes && (() => { const t = aboutTargets(it.text, objects, nodes, it); return t.length ? `دربارهٔ ${joinNames(t.map((x) => x.label))}` : ''; })(),
              ]} />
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
              {/* its day came and there is still no answer: the next look, by the same rule as an assumption's (§۱۲۴) */}
              {!done && it.id && it.kind !== 'assumption' && assumption && isDue(it) && <Button size="sm" variant="ghost" iconStart="Hourglass" loading={busy === `later:${it.key}`} onClick={() => { setBusy(`later:${it.key}`); void assumption.onReview(it.id!, 'later').finally(() => setBusy(null)); }}>هنوز زود است</Button>}
              {(it.id || (!done && onToSection && it.noteId)) && (
                <Menu
                  label="کارهای بیشتر برای فکر"
                  align="end"
                  trigger={<IconButton icon="Ellipsis" size="sm" label="کارهای بیشتر برای فکر" />}
                  items={[
                    // a short menu: two groups told apart by a line only, then the quiet way out (overlays.md «منو»); the words are what it does,
                    // the thought is the menu's own context. First what changes the thought or makes something from it
                    ...(!done && onRevise ? [{ label: 'بازنگری', icon: 'Pencil' as const, onSelect: () => { setDraftText(it.text); setDraftKind(it.kind); setDraftNodeId(it.nodeId); setDraftReview(it.reviewBy ?? ''); setDraftRest(restOf(it)); labels.setLabels(it.facets ?? []); labels.setDraft(''); setDraftAbout(nodes ? aboutTargets(it.text, objects, nodes, it) : []); setManage({ item: it, mode: 'revise' }); } }] : []),
                    ...(!done && onDerive ? [{ label: 'فکر تازه از این', icon: 'CopyPlus' as const, onSelect: () => { setDraftText(''); setDraftKind(null); setManage({ item: it, mode: 'derive' }); } }] : []),
                    // «ساخت بخش» is used now and then: under «بیشتر», not on every row
                    ...(!done && onToSection && it.noteId ? [{ label: 'ساخت بخش', icon: 'FolderPlus' as const, onSelect: () => onToSection(it) }] : []),
                    // only where nothing but words would move: options, labels and a review have no place on a note (§۱۱۰)
                    ...(!done && it.id && onKeepAsNote && onlyWords(it, it.kind === 'open_decision' ? optionCount?.(it) ?? 0 : 0, relationships.some((r) => r.sourceId === it.id || r.targetId === it.id)) ? [{ label: 'نگه داشتن به‌عنوان یادداشت', icon: 'StickyNote' as const, onSelect: () => onKeepAsNote(it) }] : []),
                    // then where it is seen or sent: the way back to where the thought lives in the truth (Thinking → Truth), another tool, its history
                    { divider: true },
                    ...(onGoToNode && it.nodeId ? [{ label: 'دیدن در مبنا', icon: 'BookOpen' as const, onSelect: () => onGoToNode(it.nodeId) }] : []),
                    ...(!done && it.id && onThinkWithAi ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen' as const, onSelect: () => { if (it.id) onThinkWithAi([it.id]); } }] : []),
                    ...(it.id ? [{ label: 'تاریخچه', icon: 'History' as const, onSelect: () => setHistoryItem(it) }] : []),
                    // the quiet way out of the list for a thought that no longer matters (an assumption has its own: «غلط بود»)
                    ...(!done && it.id && onSetAside && it.kind !== 'assumption' ? [{ divider: true as const }, { label: 'کنار گذاشتن', icon: 'Archive' as const, onSelect: () => onSetAside(it) }] : []),
                  ]}
                />
              )}
              {/* §۵۴ ۱۵, §۱۰۷: a box on every open thought, no «انتخاب» mode first, and there at rest at every width. Last in the row,
                  against its edge, so the boxes stand in one straight column whatever steps a row has */}
              {onToggleSelection && it.id && !done && <span className="think-pick"><Checkbox aria-label={`انتخاب فکر «${thoughtTitle(it)}»`} label={<span className="sr-only">{`انتخاب فکر «${thoughtTitle(it)}»`}</span>} checked={selectedIds.includes(it.id)} onChange={(e) => { if (it.id) onToggleSelection(it.id, e.target.checked); }} /></span>}
            </span>
          </li>
          </React.Fragment>
        );
      })}
      {manage && (
        <Dialog
          open
          onClose={busy !== null ? undefined : () => setManage(null)}
          dirty={manage.mode === 'derive'
            ? Boolean(draftText.trim())
            : draftText !== manage.item.text || draftKind !== manage.item.kind || draftNodeId !== manage.item.nodeId || aboutChanged(manage.item) || labelsChanged(manage.item) || reviewChanged(manage.item) || restChanged(manage.item)}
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
            {manage.mode === 'revise' && manage.item.id && <DateField label="تاریخ بازبینی (اختیاری)" value={draftReview} onValueChange={setDraftReview} hint="روزی که برسد، این فکر در خانه، در «منتظر تو»، می‌آید." />}
            {manage.mode === 'revise' && manage.item.id && nodes && <AboutPicker objects={objects} nodes={nodes} value={draftAbout} onChange={setDraftAbout} />}
            {manage.mode === 'revise' && manage.item.id && onSetRest && nodes && draftKind === 'open_decision' && (
              <RelationPicker label="بر چه تکیه دارد؟" hint="اگر اول باید چیز دیگری روشن شود، آن را بگذار تا ترتیبشان معلوم باشد." options={restOptions} nodes={nodes} selected={draftRest} onChange={setDraftRest} titleOf={nameOf} />
            )}
            {manage.mode === 'revise' && manage.item.id && <LabelField value={labels} />}
          </div>
        </Dialog>
      )}

      {historyItem && <ThoughtHistoryDialog item={historyItem} workspaceId={workspaceId || objects[0]?.workspaceId || ''} sectionName={label} onClose={() => setHistoryItem(null)} objects={objects} onOpenObject={onOpenObject} onRestore={onRevise && ((text) => onRevise(historyItem, text, historyItem.kind))} />}
    </ul>
  );
};
