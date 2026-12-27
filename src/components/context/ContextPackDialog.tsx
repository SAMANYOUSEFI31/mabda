/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { track } from '../../services/usage';
import React, { useEffect, useState } from 'react';
import type { PackInfo } from '../../types/state';
import { dataApi, DataApiError } from '../../services/dataApi';
import { ClosedSection } from '../shared/ClosedSection';
import { copyText } from '../../services/clipboard';
import { Alert, Badge, Button, Dialog, Spinner, Textarea, formatNumber, useToast, Caution, wordCount } from '../../ui';

export interface PackTarget { specId?: string; deliverableId?: string; title: string }

interface Props {
  workspaceId: string;
  target: PackTarget | null;
  onClose: () => void;
  onOpenImport: () => void;
}

/** «کپی برای استفاده در هر ابزار»: compact Markdown for any outside tool (even a free chat). The size is shown before copying. */
export const ContextPackDialog: React.FC<Props> = ({ workspaceId, target, onClose, onOpenImport }) => {
  const toast = useToast();
  const [pack, setPack] = useState<PackInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setPack(null); setError(null); setCopied(false);
    dataApi.createPack(workspaceId, { specId: target.specId, deliverableId: target.deliverableId })
      .then((p) => { if (live) setPack(p); })
      .catch((e) => { if (live) setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); });
    return () => { live = false; };
  }, [target, workspaceId]);

  const copy = async () => {
    if (!pack) return;
    if (!(await copyText(pack.markdown))) { toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن.' }); return; }
    setCopied(true);
    track('action.pack-copy');
    toast.show({ intent: 'success', message: 'بستهٔ دانش کپی شد؛ در هر ابزاری که می‌خواهی بچسبانش.' });
  };

  return (
    <Dialog
      open={!!target}
      onClose={onClose}
      size="lg"
      title={`کپی دانش — ${target?.title ?? ''}`}
      description="متنی کوتاه با مبنایت، جاهای خالی و خط قرمزها، و شکل جوابی که می‌خواهی."
      footer={
        <>
          <Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>
          <Button variant={copied ? 'primary' : 'secondary'} iconStart="FolderInput" onClick={() => { onClose(); onOpenImport(); }}>وارد کردن متن</Button>
          <Button variant={copied ? 'secondary' : 'primary'} iconStart={copied ? 'Check' : 'Copy'} disabled={!pack} onClick={copy}>{copied ? 'کپی شد' : 'کپی'}</Button>
        </>
      }
    >
      {error ? <Alert intent="danger">{error}</Alert> : !pack ? (
        <div className="flex items-center gap-inline-sm text-text-subtle"><Spinner label="در حال ساخت بسته" /><span className="body">در حال ساخت بسته…</span></div>
      ) : (
        <div className="flex flex-col gap-stack-md">
          <div className="flex flex-wrap items-center gap-inline-sm">
            <Badge intent="neutral" icon="Hash">{formatNumber(wordCount(pack.markdown))} واژه</Badge>
            <Badge intent="neutral" icon={false}>{formatNumber(pack.chars)} نویسه</Badge>
            <Badge icon={false}>{formatNumber(pack.counts.confirmed)} مورد</Badge>
            {pack.counts.proposed > 0 && <Caution>{formatNumber(pack.counts.proposed)} پیشنهادی (تأییدنشده)</Caution>}
            {pack.counts.gaps > 0 && <Caution>{formatNumber(pack.counts.gaps)} جای خالی</Caution>}
            {pack.counts.guardrails > 0 && <Badge intent="neutral" icon={false}>{formatNumber(pack.counts.guardrails)} خط قرمز</Badge>}
          </div>
          {/* what is in it reads first; the text written for the other tool is one tap away, as in the request and the saved packs (§۹۳) */}
          <ClosedSection title="متن دقیقی که کپی می‌شود">
            <Textarea label="متن بسته (فقط‌خواندنی)" rows={12} readOnly value={pack.markdown} className="code bidi-plain" />
          </ClosedSection>
          <p className="caption text-text-subtle">جواب ابزار را که برگرداندی، معلوم می‌ماند از همین بسته ساخته شده.</p>
        </div>
      )}
    </Dialog>
  );
};
