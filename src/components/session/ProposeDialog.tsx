/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject } from '../../types';
import { Alert, Button, Dialog, TextField } from '../../ui';
import { BeforeAfter } from '../shared/BeforeAfter';

/** the draft as the next text of an item she worked with (decisions §۱۸۰): it waits as a proposal, and only her yes there changes the item */
export const ProposeDialog: React.FC<{ item: ContextObject; draft: string; onClose: () => void; onSend: (reason: string) => Promise<boolean> }> = ({ item, draft, onClose, onSend }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => { setBusy(true); try { if (await onSend(reason.trim())) onClose(); } finally { setBusy(false); } };
  return (
    <Dialog open onClose={busy ? undefined : onClose} size="lg" activityKey="session_propose" title="پیشنهاد متن تازه" description={`برای «${item.title}». متن امروزش می‌ماند تا وقتی خودت پیشنهاد را تأیید کنی.`} dirty={!!reason.trim()}
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} onClick={() => void send()}>ثبت پیشنهاد</Button></>}>
      <div className="flex flex-col gap-stack-lg">
        {item.draft && <Alert intent="warning">این مورد همین حالا یک پیشنهاد منتظر دارد؛ این یکی جایش را می‌گیرد.</Alert>}
        <BeforeAfter before={item.content} after={draft} labels={['متن امروز', 'پیش‌نویس تو']} />
        <TextField label="چرا؟ (اختیاری)" personal value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Dialog>
  );
};
