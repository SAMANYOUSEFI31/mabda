/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { reliedOn } from '../../core/assumptions';
import React, { useMemo, useState } from 'react';
import type { ContextObject, ContextRelationship, ThoughtKind, TreeNode } from '../../types';
import { ACTS } from '../../core/itemActions';
import { promotionTypesForThought } from '../../core/thoughts';
import { onlyWords } from '../../core/noteRecord';
import { convertedTo } from '../../core/thinkingMarkers';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { aboutTargets, stripAbout } from '../../core/thoughtAbout';
import type { AboutTarget } from '../../core/thoughtAbout';
import { sameLabels } from '../../core/labels';
import { DELETED_SECTION } from '../../core/nodeTree';
import { livingRelations, restCandidates, thoughtTitle } from '../../core/openDecisions';
import { Button, DateField, Dialog, Textarea, ThinkingBadge, thinkingLabel } from '../../ui';
import type { MenuItem } from '../../ui';
import { ChangeSectionDialog } from '../shared/ChangeSectionDialog';
import { itemMenu, notHere } from '../shared/itemMenu';
import { LabelField, useLabelDraft } from '../shared/LabelField';
import { NodePickerField } from '../structure/NodePicker';
import { RelationPicker } from '../knowledge/RelationPicker';
import { AboutPicker } from './AboutPicker';
import { ThoughtHistoryDialog } from './ThoughtHistoryDialog';
import { ThoughtKindPicker } from './ThoughtKindPicker';

/**
 * Everything a thought's «⋯» needs, made once for the app (src/app/thinking/useNotes.ts → `thoughtActs`): the list of «فکر», a due
 * assumption on Home and a card on the canvas show the same thought, so they get this bundle and not a selection of props each (§۱۲۶).
 */
export interface ThoughtActs {
  workspaceId: string;
  objects: ContextObject[];
  nodes: TreeNode[];
  /** every thought of the space, when a place shows only some */
  thoughts: NoteThinkingItem[];
  /** what an open decision rests on (§۱۱۴) */
  relationships: ContextRelationship[];
  /** every label of the space, offered in the thought's «برچسب» field */
  knownLabels: string[];
  optionCount: (item: NoteThinkingItem) => number;
  /** `about`: what the thought is about, when she changed it (§۵۳ ۱۱: it was set only when the thought was made) */
  onRevise: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null, about?: AboutTarget[], nodeId?: string, facets?: string[], reviewBy?: string | null) => Promise<boolean>;
  onSetRest: (item: NoteThinkingItem, dependsOn: string[]) => Promise<boolean>;
  onCreateSection: (label: string, parentId?: string) => Promise<string | null>;
  onDerive: (item: NoteThinkingItem, text: string, kind: ThoughtKind | null) => Promise<boolean>;
  /** the thought becomes a section of the tree (she picks the name and the parent) */
  onToSection: (item: NoteThinkingItem) => void;
  /** the work on this thought, with its sources and draft (§۱۸۰) */
  onSession: (thoughtId: string) => void;
  /** a thought that was only text to keep: it becomes a note (decisions §۱۱۰) */
  onKeepAsNote: (item: NoteThinkingItem) => void;
  onGoToNode: (nodeId: string) => void;
  /** a request with this one thought (the same as ticking it and using the selection bar) */
  onThinkWithAi: (ids: string[]) => void;
  /** open thoughts she no longer needs leave the list, one or several at once (kept in history; the toast undoes it). `false` = not stored */
  onSetAside: (items: NoteThinkingItem[]) => Promise<boolean>;
  /** opens the item a thought became, from its history */
  onOpenObject: (o: ContextObject) => void;
}

const BESIDE = notHere('a button of the row');

/**
 * A thought's «⋯» rows, and the windows they open: `dialogs` is drawn once by the place. `next`: a card has no room for the buttons a
 * row shows beside its «⋯» («گزینه‌ها»، «به مبنا»), so there they are the menu's first rows; and
 * a card moves together with the note it is written in. The page of its session is where «کار در نشست» leads, so it does not offer it.
 */
