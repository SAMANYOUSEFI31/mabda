/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { restatesTitle } from '../../core/persianFold';
import { markdownGlance } from '../../core/markdownPlain';
import { requestAdd } from '../../core/addRequest';
import type { Contradiction, GeneratedDeliverable } from '../../types';
import { outputsByObject } from '../../core/outputsOfTruth';
import { SectionScrubber, useReadingPosition } from './readingPosition';
import React, { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { AttentionFilter } from '../shared/AttentionFilter';
import { conflictPartners, displayState, lookParts, needsLook, rivalsPhrase } from '../../core/displayState';
import { isExpired } from '../../core/validity';
import { reviewReason } from '../../core/decisionGraph';
import type { ReviewNeed } from '../../core/decisionGraph';
import { ContextObject, ContextRelationship, Note, StoredFile, TreeNode } from '../../types';
import { abbreviate, childSummaries, fromAbove, pathTo } from '../../core/nodeFocus';
import { THOUGHT_SPACE_KINDS } from '../../core/thinkingSpace';
import type { SpaceKind } from '../../core/thinkingSpace';
import { ORIGIN_FA } from '../../core/effectiveContext';
import { childrenOf, flatten, subtreeIds, primaryDepth, sectionPath, labelOf } from '../../core/nodeTree';
import type { MenuItem } from '../../ui';
import { Badge, Button, cx, InfoTip, Card, Markdown, Dialog, EmptyState, Icon, Menu, IconButton, MarginItem, MarginList, MarginNote, Nuqta, NUQTA_LABEL, SampleBadge, TypeBadge, formatNumber, formatJalaliDate, knowledgeState, useMedia, PHONE } from '../../ui';
import { hasMarkdown } from '../../core/answerStructure';
import type { NodeDialogState } from '../structure/NodeDialogs';
import { useAiStatus } from '../../services/aiStatus';
import { BeforeAfter } from '../shared/BeforeAfter';
import { defaultReach, kindWord } from '../../core/kinds';
import { exceptionsOf, reachOf } from '../../core/effectiveContext';
import { reachSaid } from '../../core/packScope';
import { Facts } from '../shared/Facts';
import { SaidText } from '../shared/Names';
import { bySection, inSection } from '../../core/truthFilter';
import { listNames } from '../../core/said';

/** a section's counts in «فکر» (src/core/thinkingSpace.ts spaceCounter): `openCount` the section alone (its own row), `openCounts` its whole
 *  sub-tree (a closed «زیربخش‌ها» card) — docs/decisions/roots.md ر۷ */
export interface SectionCounts { thoughts: number; waiting: number }

interface ContextTreeDocViewProps {
  /** show the superseded truths too (the page's «⋯ › نمایش گذشته‌ها») */
  showPast?: boolean;
  /** the app's unresolved contradictions, so the «تناقض» marker matches the counters (UX-04) */
  conflicts?: Contradiction[];
  /** the outputs, to say on a truth what it was used for (the way back from «حقیقت» to «خروجی‌ها») */
  deliverables?: GeneratedDeliverable[];
  onOpenAssets?: () => void;
  objects: ContextObject[];
  relationships?: ContextRelationship[];
  /** objects whose dependency changed (the «قدیمی» counter of a sub-section) */
  staleIds?: Set<string>;
  /** THE «قدیمی» with its reason (decisionGraph.needsReview): the marker and the margin say what Home and «فکر» say */
  reviews?: Map<string, ReviewNeed>;
  nodes: TreeNode[];
  /** the section we are «inside» (null = the whole tree); the parent keeps it in history so the back button works */
  focusId?: string | null;
  onFocus?: (id: string | null) => void;
  notes: Note[];
  /** «منبع» of an item in a word (provenance.sourceWord) */
  sourceOf: (o: ContextObject) => string;
  files: StoredFile[];
  onSelectObject: (obj: ContextObject) => void;
  onAddNewToNode: (nodeId: string) => void;
  onNodeAction: (state: NonNullable<NodeDialogState>) => void;
  onChatWithNode: (nodeId: string) => void;
  onReadNode: (nodeId: string) => void;
  openCounts?: Map<string, SectionCounts>;
  onShowEffect: (nodeId: string) => void;
  /** the ids of what is in force at a node (own, from above, everywhere) — the summary sentence */
  effectIds: (nodeId: string) => string[];
  /** what of this section (its whole sub-tree) is still in «فکر»: its open thoughts, and what waits for her decision */
  openCount: (nodeId: string) => SectionCounts;
  /** opens «فکر» on this section with the kinds a counter counted, so it lists exactly that */
  /** `own`: «فقط همین بخش» (a section's own counter); default the whole sub-tree */
  onOpenThinking: (nodeId: string, kinds?: SpaceKind[], own?: boolean) => void;
  onNewThought: (nodeId: string) => void;
  /** a section's notes, in «فکر» (decisions §۸۴); `write`: its new note's field takes the focus */
  onOpenNotes: (nodeId: string) => void;
  /** grey examples (starter / template): displayed, never part of knowledge */
  samples: ContextObject[];
  onDeleteSamples: (nodeIds?: string[]) => Promise<void>;
  onSaveAsTemplate: (nodeId: string) => void;
  onOpenThread: (nodeId: string) => void;
  onOpenAiRequest: (nodeId: string) => void;
  /** the page's «فیلترها» (§۱۱۳): the items left, listed under their sections' names; absent = the whole tree */
  only?: { objects: ContextObject[]; onClear: () => void };
  /** adds a file to a node (it is processed later, from the files list) */
  onUploadFile: (file: File, nodeId: string) => Promise<void>;
  /** reorder among siblings: the node goes to this position under the same parent */
  onReorderNode: (nodeId: string, index: number) => Promise<void>;
}

export const ContextTreeDocView: React.FC<ContextTreeDocViewProps> = (props) => {
  const { objects, nodes, conflicts } = props;
  // the Coach is Mabda's own AI: frozen (hidden) while MABDA_MANAGED_AI is off
  const { managedEnabled } = useAiStatus();
  const activeObjects = objects.filter((o) => o.status !== 'Archived' && o.status !== 'Superseded');
  /** «نمایش گذشته‌ها» (NEW-06): what was replaced stays out of the way by default and comes back, in its section, on request */
  const narrow = useMedia(PHONE); // a phone: the section's steps fold into its «⋯» (mb-section-head__wide hides them)
  const showPast = !!props.showPast;
  const shownObjects = showPast ? objects.filter((o) => o.status !== 'Archived') : activeObjects;
  /** «پیش‌تر» → the two texts side by side */
  const [compare, setCompare] = useState<{ before: ContextObject; after: ContextObject } | null>(null);
  // entering / leaving a section moves focus to its heading: keyboard and screen-reader users land IN the new place (Alt+↑ and the arrows keep working)
  useEffect(() => { if (!props.focusId) return; const t = requestAnimationFrame(() => document.getElementById(`node-${props.focusId}`)?.focus({ preventScroll: true })); return () => cancelAnimationFrame(t); }, [props.focusId]);
  // «حقیقت» answers at once: the first two main sections (what fills the first screen) are drawn with the page, the rest right after,
  // in a transition the browser can interrupt for a click or a key. Drawing all 34 sections of the sample at once held the page for
  // 180–220ms on a desktop and about 900ms on a mid-range phone, with no answer to the press (INP)
  const [allRoots, setAllRoots] = useState(false);
  // the page head's slot for the tally (KnowledgePage passes it as PageHead `tools` in this view)
  useEffect(() => { const t = requestAnimationFrame(() => startTransition(() => setAllRoots(true))); return () => cancelAnimationFrame(t); }, []);
  const [showAllIn, setShowAllIn] = useState<Set<string>>(new Set());
  const toggleAll = (id: string) => setShowAllIn((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // «مورد دانش» (components.md, patterns.md §۲): hanging nuqta · headline · reading text · one trace line. No box, no type colour.
  // What the engines say about it (needs review, where it applies) goes to the margin as one sentence, not a chip.
  // the deterministic contradiction engine (same topic, different amounts…): both sides carry the conflict dot and say who the other is
  const conflictWith = useMemo(() => conflictPartners(objects, conflicts), [objects, conflicts]);
  const nodeName = (id: string) => labelOf(nodes, id, '');
  const usedBy = useMemo(() => outputsByObject(props.deliverables ?? [], objects, nodes), [props.deliverables, objects, nodes]);
  // compared by WHAT applies, not by how many: an item that sets one thing aside leaves the same number and a different list
  const sameEffect = (a: string, b: string) => { const x = props.effectIds(a), y = new Set(props.effectIds(b)); return x.length === y.size && x.every((id) => y.has(id)); };
  const effectLine = (nodeId: string) => (
    <span className="flex items-center"><Button size="sm" variant="ghost" iconStart="Layers" onClick={() => props.onShowEffect(nodeId)}>{formatNumber(props.effectIds(nodeId).length)} چیز این‌جا به کار می‌رود</Button><InfoTip term="چیزهایی که این‌جا به کار می‌رود">خط قرمزها و تصمیم‌های «همه‌جا» و بخش‌های بالاتر این‌جا هم سر جایشان‌اند و خروجی‌های این بخش هم رعایتشان می‌کنند.</InfoTip></span>
  );
  const exceptions = props.relationships?.filter((r) => r.type === 'overrides') ?? [];
  const setAsideIn = (obj: ContextObject) => (exceptions.some((r) => r.targetId === obj.id) ? exceptionsOf(obj, objects, nodes, exceptions, new Date()).map((b) => b.nodeId) : []);
  const marginFor = (obj: ContextObject) => {
    const reach = reachOf(obj);
    const notes: React.ReactNode[] = [];
    const need = props.reviews?.get(obj.id);
    // the reason is the one every place gives (decisionGraph.reviewReason): what changed under it, or why it was marked by hand
    if (need && (obj.status === 'Confirmed' || obj.status === 'Needs Review')) notes.push(<MarginNote key="s" lead={<Nuqta state="stale" size="sm" />}>{reviewReason(need, (id) => objects.find((o) => o.id === id)?.title ?? id)} پیش از استفاده نگاهش کن.</MarginNote>);
    else if (!props.reviews && obj.status === 'Needs Review') notes.push(<MarginNote key="s" lead={<Nuqta state="stale" size="sm" />}>پیش از استفاده نگاهش کن.</MarginNote>);
    else if (obj.status === 'Proposed') notes.push(<MarginNote key="s" icon="CircleDashed">هنوز پیشنهاد است؛ تا تأییدش نکنی در خروجی‌ها به کار نمی‌رود.</MarginNote>);
    else if (obj.status === 'Superseded' || obj.status === 'Archived') notes.push(<MarginNote key="s" icon="Replace">{obj.status === 'Superseded' ? 'جایگزین شده؛ فقط برای سابقه می‌ماند.' : 'بایگانی شده؛ فقط برای سابقه می‌ماند.'}</MarginNote>);
    // a change she wrote and kept as a draft: said where the text is, not only inside the dialog (Nielsen 1: the state is visible)
    if (obj.draft) notes.push(<MarginNote key="d" lead={<Nuqta state="revised" size="sm" />} action={<button type="button" className="body-sm text-text-default underline underline-offset-2" onClick={() => props.onSelectObject(obj)}>دیدن پیش‌نویس</button>}>پیش‌نویسی داری که هنوز تأیید نشده؛ تا آن موقع همین متن به کار می‌رود.</MarginNote>);
    // every claim it disagrees with, not only the first found (three rents: «و ۱ مورد دیگر»); the way to settle it is the note's own
    // action, to where the pair waits («فکر › منتظر تو»), not an instruction with nowhere to do it
    const rivals = conflictWith.get(obj.id);
    if (rivals?.length) notes.push(<MarginNote key="c" lead={<Nuqta state="conflict" size="sm" />} action={<button type="button" className="body-sm text-text-default underline underline-offset-2" onClick={() => props.onOpenThinking(obj.nodeId, ['waiting'])}>حل کردن</button>}>{rivals.length === 1 && rivals[0].nodeId !== obj.nodeId ? `${rivalsPhrase(rivals, obj.title)} در بخش «${nodeName(rivals[0].nodeId)}» نمی‌خواند.` : `${rivalsPhrase(rivals, obj.title)} نمی‌خواند.`}</MarginNote>);
    // past: what this replaced, in the margin of the item that replaced it (the newest one; the rest are counted)
    const before = objects.filter((o) => o.supersededById === obj.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (before.length) notes.push(<MarginNote key="p" lead={<Nuqta state="past" size="sm" />} action={<button type="button" className="body-sm text-text-default underline underline-offset-2" onClick={() => setCompare({ before: before[0], after: obj })}>مقایسه</button>}>پیش‌تر: {before[0].content}{before.length > 1 ? ` (و ${formatNumber(before.length - 1)} مورد پیش‌تر)` : ''}</MarginNote>);
    // the way back to the outputs: said only where this truth WAS used (nothing under the ones nothing was built from), as the
    // trace says it from the output's side. Only where something is BEHIND (at least one of them is «قدیمی»): a note under every used
    // truth is noise (coordinator, 2026-11-29: no added cognitive load); the full list stays in the detail's «اطراف» (AroundPanel)
    const used = obj.status === 'Confirmed' || obj.status === 'Needs Review' ? usedBy.get(obj.id) : undefined;
    if (used && used.stale > 0 && props.onOpenAssets) notes.push(<MarginNote key="u" icon="Package" action={<button type="button" className="body-sm text-text-default underline underline-offset-2" onClick={props.onOpenAssets}>دیدن خروجی‌ها</button>}>{formatNumber(used.count)} خروجی باید با این بخواند؛ {formatNumber(used.stale)} تای آن‌ها قدیمی شده.</MarginNote>);
    // the reach is said only where it is NOT the default (a red line everywhere, anything else in its section): said under every
    // red line it was the same sentence six times in a row (user, 2026-11-28: no repeated signal)
    // an observation is what happened ON A DAY: the day is part of what it says (decisions §۸۳)
    if (obj.type === 'Observation' && obj.observedOn) notes.push(<MarginNote key="o">{`دیده شد ${formatJalaliDate(obj.observedOn)}`}</MarginNote>);
    // where it was set aside is never the default: «همه‌جا» with a silent hole would not be true (decisions §۱۲۸)
    const off = setAsideIn(obj);
    if (off.length || reach !== defaultReach(obj.type)) notes.push(<MarginNote key="r" icon={reach === 'global' ? 'Layers' : 'MapPin'}><SaidText said={reachSaid(obj, nodes, off)} /></MarginNote>);
    return notes.length ? <>{notes}</> : undefined;
  };
  // `here`: the section the card is listed under. An item that is ALSO in this section (decisions §۸۷) is the same item, never a copy:
  // its line names its home section first, and it opens the one item
  const card = (obj: ContextObject, here?: string) => {
    const away = here !== undefined && obj.nodeId !== here;
    const state = displayState(obj, conflictWith, props.reviews);
    // VIS-05: the exceptions (conflict, stale) print the nuqta's own name first in the trace line, so the shape is learnt beside its word
    // «گذشته» says WHY by what is stored, never by the field alone: a date still ahead on an archived or replaced item is not «اعتبارش گذشته»
    const exception = state === 'conflict' || state === 'stale' ? NUQTA_LABEL[state] : state !== 'past' ? '' : obj.status === 'Archived' ? 'بایگانی‌شده' : obj.status === 'Superseded' ? 'جایگزین‌شده' : isExpired(obj, Date.now()) ? 'اعتبارش گذشته' : '';
    return (
      <MarginItem key={obj.id} margin={marginFor(obj)} onRowClick={() => props.onSelectObject(obj)}>
        <Card padding="md" knowledge={state} lead={restatesTitle(obj.title, obj.content) ? (hasMarkdown(obj.content) ? 'body' : 'reading') : 'headline'} onClick={() => props.onSelectObject(obj)} className="flex flex-col gap-stack-xs">
          {/* a title made from the text itself is not said twice: the heading stays for the screen reader's outline */}
          <h4 className={cx('headline text-balance text-text-default', restatesTitle(obj.title, obj.content) && 'sr-only')}>{obj.title}</h4>
          {/* its lines as written (a multi-line truth was run into one paragraph); a table or a list from an answer, as one */}
          {hasMarkdown(obj.content) ? <Markdown>{obj.content}</Markdown> : <p className="body-reading whitespace-pre-line text-pretty text-text-default">{obj.content}</p>}
          <Facts className="mt-stack-xs" first={exception && <span className="font-bold text-text-default">{exception}</span>} type={obj.type} labels={obj.facets} rest={[
            away && <span data-testid="home-section">{`جای اصلی: «${nodeName(obj.nodeId)}»`}</span>,
            `نسخهٔ ${formatNumber(obj.version)}`,
            `از «${props.sourceOf(obj)}»`,
          ]} />
        </Card>
      </MarginItem>
    );
  };

  const sampleCard = (obj: ContextObject) => (
    <Card key={obj.id} padding="lg" onClick={() => props.onSelectObject(obj)} knowledge="sample" className="flex flex-col gap-stack-sm">
      <div className="flex items-start justify-between gap-inline-sm">
        <h4 className="headline min-w-space-0 flex-1 text-text-subtle">{obj.title}</h4>
        <div className="flex max-w-1/2 flex-wrap justify-end gap-inline-xs"><SampleBadge /><TypeBadge value={obj.type} /></div>
      </div>
      <p className="body line-clamp-3 text-text-subtle">{markdownGlance(obj.content)}</p>
      <p className="body-sm text-text-subtle">با نوشتن متن خودت روی این مثال، مال خودت می‌شود.</p>
    </Card>
  );

  const renderNode = (node: TreeNode, path: string, depth: number, focused = false): React.ReactNode => {
    // its own items, then the ones that are also here (§۸۷): one item each, its home first in the list of its home section
    const nodeObjects = [...shownObjects.filter((o) => o.nodeId === node.id), ...shownObjects.filter((o) => o.nodeId !== node.id && o.alsoIn?.includes(node.id))];
    const nodeNotes = props.notes.filter((n) => n.nodeId === node.id);
    const nodeFiles = props.files.filter((f) => f.nodeId === node.id);
    const kids = childrenOf(nodes, node.id);
    const open = props.openCount(node.id);
    // the truth: approved knowledge only (an assumption is never here: it lives in «فکر», decisions §۵۸)
    // what holds here now: the truth, and truth that needs a look (stale) — it is still what the tools see until it is reviewed
    const established = nodeObjects.filter((o) => o.status === 'Confirmed' || o.status === 'Needs Review');
    const invite = established.length === 0 && kids.length === 0;
    const nodeSamples = props.samples.filter((o) => o.nodeId === node.id);
    const sources = [...nodeObjects.filter((o) => o.source && o.nodeId === node.id).reduce((m, o) => m.set(o.source!.label ?? 'ورودی', (m.get(o.source!.label ?? 'ورودی') ?? 0) + 1), new Map<string, number>())];

    return (
      <section key={node.id} className={`mb-section flex flex-col gap-stack-md ${depth > 0 ? 'mb-section--sub border-s border-border-subtle' : ''}`} aria-labelledby={`node-${node.id}`}>
        <div className="mb-section-head border-b border-border-subtle pb-inset-sm">
          <div className="mb-section-head__title flex flex-wrap items-baseline gap-x-inline-sm">
            <span className="label tabular-nums text-text-subtlest">{path}</span>
            {/* the title opens its section, at every width, and is the ONLY way there: a «رفتن به بخش» button beside it (and a «⋯» row
                on a phone) said the same thing twice on one line, to the eye and to a screen reader (decisions §۷۲). The section's
                own page, and an empty branch, are where «افزودن زیربخش» is a visible step. A real button in the heading, so the
                heading stays the section's name and the jump target */}
            <h3 id={`node-${node.id}`} tabIndex={-1} className="doc-anchor title-3 text-text-default">
              {!focused && props.onFocus
                ? <button type="button" className="mb-section-head__go" aria-label={`رفتن به بخش ${node.label}`} onClick={() => props.onFocus!(node.id)}>{node.label}<Icon name="ChevronLeft" size="sm" className="mb-section-head__go-icon" /></button>
                : node.label}
            </h3>
            {/* what the section is for: beside its name, and on a phone on a line of its own under it, filled or empty */}
            {node.description && <span className="body-sm w-full text-text-subtle sm:w-auto"><span className="hidden sm:inline">(</span>{node.description}<span className="hidden sm:inline">)</span></span>}
          </div>
          <div className="mb-section-head__actions">
            {/* one main action; everything else is under «⋯». On a phone even that one folds into «⋯» beside the title: it repeated
                under every section (34 times in the full sample), two rows of the same buttons per section (root-cause audit, blind
                spot 4: a step that is the same on every item and used now and then belongs once, in the item's «⋯») */}
            {/* a scoped add: it says WHAT it adds (this list is truth) and opens locked to it, on this section (docs/decisions §۲) */}
            {/* the section the page is about (focused) shows its main add on a phone too: its head is there ONCE, so the action is not
                repeated per section (the reason it folds into «⋯» in the long tree) — one rule: a role's main action is visible once */}
            <span className={cx('mb-section-head__wide', focused && 'mb-section-head__wide--page')}>
            <Button size="sm" variant="ghost" iconStart="Plus" aria-label={`افزودن به مبنا در ${node.label}`} onClick={() => props.onAddNewToNode(node.id)}>افزودن به مبنا</Button>
            </span>
            <span className="mb-section-head__more">
            <Menu
              label={`کارهای بخش ${node.label}`}
              align="end"
              // on a phone «⋯» is the head's ONLY control (every action folds into it), so it gets the full touch size: a 20px glyph in a
              // 40 frame, like the page's own «⋯», instead of 16 in 36 that read as a faint mark beside an 18px title (icons-160 audit)
              trigger={<IconButton icon="Ellipsis" label={`کارهای بخش ${node.label}`} size={narrow ? 'md' : 'sm'} />}
              items={[
                // a long menu of three kinds of work: each is a group with a line and a short heading (overlays.md «منو»), so the rows
                // can be one or two words; the last, «حذف», is alone after its own line
                { divider: true, heading: 'این بخش' },
                { label: 'فکر کردن', icon: 'Thought', onSelect: () => props.onOpenThinking(node.id) },
                { label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen', onSelect: () => props.onOpenAiRequest(node.id) },
                { label: 'خواندن', icon: 'BookOpenText', onSelect: () => props.onReadNode(node.id) },
                ...(managedEnabled ? [{ label: 'گفتگوی متمرکز', icon: 'MessageSquare' as const, onSelect: () => props.onOpenThread(node.id) }] : []),
                // a section is where she writes, not only where she reads (the user, 2026-11-28): a thought or a note for THIS section
                // starts here, without a trip to «فکر» and back. The heading says «to this section», so each row is one word, and the
                // heading already says «add»: each row shows WHAT it adds, by that thing's own icon (iconography.md «افزودن»)
                { divider: true, heading: 'افزودن' },
                ...(narrow && !focused ? [{ label: 'افزودن به مبنا', icon: 'BookOpen' as const, onSelect: () => props.onAddNewToNode(node.id) }] : []),
                { label: 'فکر', icon: 'Thought', onSelect: () => props.onNewThought(node.id) },
                { label: 'یادداشت', icon: 'StickyNote', onSelect: () => requestAdd({ kind: 'note', nodeId: node.id, scoped: true }) },
                ...(managedEnabled ? [{ label: 'فایل', icon: 'Upload' as const, onSelect: () => requestAdd({ kind: 'file', nodeId: node.id, scoped: true }) }] : []),
                { label: 'زیربخش', icon: 'SubSection', onSelect: () => props.onNodeAction({ kind: 'create', parentId: node.id }) },
                { divider: true, heading: 'مدیریت بخش' },
                ...(managedEnabled ? [{ label: 'مربی دانش', icon: 'GraduationCap' as const, onSelect: () => props.onNodeAction({ kind: 'coach', nodeId: node.id }) }] : []),
                { label: 'ذخیره به‌عنوان قالب', icon: 'LayoutTemplate', onSelect: () => props.onSaveAsTemplate(node.id) },
                { label: 'تغییر نام', icon: 'Pencil', onSelect: () => props.onNodeAction({ kind: 'rename', nodeId: node.id }) },
                // ONE row for the five moves (it was five rows: «…», up, down, out, in): the dialog has the order and the level at the top
                { label: 'جابه‌جایی و ترتیب…', icon: 'Move', onSelect: () => props.onNodeAction({ kind: 'move', nodeId: node.id }) },
                { divider: true },
                { label: 'حذف', icon: 'Trash2', intent: 'danger', onSelect: () => props.onNodeAction({ kind: 'delete', nodeId: node.id }) },
              ]}
            />
            </span>
          </div>
        </div>

        {invite && (
          // a branch without established truth gets a quiet dashed row, without hiding its samples, proposals or notes
          // state: the branch's own row above already has «افزودن»
          <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-dashed border-border-default px-inset-md py-inset-sm">
            <div className="flex flex-wrap items-center gap-x-inline-sm">
              <p className="body-sm text-text-subtle">چیزی از مبنا در این بخش نیست.</p>
              {/* «nothing here» is not «nothing applies here»: what comes from above is said beside it (decisions §۱۲۸) */}
              {props.effectIds(node.id).length > 0 && effectLine(node.id)}
            </div>
            <span className="flex flex-wrap items-center gap-inline-xs">
              {/* on a phone the head folds «افزودن حقیقت» into «⋯»: the empty row is where it is needed, so it is here, once (md:hidden:
                  from 768 the head shows it) */}
              {!focused && <Button variant="ghost" size="sm" iconStart="Plus" className="md:hidden" aria-label={`افزودن به مبنا در ${node.label}`} onClick={() => props.onAddNewToNode(node.id)}>افزودن به مبنا</Button>}
              {/* a branch with nothing in it is where its structure starts: «زیربخش» is a step here at every width, as on the section's
                  own page (focused: that page already shows it right below, so not twice) — not on every head of a 30-row tree */}
              {!focused && <Button variant="ghost" size="sm" iconStart="SubSection" aria-label={`افزودن زیربخش به ${node.label}`} onClick={() => props.onNodeAction({ kind: 'create', parentId: node.id })}>افزودن زیربخش</Button>}
              {nodeNotes.length === 0 && <Button variant="ghost" size="sm" iconStart="StickyNote" aria-label={`افزودن یادداشت به ${node.label}`} onClick={() => requestAdd({ kind: 'note', nodeId: node.id, scoped: true })}>افزودن یادداشت</Button>}
            </span>
          </div>
        )}
          <>
            {/* وضعیت فعلی: what is established here */}
            {(established.length > 0 || (nodeObjects.length > 0 && !invite)) && (
              <div role="group" className="flex flex-col gap-stack-sm" aria-label="الان درست است">
                <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                  <h4 className="label text-text-default">الان درست است</h4>
                  {/* said once where it changes: a sub-section that receives exactly what its parent does would repeat the same
                      line under every heading (root-cause audit, blind spot 4) */}
                  {(!node.parentId || !sameEffect(node.id, node.parentId)) && effectLine(node.id)}
                </div>
                {established.length === 0 ? (
                  // «جای خالی»: a hollow gap dot; what the section is for is under its name, never after «نیست», where it reads as a list of what is missing (§۱۲۹)
                  <p className="flex items-start gap-inline-sm body text-text-subtle"><span className="mb-lead"><Nuqta state="gap" /></span><span>چیزی این‌جا نیست.</span></p>
                ) : (
                  <>
                    <div className="mb-items-host"><MarginList className="mb-margin--inline">{(showAllIn.has(node.id) ? established : established.slice(0, 4)).map((o) => card(o, node.id))}</MarginList></div>
                    {established.length > 4 && <div><Button size="sm" variant="ghost" iconStart={showAllIn.has(node.id) ? 'ChevronUp' : 'ChevronDown'} aria-expanded={showAllIn.has(node.id)} onClick={() => toggleAll(node.id)}>{showAllIn.has(node.id) ? 'فقط چند مورد' : `همهٔ ${formatNumber(established.length)} مورد`}</Button></div>}
                  </>
                )}
              </div>
            )}

            {/* the truth stays clean: what is still a thought, a suggestion or a raw note is NOT listed here — one calm counter each opens it
                in «فکر» (notes since §۸۴), already filtered to this node: the counter sits where the notes used to open, so nothing is hunted for */}
            {(open.thoughts > 0 || open.waiting > 0 || nodeNotes.length > 0) && (
              <section className="flex flex-col gap-stack-sm" aria-label={`فکر و یادداشتِ ${node.label}`}>
                <div className="flex flex-wrap items-center gap-inline-xs">
                  {/* each number opens «فکر» on this section with exactly what it counted: «فکر باز» was the node's thoughts AND its
                      proposals, and opened the sub-tree with contradictions too (a root's «۱ فکر باز» listed 23 items) */}
                  {/* the section ALONE, like «N یادداشت» beside it: its sub-sections have their own row right below (or their card) */}
                  {open.thoughts > 0 && <Button size="sm" variant="ghost" iconStart="Thought" data-testid="open-thoughts" onClick={() => props.onOpenThinking(node.id, THOUGHT_SPACE_KINDS, true)}>{formatNumber(open.thoughts)} فکر باز</Button>}
                  {open.waiting > 0 && <Button size="sm" variant="ghost" iconStart="Inbox" data-testid="open-waiting" onClick={() => props.onOpenThinking(node.id, ['waiting'], true)}>{formatNumber(open.waiting)} منتظر تو</Button>}
                  {nodeNotes.length > 0 && <Button size="sm" variant="ghost" iconStart="StickyNote" data-testid="open-notes" onClick={() => props.onOpenNotes(node.id)}>{formatNumber(nodeNotes.length)} یادداشت</Button>}
                </div>
              </section>
            )}

            {/* نمونه‌ها: grey examples that came with a starter or a template — they are not knowledge and no AI sees them */}
            {nodeSamples.length > 0 && (
              <section className="flex flex-col gap-stack-sm" aria-label="نمونه‌ها">
                <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                  <h4 className="label text-text-subtle">نمونه‌ها (جزو مبنا نیستند)</h4>
                  <Button size="sm" variant="ghost" iconStart="Trash2" onClick={() => props.onDeleteSamples([node.id])}>حذف نمونه‌ها</Button>
                </div>
                <div className="grid grid-cols-1 gap-inline-lg md:grid-cols-2">{nodeSamples.map(sampleCard)}</div>
              </section>
            )}

            {/* no «فکر تازه / فایل» row under every section: the section's «افزودن» opens the one add box, whose فکر · حقیقت · فایل
                switch already holds both (patterns.md §۳ «one way for one thing»); the same two links in every section were noise */}
            {/* از کجا آمده: the files of this node and where the proposals came from */}
            {(nodeFiles.length > 0 || sources.length > 0) && (
              <section className="flex flex-col gap-stack-xs" aria-label={`از کجا آمده: ${node.label}`}>
                <h4 className="label text-text-default">از کجا آمده</h4>
                {nodeFiles.length > 0 && <p className="caption text-text-subtle">فایل‌های این بخش: {listNames(nodeFiles.map((f) => f.name))}</p>}
                {sources.length > 0 && <p className="body-sm text-text-subtle">ورودی‌ها: {sources.map(([label, n]) => `${label} (${formatNumber(n)})`).join('، ')}</p>}
              </section>
            )}
          </>

        {focused
          ? (
            // the section the page is about is where its structure is built: «زیربخش» is a visible step under its sub-sections, at
            // every width (it was the 10th row of «⋯», unreachable without knowing it is there). The long tree keeps it in «⋯» only
            <div className="flex flex-col gap-stack-sm">
              {kids.length > 0 && <SubSections summaries={childSummaries(nodes, activeObjects, (id) => props.openCounts?.get(id)?.thoughts ?? 0, props.staleIds ?? new Set(), node.id)} onOpen={(id) => props.onFocus?.(id)} />}
              <div><Button variant="ghost" size="sm" iconStart="SubSection" onClick={() => props.onNodeAction({ kind: 'create', parentId: node.id })}>افزودن زیربخش</Button></div>
            </div>
          )
          : (kids.length > 0 && <div className="flex flex-col gap-stack-lg">{kids.map((k, i) => renderNode(k, `${path}${formatNumber(i + 1)}.`, depth + 1))}</div>)}
      </section>
    );
  };

  // «از بالا به اینجا می‌رسد» in a focused section: closed by default, and closed again when another section is focused
  const [aboveOpen, setAboveOpen] = useState(false);
  useEffect(() => { setAboveOpen(false); }, [props.focusId]);
  const compareDialog = (
    <Dialog open={!!compare} onClose={() => setCompare(null)} size="md" title="پیش‌تر و اکنون" description={compare ? `«${compare.after.title}»` : undefined}
      footer={<><Button variant="ghost" data-cancel onClick={() => setCompare(null)}>بستن</Button><Button variant="secondary" onClick={() => { const o = compare!.after; setCompare(null); props.onSelectObject(o); }}>تاریخچهٔ کامل</Button></>}>
      {compare && <BeforeAfter before={compare.before.content} after={compare.after.content} />}
    </Dialog>
  );
  const roots = childrenOf(nodes, undefined);
  // «N مورد یک نگاه می‌خواهد» (§۱۰۹): the items of this view whose own mark is not the plain diamond (قدیمی، تناقض، پیشنهاد، a draft of
  // hers, a date that passed), in the tree's order under their section's name; the tree itself was the only way to find them, by scrolling
  const [lookOnly, setLookOnly] = useState(false);
  const inScope = inSection(nodes, props.focusId);
  const pool = props.only ? props.only.objects.filter(inScope) : activeObjects.filter(inScope);
  const toLook = pool.filter((o) => needsLook(o, displayState(o, conflictWith, props.reviews)));
  const looking = lookOnly && toLook.length > 0;
  const lookFilter = <AttentionFilter of="truth" count={toLook.length} on={looking} onToggle={() => setLookOnly(!looking)} testId="truth-look" detail={lookParts(toLook.map((o) => ({ state: displayState(o, conflictWith, props.reviews) })))} />;
  const lookList = props.only && pool.length === 0 ? (
    <EmptyState kind="filtered" title="با این فیلترها چیزی نیست" action={<Button variant="secondary" onClick={props.only.onClear}>پاک کردن فیلترها</Button>} />
  ) : (looking || props.only) && (
    <div className="flex flex-col gap-stack-xl" data-testid="truth-look-list">
      {bySection(nodes, looking ? toLook : pool, props.focusId).map((g) => (
        <section key={g.node.id} className="flex flex-col gap-stack-sm" aria-label={g.node.label}>
          <h3 className="label text-text-default">{g.node.label}</h3>
          <div className="mb-items-host"><MarginList className="mb-margin--inline">{g.items.map((o) => card(o, g.node.id))}</MarginList></div>
        </section>
      ))}
    </div>
  );
  const focusNode = props.focusId ? nodes.find((n) => n.id === props.focusId) : undefined;
  if (focusNode && props.onFocus) {
    const path = pathTo(nodes, focusNode.id);
    const above = fromAbove(nodes, objects, props.relationships ?? [], focusNode.id, new Date());
    return (
      <section className="focus-scope flex flex-col gap-stack-lg" data-testid="focused-section" onKeyDown={(e: React.KeyboardEvent) => { if (e.altKey && e.key === 'ArrowUp' && !e.nativeEvent.isComposing) { e.preventDefault(); props.onFocus!(path.length > 1 ? path[path.length - 2].id : null); } }}>
        <FocusBar path={path} onGo={(id) => props.onFocus!(id)} />
        {compareDialog}
        <div key={focusNode.id} className="focus-enter flex flex-col gap-stack-lg">
          {/* the section's view tools are ONE row, like the structure's own toolbar (research س۲، س۳): what reaches it from above (a
              disclosure) and the past (a filter). They were two blocks and a framed card, and pushed the section's title to y≈600 at 390 */}
          {above.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-inline-sm border-b border-border-default pb-inset-sm">
              {above.length > 0 ? <Button size="sm" variant="ghost" iconStart={aboveOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={aboveOpen} aria-controls="from-above" onClick={() => setAboveOpen((v) => !v)}>از بالا به اینجا می‌رسد ({formatNumber(above.length)})</Button> : <span />}
            </div>
          )}
          {above.length > 0 && aboveOpen && <FromAbove items={above} onOpen={(o) => props.onSelectObject(o)} />}
          {lookFilter}
          {lookList || renderNode(focusNode, '', 0, true)}
        </div>
      </section>
    );
  }
  return (
    // no frame around the tree: the knowledge cards are the only raised surface, so «raised = recorded» reads at a glance
    <section className="flex flex-col gap-stack-lg" aria-label="ساختار مبنا">
      {/* one toolbar row, no second title: «ساختار» is already the chosen view in the switch above it, and its explanation moved to
          the page title's «؟» (docs/archive/ux/research/headers-trees-persian-type.md §۲). The heading stays for screen readers' heading list */}
      <h2 className="sr-only">ساختار مبنا</h2>
      {/* no page tally in the title row: how many truths and how many are stale is Home's summary (and clickable there), each card
          carries its own mark and the outline counts each section. A third copy in the header was the same signal again (user, 2026-11-28) */}
      {lookFilter}
      {lookList || <>
      <OutlineBar nodes={nodes} counts={activeObjects.reduce((m, o) => (o.nodeId ? m.set(o.nodeId, (m.get(o.nodeId) ?? 0) + 1) : m), new Map<string, number>())} />
      <div id="structure-tree" className="flex flex-col gap-stack-xl">{(allRoots ? roots : roots.slice(0, 2)).map((r, i) => renderNode(r, `${formatNumber(i + 1)}.`, 0))}</div>
      {/* a new main section is added where the main sections end, as a list's «+» row is (Notion, Files): it had a toolbar row of
          its own at the top of the tree, above the sections it adds to */}
      <div><Button size="sm" variant="ghost" iconStart="Plus" onClick={() => props.onNodeAction({ kind: 'create', parentId: '' })}>بخش اصلی تازه</Button></div>
      </>}
      {compareDialog}
    </section>
  );
};

/** a page of this many sections or more is long enough that «where am I, and how do I get to X» needs an answer on screen */
const OUTLINE_FROM = 4;
const nodeAnchor = (id: string) => `node-${id}`;

/**
 * «فهرست» and the scrubber over the structure (decisions §۵۱, §۵۲, §۵۳ ۶): pinned under the page bar at every width, whenever the
 * whole tree is on the page (not focused into one section). Three answers to «where am I»:
 * - «اکنون» names the section being read at ANY depth, as its path from the main sections: «محصول و خدمت › اشتراک ماهانه › ارسال».
 *   A name alone did not say which branch it belonged to.
 * - the scrubber line shows the MAIN sections only, as equal parts; the one being read fills as she reads through it (§۵۴ ۱۳: the
 *   level under them made 20+ uneven slivers on the sample, too thin to touch and noisy); a drag moves through them, a tap jumps.
 * - «فهرست» lists every section at every depth, indented, so any of them is one tap away.
 * Levels count from the main sections (primarySections): a one-root tree's wrapper does not take a level. Before, the bar counted
 * from the wrapper, so the sample business space had 3 items and the bar did not show at all.
 * The section being read also inks its own start rule: the page itself says where she is, not only the bar.
 */
/** `counts`: what each section holds itself (not its sub-sections, so the numbers never count twice), shown at the end edge of its
 * row in «فهرست»: a branch's size is seen before it is opened (Nielsen 1; research د۲). An empty section shows ۰: a gap is news */
const OutlineBar: React.FC<{ nodes: TreeNode[]; counts: Map<string, number> }> = ({ nodes, counts }) => {
  const all = useMemo(() => { const pd = primaryDepth(nodes); return flatten(nodes).map(({ node, depth }) => ({ id: node.id, label: node.label, level: Math.max(1, depth - pd + 1) })); }, [nodes]);
  const parts = useMemo(() => all.filter((i) => i.level === 1), [all]);
  const on = all.length >= OUTLINE_FROM;
  const { active, goTo } = useReadingPosition(all, nodeAnchor, on);
  useEffect(() => {
    if (!on || !active) return undefined;
    const sec = document.getElementById(nodeAnchor(active))?.closest('section');
    sec?.setAttribute('data-reading', '');
    return () => sec?.removeAttribute('data-reading');
  }, [active, on]);
  if (!on) return null;
  // the part that holds the section being read: the last part at or before it in reading order
  const at = Math.max(0, all.findIndex((i) => i.id === active));
  const part = [...all.slice(0, at + 1)].reverse().find((i) => i.level === 1)?.id ?? parts[0]?.id;
  const path = active ? sectionPath(nodes, active) : [];
  const now = path.length > 2 ? `… › ${path.slice(-2).join(' › ')}` : path.join(' › ');
  return (
    <div data-sticky="secondary" data-testid="structure-outline" className="doc-bar flex items-center gap-inline-sm">
      <Menu label="فهرست بخش‌ها" align="start" filter={{ label: 'جست‌وجوی بخش', over: 7 }} trigger={<Button size="sm" variant="secondary" iconStart="ListChecks">فهرست</Button>}
        items={all.map((i) => ({
          label: (
            <span className="mb-menu-row flex w-full items-baseline justify-between gap-inline-md">
              <span
                className={`${i.level <= 1 ? 'label' : 'body-sm'} ${i.id === active ? 'font-bold text-text-default' : 'text-text-default'}`}
                style={i.level > 1 ? { paddingInlineStart: `calc(var(--space-4) * ${Math.min(i.level - 1, 4)})` } : undefined}
              >{i.label}</span>
              <span className="body-sm tabular-nums text-text-subtle" aria-label={`${formatNumber(counts.get(i.id) ?? 0)} مورد`}>{formatNumber(counts.get(i.id) ?? 0)}</span>
            </span>
          ),
          text: i.label,
          onSelect: () => { setTimeout(() => goTo(i.id), 60); },
        }))} />
      <SectionScrubber items={parts} active={part} now={now} nowFull={path.join(' › ')} anchorOf={nodeAnchor} onGo={goTo} endId="structure-tree" label="جای خواندن در بخش‌ها" />
    </div>
  );
};

/** the path, always one tap from any level up; on a narrow screen a long path shows «…» and the hidden levels are in a menu */
const FocusBar: React.FC<{ path: Array<{ id: string; label: string }>; onGo: (id: string | null) => void }> = ({ path, onGo }) => {
  const { shown, hidden } = abbreviate(path);
  const parent = path.length > 1 ? path[path.length - 2].id : null;
  const crumb = 'body-sm inline-flex min-h-touch min-w-touch items-center justify-center rounded-control-sm px-inset-xs text-text-subtle hover:bg-interaction-hover';
  return (
    <div data-sticky="secondary" className="focus-bar flex items-center gap-inline-sm" data-testid="focus-bar">
      <IconButton icon="ArrowRight" label={parent ? 'برگشت به بخش بالاتر' : 'برگشت به همهٔ بخش‌ها'} variant="secondary" onClick={() => onGo(parent)} />
      <nav aria-label="مسیر بخش" className="min-w-space-0 flex-1">
        <ol className="flex flex-wrap items-center gap-inline-xs">
          <li><button type="button" className={crumb} onClick={() => onGo(null)}>همه</button></li>
          {shown.map((c, i) => (
            <React.Fragment key={c.id}>
              {i === 1 && hidden.length > 0 && (
                <li className="flex items-center gap-inline-xs"><Icon name="ChevronLeft" size="sm" className="text-icon-subtle" />
                  <Menu label="بخش‌های میانی" trigger={<IconButton icon="Ellipsis" label="بخش‌های میانی مسیر" size="sm" />} items={hidden.map((h) => ({ label: h.label, onSelect: () => onGo(h.id) }))} />
                </li>
              )}
              <li className="flex items-center gap-inline-xs"><Icon name="ChevronLeft" size="sm" className="text-icon-subtle" />
                {i === shown.length - 1
                  ? <span aria-current="page" className="label px-inset-xs text-text-default">{c.label}</span>
                  : <button type="button" className={crumb} onClick={() => onGo(c.id)}>{c.label}</button>}
              </li>
            </React.Fragment>
          ))}
        </ol>
      </nav>
    </div>
  );
};

/** unlike a folder, a section inherits from above: shown calmly, closed by default, each with where it comes from */
const FromAbove: React.FC<{ items: ReturnType<typeof fromAbove>; onOpen: (o: ContextObject) => void }> = ({ items, onOpen }) => (
  <section id="from-above" className="rounded-control border border-border-subtle bg-surface-sunken px-inset-md py-inset-xs" aria-label="از بالا به اینجا می‌رسد" data-testid="from-above">
    <ul className="flex flex-col">
      {items.map(({ item, fromLabel }) => (
        <li key={item.object.id} className="flex flex-wrap items-center justify-between gap-inline-sm">
          <button type="button" className="body inline-flex min-h-touch items-center text-start text-text-default underline-offset-2 hover:underline" onClick={() => onOpen(item.object)}>{item.object.title}</button>
          <span className="caption text-text-subtle">{item.origin === 'global' ? ORIGIN_FA.global : `از «${fromLabel}»`}</span>
        </li>
      ))}
    </ul>
  </section>
);

/** sub-sections as cards with calm counters; one tap goes in */
const SubSections: React.FC<{ summaries: ReturnType<typeof childSummaries>; onOpen: (id: string) => void }> = ({ summaries, onOpen }) => (
  <section className="flex flex-col gap-stack-sm" aria-label="زیربخش‌ها">
    <h4 className="label text-text-default">زیربخش‌ها ({formatNumber(summaries.length)})</h4>
    <ul className="grid grid-cols-1 gap-inline-lg md:grid-cols-2" onKeyDown={(e) => {
      // ↑ ↓ (and Home / End) move between sub-sections without Tab; Enter / Space goes in (it is a button)
      const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (!keys.includes(e.key) || e.nativeEvent.isComposing) return;
      const list = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-testid="sub-section"]'));
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0) return;
      e.preventDefault();
      list[e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
    }}>
      {summaries.map((s) => (
        <li key={s.node.id}>
          <button type="button" data-testid="sub-section" onClick={() => onOpen(s.node.id)} className="flex min-h-touch-comfortable w-full items-center justify-between gap-inline-md rounded-control border border-border-default bg-surface-raised p-inset-lg text-start transition-colors hover:bg-interaction-hover active:bg-interaction-pressed">
            <span className="flex min-w-space-0 flex-col gap-stack-xs">
              <span className="headline text-text-default">{s.node.label}</span>
              <span className="caption text-text-subtle">{formatNumber(s.knowledge)} مورد{s.openThoughts ? `، ${formatNumber(s.openThoughts)} فکر باز` : ''}{s.stale ? `، ${formatNumber(s.stale)} قدیمی` : ''}{s.subSections ? `، ${formatNumber(s.subSections)} زیربخش` : ''}</span>
            </span>
            <Icon name="ChevronLeft" size="md" className="shrink-0 text-icon-subtle" />
          </button>
        </li>
      ))}
    </ul>
  </section>
);
