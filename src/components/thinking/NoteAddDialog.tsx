/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import type { ContextObject, TreeNode } from '../../types';
import { Button, Checkbox, Dialog, useOwnClose } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { UnsentAdds, useAddCount } from '../shared/UnsentAdds';
import { sendAdd } from '../../services/unsentAdds';
import type { TellHere } from '../../core/notStored';
import { MentionTextarea } from '../shared/MentionTextarea';

interface Props {
  wid: string;
  nodes: TreeNode[];
  objects: ContextObject[];
  /** the draft lives in the caller, like a thought's: a refresh never loses what she typed */
  text: string;
  onTextChange: (text: string | ((now: string) => string)) => void;
  node: string;
  onNodeChange: (id: string) => void;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  continuous: boolean;
  onContinuousChange: (on: boolean) => void;
  /** false = it was not saved (the error is already said): the text stays */
  onSave: (nodeId: string, content: string, quiet?: TellHere) => Promise<boolean>;
  onClose: () => void;
  /** the kinds of «افزودن» at the top; absent where a section already said «یادداشت» */
  switcher?: React.ReactNode;
}

/**
 * «افزودن ← یادداشت» (decisions §۱۱۰): text she only keeps. The same box as a thought's, without the questions of a thought: no kind,
 * no «one or several», because nothing has to become of it. Its one line says what belongs here, beside «فکر»'s own line.
 */
export const NoteAddDialog: React.FC<Props> = ({ wid, nodes, objects, text, onTextChange, node, onNodeChange, onCreateSection, continuous, onContinuousChange, onSave, onClose, switcher }) => {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(0);
  const savedText = useAddCount({ wid, kind: 'note' }, saved);
  const box = useRef<HTMLDivElement>(null);
  const focusBox = () => requestAnimationFrame(() => box.current?.querySelector('textarea')?.focus());
  useEffect(() => { focusBox(); }, []);
  const ownClose = useOwnClose(onClose);
  const save = async () => {
    const content = text.trim();
    if (!content || busy) return;
    // «ثبت پشت‌سرهم»: the box is hers again at once (§۱۷۱)
    if (continuous) {
      void sendAdd({ wid, kind: 'note', nodeId: node, text: content }, (tell) => onSave(node, content, tell), () => setSaved((n) => n + 1));
      onTextChange(''); box.current?.querySelector('textarea')?.focus();
      return;
    }
    setBusy(true); const close = ownClose();
    try {
      if (!(await onSave(node, content))) return;
      onTextChange((now) => (now.trim() === content ? '' : now)); // left meanwhile and written on: those words are not stored yet
      close();
    } finally { setBusy(false); }
  };
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return (
    <Dialog open activityKey="note_add" onClose={onClose} size="md" title={switcher ? 'افزودن' : 'افزودن یادداشت'} steady={!!switcher}
      description="متنی که فقط نگهش می‌داری، مثل صورت‌جلسه یا یک پیام."
      dirty={!!text.trim()} onDiscard={() => onTextChange('')}
      footer={<><Button variant="ghost" data-cancel onClick={onClose}>{saved > 0 ? 'تمام' : 'انصراف'}</Button><Button variant="primary" loading={busy} disabled={!text.trim()} onClick={save} title={touch ? undefined : 'Ctrl/⌘+Enter'}>افزودن یادداشت</Button>
        <div className="flex flex-wrap items-center gap-inline-sm md:order-first md:me-auto"><Checkbox label="ثبت پشت‌سرهم" checked={continuous} onChange={(e) => onContinuousChange(e.target.checked)} />
          <span className="body-sm text-text-subtle" role="status">{savedText}</span></div></>}
    >
      <div className="flex flex-col gap-stack-md">
        {switcher}
        <div ref={box}>
          <MentionTextarea label="متن یادداشت" structure="lists" rows={6} value={text} onValueChange={onTextChange} objects={objects} placeholder="بنویس یا بچسبان"
            hint="جایی فرستاده نمی‌شود. هر خطش بعداً می‌تواند فکر شود." />
        </div>
        <UnsentAdds wid={wid} kind="note" onEdit={text.trim() ? undefined : (t) => { onTextChange(t); focusBox(); }} />
        <NodePickerField label="کجا برود؟" nodes={nodes} value={node} onChange={onNodeChange} onCreate={onCreateSection} />
      </div>
    </Dialog>
  );
};
