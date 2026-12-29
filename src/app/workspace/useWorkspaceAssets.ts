/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import { requestOf, rerequestOf } from '../../core/rerequest';
import { logUi } from '../../services/activity';
import React, { useRef, useState } from 'react';
import type { AiPlan, ContentBlock, GenerationResult, UsageSummary, UsedContextRef } from '../../types';
import { GeneratedDeliverable, LedgerEntry, Note, TextOwner, TextVersion, Workspace } from '../../types';
import { textOf, withEdit, withVersion } from '../../core/outputText';
import { LIMITS, chatCountToday, workspaceLimitMessage } from '../../core/limits';
import { tehranDay } from '../../core/tehranDate';
import { currentSpecIds, purposeOf, starterSpecIds } from '../../core/specs';
import { chooseStartTemplate } from '../../core/spaceTemplates';
import { templateTree } from '../../core/startTemplate';
import { dataApi, DataApiError, isNewerElsewhere } from '../../services/dataApi';
import { formatJalaliDate, formatNumber } from '../../ui';
import { ledgerEntryFromUsage } from '../../core/ledger';
import { titleFromMarkdown } from '../../core/blocks';
import { endTextUndo, sayTextUndo } from '../shell/textUndo';
import type { AppCoreScope } from '../shell/useAppCore';
import type { UsageCountersScope } from '../shell/useUsageCounters';
import { clientId } from '../../core/ids';
import { answerStale } from '../../core/impactEngine';
import type { StaleReason } from '../../core/impactEngine';

export type WorkspaceAssetsScope = ReturnType<typeof useWorkspaceAssets>;

/** the same failure (its status still decides what happens next), saying WHAT was not read */
const notRead = (e: unknown): never => {
  throw e instanceof DataApiError && e.status !== 401 ? new DataApiError('درخواست قبلی این خروجی خوانده نشد؛ دوباره امتحان کن.', e.status, e.retryable, e.code) : e;
};

