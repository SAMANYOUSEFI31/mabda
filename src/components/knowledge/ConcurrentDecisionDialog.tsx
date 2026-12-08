/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ContextObject, ContextRelationship } from '../../types';
import { planDecisions, unitBonds, unitOf } from '../../core/decisionGraph';
import { Alert, Button, Card, Dialog, StatusBadge, TextField, Textarea, TypeBadge, knowledgeState } from '../../ui';

export interface TogetherEdit { id: string; title: string; content: string }

interface Props {
  open: boolean;
  /** any member of the unit; the unit is read again from the plan, so a member confirmed elsewhere shows as it is now */
  anchorId: string | null;
  objects: ContextObject[];
  relationships: ContextRelationship[];
  titleOf: (id: string) => string;
  onClose: () => void;
  /** the one act of this surface: the edits she made here, then every member that is not truth yet becomes truth (and what was
   *  read again with the others' new text counts as looked at). Rejects (with the step that failed) so the dialog can stay open */
  onDecide: (ids: string[], edits: TogetherEdit[]) => Promise<void>;
  /** one member in its own full form (kind, section, links, history); this surface closes first */
  onOpenOne: (id: string) => void;
}

/**
 * «تصمیم همزمان»: a concurrent unit is ONE decision with several members (each rests on another; decisionGraph.planDecisions), so it
 * is read, adjusted and settled in one place. Every member is shown whole with what it rests on inside the unit (the bond is the
 * reason they are here together), each can be rewritten in place, and one act («تأیید با هم») settles them together. This is not a
 * bulk «approve all» on a list of titles (decisions.md §۸۰ rejected that): the full text of every member is on the surface the act
 * is pressed on, and the act is the meaning of the unit (none of them is settled until all are).
 */
export const ConcurrentDecisionDialog: React.FC<Props> = ({ open, anchorId, objects, relationships, titleOf, onClose, onDecide, onOpenOne }) => {
  const unit = useMemo(() => (anchorId ? unitOf(planDecisions(objects, relationships), anchorId) : undefined), [anchorId, objects, relationships]);
  const ids = unit?.ids ?? [];
  const bonds = useMemo(() => unitBonds(ids, relationships), [ids.join('|'), relationships]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(objects.map((o) => [o.id, o]));
  const [drafts, setDrafts] = useState<Record<string, { title: string; content: string }>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setDrafts({}); setEditing(null); setError(null); } }, [open, anchorId]);

  const edits: TogetherEdit[] = ids.flatMap((id) => {
    const o = byId.get(id);
    const d = drafts[id];
    if (!o || !d) return [];
    const title = d.title.trim(), content = d.content.trim();
    return title && content && (title !== o.title || content !== o.content) ? [{ id, title, content }] : [];
  });
  const emptyField = ids.some((id) => drafts[id] && (!drafts[id].title.trim() || !drafts[id].content.trim()));
  const unsettled = ids.filter((id) => byId.get(id)?.status !== 'Confirmed');
  const canDecide = (unsettled.length > 0 || edits.length > 0) && !emptyField;

  const decide = async () => {
    setBusy(true); setError(null);
    try { await onDecide(ids, edits); onClose(); } catch { setError('همه با هم تأیید نشدند. آنچه انجام شد ماند؛ دوباره بزن تا بقیه هم انجام شود.'); } finally { setBusy(false); }
  };

  if (!unit || !unit.concurrent) return null;
  return (
    <Dialog
      open={open} onClose={busy ? undefined : onClose} size="xl" title="تصمیم همزمان" dirty={edits.length > 0}
      description={unsettled.length || edits.length ? 'هرکدام بر دیگری تکیه دارد؛ کنار هم بخوانشان و با هم تأییدشان کن.' : 'هرکدام بر دیگری تکیه دارد؛ همه با هم تأیید شده‌اند.'}
      footer={<>
        <Button variant="secondary" data-cancel onClick={onClose} disabled={busy}>{canDecide ? 'انصراف' : 'بستن'}</Button>
        {canDecide && <Button variant="primary" iconStart="Check" loading={busy} onClick={() => void decide()}>تأیید با هم</Button>}
      </>}
    >
      <div className="flex flex-col gap-stack-lg">
        {error && <Alert intent="danger" action={<Button size="sm" variant="secondary" iconStart="RefreshCw" onClick={() => void decide()}>دوباره</Button>}>{error}</Alert>}
        {/* the step this unit sits in: what it waits for outside itself (the order of decisions, AttentionPanel) */}
        {unit.blockedBy.length > 0 && (
          <p className="body-sm text-text-subtle" data-testid="together-waits">
            پیش از این‌ها، {unit.blockedBy.map((id) => `«${titleOf(id)}»`).join('، ')} هنوز تأیید نشده است.{' '}
            <Button size="sm" variant="ghost" onClick={() => onOpenOne(unit.blockedBy[0])}>باز کردن</Button>
          </p>
        )}
        <ol className="flex flex-col gap-stack-md" aria-label="اعضای این تصمیم">
          {bonds.map(({ id, restsOn }) => {
            const o = byId.get(id);
            if (!o) return null;
            const d = drafts[id];
            const isEditing = editing === id;
            const changed = edits.some((e) => e.id === id);
            return (
              <li key={id}>
                <Card knowledge={knowledgeState(o)} padding="md" className="flex flex-col gap-stack-sm" data-testid="together-member">
                  <div className="flex flex-wrap items-center gap-inline-sm">
                    <TypeBadge value={o.type} />
                    <StatusBadge value={o.status} />
                    {changed && <span className="body-sm text-text-subtle">ویرایش‌شده</span>}
                  </div>
                  {isEditing ? (
                    <div className="flex flex-col gap-stack-sm">
                      <TextField label="عنوان" value={d?.title ?? o.title} onChange={(e) => setDrafts((x) => ({ ...x, [id]: { title: e.target.value, content: x[id]?.content ?? o.content } }))} error={d && !d.title.trim() ? 'عنوان خالی است.' : undefined} />
                      <Textarea label="متن" rows={4} value={d?.content ?? o.content} onChange={(e) => setDrafts((x) => ({ ...x, [id]: { title: x[id]?.title ?? o.title, content: e.target.value } }))} error={d && !d.content.trim() ? 'متن خالی است.' : undefined} />
                    </div>
                  ) : (
                    <>
                      <p className="headline text-text-default">{d?.title.trim() || o.title}</p>
                      <p className="body whitespace-pre-wrap text-text-default">{d?.content.trim() || o.content}</p>
                    </>
                  )}
                  {restsOn.length > 0 && <p className="body-sm text-text-subtle">تکیه دارد بر {restsOn.map((x) => `«${titleOf(x)}»`).join(' و ')}</p>}
                  <div className="flex flex-wrap items-center gap-inline-xs">
                    <Button size="sm" variant="ghost" iconStart={isEditing ? undefined : 'Pencil'} onClick={() => setEditing(isEditing ? null : id)}>{isEditing ? 'بستن ویرایش' : 'ویرایش'}</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => onOpenOne(id)}>باز کردن</Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ol>
        {edits.length > 0 && <p className="body-sm text-text-subtle">متن قبلیِ هر مورد ویرایش‌شده در «نسخه‌ها»یش می‌ماند.</p>}
      </div>
    </Dialog>
  );
};
