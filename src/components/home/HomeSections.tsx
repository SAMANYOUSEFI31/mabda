/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useLayoutEffect, useRef, useState } from 'react';
import { markdownPlain } from '../../core/markdownPlain';
import type { HomeAction, HomeSections as Sections } from '../../core/homeActions';
import { Button, Icon, InfoTip, MarginItem, MarginList, MarginNote, Nuqta, StateTally, formatJalaliDate, formatNumber } from '../../ui';
import type { IconName, NuqtaState, TallyRow } from '../../ui';
import { previewLine } from '../../core/knowledgeGuess';

// one icon, one meaning (iconography.md): an output is «Package» (an output is not knowledge, so it never wears a nuqta); a passed «معتبر تا» is «CalendarX». «contradiction» and «review» wear
// their nuqta instead (below), so their entries here are only the fallbacks a type needs
const ICON: Record<HomeAction['kind'], IconName> = { stale: 'Package', contradiction: 'TriangleAlert', review: 'Clock', proposals: 'Inbox', due: 'CalendarDays', 'due-assumptions': 'CalendarDays', monitor: 'TrendingUp', unlinked: 'Link2', drafts: 'Pencil', expired: 'CalendarX' };
/** each section opens with a few, so the first thing she reads is short; the rest are one tap away, in place */
const FIRST = 3;

type Gap = Sections['missing'][number];

interface Props {
  sections: Sections;
  onAct: (a: HomeAction) => void;
  onAnswerGap: (gap: Gap) => void;
  /** «دارمش»: pick an existing truth for this slot */
  onHaveGap?: (gap: Gap) => void;
  /** confirmed truths in this space (UX-05: none yet → «settle one thought») */
  truthCount: number;
  /** «در این فضا»: the space counted by state (src/core/spaceTally.ts), each row a way to where they are */
  tally: TallyRow[];
  thoughts: Array<{ id: string; text: string; at: string }>;
  /** all open thoughts (the margin lists only the latest few) */
  openThoughtCount?: number;
  onOpenThinking: () => void;
  /** her raw notes (an imported text): with no thought and no truth yet they are all she has, and they live in «حقیقت», not in «فکر» */
  notes?: { count: number; onOpen: () => void };
  /** for «همه‌چیز به‌روز است.»: the latest changes, one line each */
  recent: Array<{ id: string; text: string; at: string }>;
  allOpen: boolean;
  onToggleAll: () => void;
  /** what the disclosure opens: drawn directly under it, in the same column (proximity: what opens sits where it was asked for) */
  more?: React.ReactNode;
  /** calm news (not a task, so not in the to-do): between the to-do and the disclosure */
  notice?: React.ReactNode;
  /** whether the disclosure holds anything no other place shows; without it the toggle is not drawn (it opened an empty box) */
  hasMore?: boolean;
  /** the disclosure holds only the decisions that keep changing (no order to show), and is named for that: a disclosure says what it holds, never «جزئیات بیشتر» (a drawer's name) */
  onlyFlips?: boolean;
  /** «مقایسهٔ حقیقت», under «آخرین تغییرها» (the list it continues) */
  onCompare?: () => void;
  /** what the gaps are measured against (the space's template list): the ⓘ names it, never «your outputs», which she may not have */
  gapsFor?: string;
}

