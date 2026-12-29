import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Components } from 'react-markdown';
import { cx } from './cx.ts';
import { Nuqta } from './Nuqta.tsx';
import type { NuqtaState } from './Nuqta.tsx';
import { Link } from './Button.tsx';

import type { HeadingAnchor } from './Markdown.tsx';
interface HNode { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HNode[] }
const textOf = (n: HNode): string => (n.type === 'text' ? n.value ?? '' : (n.children ?? []).map(textOf).join(''));
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
const NON_LETTER_AR = /[\u0660-\u066D\u06F0-\u06F9\u060C\u061B\u061F]/g;
function nodeText(children: unknown): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(nodeText).join(' ');
  if (children && typeof children === 'object' && 'props' in children) return nodeText((children as { props?: { children?: unknown } }).props?.children);
  return '';
}
export function blockDir(children: unknown): 'rtl' | 'ltr' {
  const clean = nodeText(children).replace(NON_LETTER_AR, '');
  let r = 0, l = 0;
  for (const c of clean) { if (RTL_CHAR.test(c)) r++; else if (LTR_CHAR.test(c)) l++; }
  if (r === 0) return l > 0 ? 'ltr' : 'rtl';
  if (l === 0 || r >= l) return 'rtl';
  let rWords = 0, lWords = 0;
  for (const tok of clean.split(/\s+/)) {
    let tr = 0, tl = 0;
    for (const c of tok) { if (RTL_CHAR.test(c)) tr++; else if (LTR_CHAR.test(c)) tl++; }
    if (tr > 0 && tr >= tl) rWords++;
    else if (tl > 0) lWords++;
  }
  return rWords >= lWords ? 'rtl' : 'ltr';
}
function cellDir(children: unknown): 'ltr' | undefined {
  const s = nodeText(children).replace(NON_LETTER_AR, '');
  if (!s.trim() || RTL_CHAR.test(s)) return undefined;
  return LTR_CHAR.test(s) || /[<>()[\]{}+=]/.test(s) ? 'ltr' : undefined;
}

/**
 * How a cell of a written table takes its width (decisions §۱۲۱). What is short (a name, an amount with its unit) stays in one piece; anything
 * longer, the column's own name too, breaks into lines of a readable width. One long name used to hold its whole column open on a phone.
 */
const cellSize = (children: unknown): string => (nodeText(children).trim().length <= SHORT_CELL ? 'is-short' : 'is-long');
const SHORT_CELL = 16;

/**
 * rehype plugin: gives the i-th expected heading its id. A heading that is not next in the list (a «##» written inside an object's
 * own text) gets none and does not shift the list, so ids never land on the wrong heading.
 */
