/**
 * The control at the top of every «افزودن» dialog (patterns.md §۳): یادداشت · فکر · مبنا · خروجی · وارد کردن (§۱۷۸). Switching carries the text over.
 */
import { logUi } from '../../services/activity';
import React from 'react';
import { SegmentedControl } from '../../ui';
import { useAiStatus } from '../../services/aiStatus';
import { ADD_KINDS, carryAddText, requestAdd } from '../../core/addRequest';
import type { AddKind } from '../../core/addRequest';

export const AddKindSwitch: React.FC<{ value: AddKind; text?: string; nodeId?: string; onLeave: (to: AddKind) => void; /** a kind the same box writes too: nothing closes (true = done) */ onHere?: (to: AddKind) => boolean }> = ({ value, text, nodeId, onLeave, onHere }) => {
  // «فایل» keeps a file only so the managed AI can read it, and that is frozen: until then a kept file shows nothing but its name, so the
  // door is not offered (the text of a file comes in through «وارد کردن», which reads .txt .md .pdf .docx itself)
  const { managedEnabled } = useAiStatus();
  const items = managedEnabled || value === 'file' ? ADD_KINDS : ADD_KINDS.filter((k) => k.id !== 'file');
  return (
    <SegmentedControl
      label="چه چیزی اضافه می‌کنی؟" fullWidth value={value} items={items}
      onChange={(id) => { if (id !== value && !onHere?.(id as AddKind)) switchAdd(value, id as AddKind, text, nodeId, onLeave); }}
    />
  );
};

/** leave this «افزودن» box for another kind, carrying the words (the switcher above, or «تصمیم: …» typed in the thought box) */
export function switchAdd(from: AddKind, to: AddKind, text: string | undefined, nodeId: string | undefined, onLeave: (to: AddKind) => void) {
  logUi('feature', { key: 'action.add-switch', from, to });
  // one box, not three: no exit or enter while she switches (components.css «is-steady»)
  const root = document.documentElement;
  // the next box clears this mark when it opens (Overlay.tsx); the timer is only a safety if it never does
  root.dataset.addSwitch = '1';
  setTimeout(() => { delete root.dataset.addSwitch; }, 3000);
  const words = carryAddText(from, to, text);
  onLeave(to);
  // after this dialog has closed, so the next one is not refused as «a dialog is open»
  setTimeout(() => requestAdd({ kind: to, switched: true, ...(words.trim() ? { text: words } : {}), ...(nodeId ? { nodeId } : {}) }), 0);
}
