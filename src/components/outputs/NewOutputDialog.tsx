/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { GeneratedDeliverable, TreeNode } from '../../types';
import { titleFromMarkdown } from '../../core/blocks';
import { nowDate } from '../../core/clock';
import type { AddDraft, BoundRequest } from '../../core/addDraft';
import { outputFrom } from '../../core/draftOutput';
import { importTextLimitMessage, LIMITS } from '../../core/limits';
import { saveThenClose } from '../../core/saveFlow';
import type { TellHere } from '../../core/notStored';
import { Alert, Button, Dialog, TextField, formatNumber, useOwnClose } from '../../ui';
import { dataApi, DataApiError } from '../../services/dataApi';
import { changeDraft, storedWhole } from '../../services/unsentDrafts';
import { LabelField, useLabelDraft } from '../shared/LabelField';
import { MentionTextarea } from '../shared/MentionTextarea';
import { AddKindSwitch } from '../shared/AddKindSwitch';
import { packOf, Resumed, useAddWays } from '../shared/AddWays';
import { OutputSectionsField } from './OutputPlaceDialog';

/**
 * «خروجی» of «افزودن» (decisions §۱۷۸, §۱۸۸): a text of her own, kept as an output. It needs no thought, no item and no request, and claims none.
 * Recorded as the answer of a request it is tied to that request and to what the request carried, and the answer to «درخواست دوباره» takes the place
 * of its output; the box says so before it is stored.
 */
export const NewOutputDialog: React.FC<{
  wid: string;
  draft: AddDraft;
  scoped: boolean;
  resumed: boolean;
  nodes: TreeNode[];
  deliverables: GeneratedDeliverable[];
  knownLabels: string[];
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  onClose: () => void;
  onDrop: () => void;
  onSave: (d: GeneratedDeliverable, tell?: TellHere, act?: string) => Promise<boolean>;
  onSaved: (d: GeneratedDeliverable, replaced: boolean) => void;
  onSaveInPieces?: () => void;
}> = ({ wid, draft, scoped, resumed, nodes, deliverables, knownLabels, onCreateSection, onClose, onDrop, onSave, onSaved, onSaveInPieces }) => {
  const { text, basis } = draft, name = draft.title ?? '';
  const sections = draft.outputNodeIds ?? (draft.nodeId ? [draft.nodeId] : []);
  const change = (c: Partial<AddDraft>) => changeDraft(wid, draft.id, c);
  const labels = useLabelDraft(undefined, knownLabels);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const close = useOwnClose(onClose);
  // the words it opened with stay where they came from (the session's draft): closing loses only what was changed here
  const start = useRef(basis ? text : '');
  const words = useRef<HTMLDivElement>(null);
  const quietly = useRef(!!draft.answer); // an answer: she is about to paste, or to look which request it is for
  useEffect(() => { if (!quietly.current) words.current?.querySelector('textarea')?.focus({ preventScroll: true }); }, []);
  const suggested = useMemo(() => (text.trim() ? titleFromMarkdown(text) : ''), [text]);
  const ways = useAddWays({ wid, draft, text, onText: (f) => changeDraft(wid, draft.id, (d) => ({ ...d, text: f(d.text) })), nodes, deliverables, busy, onSaveInPieces });
  const pack = basis ? '' : packOf(draft);
  const replaces = pack ? ways.packs.list.find((p) => p.id === pack)?.replaces : undefined;
  const target = replaces ? deliverables.find((d) => d.id === replaces && !d.archivedAt) : undefined;
  const save = async () => {
    if (busy || !text.trim()) return;
    if (text.trim().length > LIMITS.importTextChars) { setFailed(importTextLimitMessage()); return; }
    setBusy(true); setFailed('');
    const leave = close();
    try {
      let bound: BoundRequest | undefined, content = text.trim();
      if (pack) {
        // what the request carried is what this rests on: the server's record of it, never read from the words
        try {
          const r = await dataApi.parseImport(wid, { text, packId: pack });
          bound = r;
        } catch (e) { setFailed(e instanceof DataApiError ? e.message : 'درخواستش خوانده نشد؛ متنت همین‌جاست. دوباره امتحان کن.'); return; }
        content = content.replace(/<!--\s*mabda-(?:pack|thoughts):[^>]*-->/g, '').trim();
      }
      const over = bound?.packReplaces ? deliverables.find((d) => d.id === bound!.packReplaces && !d.archivedAt) : undefined;
      // one draft makes one output: sent again after an answer that never came, also after a refresh, it is the same one (§۱۸۷)
      const d = outputFrom({ id: `del_own_${draft.id}`, wid, title: name.trim() || titleFromMarkdown(content), content, nodeIds: sections, facets: labels.final(), file: draft.file, ...(basis ? { basis } : {}), at: nowDate().toISOString() }, bound, over);
      const r = await saveThenClose(async () => (await onSave(d)) || undefined, () => { storedWhole(wid, draft.id, text); leave(); });
      if (!r.ok) setFailed('ثبت نشد؛ متنت همین‌جاست. دوباره امتحان کن.'); else onSaved(d, !!over);
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={busy ? undefined : onClose} size={basis ? 'lg' : 'md'} activityKey="output_add" title={!scoped ? 'افزودن' : 'افزودن خروجی'} steady={!basis}
      description={basis ? `پیش‌نویس نشست هم سر جایش می‌ماند.${basis.length ? ` این خروجی بر پایهٔ ${formatNumber(basis.length)} مورد مبنا ثبت می‌شود، با همان نسخه‌ای که کنار این فکر داری.` : ''}` : 'متنی که برای استفاده یا فرستادن آماده کرده‌ای.'}
      dirty={text.trim() !== start.current.trim() || !!name.trim() || labels.final().length > 0 || !!draft.outputNodeIds} keeps={!basis && (!!text.trim() || !!name.trim())} onDiscard={onDrop}
      footer={<><Button variant="ghost" data-cancel className={basis ? undefined : 'hidden md:inline-flex'} disabled={busy} onClick={onClose}>انصراف</Button><Button variant="primary" loading={busy} disabled={!text.trim()} onClick={() => void save()}>{target ? 'به‌روزرسانی خروجی' : 'افزودن خروجی'}</Button></>}>
      <div className="flex flex-col gap-stack-md">
        {!scoped && !basis && <AddKindSwitch wid={wid} draft={draft} />}
        <Resumed on={resumed && !!text.trim()} onLeave={onClose} />
        {failed && <Alert intent="danger">{failed}</Alert>}
        <div ref={words}><MentionTextarea label="متن" structure="full" rows={basis ? 8 : 6} grow value={text} onValueChange={(t) => change({ text: t })} objects={[]} placeholder="بنویس یا بچسبان" under={basis ? undefined : ways.row} /></div>
        {!basis && ways.below}
        {!target && <TextField label="نام" value={name} personal placeholder={suggested || 'از خط اول متن'} onChange={(e) => change({ title: e.target.value || undefined })} />}
        {!target && <OutputSectionsField nodes={nodes} nodeIds={sections} onChange={(outputNodeIds) => change({ outputNodeIds })} onCreate={onCreateSection} />}
        {!target && <LabelField value={labels} />}
      </div>
    </Dialog>
  );
};