function rehypeAnchors(anchors: HeadingAnchor[]) {
  return () => (tree: HNode) => {
    let i = 0;
    const walk = (n: HNode) => {
      if (n.type === 'element' && /^h[1-6]$/.test(n.tagName ?? '') && anchors[i] && textOf(n).trim() === anchors[i].text.trim()) {
        const { id, kind, num } = anchors[i];
        n.properties = { ...(n.properties ?? {}), id, ...(kind ? { 'data-kind': kind } : {}), ...(num ? { 'data-num': num } : {}) };
        i++;
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

interface MNode { type: string; value?: string; children?: MNode[] }
/**
 * remark plugin: a line break she typed stays a line break (what `remark-breaks` does, GitHub's rule for comments). Plain Markdown
 * joins two lines of one paragraph into one line, so a text with a list or a heading lost the line ends of its other lines
 * (an address, a short poem, three lines of a note) the moment it was shown formatted: the text must look as she wrote it.
 */
export function remarkKeepLineBreaks() {
  return (tree: MNode) => {
    const walk = (n: MNode) => {
      if (!n.children) return;
      n.children = n.children.flatMap((c): MNode[] => {
        if (c.type !== 'text' || !c.value?.includes('\n')) { walk(c); return [c]; }
        return c.value.split(/\r?\n/).flatMap((part, i) => [...(i ? [{ type: 'break' }] : []), ...(part ? [{ type: 'text', value: part }] : [])]);
      });
    };
    walk(tree);
  };
}

interface HeadNode extends MNode { depth?: number }
/**
 * remark plugin: headings are RELATIVE inside an item. An answer that starts at «##», a truth written with the bar's «###» and a
 * paste that starts at «#» all show their top heading the same way, and each level under it one step down.
 */
export function remarkRelativeHeadings() {
  return (tree: HeadNode) => {
    const heads: HeadNode[] = [];
    const walk = (n: HeadNode) => { if (n.type === 'heading') heads.push(n); (n.children as HeadNode[] | undefined)?.forEach(walk); };
    walk(tree);
    if (!heads.length) return;
    const top = Math.min(...heads.map((h) => h.depth ?? 1));
    for (const h of heads) h.depth = Math.max(1, (h.depth ?? 1) - top + 1);
  };
}

/**
 * Renders model/asset Markdown (GFM tables, lists, emphasis) with Bushido tokens, RTL-aware.
 * Raw HTML in the source is NOT rendered (react-markdown default), so model output cannot inject markup.
 * `dir={blockDir(children)}` per block (paragraph, heading, list, quote, table) keeps Latin-only snippets (codes, URLs) readable inside Persian
 * text: an English list has its bullets on the left, an English table its first column on the left.
 */
const compact: Components = {
  // headings INSIDE an item or a card (remarkRelativeHeadings made the shallowest one level 1): under the item's own title
  // (headline, 17/600), and NEVER smaller than the text they head — a heading under its body size reads as a footnote (found after
  // PR 153). Size stays the body's; the steps are weight, then colour, the way Apple Notes sets «Subheading» at body size, bold.
  // Deeper levels (only from a pasted answer: the editor offers two) are a quiet label. The weight is on an inner span: the type
  // role (`.body`) sets its own weight outside the utility layer
  h1: ({ children }) => <h5 dir={blockDir(children)} className="body text-text-default"><span className="font-bold">{children}</span></h5>,
  h2: ({ children }) => <h6 dir={blockDir(children)} className="body text-text-subtle"><span className="font-bold">{children}</span></h6>,
  h3: ({ children }) => <h6 dir={blockDir(children)} className="body-sm text-text-subtle"><span className="font-semibold">{children}</span></h6>,
  h4: ({ children }) => <h6 dir={blockDir(children)} className="body-sm text-text-subtle"><span className="font-semibold">{children}</span></h6>,
  h5: ({ children }) => <h6 dir={blockDir(children)} className="body-sm text-text-subtle"><span className="font-semibold">{children}</span></h6>,
  h6: ({ children }) => <h6 dir={blockDir(children)} className="body-sm text-text-subtle"><span className="font-semibold">{children}</span></h6>,
  p: ({ children }) => <p dir={blockDir(children)} className="body text-text-default">{children}</p>,
  ul: ({ children }) => <ul dir={blockDir(children)} className="body list-outside list-disc ps-inset-xl text-text-default">{children}</ul>,
  ol: ({ children }) => <ol dir={blockDir(children)} className="mb-ol body list-outside ps-inset-xl text-text-default">{children}</ol>,
  li: ({ children }) => <li className="ps-inset-xs">{children}</li>,
  strong: ({ children }) => <strong className="font-bold text-text-default">{children}</strong>,
  em: ({ children }) => <span className="font-semibold">{children}</span>, // no italics in Persian typography
  // no dir={blockDir(children)} here: its paragraphs carry their own, and `auto` skips children that have one, so a Persian quote was read as
  // LTR and its rule sat on the left. It takes the page's direction; each line inside keeps its own (§۶۲)
  blockquote: ({ children }) => <blockquote className="border-s-2 border-border-bold ps-inset-lg text-text-subtle">{children}</blockquote>,
  hr: () => <hr className="mb-divider" />,
  a: ({ href, children }) => <Link href={href} external>{children}</Link>,
  code: ({ children }) => <code dir="ltr" className="code rounded-indicator bg-bg-neutral-subtle px-inset-xs">{children}</code>,
  pre: ({ children }) => <pre dir="ltr" className="code overflow-x-auto rounded-control-sm bg-surface-sunken p-inset-md">{children}</pre>,
  table: ({ children }) => (
    <div className="mb-table-wrap" role="region" tabIndex={0} aria-label="جدول">
      <table dir={blockDir(children)} className="mb-table">{children}</table>
    </div>
  ),
  th: ({ children }) => <th scope="col" className={`label-sm ${cellSize(children)}`}><span dir={cellDir(children)}>{children}</span></th>,
  td: ({ children }) => <td className={`body-sm ${cellSize(children)}`}><span dir={cellDir(children)}>{children}</span></td>,
};

/**
 * An OUTPUT (a long answer in sections, ContextReplayCard): its sections must read as sections. Level 1 takes the card title's own
 * size (headline 17, never above it), bold, with room above (`.mb-md-section`); level 2 is the compact level 1 (body, bold); level 3 body, bold, subtle.
 */
const output: Components = {
  ...compact,
  h1: ({ children }) => <h4 dir={blockDir(children)} className="mb-md-section headline text-text-default"><span className="font-bold">{children}</span></h4>,
  h2: ({ children }) => <h5 dir={blockDir(children)} className="body text-text-default"><span className="font-bold">{children}</span></h5>,
  h3: ({ children }) => <h6 dir={blockDir(children)} className="body text-text-subtle"><span className="font-bold">{children}</span></h6>,
};

const HeadingEnd = createContext<((id: string) => ReactNode) | undefined>(undefined);
/** the document knows which of its headings are sections and which are items (its anchors carry `kind`) */
const Kinds = createContext(false);
/** an item's name, and a heading written inside an item's text: the same at any depth, under every section's size */
const ITEM = { type: 'body', box: 'mt-stack-md', weight: 'font-bold', subtle: false };
const INNER = { type: 'body-sm', box: 'mt-stack-xs', weight: 'font-bold', subtle: true };
/** a heading of the document. `box` is its room and rule: on the heading itself, or on the line it shares with its step (`headingEnd`).
 *  `Tag` and the look given here are a SECTION's at this level; an item or an inner heading has its own whatever its level */
function docHead(Tag: 'h2' | 'h3' | 'h4' | 'h5' | 'h6', type: string, box: string, weight?: string) {
  return function DocHead({ children, id, ...rest }: { children?: ReactNode; id?: string; 'data-kind'?: string; 'data-num'?: string }) {
    const end = useContext(HeadingEnd)?.(id ?? '');
    const kinds = useContext(Kinds);
    // the document's own title is the one top-level heading with no anchor
    const other = !kinds || rest['data-kind'] === 'node' || (!id && Tag === 'h2') ? null : rest['data-kind'] === 'object' ? ITEM : INNER;
    const look = other ?? { type, box, weight, subtle: false };
    const head = <Tag id={id} data-kind={rest['data-kind']} data-num={rest['data-num']} tabIndex={id ? -1 : undefined} dir={blockDir(children)} className={cx('doc-anchor', look.type, !end && look.box, end || look.subtle ? 'text-text-subtle' : 'text-text-default')}>{look.weight ? <span className={look.weight}>{children}</span> : children}</Tag>;
    return end ? <div className={cx('flex items-center justify-between gap-inline-sm', look.box)}>{head}{end}</div> : head;
  };
}

/** Reading-document typography: real heading hierarchy, roomy rhythm, headings separated like a printed document. */
const document: Components = {
  ...compact,
  h1: docHead('h2', 'title-1', 'border-b border-border-default pb-inset-md'),
  h2: docHead('h3', 'title-2', 'mt-stack-xl border-b border-border-subtle pb-inset-sm'),
  // sections: 22 · 20 · 18 · 17 bold from there down, each with its number; an item's name 16 bold; a heading inside its text 14 (§۱۳۰)
  h3: docHead('h4', 'title-3', 'mt-stack-lg border-b border-border-subtle pb-inset-xs'),
  h4: docHead('h5', 'headline', 'mt-stack-lg border-b border-border-subtle pb-inset-xs', 'font-bold'),
  h5: docHead('h6', 'headline', 'mt-stack-lg border-b border-border-subtle pb-inset-xs', 'font-bold'),
  h6: docHead('h6', 'headline', 'mt-stack-lg border-b border-border-subtle pb-inset-xs', 'font-bold'),
  p: ({ children }) => <p dir={blockDir(children)} className="body text-text-default">{children}</p>,
  // a line written _like this_ is document metadata (type · status · version): quiet, not body text
  // the status word becomes the item's Nuqta (shape + readable name); truth is the calm default, so its word is dropped
  em: ({ children }) => {
    const text = typeof children === 'string' ? children : Array.isArray(children) && children.every((c) => typeof c === 'string') ? children.join('') : null;
    // the state is one part of the meta line («واقعیت، قدیمی، نسخهٔ ۲»): a whole part, never a word inside her own italics
    const parts = text ? text.split('، ').map((x) => x.trim()) : [];
    const hit = DOC_STATES.find(([w]) => parts.some((x) => x === w || x.startsWith(`${w} `)));
    if (!text || !hit) return <span className="body-sm text-text-subtle">{children}</span>;
    const rest = hit[1] === 'truth' ? text.replace(`، ${hit[0]}`, '') : text;
    return <span className="body-sm inline-flex items-start gap-inline-sm text-text-subtle"><span className="mb-lead"><Nuqta state={hit[1]} size="sm" /></span>{rest}</span>;
  },
  blockquote: ({ children }) => <blockquote className="border-s-2 border-border-bold ps-inset-lg text-text-subtle">{children}</blockquote>,
};
const DOC_STATES: Array<[string, NuqtaState]> = [['تأییدشده', 'truth'], ['پیشنهادی', 'proposed'], ['قدیمی', 'stale'], ['نیازمند بازبینی', 'stale'], ['جایگزین‌شده', 'past'], ['بایگانی', 'past']];

export function MarkdownImpl({ children, className, variant = 'compact', anchors, headingEnd }: { children: string; className?: string; variant?: 'compact' | 'output' | 'document'; anchors?: HeadingAnchor[]; headingEnd?: (id: string) => ReactNode }) {
  const withKinds = variant === 'document' && !!anchors?.some((a) => a.kind);
  return (
    <div className={cx('flex flex-col', variant === 'document' ? 'gap-stack-md' : 'gap-stack-sm', className)}>
      <Kinds.Provider value={withKinds}><HeadingEnd.Provider value={headingEnd}><ReactMarkdown remarkPlugins={variant === 'document' ? [remarkGfm, remarkKeepLineBreaks] : [remarkGfm, remarkKeepLineBreaks, remarkRelativeHeadings]} rehypePlugins={anchors?.length ? [rehypeAnchors(anchors)] : []} components={variant === 'document' ? document : variant === 'output' ? output : compact}>{children}</ReactMarkdown></HeadingEnd.Provider></Kinds.Provider>
    </div>
  );
}
