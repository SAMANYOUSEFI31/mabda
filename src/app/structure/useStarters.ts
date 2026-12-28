/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ContextDraft, ContextObject } from '../../types';
import { dataApi } from '../../services/dataApi';
import { formatNumber } from '../../ui';
import { withTogether } from '../../core/sharedLists';
import { resolveNodeId } from '../../core/nodeTree';
import type { AppCoreScope } from '../shell/useAppCore';

const broughtMessage = (added: number) => (added ? `بخش‌ها آمدند، با ${formatNumber(added)} نمونهٔ خاکستری.` : 'بخش‌ها آمدند.');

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
    if (r) { toast.show({ intent: 'success', message: 'قالب ذخیره شد؛ در هر فضایی از «⋯ › قالب‌های بخش» در «مبنا» بیاورش.', action: { label: 'دیدن', onClick: () => p.setIsStarterOpen(true) } }); setTemplateDraft(null); }
  };
  const handleApplyTemplate = async (templateId: string, parentId?: string) => {
    const r = await attempt(() => dataApi.applyTemplate(wid, templateId, parentId));
    if (!r) return;
    if (r.nodes) patch((d) => ({ ...d, nodes: r.nodes!, samples: r.samples ?? d.samples }));
    if (r.spec) { patch((d) => ({ ...d, specs: [r.spec!, ...d.specs] })); }
    toast.show({ intent: 'success', message: r.spec ? 'جریان کار به این فضا آمد.' : broughtMessage(r.added ?? 0) });
  };
  /** a ready template (one a space can start from) brought into this space as one section, with its examples if she asked */
  const handleApplyStartTemplate = async (templateId: string, parentId: string | undefined, withSamples: boolean) => {
    const r = await attempt(() => dataApi.applyStartTemplate(wid, templateId, parentId, withSamples));
    if (!r) return;
    patch((d) => ({ ...d, nodes: r.nodes, samples: r.samples }));
    toast.show({ intent: 'success', message: broughtMessage(r.added) });
  };

  const handleCreateObjects = async (drafts: ContextDraft[]): Promise<ContextObject[]> => {
    // the box says the reason itself, so the error goes to it
    const r = await dataApi.together(wid, (add) => { for (const dr of drafts) add(dr.title, () => dataApi.createObject(wid, { type: dr.type, status: dr.status, provenance: dr.provenance, title: dr.title, content: dr.content, nodeId: resolveNodeId(nodes, dr.nodeId), ...(dr.slotKey ? { slotKey: dr.slotKey } : {}) })); });
    patch((d) => withTogether(d, r));
    return r.acts.map((a) => a.object!);
  };
  return { handleDeleteSamples, handleSaveTemplate, handleApplyTemplate, handleApplyStartTemplate, handleCreateObjects };
}
