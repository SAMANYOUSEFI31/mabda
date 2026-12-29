/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import type { SearchHit } from '../../core/globalSearch';
import { clipWords } from '../../core/said';
import { requestAdd } from '../../core/addRequest';
import type { UnsentDraft } from '../../services/unsentDrafts';
import { Icon, List, ListItem, Nuqta } from '../../ui';
import { SectionPath } from '../../ui/SectionPath';
import { HIT_ICON } from '../shell/hitIcon';

const UNSENT_FA: Record<UnsentDraft['kind'], string> = { note: 'یادداشت ثبت‌نشده', thought: 'فکر ثبت‌نشده', truth: 'مورد ثبت‌نشدهٔ مبنا', output: 'خروجی ثبت‌نشده' };
const DRAFT_ICON = { note: 'StickyNote', thought: 'Thought', truth: 'BookOpen', output: 'Package' } as const;

/** «ادامهٔ کار» on «خانه» (decisions §۱۷۹): what is still in the box first, then the last places and records she was at, each back as it was */
export const ResumeList: React.FC<{ drafts: UnsentDraft[]; hits: SearchHit[]; onOpen: (hit: SearchHit) => void }> = ({ drafts, hits, onOpen }) => {
  if (!drafts.length && !hits.length) return null;
  return (
    <section className="flex flex-col gap-stack-xs" aria-labelledby="home-resume" data-testid="home-resume">
      <h2 id="home-resume" className="title-3 text-text-default">ادامهٔ کار</h2>
      <List label="ادامهٔ کار">
        {drafts.map((d) => (
          <ListItem key={d.kind} leading={<Icon name={DRAFT_ICON[d.kind]} size="md" />} title={<bdi className="line-clamp-2">{clipWords(d.text.trim(), 90)}</bdi>} description={UNSENT_FA[d.kind]} chevron onClick={() => requestAdd({ kind: d.kind })} />
        ))}
        {hits.map((h) => (
          <ListItem
            key={`${h.kind}:${h.id}`} chevron onClick={() => onOpen(h)}
            leading={h.state ? <Nuqta state={h.state} label={false} /> : <Icon name={HIT_ICON[h.kind]} size="md" />}
            title={<bdi className="line-clamp-2">{h.title}</bdi>}
            description={h.path?.length ? <SectionPath prefix={h.subtitle ? `${h.subtitle}، ` : undefined} path={h.path} /> : h.subtitle}
          />
        ))}
      </List>
    </section>
  );
};
