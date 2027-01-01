/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { stripAbout } from '../../core/thoughtAbout';
import { thoughtTitle } from '../../core/openDecisions';
import { labelOf } from '../../core/nodeTree';
import { ACTS } from '../../core/itemActions';
import { Button, Dialog, IconButton, Menu, TextBody, formatJalaliDate } from '../../ui';
import { Facts } from '../shared/Facts';
import { ChangeSectionDialog } from '../shared/ChangeSectionDialog';
import { useThoughtMenu } from './useThoughtMenu';
import type { ThoughtActs } from './useThoughtMenu';

/** one thought, opened to read: the same record from Home, search, the list or a section */
export const ThoughtReader: React.FC<{
  item: NoteThinkingItem;
  acts: ThoughtActs;
  onClose: () => void;
  startEdit?: boolean;
}> = ({ item: it, acts, onClose, startEdit }) => {
  const readerActs = { ...acts, onSession: (id: string) => { onClose(); acts.onSession(id); } };
  const { menu, edit, dialogs } = useThoughtMenu(readerActs);
  const [moving, setMoving] = useState(false);
  const started = React.useRef(false);
  React.useEffect(() => {
    if (startEdit && !started.current) { started.current = true; edit(it); }
  }, [startEdit, edit, it]);
  const section = it.nodeId ? labelOf(acts.nodes, it.nodeId, '') : '';
  const status = [
    it.status === 'resolved' ? 'بسته' : 'باز',
    it.kind === 'assumption' && it.workingSince ? 'رویش کار می‌کنم' : '',
    it.reviewBy ? `بازبینی ${formatJalaliDate(it.reviewBy)}` : '',
  ].filter(Boolean);
  return (
    <>
      <Dialog open onClose={onClose} size="lg" title="فکر"
        footer={<div className="flex w-full flex-wrap items-center justify-between gap-inline-sm">
          <Facts className="min-w-space-0 flex-1" thought={it.kind} sections={section ? [section] : []} labels={it.facets} rest={status} />
          <div className="flex flex-wrap items-center gap-inline-xs">
            {!section && it.id && it.status !== 'resolved' && <Button size="sm" variant="secondary" onClick={() => setMoving(true)}>تعیین بخش</Button>}
            {it.id && it.session && it.status !== 'resolved' && <Button size="sm" variant="secondary" iconStart={ACTS.session.icon} onClick={() => readerActs.onSession(it.id!)}>{ACTS.session.label}</Button>}
            {it.status !== 'resolved' && <Button size="sm" variant="secondary" iconStart="Pencil" onClick={() => edit(it)}>ویرایش</Button>}
            {it.id && <Menu label="کارهای بیشتر برای فکر" align="end" trigger={<IconButton icon="Ellipsis" label="کارهای بیشتر برای فکر" size="sm" />} items={menu(it)} />}
          </div>
        </div>}>
        <div data-testid="thought-reader" data-thought-id={it.id} className="flex flex-col gap-stack-md">
          <TextBody text={stripAbout(it.text) || it.text || thoughtTitle(it)} />
        </div>
      </Dialog>
      {moving && it.id && <ChangeSectionDialog nodes={acts.nodes} from={it.nodeId} onClose={() => setMoving(false)} onMove={(nodeId) => acts.onRevise(it, it.text, it.kind, undefined, nodeId)} onCreateSection={acts.onCreateSection} />}
      {dialogs}
    </>
  );
};
