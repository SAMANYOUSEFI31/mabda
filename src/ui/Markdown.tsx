import { Component, lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { cx } from './cx.ts';

/** an expected heading and the id it gets (the reading document passes stable ids: a node's or object's, never made from the text) */
/** `kind` and `num` (decisions §۱۳۰): a section's heading, an item's, and (any heading with no anchor) one written inside an item's text
 *  look different, so what is under what is seen; `num` is the section's number as «ساختار» writes it, drawn, never part of the text */
export interface HeadingAnchor { id: string; text: string; kind?: 'node' | 'object'; num?: string }

interface MarkdownProps { children: string; className?: string; variant?: 'compact' | 'output' | 'document'; anchors?: HeadingAnchor[]; /** what stands at the end of a heading's line, by its anchor id (a step for that part of the document) */ headingEnd?: (id: string) => ReactNode }

/** the Markdown engine (react-markdown + GFM, ~100 kB) is a separate chunk: pages that never show Markdown never download it */
let loaded: typeof import('./MarkdownImpl.tsx').MarkdownImpl | undefined;
let pending: Promise<typeof import('./MarkdownImpl.tsx')> | undefined;
const fetchImpl = () => (pending ??= import('./MarkdownImpl.tsx').then((m) => { loaded = m.MarkdownImpl; return m; }, (e) => { pending = undefined; throw e; }));
const Impl = lazy(() => fetchImpl().then((m) => ({ default: m.MarkdownImpl })));
/** load the engine ahead (src/app/lazy.tsx `warmChunks`): once here it renders at once, with no plain-text flash in between */
export function warmMarkdown(): Promise<unknown> { return fetchImpl().catch(() => undefined); }

/** the text itself, unformatted: what shows while the engine loads (and if it cannot load): never blank, never lost */
function Plain({ children, className, variant = 'compact' }: MarkdownProps) {
  return (
    <div className={cx('flex flex-col', variant === 'document' ? 'gap-stack-md' : 'gap-stack-sm', className)}>
      <p dir="auto" className="body whitespace-pre-wrap text-text-default">{children}</p>
    </div>
  );
}

class PlainOnError extends Component<{ props: MarkdownProps; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <Plain {...this.props.props} /> : this.props.children; }
}

/**
 * Renders model/asset Markdown (GFM tables, lists, emphasis) with Bushido tokens, RTL-aware (see MarkdownImpl.tsx).
 * Raw HTML in the source is NOT rendered, so model output cannot inject markup.
 */
export function Markdown(props: MarkdownProps) {
  // already loaded: straight to the formatted text (a lazy component suspends once even then, and React holds its fallback 300ms)
  if (loaded) { const L = loaded; return <PlainOnError props={props}><L {...props} /></PlainOnError>; }
  return (
    <PlainOnError props={props}>
      <Suspense fallback={<Plain {...props} />}><Impl {...props} /></Suspense>
    </PlainOnError>
  );
}
