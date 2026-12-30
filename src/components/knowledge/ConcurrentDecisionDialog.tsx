/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';
import { titleAfter } from '../../core/knowledgeGuess';
import { planDecisions, unitBonds, unitOf } from '../../core/decisionGraph';
import { Alert, Button, Card, Dialog, StatusBadge, TextField, Textarea, TypeBadge, knowledgeState } from '../../ui';
import { joinNames } from '../../core/said';
import { clearOnceSaved } from '../../core/saveFlow';
import { WaitingAside } from './WaitingAside';
import { approvalPlacement, ProposalPlacementFields, type ApprovalFields, type ApprovalPlacement } from './ProposalApproval';

export interface TogetherEdit { id: string; title: string; content: string }

/** the title beside a text being edited: the text's own title follows it, one she wrote (before or here) stays (decisions §۱۰۱) */
const followed = (o: ContextObject, d: { title: string; content: string } | undefined, text: string): string =>
  (d && d.title !== titleAfter(o.title, o.content, d.content) ? d.title : titleAfter(o.title, o.content, text));

interface Props {
  open: boolean;
  /** any member of the unit; the unit is read again from the plan, so a member confirmed elsewhere shows as it is now */
  anchorId: string | null;
  objects: ContextObject[];
  relationships: ContextRelationship[];
  nodes: TreeNode[];
  titleOf: (id: string) => string;
  onClose: () => void;
  /** the one act of this surface: the edits she made here, then every member that is not truth yet becomes truth (and what was
   *  read again with the others' new text counts as looked at). Rejects (with the step that failed) so the dialog can stay open */
  onDecide: (ids: string[], edits: TogetherEdit[], placements: Record<string, ApprovalPlacement>) => Promise<boolean>;
  /** one member in its own full form (kind, section, links, history); this surface closes first */
  onOpenOne: (id: string) => void;
}

/**
 * «تصمیم همزمان»: a concurrent unit is ONE decision with several members (each rests on another; decisionGraph.planDecisions), so it
 * is read, adjusted and settled in one place. Every member is shown whole with what it rests on inside the unit (the bond is the
 * reason they are here together), each can be rewritten in place, and one act («تأیید با هم») settles them together. This is not a
 * bulk «approve all» on a list of titles (decisions §۸۰ rejected that): the full text of every member is on the surface the act
 * is pressed on, and the act is the meaning of the unit (none of them is settled until all are).
 */
