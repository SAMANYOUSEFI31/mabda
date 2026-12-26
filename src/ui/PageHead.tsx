import type { ReactNode } from 'react';
import { Menu } from './Overlay.tsx';
import type { MenuItem } from './Overlay.tsx';
import { Button, IconButton } from './Button.tsx';
import { InfoTip } from './InfoTip.tsx';
import type { IconName } from './Icon.tsx';

/** A page's own step (Outputs' «درخواست برای ابزار دیگر» and «وارد کردن متن»). It is visible, with its words, at EVERY width: whether a
 *  step is shown or kept in «⋯» is decided by how often it is part of the page's work, never by the room the screen has (buttons.md
 *  «پیدا یا زیر ⋯»). A domain icon alone (a box, a folder with an arrow) names nothing a person has learned, so the words stay too
 *  (buttons.md «آیکن تنها»; NN/g «Icon Usability»: a label is what makes an icon usable). */
export interface PageAction { label: string; icon: IconName; onSelect: () => void }

/**
 * A page's head, one grammar for every page (docs/archive/ux/research/headers-trees-persian-type.md §۸ «جای کارها»):
 * - The title is one line where it fits. Its explanation is ⓘ right after the last word, in the flow of the text, never a
 *   standing sentence under it.
 * - A view switch (`views`) is navigation, so it is always visible.
 * - The page's own steps (`actions`) are labelled buttons at every width: beside the title where the head is wide; where it is narrow,
 *   one sits in the title's row before «⋯», and two or more take a row of their own under the title (sharing it by their words), never icons alone
 *   and never folded into «⋯» for want of room.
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
  const narrowInTitle = actions.length === 1;
  return (
    <div className="mb-page-head">
      <div className={`mb-page-head__title flex items-start gap-inline-sm ${narrowInTitle && !tools ? 'mb-page-head__title--step' : ''}`}>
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
        {/* the step and «⋯» are one group: when enlarged text leaves no room beside the title, they go under it together */}
        {(narrowInTitle || more.length > 0) && (
          <span className={`mb-page-head__overflow--narrow shrink-0 items-center gap-inline-sm ${toolsEnd && tools ? '' : 'ms-auto'}`}>
            {narrowInTitle && <Button size="sm" variant="secondary" iconStart={actions[0].icon} onClick={actions[0].onSelect}>{actions[0].label}</Button>}
            {more.length > 0 && <Menu label={moreLabel} align="end" trigger={<IconButton icon="Ellipsis" label={moreLabel} variant="ghost" />} items={more} />}
          </span>
        )}
      </div>
      {actions.length > 1 && <div className="mb-page-head__steps mb-page-head__overflow--narrow">{actions.map((a) => <Button key={a.label} size="sm" variant="secondary" iconStart={a.icon} onClick={a.onSelect}>{a.label}</Button>)}</div>}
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