export function useThoughtMenu(acts: ThoughtActs, next?: { session?: false; options: (it: NoteThinkingItem) => void; toBasis?: (it: NoteThinkingItem) => void; changeSection?: (it: NoteThinkingItem) => void }): { menu: (it: NoteThinkingItem) => MenuItem[]; edit: (it: NoteThinkingItem) => void; dialogs: React.ReactNode } {
  const { objects, nodes, thoughts, relationships } = acts;
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState<{ item: NoteThinkingItem; mode: 'revise' | 'derive' } | null>(null);
  const [moving, setMoving] = useState<NoteThinkingItem | null>(null);
  const [historyItem, setHistoryItem] = useState<NoteThinkingItem | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftKind, setDraftKind] = useState<ThoughtKind | null>(null);
  const [draftAbout, setDraftAbout] = useState<AboutTarget[]>([]);
  const [draftNodeId, setDraftNodeId] = useState('');
  /** the day she wants to look at it again (decisions §۱۲۴): any thought's, asked only here */
  const [draftReview, setDraftReview] = useState('');
  const reviewChanged = (it: NoteThinkingItem) => draftReview !== (it.reviewBy ?? '');
  const labels = useLabelDraft(undefined, acts.knownLabels);
  // «بر چه تکیه دارد؟» of an open decision: another open thought that has an answer to come, or an item of «مبنا»
  const [draftRest, setDraftRest] = useState<string[]>([]);
  const restOf = (it: NoteThinkingItem) => livingRelations(relationships, thoughts).filter((r) => r.type === 'depends_on' && r.sourceId === it.id).map((r) => r.targetId);
  const restChanged = (it: NoteThinkingItem) => draftKind === 'open_decision' && restOf(it).sort().join('|') !== [...draftRest].sort().join('|');
  const nameOf = (id: string) => { const t = thoughts.find((x) => x.id === id); return t ? `${thinkingLabel(t.kind)}: ${thoughtTitle(t)}` : objects.find((o) => o.id === id)?.title ?? 'موردی که دیگر نیست'; };
  const restOptions = useMemo(() => (manage?.mode === 'revise' ? restCandidates(manage.item.id, objects, thoughts).map((c) => (c.thought ? { ...c, title: `${thinkingLabel(c.thought)}: ${c.title}` } : c)) : []), [manage, objects, thoughts]);
  const labelsChanged = (it: NoteThinkingItem) => !sameLabels(labels.final(), it.facets);
  // only a change she made is sent: an untouched picker must not turn the words of the text into stored links
  const aboutChanged = (it: NoteThinkingItem) => { const was = aboutTargets(it.text, objects, nodes, it); const k = (l: AboutTarget[]) => l.map((t) => `${t.kind}:${t.id}`).sort().join('|'); return k(was) !== k(draftAbout); };
  const runManage = async () => {
    if (!manage || !manage.item.id || !draftText.trim()) return;
    setBusy(true);
    try {
      const saved = manage.mode === 'revise'
        ? await acts.onRevise(manage.item, draftText, draftKind, aboutChanged(manage.item) ? draftAbout : undefined, draftNodeId, labelsChanged(manage.item) ? labels.final() : undefined, reviewChanged(manage.item) ? draftReview || null : undefined)
        : await acts.onDerive(manage.item, draftText, draftKind);
      if (saved && manage.mode === 'revise' && restChanged(manage.item) && !(await acts.onSetRest(manage.item, draftRest))) return;
      if (saved) setManage(null);
    } finally { setBusy(false); }
  };

  const edit = (it: NoteThinkingItem) => {
    setDraftText(it.text); setDraftKind(it.kind); setDraftNodeId(it.nodeId); setDraftReview(it.reviewBy ?? ''); setDraftRest(restOf(it));
    labels.setLabels(it.facets ?? []); labels.setDraft(''); setDraftAbout(aboutTargets(it.text, objects, nodes, it));
    setManage({ item: it, mode: 'revise' });
  };
  const menu = (it: NoteThinkingItem) => itemMenu('thought', {
    open: !convertedTo(it, objects),
    settles: promotionTypesForThought(it.kind).length > 0, choice: it.kind === 'open_decision',
    plain: onlyWords(it, it.kind === 'open_decision' ? acts.optionCount(it) : 0, relationships.some((r) => r.sourceId === it.id || r.targetId === it.id)),
    relied: reliedOn(it),
  }, {
    options: next ? () => next.options(it) : BESIDE, toBasis: next?.toBasis ? () => next.toBasis!(it) : BESIDE,
    session: next?.session === false ? notHere('it is this page') : () => { if (it.id) acts.onSession(it.id); },
    edit: () => edit(it),
    changeSection: () => (next?.changeSection ? next.changeSection(it) : setMoving(it)),
    derive: () => { setDraftText(''); setDraftKind(null); setManage({ item: it, mode: 'derive' }); },
    toSection: () => acts.onToSection(it),
    toNote: () => acts.onKeepAsNote(it),
    goSection: () => acts.onGoToNode(it.nodeId),
    request: () => { if (it.id) acts.onThinkWithAi([it.id]); },
    history: () => setHistoryItem(it),
    setAside: () => void acts.onSetAside([it]),
  });
  const dialogs = (
    <>
      {manage && (
        <Dialog
          open
          onClose={busy ? undefined : () => setManage(null)}
          dirty={manage.mode === 'derive'
            ? Boolean(draftText.trim())
            : draftText !== manage.item.text || draftKind !== manage.item.kind || draftNodeId !== manage.item.nodeId || aboutChanged(manage.item) || labelsChanged(manage.item) || reviewChanged(manage.item) || restChanged(manage.item)}
          size="md"
          title={manage.mode === 'revise' ? 'ویرایش فکر' : ACTS.derive.label}
          description={manage.mode === 'revise' ? 'تغییر متن یا بخشش در تاریخچه می‌ماند.' : 'یک فکر تازه ساخته می‌شود و به این فکر وصل می‌ماند؛ این فکر دست نمی‌خورد.'}
          footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={() => setManage(null)}>انصراف</Button><Button variant="primary" loading={busy} disabled={!draftText.trim()} onClick={() => void runManage()}>{manage.mode === 'revise' ? 'ذخیره' : 'افزودن فکر'}</Button></>}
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
            {manage.mode === 'revise' && nodes.length > 0 && <NodePickerField label="بخش" nodes={nodes} value={draftNodeId} onChange={setDraftNodeId} onCreate={acts.onCreateSection} />}
            {manage.mode === 'revise' && manage.item.id && <DateField label="تاریخ بازبینی (اختیاری)" value={draftReview} onValueChange={setDraftReview} hint="روزی که برسد، این فکر در خانه، در «منتظر تو»، می‌آید." />}
            {manage.mode === 'revise' && manage.item.id && <AboutPicker objects={objects} nodes={nodes} value={draftAbout} onChange={setDraftAbout} />}
            {manage.mode === 'revise' && manage.item.id && draftKind === 'open_decision' && (
              <RelationPicker label="بر چه تکیه دارد؟" hint="اگر اول باید چیز دیگری روشن شود، آن را بگذار تا ترتیبشان معلوم باشد." options={restOptions} nodes={nodes} selected={draftRest} onChange={setDraftRest} titleOf={nameOf} />
            )}
            {manage.mode === 'revise' && manage.item.id && <LabelField value={labels} />}
          </div>
        </Dialog>
      )}
      {moving && <ChangeSectionDialog nodes={nodes} from={moving.nodeId} onClose={() => setMoving(null)} onMove={(nodeId) => acts.onRevise(moving, moving.text, moving.kind, undefined, nodeId)} onCreateSection={acts.onCreateSection} />}
      {historyItem && <ThoughtHistoryDialog item={historyItem} workspaceId={acts.workspaceId} sectionName={(id) => !id ? '' : (nodes.find((n) => n.id === id)?.label ?? DELETED_SECTION)} onClose={() => setHistoryItem(null)} objects={objects} onOpenObject={acts.onOpenObject} onRestore={(text) => acts.onRevise(historyItem, text, historyItem.kind)} />}
    </>
  );
  return { menu, edit, dialogs };
}
