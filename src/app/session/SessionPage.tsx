/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «نشست» (decisions §۱۸۰): work on one thought. A section answers «which part of the space is this about?»; this page answers «which question
 * am I on, with what, and from where do I go on?». Three things stay apart here and are said apart: the section she can look into, what she
 * chose to have beside her, and what goes along when she asks another tool.
 */

import { useMemo, useState } from 'react';
import { nowMs } from '../../core/clock';
import { guessTitle } from '../../core/knowledgeGuess';
import { answerToThought } from '../../core/noteDraft';
import { labelsOf } from '../../core/labels';
import { DELETED_SECTION, labelOf, placeOf, sectionPath, subtreeIds } from '../../core/nodeTree';
import { firstWords } from '../../core/noteRecord';
import { thoughtTitle } from '../../core/openDecisions';
import { joinMarked } from '../../core/said';
import { promotionTypesForThought } from '../../core/thoughts';
import { stripAbout } from '../../core/thoughtAbout';
import { thoughtItem } from '../../core/thinkingMarkers';
import { versionTexts } from '../../core/versionHistory';
import { basisOf, requestOf, sourceKey, sourceRows } from '../../core/workSession';
import type { SourceRow as Row } from '../../core/workSession';
import type { SourceOption } from '../../components/session/SourcePicker';
import { SourceRow } from '../../components/session/SourceRow';
import { Facts } from '../../components/shared/Facts';
import { MentionTextarea } from '../../components/shared/MentionTextarea';
import { useThoughtMenu } from '../../components/thinking/useThoughtMenu';
import type { ContextObject, Thought } from '../../types';
import { Alert, Button, EmptyState, Markdown, Menu, PageHead, formatNumber, useToast } from '../../ui';
import type { MenuItem } from '../../ui';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';
import { useSessionWork } from './useSessionWork';

const NewOutputDialog = lazyNamed(() => import('../../components/outputs/NewOutputDialog'), 'NewOutputDialog', { warm: true });
const ProposeDialog = lazyNamed(() => import('../../components/session/ProposeDialog'), 'ProposeDialog');
const SourcePicker = lazyNamed(() => import('../../components/session/SourcePicker'), 'SourcePicker', { warm: true });

export type SessionPageProps = Pick<ReadyScope, 'data' | 'nodes' | 'wid' | 'attempt' | 'reload' | 'workspaceContexts' | 'myNotes' | 'deliverables' | 'thoughtActs' | 'openDecisionOptions' | 'openSection' | 'openContext' | 'openNotes' | 'openThought' | 'openThinkingSpace' | 'setActiveTab' | 'setFocusAsset' | 'setAiRequest' | 'createSection' | 'persistDeliverable' | 'handleDeriveFrom' | 'handleSaveNote' | 'handleDraftFromImport' | 'handleReopenThought'> & { thoughtId: string };

export function SessionPage(p: SessionPageProps) {
  const thought = p.data.thoughts.find((t) => t.id === p.thoughtId);
  if (!thought) return (
    <div className="mb-page-frame">
      <EmptyState title="این فکر دیگر در این فضا نیست" action={<Button variant="secondary" onClick={() => p.openThinkingSpace()}>فکرها</Button>} />
    </div>
  );
  return <Session {...p} thought={thought} />;
}

const titleOfText = (text: string) => firstWords(text).first || text.trim().slice(0, 80);