export const ConcurrentDecisionDialog: React.FC<Props> = ({ open, anchorId, objects, relationships, nodes, titleOf, onClose, onDecide, onOpenOne }) => {
  const unit = useMemo(() => (anchorId ? unitOf(planDecisions(objects, relationships), anchorId) : undefined), [anchorId, objects, relationships]);
  const ids = unit?.ids ?? [];
  const bonds = useMemo(() => unitBonds(ids, relationships), [ids.join('|'), relationships]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(objects.map((o) => [o.id, o]));
  const [drafts, setDrafts] = useState<Record<string, { title: string; content: string }>>({});
  const [fields, setFields] = useState<Record<string, ApprovalFields>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // «read together» is checked, not assumed: a member counts as seen once most of it has been on screen. Pressing «تأیید با هم» while
  // one has not been brings that one into view instead of confirming (the press stays live and shows what is missing, patterns.md
  // §6). Where every member fits on the screen (most units on a laptop) all are seen at once and nothing changes for her
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const refs = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => { if (open) { setDrafts({}); setFields({}); setEditing(null); setError(null); setSeen(new Set()); } }, [open, anchorId]);
  useEffect(() => {
    if (!open || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      // most of it on screen, or, for a member taller than the screen (being edited on a phone), half the screen filled by it
      const now = entries.filter((e) => e.isIntersecting && (e.intersectionRatio >= 0.6 || e.intersectionRect.height >= 0.5 * (e.rootBounds?.height ?? Infinity))).map((e) => (e.target as HTMLElement).dataset.member!).filter(Boolean);
      if (now.length) setSeen((cur) => (now.every((id) => cur.has(id)) ? cur : new Set([...cur, ...now])));
    }, { threshold: [0, 0.25, 0.5, 0.6, 1] });
    const t = setTimeout(() => refs.current.forEach((el) => io.observe(el)), 0);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [open, ids.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const edits: TogetherEdit[] = ids.flatMap((id) => {
    const o = byId.get(id);
    const d = drafts[id];
    if (!o || !d) return [];
    const title = d.title.trim(), content = d.content.trim();
    return title && content && (title !== o.title || content !== o.content) ? [{ id, title, content }] : [];
  });
  const emptyField = ids.some((id) => drafts[id] && (!drafts[id].title.trim() || !drafts[id].content.trim()));
  const unsettled = ids.filter((id) => byId.get(id)?.status !== 'Confirmed');
  const proposed = ids.flatMap((id) => { const item = byId.get(id); return item?.status === 'Proposed' ? [item] : []; });
  const placements = Object.fromEntries(proposed.flatMap((item) => {
    const placement = approvalPlacement(item, nodes, fields[item.id]);
    return placement ? [[item.id, placement] as const] : [];
  }));
  const ready = Object.keys(placements).length === proposed.length;
  const canDecide = (unsettled.length > 0 || edits.length > 0) && !emptyField;

  const decide = async () => {
    const unseen = typeof IntersectionObserver === 'undefined' ? undefined : bonds.find((b) => !seen.has(b.id) && refs.current.has(b.id));
    if (unseen) { const el = refs.current.get(unseen.id)!; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }); return; }
    setBusy(true); setError(null);
    try { await clearOnceSaved(() => onDecide(ids, edits, placements), onClose); } catch { setError('همه با هم تأیید نشدند. انتخاب‌ها و نوشته‌ها مانده‌اند؛ دوباره امتحان کن.'); } finally { setBusy(false); }
  };

  if (!unit || !unit.concurrent) return null;
  return (
    <Dialog
      open={open} onClose={busy ? undefined : onClose} size="xl" title="تصمیم همزمان" dirty={edits.length > 0}
      description={unsettled.length || edits.length ? 'هرکدام بر دیگری تکیه دارد؛ کنار هم بخوانشان و با هم تأییدشان کن.' : 'هرکدام بر دیگری تکیه دارد؛ همه با هم تأیید شده‌اند.'}
      footer={<>
        <Button variant="secondary" data-cancel onClick={onClose} disabled={busy}>{canDecide ? 'انصراف' : 'بستن'}</Button>
        {canDecide && <Button variant="primary" iconStart="Check" disabled={!ready} loading={busy} onClick={() => void decide()}>تأیید با هم</Button>}
      </>}
    >
      <div className="flex flex-col gap-stack-lg">
        {error && <Alert intent="danger" action={<Button size="sm" variant="secondary" iconStart="RefreshCw" onClick={() => void decide()}>دوباره</Button>}>{error}</Alert>}
        {/* the step this unit sits in: what it waits for outside itself (the order of decisions, AttentionPanel) */}
        {unit.blockedBy.length > 0 && (
          <p className="body-sm text-text-subtle" data-testid="together-waits">
            پیش از این‌ها، {joinNames(unit.blockedBy.map(titleOf))} هنوز تأیید نشده است.{' '}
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
              <li key={id} data-member={id} ref={(el) => { if (el) refs.current.set(id, el); else refs.current.delete(id); }}>
                <Card knowledge={knowledgeState(o)} padding="md" className="flex flex-col gap-stack-sm" data-testid="together-member">
                  <div className="flex flex-wrap items-center gap-inline-sm">
                    <TypeBadge value={o.type} />
                    <StatusBadge value={o.status} />
                    {changed && <span className="body-sm text-text-subtle">ویرایش‌شده</span>}
                  </div>
                  {isEditing ? (
                    <div className="flex flex-col gap-stack-sm">
                      <TextField label="عنوان" value={d?.title ?? o.title} onChange={(e) => setDrafts((x) => ({ ...x, [id]: { title: e.target.value, content: x[id]?.content ?? o.content } }))} error={d && !d.title.trim() ? 'عنوان خالی است.' : undefined} />
                      <Textarea label="متن" rows={4} value={d?.content ?? o.content} onChange={(e) => setDrafts((x) => ({ ...x, [id]: { title: followed(o, x[id], e.target.value), content: e.target.value } }))} error={d && !d.content.trim() ? 'متن خالی است.' : undefined} />
                    </div>
                  ) : (
                    <>
                      <p className="headline text-text-default">{d?.title.trim() || o.title}</p>
                      <p className="body whitespace-pre-wrap text-text-default">{d?.content.trim() || o.content}</p>
                    </>
                  )}
                  {o.status === 'Proposed' && <ProposalPlacementFields proposal={o} nodes={nodes} value={fields[id]} onChange={(next) => setFields((cur) => ({ ...cur, [id]: next }))} />}
                  {restsOn.length > 0 && <p className="body-sm text-text-subtle">تکیه دارد بر {joinNames(restsOn.map(titleOf))}</p>}
                  <WaitingAside item={o} objects={objects} nodes={nodes} relationships={relationships} />
                  <div className="flex flex-wrap items-center gap-inline-xs">
                    <Button size="sm" variant="ghost" iconStart={isEditing ? undefined : 'Pencil'} onClick={() => setEditing(isEditing ? null : id)}>{isEditing ? 'بستن ویرایش' : 'ویرایش'}</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => onOpenOne(id)}>باز کردن</Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ol>
        {edits.length > 0 && <p className="body-sm text-text-subtle">متن قبلیِ موردهای ویرایش‌شده در «تاریخچه» می‌ماند.</p>}
      </div>
    </Dialog>
  );
};
