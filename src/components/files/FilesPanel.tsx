/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { defaultNodeId , labelOf } from '../../core/nodeTree';
import React, { useRef, useState } from 'react';
import type { StoredFile, TreeNode } from '../../types';
import type { FileChargeInfo, FileQuotaInfo } from '../../types/state';
import { NodePickerField } from '../structure/NodePicker';
import { useAiStatus } from '../../services/aiStatus';
import { DangerDialog } from '../shared/Removal';
import { Alert, Badge, Button, Card, EmptyState, IconButton, Progress, formatNumber } from '../../ui';
import { Facts } from '../shared/Facts';

interface Props {
  files: StoredFile[];
  nodes: TreeNode[];
  quota: FileQuotaInfo | null;
  onUpload: (file: File, nodeId: string) => Promise<{ file: StoredFile; charge: FileChargeInfo; policy: 'ok' | 'blocked' } | undefined>;
  onProcess: (fileId: string) => Promise<void>;
  onDelete: (fileId: string) => Promise<void>;
  /** the whole kept text; undefined when it could not be read (the reason is already on screen) */
  onRead: (fileId: string) => Promise<string | undefined>;
  /** a file with no section gets one (NEW-05) */
  onMove: (fileId: string, nodeId: string) => Promise<void>;
}

const STATUS: Record<StoredFile['status'], { label: string; intent: 'neutral' | 'info' | 'success' | 'danger' }> = {
  uploaded: { label: 'در انتظار پردازش', intent: 'neutral' },
  processing: { label: 'در حال پردازش', intent: 'info' },
  ready: { label: 'آماده', intent: 'success' },
  failed: { label: 'ناموفق', intent: 'danger' },
};

/** the stored line of an imported document, said for the screen: her digits, and without «the text is kept here», which the button beside it says by opening it (no stored row is rewritten) */
const fileSummary = (s: string) => s.replace(/^(سند وارد‌شده؛ )(\d+)/, (_, said: string, n: string) => said + formatNumber(Number(n))).replace(' متن کامل اینجا نگه داشته می‌شود.', '');

const kb = (n: number) => (n >= 1024 * 1024 ? `${formatNumber(Math.round((n / 1024 / 1024) * 10) / 10)} مگابایت` : `${formatNumber(Math.max(1, Math.round(n / 1024)))} کیلوبایت`);