function Session(p: SessionPageProps & { thought: Thought }) {
  const { thought, data, nodes, wid, workspaceContexts, myNotes, deliverables, thoughtActs, openSection, openContext, setAiRequest } = p;
  const toast = useToast();
  const { sources, draft, state, why, change, settle, other, retry } = useSessionWork(p);
  const [picking, setPicking] = useState(false);
  const [output, setOutput] = useState<{ name: string; text: string } | null>(null);
  const [proposing, setProposing] = useState<ContextObject | null>(null);
  const item = thoughtItem(thought)!;
  const closed = thought.status === 'resolved';
  const settled = !!(thought.refutedAt || thought.resolvedObjectId || thought.resolvedRemoved || thought.closedAs?.how === 'section');

  const lists = useMemo(() => ({ objects: workspaceContexts, notes: data.notes, thoughts: data.thoughts, outputs: deliverables }), [workspaceContexts, data.notes, data.thoughts, deliverables]);
  const rows = useMemo(() => sourceRows(sources, lists, titleOfText), [sources, lists]);
  const asked = useMemo(() => requestOf(sources, lists), [sources, lists]);
  const near = useMemo(() => ({ label: labelOf(nodes, thought.nodeId, DELETED_SECTION), nodeIds: new Set(subtreeIds(nodes, thought.nodeId)) }), [nodes, thought.nodeId]);
  const options = useMemo<Record<Row['source']['kind'], SourceOption[]>>(() => ({
    object: workspaceContexts.filter((o) => o.status === 'Confirmed' && !o.sample).map((o) => ({ id: o.id, title: o.title, content: o.content, nodeId: o.nodeId, version: o.version })),
    note: myNotes.map((n) => { const w = firstWords(n.content); return { id: n.id, title: w.first, content: w.rest, nodeId: n.nodeId }; }),
    thought: data.thoughts.filter((t) => t.status === 'open' && t.id !== thought.id).map((t) => ({ id: t.id, title: stripAbout(t.text) || t.text, content: '', nodeId: t.nodeId })),
    asset: deliverables.map((d) => ({ id: d.id, title: d.title, content: firstWords(d.content).first, nodeId: d.nodeIds?.[0] ?? '' })),
  }), [workspaceContexts, myNotes, data.thoughts, deliverables, thought.id]);

  const textOf = (r: Row): { had?: { title: string; content: string }; today?: string } => {
    if (r.source.kind === 'object') {
      const o = workspaceContexts.find((x) => x.id === r.source.id);
      const had = r.state === 'same' ? undefined : versionTexts((data.changes ?? []).filter((c) => c.objectId === r.source.id)).find((v) => v.version === r.source.version);
      return { had, today: o?.content };
    }
    if (r.source.kind === 'note') return { today: data.notes.find((n) => n.id === r.source.id)?.content };
    if (r.source.kind === 'thought') return { today: data.thoughts.find((t) => t.id === r.source.id)?.text };
    return { today: deliverables.find((d) => d.id === r.source.id)?.content };
  };
  const open = (r: Row) => {
    const { kind, id } = r.source;
    if (kind === 'object') { const o = workspaceContexts.find((x) => x.id === id); if (o) openContext(o); }
    else if (kind === 'note') p.openNotes(r.nodeId, id);
    else if (kind === 'thought') p.openThought(id);
    else { p.setActiveTab('assets'); p.setFocusAsset({ id, n: nowMs() }); }
  };
  const without = (r: Row) => change({ sources: sources.filter((s) => sourceKey(s) !== sourceKey(r.source)) });

  const words = draft.trim();
  const toBasis = () => openContext({ ...answerToThought(thought), title: guessTitle(words), content: words }, thought.nodeId);
  const results: MenuItem[] = [
    { label: 'خروجی', icon: 'Package', onSelect: () => setOutput({ name: '', text: draft }) },
    // an assumption reaches «مبنا» only by its own review (§۵۸)
    ...(!closed && promotionTypesForThought(thought.kind).length ? [{ label: 'مبنا', icon: 'BookUp' as const, onSelect: toBasis }] : []),
    { label: 'فکر تازه', icon: 'Thought', onSelect: () => { void p.handleDeriveFrom([thought.id], thought.nodeId, null, words).then((ok) => { if (ok) toast.show({ intent: 'success', message: 'فکر تازه ثبت شد و به این فکر وصل است.' }); }); } },
    { label: 'یادداشت', icon: 'StickyNote', onSelect: () => void p.handleSaveNote(thought.nodeId, words) },
  ];
  // «کار در نشست» leads here, and «به مبنا» is one of the results above
  const { menu, dialogs } = useThoughtMenu(thoughtActs, { session: false, options: (it) => void p.openDecisionOptions(it) });
  const request = () => setAiRequest({ scopeNodeId: '', scopeNodeIds: [thought.nodeId], thoughtIds: [...(closed ? [] : [thought.id]), ...asked.thoughtIds], extraIds: asked.objectIds, basisIds: asked.objectIds, only: true });
  const goes = joinMarked([closed ? '' : 'این فکر', asked.objectIds.length ? `${formatNumber(asked.objectIds.length)} مورد مبنا` : '', asked.thoughtIds.length ? `${formatNumber(asked.thoughtIds.length)} فکر دیگر` : ''].filter(Boolean));
  const stays = sources.some((s) => s.kind === 'note' || s.kind === 'asset');
  const title = thoughtTitle(item), whole = stripAbout(thought.text) || thought.text;

  return (
    <div className="mb-page-frame space-y-stack-xl" data-testid="session-page">
      <div className="flex flex-col gap-stack-sm">
        <PageHead title={title} moreLabel="کارهای بیشتر برای فکر" more={menu(item)}
          info={{ term: 'نشست', text: 'جایی برای کار روی یک فکر: چیزهایی را که لازم داری کنارش می‌گذاری، پیش‌نویست را می‌نویسی و هر وقت خواستی از همین‌جا ادامه می‌دهی. نتیجه را خودت ثبت می‌کنی.' }} />
        <Facts first="نشست" thought={thought.kind ?? undefined} labels={thought.facets} />
        {whole.trim() !== title.trim() && <Markdown>{whole}</Markdown>}
        <div><Button size="sm" variant="ghost" className="-ms-inset-md" iconStart="FolderTree" onClick={() => openSection(thought.nodeId)} personal>{near.label}</Button></div>
      </div>
      {closed && <Alert intent="info" action={settled ? undefined : <Button size="sm" variant="secondary" iconStart="Undo2" onClick={() => void p.handleReopenThought(item)}>باز کردن دوباره</Button>}>این فکر بسته شده. منبع‌ها و پیش‌نویس همین‌جا می‌مانند.</Alert>}
      {state === 'elsewhere' && <Alert intent="warning" action={<span className="flex flex-wrap gap-inline-xs">
        <Button size="sm" variant="secondary" disabled={!other} onClick={() => settle(true)}>همین بماند</Button>
        <Button size="sm" variant="secondary" disabled={!other} onClick={() => settle(false)}>آن یکی بیاید</Button></span>}>این نشست در صفحه یا دستگاه دیگری هم عوض شده است. کدام بماند؟ دیگری پاک می‌شود.</Alert>}

      <div className="grid grid-cols-1 items-start gap-stack-2xl lg:grid-cols-2">
        <section className="flex min-w-space-0 flex-col gap-stack-sm" aria-label="پیش‌نویس">
          <MentionTextarea label="پیش‌نویس" structure="full" rows={10} value={draft} onValueChange={(v) => change({ draft: v })} objects={workspaceContexts} placeholder="هر چه به آن می‌رسی همین‌جا بنویس. نیمه‌کاره هم می‌ماند." />
          {/* the act first: on a phone «+» floats over the other corner */}
          <div className="flex flex-wrap items-center gap-inline-md">
            <Menu label="ثبت نتیجه به‌عنوان" trigger={<Button variant="primary" iconEnd="ChevronDown" disabled={!words}>ثبت نتیجه</Button>} items={results} />
            <p className="caption text-text-subtle" role="status">{state === 'saving' ? 'در حال ذخیره…' : state === 'saved' && (words || sources.length) ? 'ذخیره شد' : ''}</p>
          </div>
          {state === 'failed' && <Alert intent="danger" action={<Button size="sm" variant="secondary" onClick={retry}>دوباره</Button>}>{why || 'ذخیره نشد.'} نوشته‌ات همین‌جاست.</Alert>}
        </section>

        <section className="flex min-w-space-0 flex-col gap-stack-sm" aria-labelledby="session-sources">
          <div className="flex items-center justify-between gap-inline-sm">
            <h2 id="session-sources" className="title-3 text-text-default">منبع‌ها{sources.length ? ` (${formatNumber(sources.length)})` : ''}</h2>
            <Button size="sm" variant="secondary" iconStart="Plus" onClick={() => setPicking(true)}>انتخاب منبع</Button>
          </div>
          {rows.length === 0
            ? <p className="body text-text-subtle">مورد مبنا، یادداشت، فکر یا خروجی‌ای را که برای این فکر لازم داری این‌جا بگذار تا کنار پیش‌نویست باز شود.</p>
            : <ul className="flex flex-col" aria-label="منبع‌های این نشست">{rows.map((r) => {
              const o = r.source.kind === 'object' && (r.state === 'same' || r.state === 'changed') ? workspaceContexts.find((x) => x.id === r.source.id) : undefined;
              return <SourceRow key={sourceKey(r.source)} row={r} {...textOf(r)} path={r.nodeId ? sectionPath(nodes, r.nodeId) : []} onOpen={() => open(r)} onRemove={() => without(r)}
                onTakeToday={() => change({ sources: sources.map((s) => (sourceKey(s) === sourceKey(r.source) ? { ...s, version: r.nowVersion } : s)) })}
                onPropose={o && o.status === 'Confirmed' && words ? () => setProposing(o) : undefined} />;
            })}</ul>}
          <div className="flex flex-col items-start gap-stack-xs border-t border-border-subtle pt-stack-md">
            <Button variant="secondary" iconStart="PackageOpen" onClick={request}>درخواست برای ابزار دیگر</Button>
            <p className="body-sm text-text-subtle" data-testid="session-goes">{goes ? `${goes} می‌رود، با متن امروز، و خط قرمزهایی که به کار می‌آیند.` : 'هنوز چیزی از این نشست در درخواست نمی‌رود، جز خط قرمزهایی که به کار می‌آیند.'} بقیهٔ «{near.label}» نمی‌رود{stays ? '، یادداشت‌ها و خروجی‌های این‌جا هم نه' : ''}.</p>
          </div>
        </section>
      </div>

      <Deferred when={picking}>{picking && <SourcePicker nodes={nodes} options={options} sources={sources} near={near} onClose={() => setPicking(false)} onPick={(next) => change({ sources: next })} />}</Deferred>
      <Deferred when={!!output}>{output && <NewOutputDialog wid={wid} nodes={nodes} initialNode={thought.nodeId} knownLabels={labelsOf(data.objects, data.thoughts, deliverables)} onCreateSection={p.createSection}
        basis={basisOf(sources, workspaceContexts, (n) => placeOf(nodes, n))}
        name={output.name} onName={(name) => setOutput((o) => o && { ...o, name })} text={output.text} onText={(text) => setOutput((o) => o && { ...o, text })}
        onClose={() => setOutput(null)} onSave={p.persistDeliverable}
        onSaved={(d) => toast.show({ intent: 'success', message: 'خروجی ثبت شد.', action: { label: 'دیدن', onClick: () => { p.setActiveTab('assets'); p.setFocusAsset({ id: d.id, n: nowMs() }); } } })} />}</Deferred>
      <Deferred when={!!proposing}>{proposing && <ProposeDialog item={proposing} draft={words} onClose={() => setProposing(null)} onSend={async (reason) => {
        const ok = await p.handleDraftFromImport(proposing.id, { title: proposing.title, content: words, ...(reason ? { reason } : {}) });
        if (ok) toast.show({ intent: 'success', message: `پیشنهاد برای «${proposing.title}» منتظر تأیید توست.`, action: { label: 'دیدن', onClick: () => { const o = workspaceContexts.find((x) => x.id === proposing.id); if (o) openContext(o); } } });
        return ok;
      }} />}</Deferred>
      {dialogs}
    </div>
  );
}
