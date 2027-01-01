/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ACTS } from '../../core/itemActions';
import type { ContextObject, TreeNode } from '../../types';
import { convertedTo } from '../../core/thinkingMarkers';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { asksFirst } from '../../core/noteDraft';
import { promotionTypesForThought } from '../../core/thoughts';
import { needsAnswer } from '../../core/answering';
import { aboutTargets, stripAbout } from '../../core/thoughtAbout';
import { hasMarkdown } from '../../core/answerStructure';
import { AssumptionActions } from './AssumptionActions';
import { useThoughtMenu } from './useThoughtMenu';
import type { ThoughtActs } from './useThoughtMenu';
import type { AssumptionHandlers } from './AssumptionActions';
import { Badge, Button, Checkbox, IconButton, Markdown, Menu, thinkingLabel, formatNumber, Nuqta, cx, useLeaving, typeMeta } from '../../ui';
import { kindWord } from '../../core/kinds';
import { formatJalaliDate } from '../../ui/format';
import { DELETED_SECTION } from '../../core/nodeTree';
import { dueTest } from '../../core/thinkingSpace';
import { Facts } from '../shared/Facts';
import { RunHeads, inRun } from '../shared/RunHeads';
import type { DecisionRuns } from '../../core/decisionOrder';
import { thoughtTitle } from '../../core/openDecisions';
import { joinMarked, joinNames } from '../../core/said';

interface Props {
  items: NoteThinkingItem[];
  objects: ContextObject[];
  /** show the node an item lives in (home) */
  nodes?: TreeNode[];
  onConvert: (item: NoteThinkingItem, type: ContextObject['type']) => Promise<void>;
  /** its «⋯», the same wherever the thought is shown */
  acts: ThoughtActs;
  selectedIds?: string[];
  onToggleSelection?: (id: string, selected: boolean) => void;
  /** an open decision: its options side by side (the count is how many it has) */
  onOptions?: (item: NoteThinkingItem) => void;
  /** the titles of an open decision's options (shown under it) */
  optionTitles?: (item: NoteThinkingItem) => string[];
  empty?: string;
  /** an assumption: «رویش کار می‌کنم» and its review (decisions §۵۸), and «هنوز زود است» of any thought whose day came (§۱۲۴); `inlineReview`: an assumption's three ways as buttons («منتظر تو») */
  assumption?: AssumptionHandlers;
  inlineReview?: boolean;
  /** the orders among these thoughts (decisionOrder.decisionRuns, §۱۱۴): `items` already stand in it */
  runs?: Pick<DecisionRuns, 'place' | 'together' | 'waitsFor'>;
  /** the list goes by the day each was written, so each says its day (§۱۷۴) */
  day?: boolean;
  /** a row among rows of other kinds («منتظر تو» on «خانه»): its acts stand under it at every width, as theirs do */
  stacked?: boolean;
}

/**
 * Persisted Thoughts are presented in the existing compact list; promotion always requires an explicit Knowledge type.
 */
