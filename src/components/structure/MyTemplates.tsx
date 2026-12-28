/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «قالب‌های من»: a section saved as a template («ذخیره به‌عنوان قالب») and brought into a space again. It lived in the workstream
 * library; that library is not a place any more (docs/current/product/product-scope.md), so it is the heart of «قالب‌های بخش» (decisions §۵۹), the way to add a
 * tree. A saved workstream template stays stored (the workshop is frozen, not deleted) and is listed only where `kinds` asks.
 */

import type { TreeNode } from '../../types';
import React, { useEffect, useState } from 'react';
import { dataApi } from '../../services/dataApi';
import { Alert, Badge, Button, useToast } from '../../ui';
import { NodePickerField } from './NodePicker';

interface Props {
  open: boolean;
  workspaceId: string;
  nodes: TreeNode[];
  onApplyTemplate: (templateId: string, parentId?: string) => Promise<void>;
  kinds?: Array<'node' | 'workstream'>;
  /** where a section template goes, when the dialog asks it once for every template (unset: its own picker). '' = a new top section */
  place?: string;
}

/** the place «a new top section» in a picker of where a template goes */
export const TOP_PLACE = { value: '', label: 'بخش اصلی تازه (سطح اول)' };

export const MyTemplates: React.FC<Props> = ({ open, workspaceId, nodes, onApplyTemplate, kinds = ['node'], place }) => {
  const [templates, setTemplates] = useState<Array<{ id: string; kind: 'node' | 'workstream'; name: string }>>([]);
  const [parent, setParent] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const [failed, setFailed] = useState(false);
  const load = () => { setFailed(false); dataApi.listTemplates().then((r) => setTemplates(r.templates)).catch(() => setFailed(true)); };
  useEffect(() => { if (open) load(); }, [open]);
  const shown = templates.filter((t) => kinds.includes(t.kind));
  return (
    <section className="flex flex-col gap-stack-sm" aria-label="قالب‌های من">
      <h3 className="label text-text-default">قالب‌های من</h3>
      {failed ? <Alert intent="warning" action={<Button size="sm" variant="secondary" onClick={load}>دوباره</Button>}>قالب‌هایت خوانده نشد.</Alert> : shown.length === 0 ? <p className="body-sm text-text-subtle">قالبی نداری؛ از منوی هر بخش «ذخیره به‌عنوان قالب» را بزن.</p> : (
        <>
          {/* a new top section by default: a template is not «about me» because «دربارهٔ من» happens to be the first section */}
          {place === undefined && shown.some((t) => t.kind === 'node') && <NodePickerField label="کجا بیاید؟" nodes={nodes} value={parent} onChange={setParent} extra={[TOP_PLACE]} />}
          {shown.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-default p-inset-lg">
              <span className="label text-text-default">{t.name}{kinds.length > 1 && <> <Badge intent="neutral" icon={false}>{t.kind === 'node' ? 'بخش' : 'جریان کار'}</Badge></>}</span>
              <span className="flex gap-inline-xs">
                <Button size="sm" variant="secondary" iconStart="Plus" aria-label={`افزودن به این فضا: ${t.name}`} loading={busy === t.id} onClick={async () => { setBusy(t.id); try { await onApplyTemplate(t.id, (place ?? parent) || undefined); } finally { setBusy(null); } }}>افزودن</Button>
                <Button size="sm" variant="ghost" iconStart="Trash2" aria-label={`حذف قالب ${t.name}`} onClick={async () => { const r = await dataApi.deleteTemplate(t.id); setTemplates((l) => l.filter((x) => x.id !== t.id)); const gone = r.template; toast.show({ intent: 'success', message: `قالب «${t.name}» حذف شد.`, duration: 10000, ...(gone ? { action: { label: 'واگرد', onClick: () => { void dataApi.restoreTemplate(workspaceId, gone).then(() => dataApi.listTemplates()).then((x) => setTemplates(x.templates)); } } } : {}) }); }}>حذف</Button>
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
};