function Row({ lead, text, button, icon, onClick, also }: { lead: React.ReactNode; text: string; button: string; icon?: IconName; onClick: () => void; also?: { aria: string; onClick: () => void } }) {
  return (
    // the action sits at the row's end edge at every width, top-aligned on a phone: one column of actions to scan, and no row of its own
    // under each item (it doubled every item's height at 390; research «محصولات پردکمه»: Divar, Digikala, GitHub keep a row one row)
    // one axis (layout.md «تراز»): the sign and the action are level with the text's FIRST line, one line or three
    <li className="body flex items-start justify-between gap-inline-md py-stack-sm">
      <span className="flex min-w-space-0 flex-1 items-start gap-inline-sm">
        <span className="mb-lead text-icon-subtle">{lead}</span>
        {/* «دارمش» is the row's SECOND way, so it sits under the text, not beside the action: two buttons at the end left a phone
            row a three-word column of text (390) */}
        {also ? (
          <span className="flex min-w-space-0 flex-col items-start">
            <span className="text-text-default">{text}</span>
            <Button size="sm" variant="ghost" className="-ms-inset-md" aria-label={also.aria} onClick={also.onClick}>دارمش</Button>
          </span>
        ) : <span className="text-text-default">{text}</span>}
      </span>
      {/* a text button (M3 «text button» at a list row's end): the step repeats on every row, so it is quiet; the verb stays visible
          so it still reads as what happens (research §۴ «کار تکراری هر ردیف آرام»). The row's own text is the thing, not the frame */}
      <span className="mb-lead"><Button size="sm" variant="ghost" iconStart={icon} onClick={onClick}>{button}</Button></span>
    </li>
  );
}

function Section<T>({ id, title, items, render, info }: { id: string; title: string; items: T[]; render: (t: T) => React.ReactNode; /** ⓘ: what this list is, for a first-time user (§۴۸) */ info?: React.ReactNode }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <section aria-labelledby={id} className="flex flex-col">
      <div className="flex items-center gap-inline-xs"><h2 id={id} className="title-3 text-text-default">{title}</h2>{info && <InfoTip term={title}>{info}</InfoTip>}</div>
      {/* no entrance of its own (motion.md «هماهنگی» 5): the page arrives as one piece; rows coming in one after another on top of it
          was a second motion for the same arrival (round 4, the user) */}
      <ul className="flex flex-col divide-y divide-border-subtle">{shown.map(render)}</ul>
      {items.length > FIRST && (
        <div className="pt-stack-xs">
          <Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd={all ? 'ChevronUp' : 'ChevronDown'} aria-expanded={all} onClick={() => setAll((v) => !v)}>
            {all ? 'کمتر' : `${formatNumber(items.length - FIRST)} مورد دیگر`}
          </Button>
        </div>
      )}
    </section>
  );
}

/** the margin sits beside the text from this width of host (the same 54rem as `.mb-margin__row` in components.css) */
const BESIDE_REM = 54;
/** whether the host is wide enough for the margin beside the text; it decides the ORDER of the page, which CSS cannot move */
function useBeside(ref: React.RefObject<HTMLDivElement | null>): boolean {
  const [beside, setBeside] = useState(true);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const check = () => setBeside(el.getBoundingClientRect().width >= BESIDE_REM * rem - 0.5);
    check();
    const ro = new ResizeObserver(check); ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return beside;
}

const dot = (state: NuqtaState) => <Nuqta state={state} size="sm" label={false} />;

