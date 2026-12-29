/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useLayoutEffect, useRef, useState } from 'react';
import { markdownGlance } from '../../core/markdownPlain';
import { HOME_CLEAR } from '../../core/homeActions';
import type { HomeSections as Sections } from '../../core/homeActions';
import { Button, MarginItem, MarginList, MarginNote, Nuqta, StateTally, formatJalaliDate, formatNumber } from '../../ui';
import type { NuqtaState, TallyRow } from '../../ui';
import { previewLine } from '../../core/knowledgeGuess';

interface Props {
  sections: Sections;
  /** «منتظر تو»: the decisions themselves, decided in place (WaitingDecisions; decisions §۸۳) */
  waiting?: React.ReactNode;
  /** confirmed truths in this space (UX-05: none yet → «settle one thought») */
  truthCount: number;
  /** «در این فضا»: the space counted by state (src/core/spaceTally.ts), each row a way to where they are */
  tally: TallyRow[];
  thoughts: Array<{ id: string; text: string; at: string }>;
  /** all open thoughts (the margin lists only the latest few) */
  openThoughtCount?: number;
  onOpenThinking: () => void;
  /** her raw notes (an imported text): with no thought and no truth yet they are all she has, and «رفتن به فکرها» would show none of them */
  notes?: { count: number; onOpen: () => void };
  /** under `HOME_CLEAR`: the latest changes, one line each */
  recent: Array<{ id: string; objectId: string; text: string; at: string }>;
  /** a line of the latest thoughts or changes opens that very item */
  onOpenThought: (id: string) => void;
  onOpenChanged: (objectId: string) => void;
  /** «تغییرهای مبنا»: the list «آخرین تغییرهای مبنا» begins (ChangesDialog) */
  onAllChanges?: () => void;
  /** «مقایسهٔ مبنا»: the net difference between then and now; absent while there is no «then» (core/truthCompare compareOpening) */
  onCompare?: () => void;
  /** calm news (not a task, so not in the to-do): after the to-do */
  notice?: React.ReactNode;
  /** the main sections, where no sidebar shows them (a phone): under «ادامهٔ کار», over the news (§۱۷۷) */
  places?: React.ReactNode;
  /** «ادامهٔ کار»: under what waits for her (§۱۷۹) */
  resume?: React.ReactNode;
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

/** «خانه» (patterns.md §۸): what waits for her; in the margin, the latest thoughts and one number. */
export const HomeSections: React.FC<Props> = ({ sections, waiting, truthCount, tally, thoughts, openThoughtCount = thoughts.length, onOpenThinking, onOpenThought, onOpenChanged, onAllChanges, onCompare, notes, recent, notice, places, resume }) => {
  // the margin (identity.md «متن و حاشیه»): what the space holds, in the words of its states, and what moved last. Beside the
  // to-do on a wide page, under it on a narrow one; the page is complete without it
  const host = useRef<HTMLDivElement>(null);
  const beside = useBeside(host);
  // each block of the margin under a hairline rule (a sidebar's rule in print): the eye finds where one ends and the next begins
  // without a heading louder than the text it sits beside; the rows inside keep no lines of their own (decisions §۴۹)
  /** nothing is in «مبنا» yet but thoughts are: they are the page's subject (`first`), so the margin does not list them again */
  const firstThoughts = truthCount === 0 && openThoughtCount > 0;
  const census = firstThoughts ? tally.filter((r) => r.count > 0 && r.state !== 'thought') : tally;
  const hasMargin = census.length > 0 || (!firstThoughts && thoughts.length > 0) || (!sections.empty && recent.length > 0);
  // two questions about the same past, side by side: what happened, step by step, and what is different now (§۱۲۷)
  const changesWays = onAllChanges && (
    <div className="-ms-inset-md flex flex-wrap items-center">
      <Button size="sm" variant="ghost" onClick={onAllChanges}>همهٔ تغییرهای مبنا</Button>
      {onCompare && <Button size="sm" variant="ghost" onClick={onCompare}>مقایسهٔ مبنا</Button>}
    </div>
  );
  const margin = !hasMargin ? undefined : (
    <div className="mb-home-margin__blocks">
      {/* while her thoughts lead the page, its first line already says how many there are and that «مبنا» is empty: the census keeps
          only what that line does not say (an output), and is not drawn when nothing is left (§۹۸) */}
      {census.length > 0 && <div className="mb-home-margin__block"><StateTally rows={census} /></div>}
      {!firstThoughts && thoughts.length > 0 && (
        <div className="mb-home-margin__block flex flex-col gap-stack-xs">
          <p className="caption text-text-subtle">آخرین فکرها</p>
          {thoughts.map((t) => <MarginNote key={t.id} lead={dot('thought')} onOpen={() => onOpenThought(t.id)}><span className="line-clamp-2">{previewLine(t.text)}</span></MarginNote>)}
          {/* a text button in the flow lines its words up with the text above it, not with its own padding (§۴۰) */}
          <div><Button size="sm" variant="ghost" className="-ms-inset-md" onClick={onOpenThinking}>همهٔ فکرها</Button></div>
        </div>
      )}
      {!sections.empty && recent.length > 0 && (
        <div className="mb-home-margin__block flex flex-col gap-stack-xs">
          <p className="caption text-text-subtle">آخرین تغییرهای مبنا</p>
          {recent.map((c) => <MarginNote key={c.id} icon="History" onOpen={() => onOpenChanged(c.objectId)}><span className="flex flex-col"><span className="line-clamp-2">{markdownGlance(c.text)}</span><span className="caption text-text-subtle">{formatJalaliDate(c.at)}</span></span></MarginNote>)}
          {changesWays}
        </div>
      )}
    </div>
  );
  // nothing is in «مبنا» yet: her own words are the subject of the page (§۹۸). They
  // stand here instead of in the margin (one thing, one place), and the one step that settles them is named with the way to it
  const first = truthCount > 0 ? null : firstThoughts ? (
    <section aria-labelledby="home-first" className="flex flex-col gap-stack-sm">
      <h2 id="home-first" className="title-3 text-text-default">{`${formatNumber(openThoughtCount)} فکر باز داری؛ هنوز هیچ‌کدام به مبنا نرفته است.`}</h2>
      <ul className="flex flex-col divide-y divide-border-subtle" aria-label="آخرین فکرها">
        {thoughts.map((t) => <li key={t.id} className="py-stack-sm"><button type="button" className="mb-textrow body flex w-full items-start gap-inline-sm text-start" onClick={() => onOpenThought(t.id)}><span className="mb-lead text-icon-subtle">{dot('thought')}</span><span className="mb-textrow__say line-clamp-2 min-w-space-0 text-text-default">{previewLine(t.text)}</span></button></li>)}
      </ul>
      <p className="body text-text-subtle">هر فکری که مطمئن شدی، در «فکر» با «به مبنا» به آن‌جا ببر.</p>
      <div><Button size="sm" variant="secondary" iconEnd="ChevronLeft" onClick={onOpenThinking}>رفتن به فکرها</Button></div>
    </section>
  ) : notes?.count ? (
    // only notes (a pasted text, a document): «رفتن به فکرها» would lead to an empty list, so the way goes to the notes
    <section aria-labelledby="home-first" className="flex flex-col gap-stack-sm">
      <h2 id="home-first" className="title-3 text-text-default">{`${formatNumber(notes.count)} یادداشت داری؛ چیزی در مبنا نیست.`}</h2>
      <p className="body text-text-subtle">از هر خط یادداشت می‌شود فکر ساخت.</p>
      <div><Button size="sm" variant="secondary" iconEnd="ChevronLeft" onClick={notes.onOpen}>دیدن یادداشت‌ها</Button></div>
    </section>
  ) : null;
  /** there is something to say beside or over the margin */
  const text = beside || sections.empty || !!first || !!notice || !!resume || sections.waiting.length > 0;
  return (
    <div ref={host} className="flex flex-col gap-stack-lg">
    {text && <MarginList label="آنچه الان به تو نیاز دارد">
      <MarginItem margin={beside ? margin : undefined}>
        <div className="flex flex-col gap-stack-lg">
          {sections.empty && !first ? (
            <section aria-labelledby="home-clear" className="flex flex-col gap-stack-sm">
              <h2 id="home-clear" className="title-3 text-text-default">{HOME_CLEAR}</h2>
              {recent.length > 0 && (
                <>
                  <p className="body-sm text-text-subtle">آخرین تغییرهای مبنا:</p>
                  <ul className="flex flex-col divide-y divide-border-subtle">
                    {recent.map((c) => (
                      <li key={c.id}>
                        <button type="button" className="mb-textrow flex w-full items-baseline justify-between gap-inline-md py-stack-xs text-start" onClick={() => onOpenChanged(c.objectId)}>
                          <span className="mb-textrow__say body min-w-space-0 text-text-default">{markdownGlance(c.text)}</span>
                          <span className="caption shrink-0 text-text-subtle">{formatJalaliDate(c.at)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {changesWays}
                </>
              )}
            </section>
          ) : (
            <>
              {sections.waiting.length > 0 && waiting}
              {first}
            </>
          )}
          {resume}
          {places}
          {notice}
        </div>
      </MarginItem>
    </MarginList>}
    {!text && places}
    {!beside && margin && <div className="mb-home-margin" aria-label="در این فضا">{margin}</div>}
    </div>
  );
};
