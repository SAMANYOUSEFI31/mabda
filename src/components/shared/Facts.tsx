/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Icon, cx, thinkingIcon, thinkingLabel, typeMeta } from '../../ui';
import type { IconName } from '../../ui';
import { kindWord } from '../../core/kinds';
import type { ContextType, ThoughtKind } from '../../types';
import { listNames } from '../../core/said';
import { Names } from './Names';

interface Props {
  /** what sort it is: an item's type, or a thought's kind (`null`: a thought with none, «فکر», where thoughts stand among other things; left out in
      the list of thoughts, where every row is one) */
  type?: ContextType;
  thought?: ThoughtKind | null;
  /** the section(s) it belongs to, by name */
  sections?: string[];
  /** it belongs to the whole space */
  whole?: boolean;
  labels?: string[];
  /** said before everything else: the exception it is in («قدیمی») */
  first?: React.ReactNode;
  /** what says by itself what it is: a date, a version, a source. An empty one is left out */
  rest?: React.ReactNode[];
  className?: string;
}

const Fact: React.FC<{ icon?: IconName; name?: string; testId?: string; children: React.ReactNode }> = ({ icon, name, testId, children }) => (
  <span className="mb-fact inline-flex min-w-space-0 items-start gap-inline-xs" data-testid={testId}>
    {icon && <span className="mb-lead text-icon-subtle"><Icon name={icon} size="xs" /></span>}
    <span className="min-w-space-0">{name && <span className="sr-only">{name}: </span>}{children}</span>
  </span>
);

/**
 * The facts beside an item, one shape for the whole product (decisions §۱۰۷): kind, section, label, then the rest, always in this order.
 * A section and a label are her own words, so the words cannot say which is which: a small sign does (folder, tag). A date or a version
 * says it by itself and has none; a hairline between every two keeps them from reading as one sentence. Never a pill: here a pill is something to press or to take away (a filter, a label being edited).
 */
/** nothing to say = no line at all: a thought with no kind and no section is its own words (§۱۲۵) */
const said = (r: React.ReactNode) => !(r === null || r === undefined || r === false || r === '');
export const Facts: React.FC<Props> = ({ type, thought, sections = [], whole, labels = [], first, rest = [], className }) => !(first || type || thought !== undefined || whole || sections.length || labels.length || rest.some(said)) ? null : (
  <span className={cx('mb-facts body-sm block text-text-subtle', className)} data-testid="facts"><span className="mb-facts__line">
    {first && <Fact>{first}</Fact>}
    {type && <Fact icon={typeMeta(type).icon} name="نوع">{kindWord(type)}</Fact>}
    {thought !== undefined && <Fact icon={thinkingIcon(thought)} name="نوع">{thinkingLabel(thought)}</Fact>}
    {(whole || sections.length > 0) && <Fact icon="FolderTree" name="بخش" testId="fact-section">{whole ? 'کل فضا' : <Names list first={2} names={sections} />}</Fact>}
    {labels.length > 0 && <Fact icon="TagIcon" name="برچسب" testId="fact-label">{listNames(labels)}</Fact>}
    {rest.map((r, i) => (said(r) ? <Fact key={i}>{r}</Fact> : null))}
  </span></span>
);
