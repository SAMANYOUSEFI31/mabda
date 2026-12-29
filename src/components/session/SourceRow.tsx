/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useId, useMemo, useState } from 'react';
import type { SourceRow as Row } from '../../core/workSession';
import type { VersionText } from '../../core/versionHistory';
import { Button, Icon, IconButton, Markdown, Menu, formatNumber } from '../../ui';
import type { IconName, MenuItem } from '../../ui';
import { SectionPath } from '../../ui/SectionPath';
import { BeforeAfter } from '../shared/BeforeAfter';

const ICON: Record<Row['source']['kind'], IconName> = { object: 'BookOpen', note: 'StickyNote', thought: 'Thought', asset: 'Package' };
const KIND_FA: Record<Row['source']['kind'], string> = { object: 'مبنا', note: 'یادداشت', thought: 'فکر', asset: 'خروجی' };
const STATE_FA: Record<Row['state'], string> = { same: '', changed: 'از آن وقت عوض شده', replaced: 'مورد دیگری جایش را گرفته', away: 'بایگانی شده', gone: '' };

/**
 * One thing beside the thought: its name, what it is, and its text on a tap, right here beside the draft. An item of «مبنا» says the version
 * she has; when it has another one today, the row says so and shows both, and nothing moves until she takes the new one.
 */
export const SourceRow: React.FC<{
  row: Row;
  /** her version's text and today's (an item of «مبنا»), or the one text a note, a thought or an output has */
  had?: Pick<VersionText, 'title' | 'content'>;
  today?: string;
  path: string[];
  onOpen: () => void;
  onRemove: () => void;
  onTakeToday: () => void;
  /** the draft becomes this item's next text, waiting for her yes; absent while there is no draft or the item is not in force */
  onPropose?: () => void;
}> = ({ row, had, today, path, onOpen, onRemove, onTakeToday, onPropose }) => {
  const { source, state, nowVersion } = row;
  const [open, setOpen] = useState(false);
  const id = useId();
  const title = row.title ?? (source.kind === 'object' ? 'موردی که دیگر در مبنا نیست' : `${KIND_FA[source.kind]}ی که دیگر نیست`);
  const said = useMemo(() => [KIND_FA[source.kind], source.kind === 'object' && row.state !== 'gone' ? `نسخهٔ ${formatNumber(source.version!)}` : '', STATE_FA[state]].filter(Boolean).join('، '), [source, state, row.state]);
  const more: MenuItem[] = [
    ...(state === 'gone' ? [] : [{ label: 'باز کردن', icon: 'BookOpen' as const, onSelect: onOpen }]),
    ...(onPropose ? [{ label: 'پیشنهاد متن تازه…', icon: 'Pencil' as const, onSelect: onPropose }] : []),
    { label: 'برداشتن از نشست', icon: 'X', onSelect: onRemove },
  ];
  return (
    <li className="flex flex-col gap-stack-sm border-b border-border-subtle py-stack-sm last:border-b-0" data-testid="session-source" data-state={state}>
      <div className="flex items-start gap-inline-sm">
        <span className="mb-lead body text-icon-subtle"><Icon name={ICON[source.kind]} size="md" /></span>
        <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
          <span className={`body ${state === 'gone' ? 'text-text-subtle' : 'text-text-default'}`}><bdi className="line-clamp-2">{title}</bdi></span>
          <span className="body-sm text-text-subtle">{path.length ? <SectionPath prefix={`${said}، `} path={path} /> : said}</span>
        </div>
        <span className="mb-lead body flex">
        {state === 'gone'
          ? <IconButton icon="X" size="sm" variant="ghost" label={`برداشتن از نشست: ${title}`} onClick={onRemove} />
          : <>
            <IconButton icon={open ? 'ChevronUp' : 'ChevronDown'} size="sm" variant="ghost" label={`متن ${title}`} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((v) => !v)} />
            <Menu label={`کارهای ${title}`} align="end" trigger={<IconButton icon="Ellipsis" size="sm" label={`کارهای ${title}`} />} items={more} />
          </>}
        </span>
      </div>
      {open && state !== 'gone' && (
        <div id={id} className="flex max-h-overlay-sm flex-col gap-stack-sm overflow-y-auto rounded-control-sm bg-surface-sunken p-inset-md" tabIndex={0} role="group" aria-label={`متن ${title}`}>
          {state === 'changed' && had && today !== undefined
            ? <BeforeAfter before={had.content} after={today} labels={[`نسخهٔ ${formatNumber(source.version!)}، در این نشست`, `نسخهٔ ${formatNumber(nowVersion!)}، امروز`]} />
            : <>
              {/* the text of an early version is not always kept: then today's is shown, and said to be today's */}
              {state === 'changed' && !had && <p className="body-sm text-text-subtle">متن نسخهٔ {formatNumber(source.version!)} در تاریخچه نیست؛ این متن امروز است.</p>}
              <Markdown>{had?.content || today || 'متنی ندارد.'}</Markdown>
            </>}
        </div>
      )}
      {state === 'changed' && <div><Button size="sm" variant="secondary" iconStart="RefreshCw" onClick={onTakeToday}>گرفتن نسخهٔ {formatNumber(nowVersion!)}</Button></div>}
    </li>
  );
};
