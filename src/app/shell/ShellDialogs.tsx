/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of shell: the command palette and the kept files. Each lazy dialog loads the first time it is opened. */

import { CommandPalette } from '../../components/shell/CommandPalette';
import { requestAdd } from '../../core/addRequest';
import { allCommands } from '../../core/globalSearch';
import { useAiStatus } from '../../services/aiStatus';
import type { ReadyScope } from '../shared';
import { Dialog, formatNumber } from '../../ui';
import { PageSuspense, lazyNamed } from '../lazy';

const FilesPanel = lazyNamed(() => import('../../components/files/FilesPanel'), 'FilesPanel');

export type ShellDialogsProps = Pick<ReadyScope, 'data' | 'nodes' | 'quota' | 'filesOpen' | 'setFilesOpen' | 'handleUploadFile' | 'handleProcessFile' | 'handleDeleteFile' | 'handleReadFile' | 'handleMoveFile' | 'handlePick' | 'paletteOpen' | 'searchIdx' | 'setPaletteOpen'>;

export function ShellDialogs({ data, nodes, quota, filesOpen, setFilesOpen, handleUploadFile, handleProcessFile, handleDeleteFile, handleReadFile, handleMoveFile, handlePick, paletteOpen, searchIdx, setPaletteOpen }: ShellDialogsProps) {
  const { managedEnabled } = useAiStatus();
  // «فایل‌ها» opens the kept files: the same rule as the «⋯» menu and «افزودن» — offered while there are files to see, or while a new
  // file can be read (managed AI); otherwise it would open an empty list whose only action keeps a file nothing ever shows
  const commands = paletteOpen ? allCommands().filter((c) => c.id !== 'files' || managedEnabled || data.files.length > 0) : undefined;
  return (
    <>
    <CommandPalette open={paletteOpen} index={searchIdx} onClose={() => setPaletteOpen(false)} commands={commands} onPick={handlePick} onAddThought={(text) => setTimeout(() => requestAdd({ kind: 'thought', text }), 120)} />
    {/* the files (§۵۴ ۱۴): each section already shows its own files where they belong; the whole list (process, move, delete) is an
        occasional task, so it opens beside the page: from «مبنا» («⋯ › فایل‌ها»), from «فکر» beside the notes (§۱۱۰), from search */}
    <Dialog open={filesOpen} onClose={() => setFilesOpen(false)} side size="lg" title={`فایل‌ها (${formatNumber(data.files.length)})`} description={managedEnabled ? 'فایل‌ها خودشان در مبنا نیستند؛ از هرکدام مورد بیرون بکش و پیشنهادها را در «خانه» تأیید کن.' : 'فایل‌ها خودشان در مبنا نیستند؛ فقط کنار بخششان می‌مانند.'}>
      {filesOpen && <div id="source-files"><PageSuspense><FilesPanel files={data.files} nodes={nodes} quota={quota} onUpload={handleUploadFile} onProcess={handleProcessFile} onDelete={handleDeleteFile} onRead={handleReadFile} onMove={handleMoveFile} /></PageSuspense></div>}
    </Dialog>
    </>
  );
}