/** Upload txt / md / pdf / docx (≤ 25MB). Processed once on the cheap tier: summary, Proposed objects, ~800-token chunks. */
export const FilesPanel: React.FC<Props> = ({ files, nodes, quota, onUpload, onProcess, onDelete, onRead, onMove }) => {
  const ai = useAiStatus();
  const managed = ai.managedEnabled;
  const [blocked, setBlocked] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [pendingDelete, setPendingDelete] = useState<StoredFile | null>(null);
  const [nodeId, setNodeId] = useState(() => defaultNodeId(nodes));
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; text: string } | null>(null);
  const read = (id: string) => (open?.id === id ? Promise.resolve(setOpen(null)) : run(id, async () => { const text = await onRead(id); if (text !== undefined) setOpen({ id, text }); }));
  const nodeLabel = (id?: string) => (id ? labelOf(nodes, id) || undefined : undefined);

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    try { await fn(); } finally { setBusy(null); }
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (input.current) input.current.value = '';
    await run('upload', async () => {
      const r = await onUpload(f, nodeId);
      if (!r) return;
      setBlocked(null);
      if (!managed) return; // processing is Mabda's own AI: frozen with MABDA_MANAGED_AI off, the file is only stored
      if (r.policy === 'blocked') setBlocked(`«${r.file.name}» از سهمیهٔ ماهانهٔ پردازش فایل بیشتر است؛ ماه بعد ادامه بده.`);
      else await run(r.file.id, () => onProcess(r.file.id));
    });
  };

  const used = quota?.used ?? 0;
  const total = quota?.quota ?? 0;

  return (
    <Card panel className="flex flex-col gap-stack-md">
      <div className="flex flex-col justify-between gap-inline-md sm:flex-row sm:items-start">
        <div className="flex flex-col gap-stack-xs">
          <p className="body-sm text-text-subtle">
            {managed ? 'txt، md، pdf و docx تا ۲۵ مگابایت. هر فایل یک‌بار پردازش می‌شود (خلاصه، دانش پیشنهادی، قطعه‌ها) و فقط قطعه‌های مرتبط با پرسش به مدل می‌رسند.' : 'فایل‌هایی که پیش‌تر گذاشته‌ای. متن یک فایل را از «افزودن › وارد کردن» بیاور.'}
          </p>
        </div>
        {/* keeping a file is offered only while Mabda's own AI can read it (frozen, MABDA_MANAGED_AI): until then a kept file shows
            nothing but its name, so the list stays for the files she already has and the upload is not offered (same rule as «افزودن») */}
        {managed && <div className="flex flex-col gap-inline-sm sm:flex-row sm:items-end">
          <div className="sm:w-overlay-xs">
            <NodePickerField label="محل در درخت" nodes={nodes} value={nodeId} onChange={setNodeId} />
          </div>
          <input ref={input} type="file" accept=".txt,.md,.pdf,.docx" className="sr-only" aria-label="انتخاب فایل" tabIndex={-1} onChange={(e) => void pick(e.target.files?.[0])} />
          <Button variant="secondary" iconStart="Upload" loading={busy === 'upload'} onClick={() => input.current?.click()}>بارگذاری فایل</Button>
        </div>}
      </div>

      {blocked && <Alert intent="warning" title="سهمیهٔ فایل پر است">{blocked}</Alert>}

      {managed && quota && (
        <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
          <Progress value={Math.min(used, total)} max={total} label="سهمیهٔ پردازش فایل این ماه" showValue={false} intent={used >= total ? 'warning' : 'neutral'} />
          <span className="body-sm text-text-subtle">
            {formatNumber(used)} از {formatNumber(total)} توکن مصرف شده است. سهمیه هر ماه تازه می‌شود.
          </span>
        </div>
      )}

      {files.length === 0 ? (
        // the upload button is right above; an empty file list is one quiet line, not a third empty state on the page
        <p className="body-sm text-text-subtle">هنوز فایلی نگذاشته‌ای.</p>
      ) : (
        <ul className="flex flex-col gap-stack-sm" aria-label="فایل‌های بارگذاری‌شده">
          {files.map((f) => (
            <li key={f.id} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-raised p-inset-md">
              <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                <div className="flex min-w-space-0 flex-wrap items-center gap-inline-sm">
                  <span className="label text-text-default">{f.name}</span>
                  {managed && <Badge icon={false}>{STATUS[f.status].label}</Badge>}
                  <Facts sections={nodeLabel(f.nodeId) ? [nodeLabel(f.nodeId)!] : []} rest={[kb(f.sizeBytes), managed && `حدود ${formatNumber(f.tokens)} توکن${f.chunkCount ? `، ${formatNumber(f.chunkCount)} قطعه` : ''}`]} />
                </div>
                <div className="flex items-center gap-inline-xs">
                  {managed && (f.status === 'uploaded' || f.status === 'failed') && (
                    <Button size="sm" variant="secondary" iconStart="ScanText" loading={busy === f.id} onClick={() => run(f.id, () => onProcess(f.id))}>
                      {f.status === 'failed' ? 'دوباره' : 'پردازش'}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" iconStart="BookOpenText" aria-expanded={open?.id === f.id} loading={busy === f.id} onClick={() => void read(f.id)}>{open?.id === f.id ? 'بستن متن' : 'خواندن متن'}</Button>
                  <IconButton icon="Trash2" label={`حذف ${f.name}`} size="sm" onClick={() => setPendingDelete(f)} />
                </div>
              </div>
              {!nodeLabel(f.nodeId) && (
                // a file with no living section is not in any section's list: it says so here and gets one in one step (NEW-05)
                <div className="flex flex-wrap items-end gap-inline-sm">
                  <NodePickerField label="این فایل در هیچ بخشی نیست؛ بگذارش در" placeholder="یک بخش انتخاب کن" nodes={nodes} value="" disabled={busy === f.id} onChange={(to) => { if (to) void run(f.id, () => onMove(f.id, to)); }} />
                </div>
              )}
              {f.summary && <p className="body-sm whitespace-pre-wrap text-text-default">{fileSummary(f.summary)}</p>}
              {open?.id === f.id && <p className="body whitespace-pre-wrap border-t border-border-subtle pt-stack-sm text-text-default" data-testid="file-text">{open.text}</p>}
              {f.error && <Alert intent="danger">{f.error}</Alert>}
            </li>
          ))}
        </ul>
      )}

      <DangerDialog
        open={!!pendingDelete} onClose={() => setPendingDelete(null)} title={`حذف «${pendingDelete?.name ?? ''}»`}
        description="فایل پاک می‌شود و برنمی‌گردد، ولی موردهایی که از آن ساخته‌ای می‌مانند. اگر باز لازم شد، دوباره بارگذاری‌اش کن."
        confirmLabel="حذف فایل"
        onConfirm={async () => { const f = pendingDelete; if (!f) return; setPendingDelete(null); await run(f.id, () => onDelete(f.id)); }}
      />
    </Card>
  );
};
