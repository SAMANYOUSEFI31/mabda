/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ContextDraft, ContextObject } from '../../types';
import { dataApi } from '../../services/dataApi';
import { formatNumber } from '../../ui';
import { resolveNodeId } from '../../core/nodeTree';
import type { AppCoreScope } from '../shell/useAppCore';

export type StartersScope = ReturnType<typeof useStarters>;

export function useStarters(p: AppCoreScope) {
  const { attempt, nodes, patch, setTemplateDraft, templateDraft, toast, wid } = p;
  // ── section templates and their grey examples ──
  const handleDeleteSamples = async (nodeIds?: string[]) => {
    const r = await attempt(() => dataApi.deleteSamples(wid, nodeIds));
    if (r) patch((d) => ({ ...d, samples: r.samples }));
  };
  const handleSaveTemplate = async () => {
    if (!templateDraft?.name.trim()) return;
    const r = await attempt(() => dataApi.saveTemplate(wid, { ...templateDraft, name: templateDraft.name.trim() }));
    // the place it is used is named AND one tap away (§۵۳ ۱۱: before, the dialog had no way in, so a saved template was a dead end)
    if (r) { toast.show({ intent: 'success', message: 'قالب ذخیره شد؛ از «⋯ › قالب‌های بخش» در «حقیقت» هر فضایی می‌آوری‌اش.', action: { label: 'دیدن', onClick: () => p.setIsStarterOpen(true) } }); setTemplateDraft(null); }
  };
  const handleApplyTemplate = async (templateId: string, parentId?: string) => {
    const r = await attempt(() => dataApi.applyTemplate(wid, templateId, parentId));
    if (!r) return;
    if (r.nodes) patch((d) => ({ ...d, nodes: r.nodes!, samples: r.samples ?? d.samples }));
    if (r.spec) { patch((d) => ({ ...d, specs: [r.spec!, ...d.specs] })); }
    toast.show({ intent: 'success', message: r.spec ? 'جریان کار به این فضا آمد.' : `بخش‌ها آمدند و ${formatNumber(r.added ?? 0)} نمونهٔ خاکستری اضافه شد.` });
  };

  const handleCreateObjects = async (drafts: ContextDraft[]): Promise<ContextObject[]> => {
    const out: ContextObject[] = [];
    for (const dr of drafts) {
      const r = await dataApi.createObject(wid, { type: dr.type, status: dr.status, provenance: dr.provenance, title: dr.title, content: dr.content, nodeId: resolveNodeId(nodes, dr.nodeId) });
      out.push(r.object);
    }
    patch((d) => ({ ...d, objects: [...out.slice().reverse(), ...d.objects] }));
    return out;
  };
  return { handleDeleteSamples, handleSaveTemplate, handleApplyTemplate, handleCreateObjects };
}
