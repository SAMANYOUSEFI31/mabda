/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** The dialogs of shell: the command palette. Each lazy dialog loads the first time it is opened. */

import { CommandPalette } from '../../components/shell/CommandPalette';
import { requestAdd } from '../../core/addRequest';
import { allCommands } from '../../core/globalSearch';
import { useAiStatus } from '../../services/aiStatus';
import type { ReadyScope } from '../shared';

export type ShellDialogsProps = Pick<ReadyScope, 'data' | 'handlePick' | 'paletteOpen' | 'searchIdx' | 'setPaletteOpen'>;

export function ShellDialogs({ data, handlePick, paletteOpen, searchIdx, setPaletteOpen }: ShellDialogsProps) {
  const { managedEnabled } = useAiStatus();
  // «فایل‌ها» opens the kept files: the same rule as the «⋯» menu and «افزودن» — offered while there are files to see, or while a new
  // file can be read (managed AI); otherwise it would open an empty list whose only action keeps a file nothing ever shows
  const commands = paletteOpen ? allCommands().filter((c) => c.id !== 'files' || managedEnabled || data.files.length > 0) : undefined;
  return (
    <>
    <CommandPalette open={paletteOpen} index={searchIdx} onClose={() => setPaletteOpen(false)} commands={commands} onPick={handlePick} onAddThought={(text) => setTimeout(() => requestAdd({ kind: 'thought', text }), 120)} />
    </>
  );
}
