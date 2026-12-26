/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataApi } from '../../services/dataApi';
import { formatNumber } from '../../ui';
import type { AppCoreScope } from '../shell/useAppCore';

export type FilesScope = ReturnType<typeof useFiles>;

export function useFiles(p: AppCoreScope) {
  const { activeTab, ai, attempt, openThinkingSpace, patch, reload, setQuota, setWs, toast, wid, workspacesRef } = p;
  // ── files ──────────────────────────────────────────────────────────────────────────────────────
  const handleUploadFile = async (file: File, nodeId: string) => {
    const r = await attempt(() => dataApi.uploadFile(wid, file, nodeId));
    if (r) patch((d) => ({ ...d, files: [r.file, ...d.files] }));
    return r ? { file: r.file, charge: r.charge, policy: r.policy } : undefined;
  };
  const handleProcessFile = async (fileId: string) => {
    patch((d) => ({ ...d, files: d.files.map((f) => (f.id === fileId ? { ...f, status: 'processing' as const } : f)) }));
    const r = await attempt(() => dataApi.processFile(wid, fileId));
    if (!r) { await reload(wid); return; }
    patch((d) => ({ ...d, files: d.files.map((f) => (f.id === fileId ? r.file : f)), objects: [...r.created, ...d.objects], workspace: r.workspace }));
    setWs(workspacesRef.current.map((w) => (w.id === wid ? r.workspace : w)));
    setQuota(r.quota);
    const ledger = await dataApi.state(wid).then((s) => s.ledger).catch(() => null);
    if (ledger) patch((d) => ({ ...d, ledger }));
    toast.show({ intent: 'success', message: r.created.length ? `فایل پردازش شد: ${formatNumber(r.created.length)} مورد پیشنهادی در «خانه» و ${formatNumber(r.file.chunkCount)} قطعه.` : `فایل پردازش شد (${formatNumber(r.file.chunkCount)} قطعه)؛ مورد پیشنهادی تازه‌ای پیدا نشد.`, ...(r.created.length > 0 && activeTab !== 'home' ? { duration: 10000, action: { label: 'مرور', onClick: () => openThinkingSpace(r.file.nodeId, ['waiting']) } } : {}) });
  };
  const handleDeleteFile = async (fileId: string) => {
    const r = await attempt(() => dataApi.deleteFile(wid, fileId));
    if (r) patch((d) => ({ ...d, files: d.files.filter((f) => f.id !== fileId) }));
  };
  const handleReadFile = async (fileId: string): Promise<string | undefined> => (await attempt(() => dataApi.fileText(wid, fileId)))?.text;
  const handleMoveFile = async (fileId: string, nodeId: string) => {
    const r = await attempt(() => dataApi.moveFile(wid, fileId, nodeId));
    if (r) patch((d) => ({ ...d, files: d.files.map((f) => (f.id === fileId ? r.file : f)) }));
  };
  return { handleUploadFile, handleProcessFile, handleDeleteFile, handleReadFile, handleMoveFile };
}
