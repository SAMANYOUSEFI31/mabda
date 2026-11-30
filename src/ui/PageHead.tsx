import type { ReactNode } from 'react';
import { Menu } from './Overlay.tsx';
import type { MenuItem } from './Overlay.tsx';
import { Button, IconButton } from './Button.tsx';
import { InfoTip } from './InfoTip.tsx';
import type { IconName } from './Icon.tsx';

/** `pinned`: the page's main job (Outputs' «درخواست برای ابزار دیگر»). It stays a visible button where the head is narrow too, in
 *  the title's row before «⋯», instead of folding into it: what a page is for is not an occasional step (HIG: the main action of a
 *  bar is shown; Divar, Digikala keep it on the bar). One keeps its words on a phone; two or more are icon buttons there at once (two
 *  labelled buttons pushed «⋯» off a 390px head): the label is the icon's name and tooltip */
export interface PageAction { label: string; icon: IconName; onSelect: () => void; pinned?: boolean }

/**
 * A page's head, one grammar for every page (docs/ux/research/headers-trees-persian-type.md §۸ «جای کارها»):
 * - The title is one line where it fits. Its explanation is ⓘ right after the last word, in the flow of the text, never a
 *   standing sentence under it.
 * - A view switch (`views`) is navigation, so it is always visible.
 * - The page's own secondary steps (`actions`) are buttons where the head has room for them beside the title. Where it does
 *   not (a phone, a narrow window), they go into the «⋯» in the title's row, at the end edge, as on a phone's navigation bar
 *   (HIG: no more than two items there; M3 top app bar: overflow past three). That keeps the head to one row, plus the switch.
 * - Occasional steps (`more`) are always under «⋯», which is always last.
 * Where the head is narrow or wide is decided by the page frame's width (container query `mb-frame`, components.css), not by
 * the screen, so a narrow window on a computer gets the same compact head as a phone.
 */
export function PageHead({ title, context, info, tools, toolsEnd = false, views, actions = [], more = [], moreLabel = 'بیشتر' }: {
  title: string;
  /** what the page is OF (the space's name): written after the title where the head is wide; where it is narrow (a phone) the
   *  app bar right above already names it, so it is left to screen readers there, and the title keeps to one line */
  context?: string;
  info?: { term: string; text: ReactNode };
  /** controls of what the page shows that stay in the title's row at every width, before «⋯» (a page's «فیلترها (n)», as in
   *  Mail and Files on iOS and Gmail on Android): a filter is not a secondary step, so it never folds into «⋯» */
  tools?: ReactNode;
  /** where the tools sit: by the title (a count belongs to what it counts: Truth's «۴۳ حقیقت») or at the end edge with the page's other
   *  controls (a filter: GitHub, HIG toolbars «trailing», Fitts: controls clustered at one edge) */
  toolsEnd?: boolean; views?: ReactNode; actions?: PageAction[]; more?: MenuItem[]; moreLabel?: string;
}) {
  const full = context ? `${title}: ${context}` : title;
  // the words before the last one, and the last one, which is glued to ⓘ; with a context, the last word is the context's
  const lead = context ? context.slice(0, context.lastIndexOf(' ') + 1) : title.slice(0, title.lastIndexOf(' ') + 1);
  const last = context ? context.slice(context.lastIndexOf(' ') + 1) : title.slice(title.lastIndexOf(' ') + 1);
  const titleLead = title.slice(0, title.lastIndexOf(' ') + 1), titleLast = title.slice(title.lastIndexOf(' ') + 1);
  const pinned = actions.filter((a) => a.pinned);
  const folded = actions.filter((a) => !a.pinned);
  const overflowItemsNarrow: MenuItem[] = [...folded.map((a) => ({ label: a.label, icon: a.icon, onSelect: a.onSelect })), ...(folded.length && more.length ? [{ divider: true }] : []), ...more];
  return (
    <div className="mb-page-head">
      <div className="mb-page-head__title flex items-start gap-inline-sm">
        <div className="min-w-min">
          {/* ⓘ is glued to the title's last word (one no-wrap run), so it never wraps to a line of its own. It sits in the heading
              for that, and the heading's name stays the title alone (aria-label) */}
          <h1 className="title-1 text-pretty text-text-default" aria-label={info || context ? full : undefined}>
            {context ? (
              // where the context is hidden (a phone), the title's last word is the last word: it and ⓘ stay one run. Inside that run the
              // context wraps as normal text (whitespace-normal), and only its last word stays glued to ⓘ
              <>{titleLead}<span className="whitespace-nowrap">{titleLast}<span className="mb-page-head__context whitespace-normal">: {lead}</span><span className="mb-page-head__context">{last}</span>{info && <span className="mb-page-head__info"><InfoTip term={info.term}>{info.text}</InfoTip></span>}</span></>
            ) : info ? <>{lead}<span className="whitespace-nowrap">{last}<span className="mb-page-head__info"><InfoTip term={info.term}>{info.text}</InfoTip></span></span></> : title}
          </h1>
        </div>
        {tools && <span className={`mb-page-head__tools flex min-w-space-0 shrink-0 items-center gap-inline-xs ${toolsEnd ? 'ms-auto' : ''}`}>{tools}</span>}
        {pinned.length > 0 && <span className={`mb-page-head__overflow--narrow mb-page-head__pinned inline-flex shrink-0 items-center gap-inline-xs ${pinned.length > 1 ? 'mb-page-head__pinned--many' : ''} ${toolsEnd && tools ? '' : 'ms-auto'}`}>{pinned.map((a) => <span key={a.label} className="contents"><Button className="mb-page-head__pinned-text" size="sm" variant="secondary" iconStart={a.icon} onClick={a.onSelect}>{a.label}</Button><IconButton className="mb-page-head__pinned-icon" icon={a.icon} label={a.label} variant="secondary" onClick={a.onSelect} /></span>)}</span>}
        {overflowItemsNarrow.length > 0 && <span className={`mb-page-head__overflow--narrow ${(toolsEnd && tools) || pinned.length ? '' : 'ms-auto'}`}><Menu label={moreLabel} align="end" trigger={<IconButton icon="Ellipsis" label={moreLabel} variant="ghost" />} items={overflowItemsNarrow} /></span>}
      </div>
      {(views || actions.length > 0 || more.length > 0) && (
        <div className={views ? 'mb-page-head__actions' : 'mb-page-head__actions mb-page-head__wide-only'}>
          {views}
          {(actions.length > 0 || more.length > 0) && (
            <span className="mb-page-head__wide-only flex-nowrap items-center gap-inline-sm">
              {actions.map((a) => <Button key={a.label} variant="secondary" iconStart={a.icon} onClick={a.onSelect}>{a.label}</Button>)}
              {more.length > 0 && <Menu label={moreLabel} align="end" trigger={<IconButton icon="Ellipsis" label={moreLabel} variant="secondary" />} items={more} />}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
