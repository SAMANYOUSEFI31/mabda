/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import type { ContextObject } from '../../types';
import { dataApi, DataApiError } from '../../services/dataApi';
import { DocumentImportDialog } from './DocumentImportDialog';
import { TextBody, Alert, Badge, Button, Dialog, Select, Textarea, TypeBadge, formatNumber, useToast, Caution } from '../../ui';
import { copyText } from '../../services/clipboard';

const SOURCES = ['ChatGPT', 'Claude', 'Gemini', 'ابزار دیگر'];

/** Ask the other AI for what it remembers about you — the user copies this prompt there and pastes the answer back here. */
const EXPORT_PROMPT = 'هر چیزی که تا حالا دربارهٔ من یاد گرفته‌ای را به‌صورت فهرست مرتب بنویس: کسب‌وکار، مخاطب، محصول و قیمت، لحن، تصمیم‌ها و خط قرمزها. فقط چیزهایی که واقعاً می‌دانی؛ حدس نزن.';

interface Props {
  open: boolean;
  /** which door opened it: raw document notes vs managed-AI memory import */
  initialMode?: 'document' | 'memory';
  workspaceId: string;
  onClose: () => void;
  /** a document was saved as notes (the page reloads what it shows) */
  onDocumentImported?: () => void;
  /** «دیدن یادداشت‌ها» after a document import: the section its notes went to, with the notes shown */
  onShowNotes?: (nodeId: string) => void;
  /** «مرور پیشنهادها» after memory import when outside «فکر» */
  onOpenThinking?: () => void;
  /** objects created (already Proposed on the server) */
  onImported: (created: ContextObject[], ledger: import('../../types').LedgerEntry[]) => void;
}

/** Import the memory of ChatGPT / Claude / any text: it becomes PROPOSED objects (Imported), each with the passage it came from. */
export const MemoryImportDialog: React.FC<Props> = (props) => (props.open ? <Entry {...props} /> : null);

/** two ways in, one dialog: your own document (pasted or a file; preview, then notes) or the memory of another tool (suggestions). */
const Entry: React.FC<Props> = (props) => {
  const [mode, setMode] = useState<'document' | 'memory'>(props.initialMode ?? 'document');
  return mode === 'document'
    ? <DocumentImportDialog workspaceId={props.workspaceId} onClose={props.onClose} onImported={() => props.onDocumentImported?.()} onShowNotes={props.onShowNotes} onSwitch={() => setMode('memory')} />
    : <Importer {...props} onSwitch={() => setMode('document')} />;
};

const Importer: React.FC<Props & { onSwitch: () => void }> = ({ workspaceId, onClose, onImported, onOpenThinking, onSwitch }) => {
  const toast = useToast();
  const [text, setText] = useState('');
  const [source, setSource] = useState(SOURCES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: ContextObject[]; found: number; skipped: number; truncated: boolean } | null>(null);

  const run = async () => {
    setBusy(true); setError(null);
    try {
      const r = await dataApi.importMemory(workspaceId, { text, sourceLabel: source });
      setResult(r);
      onImported(r.created, r.ledger);
    } catch (e) { setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); } finally { setBusy(false); }
  };

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      dirty={!result && Boolean(text.trim())}
      size="lg"
      title="وارد کردن حافظه از ابزار دیگر"
      description="حافظهٔ ChatGPT یا Claude (یا هر متنی که داری) را بچسبان تا به پیشنهاد تبدیل شود؛ تا تأییدشان نکنی، در مبنا نیستند."
      footer={result
        ? result.created.length > 0 && onOpenThinking
          ? <><Button variant="ghost" onClick={onClose}>بستن</Button><Button variant="primary" iconEnd="ChevronLeft" onClick={() => { onClose(); onOpenThinking(); }}>مرور پیشنهادها</Button></>
          : <><Button variant="ghost" onClick={() => setResult(null)}>ویرایش متن</Button><Button variant="primary" onClick={onClose}>بستن</Button></>
        : <><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>بستن</Button><Button variant="ghost" disabled={busy} onClick={onSwitch}>سند به یادداشت‌ها</Button><Button variant="primary" iconStart="FolderInput" loading={busy} disabled={!text.trim()} onClick={run}>پیدا کردن پیشنهادها</Button></>}
    >
      <div className="flex flex-col gap-stack-lg">
        <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
          <span className="label text-text-default">متن آماده برای گرفتن حافظه</span>
          <p className="body-sm text-text-subtle">{EXPORT_PROMPT}</p>
          <div><Button size="sm" variant="secondary" iconStart="Copy" onClick={async () => { toast.show((await copyText(EXPORT_PROMPT)) ? { intent: 'success', message: 'کپی شد؛ در آن ابزار بفرستش و جواب را این‌جا بچسبان.' } : { intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن، یا دوباره بزن.' }); }}>کپی متن</Button></div>
        </div>
        <Select label="این حافظه از کجاست؟" value={source} onChange={(e) => { setSource(e.target.value); if (result) setResult(null); }} options={SOURCES.map((s) => ({ value: s, label: s }))} />
        <Textarea label="حافظه یا متن" rows={8} value={text} onChange={(e) => { setText(e.target.value); if (result) setResult(null); }} />
        {error && <Alert intent="danger" action={<Button size="sm" variant="secondary" iconStart="RefreshCw" onClick={run}>دوباره</Button>}>{error}</Alert>}

        {result && (
          <div className="flex flex-col gap-stack-md">
            <div className="flex flex-wrap items-center gap-inline-sm">
              <Badge icon={false}>{formatNumber(result.created.length)} پیشنهاد در صندوق</Badge>
              {result.skipped > 0 && <Caution>{formatNumber(result.skipped)} مورد به‌خاطر سقف موردهای این فضا ثبت نشد</Caution>}
              {result.truncated && <Caution>فقط بخش ابتدایی متن خوانده شد</Caution>}
            </div>
            {result.created.length === 0 && <p className="body text-text-subtle">در این متن چیزی پیدا نشد.</p>}
            {result.created.map((o) => (
              <div key={o.id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
                <span className="flex flex-wrap items-center gap-inline-sm"><TypeBadge value={o.type} /><span className="label text-text-default">{o.title}</span></span>
                <TextBody text={o.content} />
                {o.source?.quote ? <p className="body-sm text-text-subtle">نقل از متن: «{o.source.quote}»</p> : <p className="body-sm text-text-subtle">نقل مستقیمی برای این مورد پیدا نشد.</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
};
