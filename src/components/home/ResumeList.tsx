/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { KeptDraft, ResumeWork } from '../../core/resumeWork';
import { clipWords } from '../../core/said';
import { Button, Icon, List, ListItem, formatJalaliDate, formatNumber } from '../../ui';

const UNSENT_FA: Record<KeptDraft['kind'], string> = { note: 'یادداشت ثبت‌نشده', thought: 'فکر ثبت‌نشده', truth: 'مورد ثبت‌نشدهٔ مبنا', output: 'خروجی ثبت‌نشده' };
const DRAFT_ICON = { note: 'StickyNote', thought: 'Thought', truth: 'BookOpen', output: 'Package' } as const;

/** «ادامهٔ کار» on «خانه» (decisions §۱۸۳): the latest work left unfinished, one press from where it was; the others open under it */
export const ResumeList: React.FC<{ work: ResumeWork[]; onDraft: (d: KeptDraft) => void; onSession: (thoughtId: string) => void }> = ({ work, onDraft, onSession }) => {
  const [all, setAll] = useState(false);
  if (!work.length) return null;
  const others = work.length - 1;
  const row = (w: ResumeWork) => (
    <ListItem
      key={w.key} chevron onClick={() => (w.of === 'draft' ? onDraft(w.draft) : onSession(w.thoughtId))}
      leading={<Icon name={w.of === 'draft' ? DRAFT_ICON[w.draft.kind] : 'NotebookPen'} size="md" />}
      title={<bdi className="line-clamp-2">{clipWords(w.title, 90)}</bdi>}
      description={[w.of === 'draft' ? UNSENT_FA[w.draft.kind] : 'نشست', w.of === 'draft' && w.draft.rows ? `${formatNumber(w.draft.rows)} مورد مانده` : '', w.at && formatJalaliDate(w.at)].filter(Boolean).join('، ')}
    />
  );
  return (
    <section className="flex flex-col gap-stack-xs" aria-labelledby="home-resume" data-testid="home-resume">
      {/* the way to the others is on the heading's own line: a line for itself would push «منتظر تو» down */}
      <div className="flex items-center justify-between gap-inline-sm">
        <h2 id="home-resume" className="title-3 text-text-default">ادامهٔ کار</h2>
        {others > 0 && <Button size="sm" variant="ghost" className="-me-inset-md" iconEnd={all ? 'ChevronUp' : 'ChevronDown'} aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'بستن کارهای دیگر' : `${formatNumber(others)} کار دیگر`}</Button>}
      </div>
      <List label="ادامهٔ کار">
        {row(work[0])}
        {all && work.slice(1).map(row)}
      </List>
    </section>
  );
};
