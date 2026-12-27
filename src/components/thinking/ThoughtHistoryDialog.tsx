/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Facts } from '../shared/Facts';
import { ThoughtPath, openerOf } from '../shared/ThoughtPath';
import type { ContextObject, ThoughtHistoryReport } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { Button, Dialog, Spinner } from '../../ui';
import { dataApi } from '../../services/dataApi';

interface Props {
  item: NoteThinkingItem;
  workspaceId: string;
  sectionName: (nodeId: string) => string;
  onClose: () => void;
  objects: ContextObject[];
  /** opens the item it became, when it is among `objects` (this window closes first) */
  onOpenObject?: (o: ContextObject) => void;
  /** an open thought: a text it had comes back, as an edit like any other */
  onRestore?: (text: string) => Promise<boolean>;
}

/** «تاریخچه» of a thought, open or closed (decisions §۱۲۰): the same steps an item it became shows as its earlier life */
export const ThoughtHistoryDialog: React.FC<Props> = ({ item, workspaceId, sectionName, onClose, onOpenObject, objects, onRestore }) => {
  const [report, setReport] = useState<ThoughtHistoryReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    setReport(null); setFailed(false);
    if (!item.id || !workspaceId) { setFailed(true); return undefined; }
    dataApi.thoughtHistory(workspaceId, item.id).then((r) => { if (live) setReport(r); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [item.id, workspaceId, again]);
  const open = onOpenObject && ((o: ContextObject) => { onClose(); onOpenObject(o); });
  return (
    <Dialog open onClose={onClose} size="md" title="تاریخچهٔ فکر" footer={<Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>}>
      <div className="flex flex-col gap-stack-lg">
        <div className="flex flex-col gap-stack-xs">
          <p dir="auto" className="body whitespace-pre-wrap text-text-default">{report?.thought.text ?? item.text}</p>
          <Facts first={(report?.thought.status ?? item.status) === 'resolved' ? 'بسته' : 'باز'} thought={report ? report.thought.kind : item.kind} sections={[sectionName(item.nodeId)].filter(Boolean)} labels={item.facets} />
        </div>
        {failed ? (
          <div className="flex flex-wrap items-center justify-between gap-inline-sm">
            <p className="body text-text-default">تاریخچه‌اش نیامد.</p>
            <Button variant="secondary" size="sm" iconStart="RefreshCw" onClick={() => setAgain((n) => n + 1)}>دوباره</Button>
          </div>
        ) : !report ? <div className="flex justify-center p-inset-lg"><Spinner size="md" /></div>
          : <ThoughtPath report={report} workspaceId={workspaceId} sectionName={sectionName} opener={openerOf(objects, open)} onRestore={onRestore && report.thought.status === 'open' ? async (text) => { if (await onRestore(text)) onClose(); } : undefined} />}
      </div>
    </Dialog>
  );
};
