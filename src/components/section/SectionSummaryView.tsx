/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { ContextObject, GeneratedDeliverable, Note, StoredFile, TreeNode } from '../../types';
import type { SectionSummary } from '../../core/sectionSummary';
import type { SectionView } from '../../core/place';
import type { ChildSummary } from '../../core/nodeFocus';
import { labelOf } from '../../core/nodeTree';
import { markdownGlance } from '../../core/markdownPlain';
import { previewLine } from '../../core/knowledgeGuess';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { Button, Icon, InfoTip, formatJalaliDate, formatNumber } from '../../ui';
import { Facts } from '../shared/Facts';

/** the first few of each list; the rest are one press away, in the list itself */
const FEW = 3;

interface Props {
  nodes: TreeNode[];
  nodeId: string;
  summary: SectionSummary;
  subs: ChildSummary[];
  onOpenSection: (id: string) => void;
  /** one of this section's own lists */
  onView: (view: SectionView) => void;
  /** everything that applies here, with why (NodeEffectDialog) */
  onEffect: () => void;
  onOpenObject: (o: ContextObject) => void;
  onOpenThought: (t: NoteThinkingItem) => void;
  onOpenNote: (n: Note) => void;
  onOpenFile: (f: StoredFile) => void;
  onOpenOutput: (d: GeneratedDeliverable) => void;
}

/** a block of the summary: its name with the count, a few rows, and the way to the whole list; it is there only when it has something */
const Block: React.FC<{ id: string; title: string; count: number; info?: React.ReactNode; onAll: () => void; children: React.ReactNode }> = ({ id, title, count, info, onAll, children }) => count === 0 ? null : (
  <section className="flex flex-col gap-stack-xs" aria-labelledby={`sum-${id}`} data-testid={`summary-${id}`}>
    <div className="flex items-center justify-between gap-inline-sm">
      <span className="flex items-center gap-inline-xs"><h2 id={`sum-${id}`} className="title-3 text-text-default">{`${title} (${formatNumber(count)})`}</h2>{info}</span>
      <Button size="sm" variant="ghost" iconEnd="ChevronLeft" aria-label={`همهٔ «${title}»`} onClick={onAll}>همه</Button>
    </div>
    <ul className="flex flex-col divide-y divide-border-subtle">{children}</ul>
  </section>
);

const Row: React.FC<{ onOpen: () => void; facts?: React.ReactNode; children: React.ReactNode }> = ({ onOpen, facts, children }) => (
  <li className="py-stack-sm">
    <button type="button" className="mb-textrow body flex w-full flex-col items-start justify-center text-start" onClick={onOpen}>
      <span className="mb-textrow__say line-clamp-2 text-text-default">{children}</span>
      {facts}
    </button>
  </li>
);

/** «خلاصه» of a section (decisions §۱۷۷): what is in it and what applies to it, each block a door to the list that holds the whole of it.
 *  What holds here and what is still open come first: that is what she needs to go on; the sub-sections are the way further in, so they end it */
export const SectionSummaryView: React.FC<Props> = ({ nodes, nodeId, summary, subs, onOpenSection, onView, onEffect, onOpenObject, onOpenThought, onOpenNote, onOpenFile, onOpenOutput }) => {
  /** where in the branch it is, said only when it is not this very section */
  const at = (id?: string) => (id && id !== nodeId ? [labelOf(nodes, id, '')].filter(Boolean) : []);
  return (
    <div className="mb-summary">
      <Block id="here" title="ثبت‌شده همین‌جا" count={summary.here.length} onAll={() => onView('basis')}>
        {summary.here.slice(0, FEW).map((o) => <Row key={o.id} onOpen={() => onOpenObject(o)} facts={<Facts type={o.type} sections={at(o.nodeId)} />}>{o.title}</Row>)}
      </Block>
      <Block id="elsewhere" title="از جای دیگر، مؤثر این‌جا" count={summary.elsewhere.length} onAll={onEffect}
        info={<InfoTip term="از جای دیگر، مؤثر این‌جا">در بخش دیگری ثبت شده‌اند، اما اعتبارشان به این بخش هم می‌رسد؛ در درخواست‌ها و خروجی‌های این بخش هم به کار می‌روند.</InfoTip>}>
        {summary.elsewhere.slice(0, FEW).map(({ item, fromLabel }) => <Row key={item.object.id} onOpen={() => onOpenObject(item.object)} facts={<Facts type={item.object.type} rest={[`ثبت‌شده در «${fromLabel}»`]} />}>{item.object.title}</Row>)}
      </Block>
      <Block id="thoughts" title="فکرهای باز" count={summary.thoughts.length} onAll={() => onView('thoughts')}>
        {summary.thoughts.slice(0, FEW).map((t) => <Row key={t.id} onOpen={() => onOpenThought(t)} facts={<Facts thought={t.kind} sections={at(t.nodeId)} />}>{previewLine(t.text)}</Row>)}
      </Block>
      <Block id="notes" title="یادداشت‌ها" count={summary.notes.length} onAll={() => onView('notes')}>
        {summary.notes.slice(0, FEW).map((r) => r.file
          ? <Row key={r.id} onOpen={() => onOpenFile(r.file!)} facts={<Facts sections={at(r.file.nodeId)} rest={['فایل', formatJalaliDate(r.file.createdAt)]} />}>{r.file.name}</Row>
          : <Row key={r.id} onOpen={() => onOpenNote(r.note!)} facts={<Facts sections={at(r.note!.nodeId)} rest={[formatJalaliDate(r.note!.createdAt)]} />}>{previewLine(markdownGlance(r.note!.content))}</Row>)}
      </Block>
      <Block id="outputs" title="خروجی‌ها" count={summary.outputs.length} onAll={() => onView('outputs')}>
        {summary.outputs.slice(0, FEW).map((d) => <Row key={d.id} onOpen={() => onOpenOutput(d)} facts={<Facts rest={[formatJalaliDate(d.createdAt)]} />}>{d.title}</Row>)}
      </Block>
      {subs.length > 0 && (
        <section className="mb-summary__wide flex flex-col gap-stack-sm" aria-labelledby="sum-subs" data-testid="summary-subs">
          <h2 id="sum-subs" className="title-3 text-text-default">{`زیربخش‌ها (${formatNumber(subs.length)})`}</h2>
          <ul className="grid grid-cols-1 gap-inline-sm sm:grid-cols-2">
            {subs.map((s) => (
              <li key={s.node.id}>
                <button type="button" data-testid="sub-section" onClick={() => onOpenSection(s.node.id)} className="flex h-full min-h-touch-comfortable w-full items-center justify-between gap-inline-md rounded-control border border-border-default bg-surface-raised px-inset-lg py-inset-md text-start transition-colors hover:bg-interaction-hover active:bg-interaction-pressed">
                  <span className="flex min-w-space-0 flex-col">
                    <span className="label text-text-default">{s.node.label}</span>
                    {s.knowledge + s.openThoughts + s.stale + s.subSections > 0 && <span className="caption text-text-subtle">{[s.knowledge && `${formatNumber(s.knowledge)} مورد`, s.openThoughts && `${formatNumber(s.openThoughts)} فکر باز`, s.stale && `${formatNumber(s.stale)} قدیمی`, s.subSections && `${formatNumber(s.subSections)} زیربخش`].filter(Boolean).join('، ')}</span>}
                  </span>
                  <Icon name="ChevronLeft" size="md" className="mb-flip shrink-0 text-icon-subtle" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
