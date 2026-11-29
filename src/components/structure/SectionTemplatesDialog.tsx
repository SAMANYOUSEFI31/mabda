/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TreeNode } from '../../types';
import React, { useState } from 'react';
import { Button, Dialog, formatNumber } from '../../ui';
import { MyTemplates } from './MyTemplates';

interface Props {
  open: boolean;
  samplesCount: number;
  onClose: () => void;
  onRemoveAll: () => Promise<void>;
  /** «قالب‌های من» (sections saved as templates) */
  templates: { workspaceId: string; nodes: TreeNode[]; onApply: (templateId: string, parentId?: string) => Promise<void> };
}

/**
 * «قالب‌های بخش» (decisions §۵۹): what is left in a space that already has its tree. A section she saved as a template comes in UNDER A
 * SECTION SHE PICKS (NodePicker), never guessed. The tree a space starts with is chosen when the space is made, not here; the old
 * «اسکلت شروع» poured a kind of business's examples into whatever tree was there (into the first root of a personal space).
 */
export const SectionTemplatesDialog: React.FC<Props> = ({ open, samplesCount, onClose, onRemoveAll, templates }) => {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} size="md" title="قالب‌های بخش" description="بخشی که ذخیره کرده‌ای، با زیربخش‌ها و نمونه‌هایش، زیر بخشی که خودت انتخاب می‌کنی می‌آید." footer={<Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>}>
      <div className="flex flex-col gap-stack-md">
        <MyTemplates open={open} workspaceId={templates.workspaceId} nodes={templates.nodes} onApplyTemplate={templates.onApply} />
        {/* grey examples a template brought: they are not knowledge, so they go all at once and nothing is archived */}
        {samplesCount > 0 && <div><Button variant="ghost" iconStart="Trash2" loading={busy} onClick={async () => { setBusy(true); try { await onRemoveAll(); } finally { setBusy(false); } }}>حذف همهٔ نمونه‌های خاکستری ({formatNumber(samplesCount)})</Button></div>}
      </div>
    </Dialog>
  );
};
