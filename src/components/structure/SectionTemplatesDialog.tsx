/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TreeNode } from '../../types';
import React, { useState } from 'react';
import { Button, Checkbox, Dialog, RadioGroup, SegmentedControl, formatNumber } from '../../ui';
import type { WorkspacePurpose } from '../../core/specs';
import { asSection, templatesFor } from '../../core/spaceTemplates';
import { TreePreview } from '../workspace/SpaceStartFields';
import { NodePickerField } from './NodePicker';
import { MyTemplates, TOP_PLACE } from './MyTemplates';

interface Props {
  open: boolean;
  samplesCount: number;
  onClose: () => void;
  onRemoveAll: () => Promise<void>;
  templates: {
    workspaceId: string; nodes: TreeNode[]; purpose?: WorkspacePurpose;
    /** «قالب‌های من» (sections saved as templates) */
    onApply: (templateId: string, parentId?: string) => Promise<void>;
    /** a ready template (one a space can start from), as one section */
    onApplyReady: (templateId: string, parentId: string | undefined, withSamples: boolean) => Promise<void>;
  };
}

/**
 * «قالب‌های بخش» (decisions §۵۹ب): adding to a space that already has its tree. One question first, «کجا بیاید؟» (a new top section
 * by default, or under any section, NodePicker), then what: a ready template of any kind (a shop branch into a personal space) with
 * the tree it makes and, if she asks, its grey examples; or a section she saved herself. A ready template comes as ONE section.
 */
export const SectionTemplatesDialog: React.FC<Props> = ({ open, samplesCount, onClose, onRemoveAll, templates }) => {
  const [busy, setBusy] = useState(false);
  const [place, setPlace] = useState('');
  const [kind, setKind] = useState<Exclude<WorkspacePurpose, 'other'>>(templates.purpose && templates.purpose !== 'other' ? templates.purpose : 'personal');
  const options = templatesFor(kind).filter((t) => t.id !== 'blank');
  const [templateId, setTemplateId] = useState(options[0].id);
  const chosen = options.find((t) => t.id === templateId) ?? options[0];
  const [withSamples, setWithSamples] = useState(false);
  const [adding, setAdding] = useState(false);
  const pickKind = (k: typeof kind) => { setKind(k); setTemplateId(templatesFor(k)[0].id); setWithSamples(false); };
  return (
    <Dialog open={open} onClose={onClose} size="lg" activityKey="section_templates" title="قالب‌های بخش" description="یک شاخهٔ آماده یا بخشی که خودت ذخیره کرده‌ای، هر جا که بخواهی." footer={<Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>}>
      <div className="flex flex-col gap-stack-lg">
        <NodePickerField label="کجا بیاید؟" nodes={templates.nodes} value={place} onChange={setPlace} extra={[TOP_PLACE]} />
        <section className="flex flex-col gap-stack-sm" aria-label="قالب‌های آماده">
          <h3 className="label text-text-default">قالب‌های آماده</h3>
          <SegmentedControl label="قالب‌های آماده برای" fullWidth value={kind} onChange={(id) => pickKind(id as typeof kind)} items={[{ id: 'personal', label: 'شخصی' }, { id: 'work', label: 'کسب‌وکار' }, { id: 'project', label: 'پروژه' }]} />
          <div className="grid gap-stack-md sm:grid-cols-2">
            <RadioGroup
              legend="قالب" value={chosen.id} onChange={(id) => { setTemplateId(id); setWithSamples(false); }}
              options={options.map((t) => ({ value: t.id, label: <span className="flex flex-col"><span>{t.title}</span><span className="mb-radio__desc body-sm text-text-subtle">{t.description}</span></span> }))}
            />
            <div className="flex flex-col gap-stack-md">
              <TreePreview t={asSection(chosen)} compact={false} />
              {chosen.samples.length > 0 && <Checkbox checked={withSamples} onChange={(e) => setWithSamples(e.target.checked)} label={`با ${formatNumber(chosen.samples.length)} نمونهٔ خاکستری`} hint="مثال‌اند، نه مبنای تو." />}
              <div><Button variant="primary" iconStart="Plus" loading={adding} onClick={async () => { setAdding(true); try { await templates.onApplyReady(chosen.id, place || undefined, withSamples); } finally { setAdding(false); } }}>افزودن «{chosen.title}»</Button></div>
            </div>
          </div>
        </section>
        <MyTemplates open={open} workspaceId={templates.workspaceId} nodes={templates.nodes} onApplyTemplate={templates.onApply} place={place} />
        {/* grey examples a template brought: they are not knowledge, so they go all at once and nothing is archived */}
        {samplesCount > 0 && <div><Button variant="ghost" iconStart="Trash2" loading={busy} onClick={async () => { setBusy(true); try { await onRemoveAll(); } finally { setBusy(false); } }}>حذف نمونه‌ها ({formatNumber(samplesCount)})</Button></div>}
      </div>
    </Dialog>
  );
};
