/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of workspace: plans, account, usage, the demo workspace, a new workspace. Each lazy dialog loads the first time it is opened. */

import { useState } from 'react';
import { NAME_EXAMPLE, SpaceStartFields } from '../../components/workspace/SpaceStartFields';
import type { WorkspacePurpose } from '../../core/specs';
import { DangerDialog } from '../../components/shared/Removal';
import { Button, Dialog, TextField } from '../../ui';
import { logUi } from '../../services/activity';
import { Deferred, lazyNamed } from '../lazy';
import type { ReadyScope } from '../shared';

/** separate chunks: loaded the first time they are needed (src/app/lazy.tsx) */
const AccountModal = lazyNamed(() => import('../../components/workspace/AccountModal'), 'AccountModal');
const UsageDialog = lazyNamed(() => import('../../components/workspace/UsageDialog'), 'UsageDialog');

export type WorkspaceDialogsProps = Pick<ReadyScope, 'currentWorkspace' | 'demoBusy' | 'demoConfirm' | 'demoDelete' | 'handleArchiveWorkspace' | 'handleCreateWorkspace' | 'creatingWorkspace' | 'handleDeleteDemo' | 'handleDeleteEverything' | 'handleDeleteWorkspace' | 'handleExportAllData' | 'handleRestoreBackup' | 'handleResetDemo' | 'isAccountModalOpen' | 'isNewWorkspaceModalOpen' | 'newWsName' | 'setArchiveOpen' | 'setDemoConfirm' | 'setDemoDelete' | 'setIsAccountModalOpen' | 'setIsNewWorkspaceModalOpen' | 'setNewWsName' | 'setUsageOpen' | 'usageOpen'>;

export function WorkspaceDialogs({ currentWorkspace, demoBusy, demoConfirm, demoDelete, handleArchiveWorkspace, handleCreateWorkspace, creatingWorkspace, handleDeleteDemo, handleDeleteEverything, handleDeleteWorkspace, handleExportAllData, handleRestoreBackup, handleResetDemo, isAccountModalOpen, isNewWorkspaceModalOpen, newWsName, setArchiveOpen, setDemoConfirm, setDemoDelete, setIsAccountModalOpen, setIsNewWorkspaceModalOpen, setNewWsName, setUsageOpen, usageOpen }: WorkspaceDialogsProps) {
  const [nameError, setNameError] = useState('');
  const [purpose, setPurpose] = useState<WorkspacePurpose>('personal');
  return (
    <>
    <DangerDialog madeUp open={demoDelete} onClose={() => setDemoDelete(false)} title="فضای نمونه حذف شود؟" description="همه‌چیز فضای نمونه پاک می‌شود. ساختگی است و فضاهای دیگرت دست نمی‌خورند؛ هر وقت خواستی دوباره بسازش." confirmLabel="حذف فضای نمونه" onConfirm={handleDeleteDemo} />
    {/* Account Modal (F1 - Mobile OTP, JSON Data Export, 30-day Deletion) */}
    <Deferred when={isAccountModalOpen}><AccountModal
      isOpen={isAccountModalOpen}
      onClose={() => setIsAccountModalOpen(false)}
      currentWorkspace={currentWorkspace}
      onExportAllData={handleExportAllData}
      onRestoreBackup={handleRestoreBackup}
      onOpenArchive={() => setArchiveOpen(true)}
      onArchiveWorkspace={handleArchiveWorkspace}
      onDeleteWorkspace={handleDeleteWorkspace}
      onDeleteEverything={handleDeleteEverything}
    /></Deferred>
    <Deferred when={usageOpen}><UsageDialog open={usageOpen} onClose={() => setUsageOpen(false)} /></Deferred>
    <Dialog
      open={demoConfirm}
      onClose={() => setDemoConfirm(false)}
      size="sm"
      activityKey="demo_reset"
      title="بازنشانی فضای نمونه؟"
      footer={<><Button variant="ghost" data-cancel onClick={() => setDemoConfirm(false)}>انصراف</Button><Button variant="primary" loading={demoBusy} onClick={handleResetDemo}>بازنشانی</Button></>}
    >
      <p className="body text-text-default">فضای نمونه از نو ساخته می‌شود. فضاهای دیگرت دست نمی‌خورند.</p>
    </Dialog>
    {/* New workspace dialog */}
    <Dialog
      open={isNewWorkspaceModalOpen}
      onClose={creatingWorkspace ? undefined : () => { setIsNewWorkspaceModalOpen(false); setNameError(''); }}
      dirty={Boolean(newWsName.trim())}
      onDiscard={() => { setNewWsName(''); setNameError(''); }}
      size="lg"
      activityKey="space_new"
      title="فضای تازه"
      description="هر فضا برای یک موضوع است و همه‌چیزش جداست."
      footer={
        <>
          <Button variant="ghost" data-cancel onClick={() => setIsNewWorkspaceModalOpen(false)}>انصراف</Button>
          <Button variant="primary" type="submit" loading={creatingWorkspace} form="new-workspace-form">افزودن فضا</Button>
        </>
      }
    >
      <form id="new-workspace-form" noValidate onSubmit={(e) => { if (!newWsName.trim()) { e.preventDefault(); setNameError('نام فضا را بنویس تا ساخته شود.'); logUi('validation_error', { form: 'space_new', field: 'name' }); document.getElementById('new-workspace-name')?.focus(); return; } void handleCreateWorkspace(e); }}>
        <div className="flex flex-col gap-stack-md">
        <SpaceStartFields onPurposeChange={setPurpose} name={<TextField
          label="نام فضا"
          id="new-workspace-name"
          required
          placeholder={NAME_EXAMPLE[purpose]}
          value={newWsName}
          error={nameError || undefined}
          onChange={(e) => { setNewWsName(e.target.value); if (nameError && e.target.value.trim()) setNameError(''); }} />} />
        </div>
      </form>
    </Dialog>
    </>
  );
}