/** «خانه» (patterns.md §۸): what waits for her, what is missing, what is out of date; in the margin, the latest thoughts and one number. */
export const HomeSections: React.FC<Props> = ({ sections, onAct, onAnswerGap, onHaveGap, truthCount, tally, thoughts, openThoughtCount = thoughts.length, onOpenThinking, notes, recent, allOpen, onToggleAll, more, notice, hasMore = true, onlyFlips = false, onCompare, gapsFor }) => {
  // the margin (identity.md «متن و حاشیه»): what the space holds, in the words of its states, and what moved last. Beside the
  // to-do on a wide page, under it on a narrow one; the page is complete without it
  const host = useRef<HTMLDivElement>(null);
  const beside = useBeside(host);
  // each block of the margin under a hairline rule (a sidebar's rule in print): the eye finds where one ends and the next begins
  // without a heading louder than the text it sits beside; the rows inside keep no lines of their own (decisions.md §۴۹)
  const margin = (
    <div className="mb-home-margin__blocks">
      <div className="mb-home-margin__block"><StateTally rows={tally} /></div>
      {thoughts.length > 0 && (
        <div className="mb-home-margin__block flex flex-col gap-stack-xs">
          <p className="caption text-text-subtle">آخرین فکرها</p>
          {thoughts.map((t) => <MarginNote key={t.id} lead={dot('thought')}><span className="line-clamp-2">{previewLine(t.text)}</span></MarginNote>)}
          {/* a text button in the flow lines its words up with the text above it, not with its own padding (§۴۰) */}
          <div><Button size="sm" variant="ghost" className="-ms-inset-md" onClick={onOpenThinking}>همهٔ فکرها</Button></div>
        </div>
      )}
      {!sections.empty && recent.length > 0 && (
        <div className="mb-home-margin__block flex flex-col gap-stack-xs">
          <p className="caption text-text-subtle">آخرین تغییرها</p>
          {recent.map((c) => <MarginNote key={c.id} icon="History"><span className="flex flex-col"><span className="line-clamp-2">{markdownPlain(c.text)}</span><span className="caption text-text-subtle">{formatJalaliDate(c.at)}</span></span></MarginNote>)}
          {onCompare && <div><Button size="sm" variant="ghost" className="-ms-inset-md" onClick={onCompare}>مقایسهٔ حقیقت</Button></div>}
        </div>
      )}
    </div>
  );
  // one rule at every width: a disclosure is the head of what it opens (WAI-ARIA disclosure; proximity). the disclosure sits
  // directly above the details, after BOTH columns, so what it opens always starts right under it. It had closed the reading
  // column on a wide frame: with a taller margin beside it, the details opened far below the button (round 4, the user)
  const toggle = <div data-testid="home-details-toggle"><Button size="sm" variant="ghost" className="-ms-inset-md" iconEnd={allOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={allOpen} aria-controls="home-all" onClick={onToggleAll}>{onlyFlips ? 'تصمیم‌های پرتغییر' : 'تصمیم‌های منتظر'}</Button></div>;
  return (
    <div ref={host} className="flex flex-col gap-stack-lg">
    <MarginList label="آنچه الان به تو نیاز دارد">
      <MarginItem margin={beside ? margin : undefined}>
        <div className="flex flex-col gap-stack-lg">
          {sections.empty && truthCount === 0 && openThoughtCount === 0 && !!notes?.count ? (
            // only notes (a pasted text, a document): «رفتن به فکرها» led to an empty page, the notes are under their section in «حقیقت»
            <section aria-labelledby="home-first" className="flex flex-col gap-stack-sm">
              <h2 id="home-first" className="title-3 text-text-default">{`${formatNumber(notes.count)} یادداشت داری؛ هنوز چیزی حقیقت نشده است.`}</h2>
              <p className="body text-text-subtle">از هر خط یادداشت می‌شود فکر ساخت.</p>
              <div><Button size="sm" variant="secondary" iconEnd="ChevronLeft" onClick={notes.onOpen}>دیدن یادداشت‌ها</Button></div>
            </section>
          ) : sections.empty && truthCount === 0 ? (
            // UX-05: she has written thoughts or notes but nothing is truth yet. «همه‌چیز به‌روز است» would be false comfort;
            // the next step is to settle one thought into the source
            <section aria-labelledby="home-first" className="flex flex-col gap-stack-sm">
              <h2 id="home-first" className="title-3 text-text-default">{openThoughtCount > 0 ? `${formatNumber(openThoughtCount)} فکر باز داری؛ هنوز هیچ‌کدام حقیقت نشده است.` : 'هنوز چیزی حقیقت نشده است.'}</h2>
              <p className="body text-text-subtle">هر فکری که از آن مطمئن شدی، در «فکر» تأییدش کن تا حقیقت شود.</p>
              <div><Button size="sm" variant="secondary" iconEnd="ChevronLeft" onClick={onOpenThinking}>رفتن به فکرها</Button></div>
            </section>
          ) : sections.empty ? (
            <section aria-labelledby="home-clear" className="flex flex-col gap-stack-sm">
              <h2 id="home-clear" className="title-3 text-text-default">همه‌چیز به‌روز است.</h2>
              {recent.length > 0 && (
                <>
                  <p className="body-sm text-text-subtle">آخرین تغییرها:</p>
                  <ul className="flex flex-col divide-y divide-border-subtle">
                    {recent.map((c) => (
                      <li key={c.id} className="flex items-baseline justify-between gap-inline-md py-stack-xs">
                        <span className="body min-w-space-0 text-text-default">{markdownPlain(c.text)}</span>
                        <span className="caption shrink-0 text-text-subtle">{formatJalaliDate(c.at)}</span>
                      </li>
                    ))}
                  </ul>
                  {onCompare && <div><Button size="sm" variant="ghost" className="-ms-inset-md" onClick={onCompare}>مقایسهٔ حقیقت</Button></div>}
                </>
              )}
            </section>
          ) : (
            <>
              {/* §۷۶: the same name, the same set as «فکر › منتظر تو» (decided there); each row opens its own group there */}
              <Section id="home-waiting" title="منتظر تو" info="تصمیم‌هایی که در «فکر» منتظر توست: پیشنهاد، تغییر، تناقض، حقیقت قدیمی و فرضی که موعدش رسیده." items={sections.waiting} render={(a) => (
                // a row about a knowledge STATE wears that state's nuqta, in the colour it has everywhere (a contradiction, an old truth); a
                // row about a step (an inbox, a question, a date) wears the step's icon in ink: colour says state, never category
                <Row key={a.id} lead={a.kind === 'contradiction' ? dot('conflict') : a.kind === 'review' ? dot('stale') : a.kind === 'proposals' || a.kind === 'drafts' ? dot('proposed') : <Icon name={ICON[a.kind]} size="md" />} text={a.text} button={a.button} onClick={() => onAct(a)} />
              )} />
              {/* a truth's dated upkeep: no other list holds it, and each row is done where it opens (the truth, its number, its outcome) */}
              <Section id="home-upkeep" title="نگه‌داری" info="کارهای سررسیدهٔ حقیقت‌هایت: اعتباری که گذشته، نتیجهٔ تصمیمی که موعدش رسیده، و عددی که باید ثبت شود." items={sections.upkeep} render={(a) => (
                <Row key={a.id} lead={<Icon name={ICON[a.kind]} size="md" />} text={a.text} button={a.button} onClick={() => onAct(a)} />
              )} />
              <Section id="home-missing" title="چه چیزی کم است" info={gapsFor ? `جاهایی که «${gapsFor}» لازم دارد و هنوز حقیقتی ندارند؛ یک جملهٔ کوتاه کافی است.` : 'جاهایی که هنوز حقیقتی ندارند؛ یک جملهٔ کوتاه کافی است.'} items={sections.missing} render={(g) => (
                // «دارمش»: she wrote it under another title; only for a slot that is EMPTY (an unclear or old one is already hers)
                <Row key={g.key} lead={dot('gap')} text={g.question || g.label} button="افزودن" icon="Plus" onClick={() => onAnswerGap(g)} also={onHaveGap && g.status === 'missing' ? { aria: `«${g.label}» را دارم؛ انتخاب از حقیقت‌ها`, onClick: () => onHaveGap(g) } : undefined} />
              )} />
              {/* outputs are not knowledge: «قدیمی» and its nuqta are a TRUTH's state (iconography.md: a nuqta says only that), so this list
                  uses the outputs' own words («به‌روز نیست», as «خروجی‌ها» says it) and the outputs' icon */}
              <Section id="home-stale" title="خروجی‌هایی که به‌روز نیستند" info="خروجی‌هایی که حقیقتِ پشتشان بعداً عوض شده؛ بازش کن، ببین چه عوض شده و دوباره بساز یا همان را نگه دار." items={sections.stale} render={(a) => (
                <Row key={a.id} lead={<Icon name="Package" size="md" />} text={a.text} button={a.button} onClick={() => onAct(a)} />
              )} />
            </>
          )}
          {notice}
        </div>
      </MarginItem>
    </MarginList>
    {/* narrow: the margin comes BEFORE the toggle, so the disclosure is the last thing on the page and what it opens starts right
        under it and runs to the end. #95 had put the margin after the details: opening them pushed «آخرین فکرها» a screen down,
        under content she had not asked for (decisions.md §۵۳ ۳; guarded by scripts/scenario-guards.mjs) */}
    {!beside && <div className="mb-home-margin" aria-label="در این فضا">{margin}</div>}
    {hasMore && toggle}
    {hasMore && more}
    </div>
  );
};