export const ThinkingList: React.FC<Props> = ({ items, objects, nodes, onConvert, acts, onOptions, optionTitles, empty, selectedIds = [], onToggleSelection, assumption, inlineReview, runs, day, stacked = false }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const thoughtsAll = acts.thoughts;
  const isDue = dueTest();
  const nameOf = (id: string) => { const t = thoughtsAll.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)}: ${thoughtTitle(t)}` : objects.find((o) => o.id === id)?.title ?? 'موردی که دیگر نیست'; };
  const waitName = (id: string) => { const t = thoughtsAll.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)} «${thoughtTitle(t)}»` : `«${nameOf(id)}»`; };
  const { menu, dialogs } = useThoughtMenu(acts);

  const label = (id: string) => !id ? '' : (nodes?.find((n) => n.id === id)?.label ?? DELETED_SECTION);
  const run = async (item: NoteThinkingItem, type: ContextObject['type']) => { setBusy(item.key); try { await onConvert(item, type); } finally { setBusy(null); } };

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
          <li id={it.id ? `thought-${it.id}` : undefined} tabIndex={-1} ref={rowRef(it.key)} data-knowledge={done ? 'past' : 'thought'} data-lead="body" className={cx('doc-anchor', inRun(place), entering && 'mb-appear', 'mb-knowledge mb-card--pad-md flex flex-col gap-stack-sm', !stacked && 'sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-inline-sm')}>
            <Nuqta state={done ? 'past' : 'thought'} className="mb-knowledge__nuqta" />
            <div className={cx(!stacked && 'mb-row-text', 'flex flex-col gap-stack-xs')}>
              {/* a table or a list pasted from an answer reads as one; a plain thought stays plain text (no Markdown engine for it) */}
              {!done && hasMarkdown(stripAbout(it.text) || it.text)
                ? <Markdown>{stripAbout(it.text) || it.text}</Markdown>
                : <span className={`body whitespace-pre-wrap ${done ? 'text-text-subtle line-through' : 'text-text-default'}`}>{stripAbout(it.text) || it.text}</span>}
              <Facts thought={it.kind ?? undefined} sections={nodes ? [label(it.nodeId)].filter(Boolean) : []} labels={it.facets} rest={[
                day && it.createdAt && formatJalaliDate(it.createdAt),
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
            <span className={cx(!stacked && 'mb-row-actions', 'body flex flex-wrap items-center gap-inline-xs')}>
              {!done && onOptions && it.kind === 'open_decision' && (it.id || it.noteId) && <Button size="sm" variant="secondary" iconStart="ListTree" onClick={() => onOptions(it)}>{acts.optionCount(it) ? `گزینه‌ها (${formatNumber(acts.optionCount(it))})` : 'گزینه‌ها'}</Button>}
              {/* work she has begun is in sight; beginning it is in «⋯» (§۱۸۰) */}
              {!done && it.id && it.session && <Button size="sm" variant="secondary" iconStart={ACTS.session.icon} onClick={() => acts.onSession(it.id!)}>{ACTS.session.label}</Button>}
              {!done && it.kind === 'assumption' && assumption && <AssumptionActions thought={it} nodes={acts.nodes} onCreateSection={acts.onCreateSection} handlers={assumption} inline={inlineReview} />}
              {/* an assumption reaches «مبنا» only by its review («درست بود», §۵۸): it has no promotion types */}
              {/* a question or an open decision goes by its answer: the button opens the form, where the kind is chosen too (§۱۷۲) */}
              {!done && needsAnswer(it.kind) && it.id && <Button size="sm" variant="secondary" iconStart={ACTS.toBasis.icon} aria-haspopup="dialog" onClick={() => void run(it, promotionTypesForThought(it.kind)[0])}>{ACTS.toBasis.label}</Button>}
              {!done && !needsAnswer(it.kind) && promotionTypesForThought(it.kind).length > 0 && (
                <Menu
                  label="انتقال فکر به مبنا"
                  align="end"
                  trigger={<Button size="sm" variant="secondary" iconStart={ACTS.toBasis.icon} loading={busy === it.key}>{ACTS.toBasis.label}</Button>}
                  items={promotionTypesForThought(it.kind).map((type) => ({
                    // her pick IS the confirmation (decisions §۶۴), so where it lands is said, not assumed: the thought's section
                    label: asksFirst(type, it) ? `${kindWord(type)}…` : `${kindWord(type)}${nodes ? ` در «${label(it.nodeId)}»` : ''}`,
                    icon: typeMeta(type).icon,
                    onSelect: () => void run(it, type),
                  }))}
                />
              )}
              {/* its day came and there is still no answer: the next look, by the same rule as an assumption's (§۱۲۴) */}
              {!done && it.id && it.kind !== 'assumption' && assumption && isDue(it) && <Button size="sm" variant="ghost" iconStart="Hourglass" loading={busy === `later:${it.key}`} onClick={() => { setBusy(`later:${it.key}`); void assumption.onReview(it.id!, 'later').finally(() => setBusy(null)); }}>هنوز زود است</Button>}
              {it.id && <Menu label="کارهای بیشتر برای فکر" align="end" trigger={<IconButton icon="Ellipsis" size="sm" label="کارهای بیشتر برای فکر" />} items={menu(it)} />}
              {/* §۵۴ ۱۵, §۱۰۷: a box on every open thought, no «انتخاب» mode first, and there at rest at every width. Last in the row,
                  against its edge, so the boxes stand in one straight column whatever steps a row has */}
              {onToggleSelection && it.id && !done && <span className="think-pick"><Checkbox aria-label={`انتخاب فکر «${thoughtTitle(it)}»`} label={<span className="sr-only">{`انتخاب فکر «${thoughtTitle(it)}»`}</span>} checked={selectedIds.includes(it.id)} onChange={(e) => { if (it.id) onToggleSelection(it.id, e.target.checked); }} /></span>}
            </span>
          </li>
          </React.Fragment>
        );
      })}
      {dialogs}
    </ul>
  );
};