export function useWorkspaceAssets(p: AppCoreScope & UsageCountersScope) {
  const { ai, appToast, attempt, currentWorkspace, data, liveWorkspaces, newWsName, patch, reload, setActiveTab, setAiRequest, workspaceContexts, nodes, setCurrentWorkspaceId, setData, setIsNewWorkspaceModalOpen, setNewWsName, setWs, specs, toast, updateWorkspace, wid, workspacesRef } = p;
  // ── assets and the usage ledger ──────────────────────────────────────────────────────────────────────
  const persistDeliverable = async (del: GeneratedDeliverable) => {
    // the version she saw goes with it (a rename from a tab that missed a rebuild must not bring the old text back: 409)
    const seen = data?.deliverables.find((x) => x.id === del.id);
    const r = await attempt(() => dataApi.saveDeliverable(wid, del, seen ? seen.updatedAt ?? seen.createdAt : undefined));
    if (!r) return false;
    const saved = r.deliverable;
    patch((d) => ({ ...d, deliverables: d.deliverables.some((x) => x.id === saved.id) ? d.deliverables.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...d.deliverables], stale: r.stale }));
    return true;
  };
  /** «هنوز درست است» on an output: the reasons on screen are answered, with a way back. «واگرد» takes the version this answer made */
  const handleOutputStillRight = async (del: GeneratedDeliverable, reasons: StaleReason[]) => {
    const put = (d: GeneratedDeliverable, seen: GeneratedDeliverable) => attempt(async () => {
      const r = await dataApi.saveDeliverable(wid, d, seen.updatedAt ?? seen.createdAt);
      patch((x) => ({ ...x, deliverables: x.deliverables.map((y) => (y.id === r.deliverable.id ? r.deliverable : y)), stale: r.stale }));
      return r.deliverable;
    });
    const saved = await put(answerStale(del, reasons), del);
    if (saved) toast.show({ intent: 'success', message: `«${del.title}» همان که هست ماند.`, duration: 8000, action: { label: 'واگرد', onClick: () => void put({ ...saved, stillRight: del.stillRight }, saved) } });
  };
  /**
   * «ویرایش» of an output (§۱۱۹): `base` = the copy she opened, `reasons` = the changes she says the text matches now. The server keeps the
   * text it replaces. 'changed' = the output was saved elsewhere meanwhile: the screen takes the stored one and her words stay in the form.
   */
  const handleEditOutput = async (base: GeneratedDeliverable, edit: { title: string; content: string }, reasons: StaleReason[]): Promise<'saved' | 'changed' | 'failed'> => {
    const put = async (d: GeneratedDeliverable, seen: GeneratedDeliverable) => {
      const r = await dataApi.saveDeliverable(wid, d, seen.updatedAt ?? seen.createdAt);
      patch((x) => ({ ...x, deliverables: x.deliverables.map((y) => (y.id === r.deliverable.id ? r.deliverable : y)), stale: r.stale }));
      return r.deliverable;
    };
    try {
      const saved = await put(answerStale(withEdit(base, edit), reasons), base);
      sayTextUndo(toast, 'خروجی ذخیره شد.', () => void attempt(() => put({ ...withVersion(saved, { content: base.content, output: textOf(base) }), title: base.title }, saved)));
      return 'saved';
    } catch (e) {
      if (isNewerElsewhere(e)) { await reload(wid); return 'changed'; }
      await attempt(() => Promise.reject(e));
      return e instanceof DataApiError && e.outcome === 'stored' ? 'saved' : 'failed';
    }
  };
  // ── «نسخه‌های قبلی» of a note or an output (§۱۱۷) ──────────────────────────────────────────────────────
  const [versionsOf, setVersionsOf] = useState<{ kind: TextOwner; id: string } | null>(null);
  const openVersions = (kind: TextOwner, id: string) => { endTextUndo(toast); setVersionsOf({ kind, id }); };
  /** an earlier text back: the same save as any other, so its «واگرد» is one more save and nothing is lost on the way */
  const handleRestoreVersion = async (kind: TextOwner, id: string, v: Pick<TextVersion, 'content' | 'at' | 'output'>): Promise<boolean> => {
    const save = async (from: Note | GeneratedDeliverable, text: Pick<TextVersion, 'content' | 'output'>) => {
      if (kind === 'note') {
        const r = await dataApi.updateNote(wid, id, text.content, (from as Note).updatedAt);
        patch((x) => ({ ...x, notes: x.notes.map((n) => (n.id === id ? r.note : n)), thoughts: r.thoughts }));
        return r.note;
      }
      const d = from as GeneratedDeliverable;
      const r = await dataApi.saveDeliverable(wid, withVersion(d, text), d.updatedAt ?? d.createdAt);
      patch((x) => ({ ...x, deliverables: x.deliverables.map((y) => (y.id === id ? r.deliverable : y)), stale: r.stale }));
      return r.deliverable;
    };
    const was = kind === 'note' ? data?.notes.find((n) => n.id === id) : data?.deliverables.find((d) => d.id === id);
    if (!was) return false;
    const saved = await attempt(() => save(was, v));
    if (!saved) return false;
    const back: Pick<TextVersion, 'content' | 'output'> = kind === 'note' ? was : { content: was.content, output: textOf(was as GeneratedDeliverable) };
    sayTextUndo(toast, `متن ${formatJalaliDate(v.at)} برگشت.`, () => void attempt(() => save(saved, back)));
    return true;
  };
  const handleClearVersions = async (kind: TextOwner, id: string): Promise<boolean> => {
    const count = (n: number) => patch((x) => (kind === 'note'
      ? { ...x, notes: x.notes.map((y) => (y.id === id ? { ...y, earlierTexts: n || undefined } : y)) }
      : { ...x, deliverables: x.deliverables.map((y) => { if (y.id !== id) return y; const { previous: _p, ...rest } = y; return { ...rest, earlierTexts: n || undefined }; }) }));
    const r = await attempt(() => dataApi.clearTextVersions(wid, kind, id));
    if (!r) return false;
    count(0);
    toast.show({ intent: 'success', message: `${formatNumber(r.versions.length)} نسخهٔ قبلی پاک شد.`, duration: 10000, action: { label: 'واگرد', onClick: () => { void attempt(() => dataApi.putTextVersionsBack(wid, kind, id, r.versions)).then((b) => { if (b) count(b.versions.length); }); } } });
    return true;
  };
  // «درخواست دوباره»: the same request (kind, line, sections, hand-added items) read from today's truth, all still editable;
  // the record keeps it since migration 33, an older one gives back its kind and line (§۴۹). What it rests on comes from ONE source,
  // the output's own basis (core/rerequest.ts, §۷۸): every truth «از چه ساخته شد» lists is in it, ticked, and one she took off
  // with «وصل کردن» stays out; with no record, the sections those truths live in (it opened on the whole space)
  const rerequestOutput = async (d: GeneratedDeliverable) => {
    // «no record» and «could not be read» are two answers: the first opens on the basis alone, the second opens nothing (§۱۳۴)
    const read = await attempt(async () => ({ pack: d.sourcePackId ? await dataApi.getPack(wid, d.sourcePackId).catch(notRead) : undefined }));
    if (!read) return;
    const { pack } = read;
    const asked = pack?.request;
    const r = rerequestOf(d, asked ? { request: asked, refs: pack?.refs } : undefined, workspaceContexts);
    const same = { scopeNodeIds: r.scopeNodeIds, withChildren: r.withChildren, facets: r.facets, extraIds: r.extraIds, excludeIds: r.excludeIds, basisIds: r.basisIds };
    // its id goes with the request: the answer brought back updates THIS output (it was a second, «new» one beside the stale one)
    if (asked) setAiRequest({ scopeNodeId: '', kind: asked.kind, request: asked.request, ...same, replaces: d.id });
    else { const q = requestOf(d); setAiRequest({ scopeNodeId: '', ...(q.kind ? { kind: q.kind } : {}), request: q.request, ...same, replaces: d.id }); }
  };
  const persistLedger = async (entry: LedgerEntry) => {
    const r = await attempt(() => dataApi.addLedger(wid, entry));
    if (r) patch((d) => ({ ...d, ledger: [entry, ...d.ledger.filter((x) => x.id !== entry.id)] }));
  };

  // usage is provider metadata returned by the server (real tokens and cost; no credits exist)
  const handleSaveDeliverable = async (del: GeneratedDeliverable, usage: UsageSummary, kind: 'new' | 'rebuild' = 'new') => {
    if (!(await persistDeliverable(del))) return;
    await persistLedger(ledgerEntryFromUsage({
      workspaceId: wid,
      action: `${kind === 'rebuild' ? 'بازسازی' : 'تولید'}: ${del.title} (${del.executionMode})`,
      mode: del.executionMode,
      usage,
      plan: del.plan,
      id: clientId('led'),
    }));
    if (kind === 'rebuild') toast.show({ intent: 'success', message: 'خروجی با آخرین مبنا به‌روز شد.' });
  };

  /** A finished chat turn: ledger row with real provider usage. */
  const handleRecordChatUsage = async (result: GenerationResult, deep: boolean) => {
    await persistLedger(ledgerEntryFromUsage({
      workspaceId: wid,
      action: deep ? 'گفتگوی عمیق' : 'گفتگوی خودکار',
      mode: deep ? 'chat_deep' : 'chat_auto',
      usage: result.usage,
      plan: result.plan,
      id: clientId('led_chat'),
    }));
  };

  /** Save one chat block as an asset (Markdown). The AI cost was already recorded with the chat turn. */
  const handleSaveBlockAsAsset = async (block: ContentBlock, source: { title: string; plan?: AiPlan; usage?: UsageSummary; usedContext?: UsedContextRef[] }) => {
    const now = nowDate().toISOString();
    const asset: GeneratedDeliverable = {
      id: clientId('del_chat'),
      workspaceId: wid,
      workstreamId: 'chat',
      deliverableId: `chat_${block.id}`,
      title: titleFromMarkdown(block.markdown),
      content: block.markdown,
      blocks: [block],
      plan: source.plan,
      executionMode: 'auto',
      usedContext: source.usedContext ?? [],
      rebuildCount: 0,
      createdAt: now,
    };
    if (await persistDeliverable(asset)) toast.show({ intent: 'success', message: 'در خروجی‌ها ذخیره شد (Markdown).' });
  };

  const handleIncrementChatCount = () => {
    const day = tehranDay();
    void updateWorkspace((w) => ({ ...w, todayChatCount: chatCountToday(w.todayChatCount, w.chatCountDay, day) + 1, chatCountDay: day }));
  };

  /** the workspace's library workstreams: the explicit list, saved on the workspace */
  const handleSetLibrarySpecs = async (ids: string[]) => { await updateWorkspace((w) => ({ ...w, enabledSpecIds: ids })); };
  /** «شروع سریع» builds on the positioning workstream: bring it into the workspace (once) */
  const ensureLibrarySpec = (id: string) => {
    const w = workspacesRef.current.find((x) => x.id === wid);
    if (w && !currentSpecIds(w).includes(id)) void handleSetLibrarySpecs([...currentSpecIds(w), id]);
  };

  // the showcase workspace: the same action builds it and resets it (all of ITS data is rebuilt; other workspaces are untouched)
  const [demoConfirm, setDemoConfirm] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const handleResetDemo = async () => {
    setDemoBusy(true);
    try {
      const r = await attempt(() => dataApi.resetDemo());
      if (!r) return;
      setWs(r.workspaces);
      setCurrentWorkspaceId(r.workspaceId);
      setData(null);
      setActiveTab('home');
      await reload(r.workspaceId);
      setDemoConfirm(false);
      appToast.show({ intent: 'success', message: 'فضای نمونه آماده است؛ همه‌چیزش ساختگی است و در سقف‌هایت شمرده نمی‌شود.' });
    } finally { setDemoBusy(false); }
  };

  // one space per press: a second tap while the first request is on its way (a slow phone line) made a second, identical space,
  // since every try has its own new id. The ref answers in the same tap; the state shows the button as busy
  const creating = useRef(false);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim() || creating.current) return;

    // the same fair-use limit the server enforces (archived and the showcase do not count): say it before the form is lost
    if (liveWorkspaces.filter((w) => !w.isDemo && !w.archivedAt).length >= LIMITS.workspaces) {
      toast.show({ intent: 'warning', message: workspaceLimitMessage() });
      return;
    }

    // what the space is for travels with the form (PurposeField); it picks the starting tree on the server
    const form = new FormData(e.currentTarget as HTMLFormElement);
    const purpose = purposeOf(form.get('purpose')) ?? 'personal';
    const template = chooseStartTemplate(purpose, form.get('startTemplate'));
    const startTemplate = template.id;
    const withSamples = form.get('withSamples') === '1';
    // which kind and template people choose are labels from a list, never text she typed (src/core/activity.ts cleanProps)
    logUi('feature', { key: 'action.space-new', purpose, template: startTemplate, samples: withSamples });
    const newWs: Workspace & { withSamples?: boolean } = {
      purpose,
      startTemplate,
      ...(withSamples ? { withSamples } : {}),
      id: clientId('ws'),
      name: newWsName.trim(),
      slug: newWsName.trim().toLowerCase().replace(/\s+/g, '-'),
      description: { personal: 'فضای شخصی در مبدأ', work: 'فضا در مبدأ', project: 'فضای پروژه در مبدأ', other: 'فضا در مبدأ' }[purpose],
      todayChatCount: 0,
      enabledSpecIds: starterSpecIds(purpose, templateTree(template).map((n) => n.id)), // personal / project: the ones written for it; work / other: none, «شروع سریع» or the library brings them in
      createdAt: nowDate().toISOString(),
    };
    creating.current = true; setCreatingWorkspace(true);
    let saved: Awaited<ReturnType<typeof dataApi.saveWorkspace>> | undefined;
    try { saved = await attempt(() => dataApi.saveWorkspace(newWs)); } finally { creating.current = false; setCreatingWorkspace(false); }
    if (!saved) return;
    // by the id it was stored under: after a lost answer the second press gets the space the first one made
    const made = saved;
    setWs([...workspacesRef.current.filter((w) => w.id !== made.id), made]);
    setCurrentWorkspaceId(made.id);
    // a new space has one next step, the first thing written, and it is on its Home: whatever page she made it from (§۹۸)
    setActiveTab('home');
    setNewWsName('');
    setIsNewWorkspaceModalOpen(false);
  };

  const [extractingAssetId, setExtractingAssetId] = useState<string | null>(null);
  /** an output is not Context: its text is read by the extraction path and yields PROPOSED objects with a quote; the user confirms */
  const handleExtractFromAsset = async (del: GeneratedDeliverable) => {
    setExtractingAssetId(del.id);
    try {
      const r = await attempt(() => dataApi.extractDeliverable(wid, del.id));
      if (!r) return;
      patch((d) => ({ ...d, objects: [...r.created.slice().reverse(), ...d.objects], ledger: r.ledger }));
      toast.show({ intent: r.created.length ? 'success' : 'info', message: r.created.length ? `${formatNumber(r.created.length)} پیشنهاد از این خروجی ساخته شد؛ در صندوق پیشنهادها منتظر تأیید توست.` : 'در این خروجی واقعیت، تصمیم یا خط قرمز روشنی پیدا نشد.' });
    } finally { setExtractingAssetId(null); }
  };

  /** BETA-01: the whole workspace — knowledge with every version, thoughts, relations, changes, boards, files, metrics — as one file */
  const handleExportAllData = () => {
    if (!currentWorkspace) return;
    const a = document.createElement('a');
    a.href = dataApi.backupUrl(currentWorkspace.id);
    a.setAttribute('download', '');
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  /** a backup file becomes a new workspace «… (برگردانده‌شده)» and opens; nothing existing is overwritten */
  const handleRestoreBackup = async (file: File) => {
    let parsed: unknown;
    try { parsed = JSON.parse(await file.text()); } catch {
      appToast.show({ intent: 'danger', message: 'این فایل پشتیبان مبدأ نیست؛ خوانده نشد.' });
      return false;
    }
    const r = await attempt(() => dataApi.restoreBackup(parsed));
    if (!r) return false;
    setWs(r.workspaces);
    setCurrentWorkspaceId(r.workspace.id);
    appToast.show({ intent: 'success', message: `«${r.workspace.name}» برگردانده شد.` });
    return true;
  };

  return { versionsOf, setVersionsOf, openVersions, handleRestoreVersion, handleClearVersions, persistDeliverable, handleOutputStillRight, handleEditOutput, rerequestOutput, persistLedger, handleSaveDeliverable, handleRecordChatUsage, handleIncrementChatCount, handleSetLibrarySpecs, ensureLibrarySpec, demoConfirm, setDemoConfirm, demoBusy, handleResetDemo, handleCreateWorkspace, creatingWorkspace, extractingAssetId, handleExtractFromAsset, handleExportAllData, handleRestoreBackup };
}
