/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GeneratedDeliverable, TreeNode, UsedContextRef } from '../../types';
import { titleFromMarkdown } from '../../core/blocks';
import { nowDate } from '../../core/clock';
import { clientId } from '../../core/ids';
import { Alert, Button, Dialog, TextField, formatNumber } from '../../ui';
import { NodePickerField } from '../structure/NodePicker';
import { LabelField, useLabelDraft } from '../shared/LabelField';
import { MentionTextarea } from '../shared/MentionTextarea';

/**
 * «خروجی» of «افزودن» (decisions §۱۷۸): a text of her own, kept as an output. It needs no thought, no item and no request, and claims none: an
 * output with nothing behind it says so in its row, and she links it there when it does rest on something. The words are held by the
 * caller, so closing or a refresh loses nothing.
 */
export const NewOutputDialog: React.FC<{
  wid: string;
  nodes: TreeNode[];
  /** where she stands; '' = the whole space, and the output then has no section until she gives it one */
  initialNode: string;
  knownLabels: string[];
  name: string;
  onName: (v: string) => void;
  text: string;
  onText: (v: string) => void;
  /** made in a «نشست» (§۱۸۰): the items of «مبنا» that stood beside it, in the version she had there, are what it rests on */
  basis?: UsedContextRef[];
  switcher?: (nodeId: string) => React.ReactNode;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onClose: () => void;
  onSave: (d: GeneratedDeliverable) => Promise<boolean>;
  onSaved: (d: GeneratedDeliverable) => void;
}> = ({ wid, nodes, initialNode, knownLabels, name, onName, text, onText, basis, switcher, onCreateSection, onClose, onSave, onSaved }) => {
  const [node, setNode] = useState(initialNode);
  const labels = useLabelDraft(undefined, knownLabels);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // one opening makes one output: pressed again after an answer that never came, it is the same one
  const id = useRef(clientId('del_own'));
  // the words it opened with stay where they came from (the session's draft): closing loses only what was changed here
  const start = useRef(basis ? text : '');
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => { words.current?.querySelector('textarea')?.focus({ preventScroll: true }); }, []);
  const suggested = useMemo(() => (text.trim() ? titleFromMarkdown(text) : ''), [text]);
  const save = async () => {
    if (busy || !text.trim()) return;
    setBusy(true); setFailed(false);
    try {
      const facets = labels.final();
      const d: GeneratedDeliverable = {
        id: id.current, workspaceId: wid, workstreamId: 'external', deliverableId: id.current, title: name.trim() || suggested, content: text.trim(),
        executionMode: 'auto', usedContext: basis ?? [], nodeIds: node ? [node] : [], ...(facets.length ? { facets } : {}), rebuildCount: 0, createdAt: nowDate().toISOString(),
      };
      if (!(await onSave(d))) { setFailed(true); return; }
      onText(''); onName('');
      onClose(); onSaved(d);
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} size="lg" activityKey="output_add" title={switcher ? 'افزودن' : 'افزودن خروجی'} steady={!!switcher}
      description={basis ? `پیش‌نویس نشست هم سر جایش می‌ماند.${basis.length ? ` این خروجی بر پایهٔ ${formatNumber(basis.length)} مورد مبنا ثبت می‌شود، با همان نسخه‌ای که کنار این فکر داری.` : ''}` : 'متنی که برای استفاده یا فرستادن آماده کرده‌ای.'}
      dirty={text.trim() !== start.current.trim() || !!name.trim() || labels.final().length > 0} keeps={!basis && (!!text.trim() || !!name.trim())} onDiscard={() => { onText(''); onName(''); }}
      footer={<><Button variant="ghost" data-cancel disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!text.trim()} onClick={() => void save()}>افزودن خروجی</Button></>}>
      <div className="flex flex-col gap-stack-lg">
        {switcher?.(node)}
        {failed && <Alert intent="danger">ثبت نشد؛ متنت همین‌جاست. دوباره امتحان کن.</Alert>}
        <div ref={words}><MentionTextarea label="متن" structure="full" rows={8} value={text} onValueChange={onText} objects={[]} placeholder="بنویس یا بچسبان" /></div>
        <TextField label="نام" value={name} personal placeholder={suggested || 'از خط اول متن'} onChange={(e) => onName(e.target.value)} />
        <div className="flex flex-col gap-stack-xs">
          <NodePickerField label="کجا برود؟" nodes={nodes} value={node} placeholder="بی‌بخش، برای کل فضا" onChange={setNode} onCreate={onCreateSection} />
          {node && <span><Button type="button" size="sm" variant="ghost" onClick={() => setNode('')}>بی‌بخش بماند</Button></span>}
        </div>
        <LabelField value={labels} />
      </div>
    </Dialog>
  );
};
