/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';
import { WHOLE_TAB_ID, contextDoc, nodeAnchor, pendingInTab } from '../../core/contextMarkdown';
import type { DocTab } from '../../core/contextMarkdown';
import { childrenOf, needsNumbers, primaryDepth, sectionNumbers } from '../../core/nodeTree';
import { Button, EmptyState, formatNumber } from '../../ui';
import { DocReader } from './DocReader';

const REFS_KEY = 'mabda.doc.refs';
const readRefs = () => { try { return localStorage.getItem(REFS_KEY) === '1'; } catch { return false; } };

interface Props {
  nodes: TreeNode[];
  objects: ContextObject[];
  relationships: ContextRelationship[];
  /** the last approval of each object: «آخرین تأیید: نسخهٔ N» in its meta line when it is not the current version */
  approvals: Record<string, { version: number }>;
  /** the one «قدیمی» (decisionGraph.needsReview): each meta line says it as the tree does */
  reviews?: { has: (id: string) => boolean };
  fileName: string;
  /** one section and nothing in it: there is no shape to show, so the place's own empty state */
  empty?: React.ReactNode;
  /** a section with nothing in it is filled where it stands in the document */
  onAddToNode: (nodeId: string) => void;
  /** suggestions wait in the thinking space: the reader says how many and opens them there */
  onOpenSuggestions?: () => void;
  /** the section she was in («رفتن به بخش» in «ساختار»): the document opens on its tab, at its heading — a view changes how, not where */
  focusNodeId?: string | null;
  /** the page's «فیلترها» (§۱۱۳): the document is of these only, and says so; absent = everything */
  only?: { objects: ContextObject[]; words: string; onClear: () => void };
  /** leave the chosen section for the whole document (an address that lives elsewhere) */
  onShowAll?: () => void;
}

/**
 * The document view, the way a long document is read: the whole source of truth, or the section chosen with the page's «بخش»
 * control (KnowledgePage), with an outline of its own headings that shows where you are (scroll-spy) and links every section by a
 * stable address (#o-<object id>). The sections were also tabs here: the same choice a second time, right under «بخش» (round 4,
 * the user: cognitive load), so the document follows that one control. The Markdown stays linear — «با ارجاع‌ها» only adds flat
 * «وابسته به» / «برگرفته از» lines.
 */
export const DocWorkspace: React.FC<Props> = ({ nodes, objects, relationships, approvals, reviews, fileName, empty, onAddToNode, onOpenSuggestions, focusNodeId, onShowAll, only }) => {
  const scoped = React.useRef(!!focusNodeId); scoped.current = !!focusNodeId;
  const narrowed = React.useRef(!!only); narrowed.current = !!only;
  const showAll = React.useRef(onShowAll); showAll.current = onShowAll;
  const focus = focusNodeId ? nodes.find((n) => n.id === focusNodeId) : undefined;
  const tab: DocTab = focus ? { id: focus.id, nodeId: focus.id, label: focus.label } : { id: WHOLE_TAB_ID, nodeId: '', label: fileName, whole: true };
  const [refs, setRefs] = useState(readRefs);
  // the page (every section, the empty ones to be filled) and its text (only what is written): two readings of one tree
  const { page, text } = useMemo(
    () => { const input = { nodes, objects: only?.objects ?? objects, ...(only ? { only: only.words, known: objects } : {}), ...(tab.whole ? { title: fileName } : { nodeId: tab.nodeId }), refs, relationships, approvals, reviews }; const text = contextDoc(input); return { page: only ? text : contextDoc({ ...input, blanks: true }), text }; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab.id, nodes, objects, refs, relationships, approvals, reviews, fileName, only?.objects, only?.words],
  );
  // the whole document, for «کپی/دانلود کل سند» while one section is shown (DATA-03): built only when asked
  const partial = !tab.whole || !!only;
  const whole = useMemo(() => (partial ? () => contextDoc({ nodes, objects, title: fileName, refs, relationships, approvals, reviews }).markdown : undefined), [partial, nodes, objects, fileName, refs, relationships, approvals, reviews]);
  // an address with #o-… / #n-… scrolls to it once the document is drawn (the reader renders after this; try a few frames). An
  // address outside the section being read opens the whole document, where every address is
  useEffect(() => {
    // a filter the reader set is left by an address she FOLLOWS, never by the one still in the bar from her earlier reading
    const go = (followed: boolean) => { const h = window.location.hash.slice(1); if (!h || h.startsWith('node=')) return; if ((scoped.current || (followed && narrowed.current)) && !document.getElementById(h)) showAll.current?.(); let tries = 0; const t = setInterval(() => { const el = document.getElementById(h); if (el || ++tries > 20) { clearInterval(t); el?.scrollIntoView({ block: 'start' }); } }, 60); };
    const on = () => go(true);
    go(false); window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const numbers = useMemo(() => (needsNumbers(nodes, page.outline.filter((i) => i.kind === 'node').map((i) => i.refId)) ? sectionNumbers(nodes, formatNumber) : undefined), [nodes, page]);
  const pending = pendingInTab(tab, nodes, only?.objects ?? objects);
  const blanks = useMemo(() => new Map(page.outline.filter((i) => i.blank).map((i) => [i.id, i])), [page]);
  if (only && !text.written) return (
    <EmptyState kind="filtered" title="با این فیلترها چیزی در سند نیست" description="سند فقط موردهای تأییدشده را دارد." action={<Button variant="secondary" onClick={only.onClear}>پاک کردن فیلترها</Button>} />
  );
  if (!text.written && !pending && nodes.length <= 1) return <>{empty}</>;

  return (
    <DocReader
      markdown={text.markdown}
      page={page.markdown}
      outline={page.outline}
      numbers={numbers}
      wrapper={primaryDepth(nodes) === 1 ? nodeAnchor(childrenOf(nodes, undefined)[0].id) : undefined}
      unwritten={!text.written}
      headingEnd={(id) => { const s = blanks.get(id); return s && <Button size="sm" variant="ghost" iconStart="Plus" className="shrink-0" aria-label={`افزودن به مبنا در ${s.text}`} onClick={() => onAddToNode(s.refId)}>افزودن</Button>; }}
      fileName={[fileName, ...(tab.whole ? [] : [tab.label]), ...(only ? [only.words.replace(/: /g, ' ')] : [])].join(' - ')}
      whole={whole && { markdown: whole, fileName, ...(only ? { part: 'با همین فیلتر' } : {}) }}
      notice={pending > 0 ? (
        <p className="body-sm flex flex-wrap items-center gap-inline-sm text-text-subtle" role="status">
          <span>{formatNumber(pending)} پیشنهاد {tab.whole ? 'در این فضا' : 'در این بخش'} منتظر تأیید توست؛ سند فقط موردهای تأییدشده را دارد.</span>
          {onOpenSuggestions && <Button size="sm" variant="ghost" iconEnd="ChevronLeft" onClick={onOpenSuggestions}>باز کردن پیشنهادها</Button>}
        </p>
      ) : undefined}
      empty={empty}
      refs={{ checked: refs, onChange: (on) => { setRefs(on); try { localStorage.setItem(REFS_KEY, on ? '1' : '0'); } catch { /* optional */ } } }}
    />
  );
};
