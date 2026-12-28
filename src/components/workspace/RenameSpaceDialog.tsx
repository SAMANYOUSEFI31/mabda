/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { Button, Dialog, TextField } from '../../ui';
import { clearOnceSaved } from '../../core/saveFlow';

/** the longest a space's name may be: the bar and the menu show it whole or end it in «…», and a name is a name, not a sentence */
export const SPACE_NAME_MAX = 60;

/**
 * «تغییر نام این فضا». One field with the current name already in it (selected, so typing replaces it); the same «نام فضا» word and
 * the same empty-name message as the new-space form. The name is the only thing it changes: the space's kind, tree and colour stay.
 */
export function RenameSpaceDialog({ open, name, onClose, onRename }: { open: boolean; name: string; onClose: () => void; onRename: (name: string) => Promise<boolean> }) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setValue(name); setError(''); } }, [open, name]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = value.trim().replace(/\s+/g, ' ');
    if (!next) { setError('نام فضا را بنویس.'); document.getElementById('rename-space-name')?.focus(); return; }
    if (next === name) { onClose(); return; }
    setBusy(true);
    try { await clearOnceSaved(() => onRename(next), onClose); } finally { setBusy(false); }
  };
  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      dirty={Boolean(value.trim()) && value.trim() !== name.trim()}
      size="sm"
      title="تغییر نام فضا"
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>انصراف</Button><Button variant="primary" type="submit" form="rename-space-form" loading={busy}>ذخیره</Button></>}
    >
      <form id="rename-space-form" noValidate onSubmit={submit}>
        <TextField id="rename-space-name" label="نام فضا" required maxLength={SPACE_NAME_MAX} value={value} error={error || undefined} autoFocus onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => { setValue(e.target.value); if (error && e.target.value.trim()) setError(''); }} />
      </form>
    </Dialog>
  );
}
