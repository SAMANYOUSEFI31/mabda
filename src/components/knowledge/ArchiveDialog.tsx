/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import type { ContextObject, GeneratedDeliverable, TreeNode, Workspace } from '../../types';
import { dataApi, DataApiError } from '../../services/dataApi';
import { Alert, Badge, Button, Dialog, EmptyState, Icon, Markdown, SegmentedControl, Spinner, StatusBadge, TextBody, TypeBadge, formatJalaliDate, formatNumber, useToast } from '../../ui';
import { DangerDialog, PurgeDialog } from '../shared/Removal';
import { DELETED_SECTION, labelOf } from '../../core/nodeTree';
import { NodePickerField } from '../structure/NodePicker';
import { Facts } from '../shared/Facts';

export type ArchiveSection = 'knowledge' | 'removals' | 'outputs' | 'workspaces';
interface Props {
  open: boolean;
  initialSection?: ArchiveSection;
  workspaceId: string;
  nodes: TreeNode[];
  workspaces: Workspace[];
  currentWorkspaceId: string;
  onClose: () => void;
  /** something came back or went for good: the page reloads its data */
  onChanged: () => void;
  onWorkspacesChange: (list: Workspace[]) => void;
}

/**
 * «بایگانی»: everything that is out of the way, in ONE place, with the same two words everywhere — «برگرداندن» and «حذف دائمی».
 * Knowledge (archived / replaced), recent removals of sections, archived outputs, archived workspaces.
 */
export const ArchiveDialog: React.FC<Props> = (props) => (props.open ? <Inner {...props} /> : null);

const Inner: React.FC<Props> = ({ initialSection = 'knowledge', workspaceId, nodes, workspaces, onClose, onChanged, onWorkspacesChange }) => {
  const toast = useToast();
  const [section, setSection] = useState<ArchiveSection>(initialSection);
  const [data, setData] = useState<Awaited<ReturnType<typeof dataApi.archive>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [purge, setPurge] = useState<ContextObject | null>(null);
  const [deleteWs, setDeleteWs] = useState<Workspace | null>(null);
  /** an archived output to erase for good: asked once, with the exact action on the button (patterns.md §۴) */
  const [dropOut, setDropOut] = useState<GeneratedDeliverable | null>(null);
  /** an old section removal to dismiss from the list permanently */
  const [dropRem, setDropRem] = useState<{ id: string; label: string } | null>(null);
  /** expanded inline previews for knowledge and outputs before restoring or deleting */
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  /** knowledge whose section is gone: where she wants it back (default: the server's nearest living section above) */
  const [dest, setDest] = useState<Record<string, string>>({});
  const load = useCallback(async () => { try { setData(await dataApi.archive(workspaceId)); setError(null); } catch (e) { setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); } }, [workspaceId]);
  useEffect(() => { void load(); }, [load]);
  const nodeLabel = (id: string) => labelOf(nodes, id, DELETED_SECTION);
  const togglePreview = (id: string) => setExpanded((e) => ({ ...e, [id]: !e[id] }));
  const run = async <T,>(key: string, fn: () => Promise<T>, done: string | ((res: T) => string)) => {
    if (busy !== null) return;
    setBusy(key);
    try {
      const res = await fn();
      toast.show({ intent: 'success', message: typeof done === 'function' ? done(res) : done });
      await load();
      onChanged();
    } catch (e) {
      toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.' });
    } finally {
      setBusy(null);
    }
  };
  const archivedWs = workspaces.filter((w) => w.archivedAt);
  const counts = { knowledge: data?.objects.length ?? 0, removals: data?.removals.length ?? 0, outputs: data?.deliverables.length ?? 0, workspaces: archivedWs.length };
  const label = (k: ArchiveSection, t: string) => (counts[k] ? `${t} (${formatNumber(counts[k])})` : t);

  /**
   * One row = one thing and two decisions. Its name is the disclosure (tap it to read the text before deciding: iOS «Recently
   * Deleted» reads an item by opening it), so the row carries only «برگرداندن» and «حذف دائمی…» and fits one line of buttons on a phone.
   */
  const row = (key: string, main: React.ReactNode, sub: React.ReactNode, actions: React.ReactNode, body?: React.ReactNode, toggle?: { open: boolean; onToggle: () => void; label: string }) => {
    const head = (
      <span className="flex min-w-space-0 flex-1 flex-col gap-stack-xs text-start">
        <span className="flex flex-wrap items-center gap-inline-xs">{main}</span>
        <span className="caption text-text-subtle">{sub}</span>
      </span>
    );
    return (
      <li key={key} className="flex flex-col gap-stack-xs rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md">
        {toggle
          ? <button type="button" aria-expanded={toggle.open} aria-label={`${toggle.open ? 'بستن متن' : 'خواندن متن'} «${toggle.label}»`} onClick={toggle.onToggle} className="flex min-h-touch w-full items-center gap-inline-sm rounded-control-sm text-start">
              {head}<Icon name={toggle.open ? 'ChevronUp' : 'ChevronDown'} size="sm" className="text-icon-subtle" />
            </button>
          : head}
        {body && <div className="border-t border-border-subtle pt-inset-sm">{body}</div>}
        <div className="flex flex-wrap items-center justify-end gap-inline-xs">{actions}</div>
      </li>
    );
  };

  return (
    <>
      <Dialog open onClose={onClose} size="lg" activityKey="archive" title="بایگانی" description="هرچه بایگانی یا حذف کرده‌ای این‌جاست. «برگرداندن» همه‌چیز را مثل قبل برمی‌گرداند؛ «حذف دائمی» برنمی‌گردد."
        footer={<Button variant="ghost" data-cancel onClick={onClose}>بستن</Button>}>
        <div className="flex flex-col gap-stack-md">
          <SegmentedControl label="بخش بایگانی" value={section} onChange={(v) => setSection(v as ArchiveSection)} items={[
            { id: 'knowledge', label: label('knowledge', 'موردها') }, { id: 'removals', label: label('removals', 'بخش‌ها') },
            { id: 'outputs', label: label('outputs', 'خروجی‌ها') }, { id: 'workspaces', label: label('workspaces', 'فضاها') },
          ]} />
          {error && <Alert intent="danger">{error}</Alert>}
          {!data && !error && <div className="flex justify-center p-inset-xl"><Spinner /></div>}
          {data && section === 'knowledge' && (data.objects.length === 0
            ? <EmptyState title="بایگانی خالی است" description="هر موردی که بایگانی کنی با همهٔ تاریخچه‌اش این‌جا می‌ماند." />
            : <ul className="flex flex-col gap-stack-xs" aria-label="موردهای بایگانی‌شده" data-testid="archive-knowledge">
              {data.objects.map((o) => {
                const sup = data.supersededBy?.[o.id];
                const isOpen = !!expanded[o.id];
                return row(o.id,
                  <><span className="body text-text-default">{o.title}</span><TypeBadge value={o.type} /><StatusBadge value={o.status} /></>,
                  <Facts sections={[nodeLabel(o.nodeId)]} labels={o.facets} rest={[formatJalaliDate(o.updatedAt), o.status === 'Superseded' && (sup ? `جایگزین‌شده با «${sup.title}»${sup.active ? '' : ' (غیرفعال)'}` : 'جایگزین‌شده')]} />,
                  <>
                    {data.restoreTo?.[o.id] && (
                      <NodePickerField label="برگرداندن به" nodes={nodes} value={dest[o.id] ?? data.restoreTo[o.id]} onChange={(v) => setDest((d) => ({ ...d, [o.id]: v }))} />
                    )}
                    <Button size="sm" variant="ghost" iconStart="Trash2" disabled={busy !== null} aria-label={`حذف دائمی «${o.title}»`} onClick={() => setPurge(o)}>حذف دائمی…</Button>
                    <Button
                      size="sm" variant="secondary" iconStart="Undo2" loading={busy === `r${o.id}`} disabled={busy !== null}
                      onClick={() => {
                        const to = data.restoreTo?.[o.id] ? (dest[o.id] ?? data.restoreTo[o.id]) : undefined;
                        void run(`r${o.id}`, () => dataApi.restoreObject(workspaceId, o.id, to), (res) => {
                          const where = to ? ` به «${nodeLabel(to)}»` : '';
                          if (res.as === 'draft') return `متن قبلی پیش‌نویسِ «${res.object.title}» شد؛ در «خانه» منتظر توست.`;
                          if (res.as === 'proposal') return `«${o.title}»${where} به‌صورت پیشنهاد برگشت؛ در «خانه» منتظر توست.`;
                          return `«${o.title}»${where} برگشت.`;
                        });
                      }}
                    >برگرداندن</Button>
                  </>,
                  isOpen ? (
                    <div className="flex flex-col gap-stack-xs">
                      <TextBody text={o.content || 'متنی ثبت نشده است.'} />
                      {o.status === 'Superseded' && sup?.active && (
                        <p className="caption text-text-subtle">{sup.draft
                          ? `«${sup.title}» حالا در مبناست. «برگرداندن» این متن را پیش‌نویسِ آن می‌کند تا کنار متن فعلی ببینی و تأیید کنی.`
                          : `«${sup.title}» حالا در مبناست. «برگرداندن» این را پیشنهاد می‌کند تا دوباره میان این دو تصمیم بگیری.`}</p>
                      )}
                    </div>
                  ) : undefined,
                  { open: isOpen, onToggle: () => togglePreview(o.id), label: o.title },
                );
              })}
            </ul>)}
          {data && section === 'removals' && (data.removals.length === 0
            ? <EmptyState title="حذف تازه‌ای نیست" description="بخشی که حذف یا با زیربخش‌هایش بایگانی کنی تا وقتی برنگردانی اینجا می‌ماند." />
            : <ul className="flex flex-col gap-stack-xs" aria-label="حذف‌های اخیر">
              {data.removals.map((r) => row(r.id, <span className="body text-text-default">{r.label}</span>, formatJalaliDate(r.createdAt),
                <>
                  <Button size="sm" variant="ghost" iconStart="Trash2" disabled={busy !== null} aria-label={`پاک کردن از فهرست: ${r.label}`} onClick={() => setDropRem({ id: r.id, label: r.label })}>پاک کردن…</Button>
                  <Button size="sm" variant="secondary" iconStart="Undo2" loading={busy === r.id} disabled={busy !== null} onClick={() => run(r.id, () => dataApi.undoRemoval(workspaceId, r.id), 'برگشت؛ بخش‌ها و موردهایشان همان‌طور که بودند.')}>برگرداندن</Button>
                </>))}
            </ul>)}
          {data && section === 'outputs' && (data.deliverables.length === 0
            ? <EmptyState title="خروجی بایگانی‌شده‌ای نیست" description="خروجی‌ای که بایگانی کنی از فهرست بیرون می‌رود و این‌جا می‌ماند." />
            : <ul className="flex flex-col gap-stack-xs" aria-label="خروجی‌های بایگانی‌شده">
              {data.deliverables.map((d: GeneratedDeliverable) => {
                const isOpen = !!expanded[d.id];
                return row(d.id,
                  <span className="body text-text-default">{d.title}</span>,
                  <>{formatJalaliDate(d.archivedAt ?? d.createdAt)}{d.usedContext?.length ? `، بر پایهٔ ${formatNumber(d.usedContext.length)} مورد` : ''}</>,
                  <>
                    <Button size="sm" variant="ghost" iconStart="Trash2" disabled={busy !== null} aria-label={`حذف دائمی «${d.title}»`} onClick={() => setDropOut(d)}>حذف دائمی…</Button>
                    <Button size="sm" variant="secondary" iconStart="Undo2" loading={busy === d.id} disabled={busy !== null} onClick={() => run(d.id, () => dataApi.restoreDeliverable(workspaceId, d.id), `«${d.title}» برگشت.`)}>برگرداندن</Button>
                  </>,
                  isOpen ? (
                    <div className="max-h-overlay-xs overflow-y-auto">
                      <Markdown variant="output">{d.content || 'متنی ثبت نشده است.'}</Markdown>
                    </div>
                  ) : undefined,
                  { open: isOpen, onToggle: () => togglePreview(d.id), label: d.title },
                );
              })}
            </ul>)}
          {section === 'workspaces' && (archivedWs.length === 0
            ? <EmptyState title="فضای بایگانی‌شده‌ای نیست" description="فضایی که بایگانی کنی از منو بیرون می‌رود و همه‌چیزش این‌جا می‌ماند." />
            : <ul className="flex flex-col gap-stack-xs" aria-label="فضاهای بایگانی‌شده">
              {archivedWs.map((w) => row(w.id, <><span className="body text-text-default">{w.name}</span>{w.isDemo && <Badge intent="neutral" icon={false}>نمونه</Badge>}</>, w.archivedAt ? formatJalaliDate(w.archivedAt) : '',
                <>
                  <Button size="sm" variant="ghost" iconStart="Trash2" disabled={busy !== null} aria-label={`حذف دائمی فضای «${w.name}»`} onClick={() => setDeleteWs(w)}>حذف دائمی…</Button>
                  <Button size="sm" variant="secondary" iconStart="Undo2" loading={busy === w.id} disabled={busy !== null} onClick={() => run(w.id, async () => { onWorkspacesChange((await dataApi.archiveWorkspace(w.id, false)).workspaces); }, `«${w.name}» برگشت.`)}>برگرداندن</Button>
                </>))}
            </ul>)}
        </div>
      </Dialog>
      <Dialog
        open={!!dropOut} onClose={() => setDropOut(null)} size="sm" alert activityKey="archive" title={dropOut ? `«${dropOut.title}» برای همیشه حذف شود؟` : ''}
        description="این کار برنمی‌گردد. اگر شاید باز لازمش شود، بگذار در بایگانی بماند."
        footer={<><Button variant="ghost" onClick={() => setDropOut(null)}>بماند</Button><Button variant="danger" loading={!!dropOut && busy === `x${dropOut.id}`} onClick={async () => { const d = dropOut!; await run(`x${d.id}`, () => dataApi.deleteDeliverable(workspaceId, d.id), `«${d.title}» حذف شد.`); setDropOut(null); }}>حذف دائمی</Button></>}
      />
      <Dialog
        open={!!dropRem} onClose={() => setDropRem(null)} size="sm" alert activityKey="archive" personal title="این ردیف از فهرست پاک شود؟"
        description={`${dropRem?.label ?? ''}. دیگر نمی‌شود این بخش‌ها را یک‌جا برگرداند. موردها و یادداشت‌هایشان هر جا هستند همان‌جا می‌مانند.`}
        footer={<><Button variant="ghost" onClick={() => setDropRem(null)}>بماند</Button><Button variant="danger" loading={!!dropRem && busy === `d${dropRem.id}`} onClick={async () => { const r = dropRem!; await run(`d${r.id}`, () => dataApi.dismissRemoval(workspaceId, r.id), 'از فهرست پاک شد.'); setDropRem(null); }}>پاک کردن</Button></>}
      />
      <PurgeDialog workspaceId={workspaceId} object={purge} onClose={() => setPurge(null)} onDone={(r) => { setPurge(null); toast.show({ intent: 'success', message: `برای همیشه حذف شد${r.scrubbed.thoughts ? `؛ ${formatNumber(r.scrubbed.thoughts)} فکر هم پاک شد` : ''}.` }); void load(); onChanged(); }} />
      <DangerDialog
        open={!!deleteWs} onClose={() => setDeleteWs(null)} title={`حذف دائمی «${deleteWs?.name ?? ''}»`}
        description="همه‌چیز این فضا پاک می‌شود و تو دیگر نمی‌توانی برش گردانی. (برای این‌که چیزی پنهان نماند: یک نسخه تا ۱۴ روز در پشتیبان‌های روزانهٔ سرور می‌ماند و بعد خودبه‌خود پاک می‌شود؛ نسخه‌ای که صاحب مبدأ قبلاً دانلود کرده، تا خودش پاکش نکند می‌ماند.) فضاهای دیگر دست نمی‌خورند."
        confirmLabel="حذف دائمی فضا" typed={deleteWs && !deleteWs.isDemo ? { phrase: deleteWs.name, label: 'نام فضا' } : undefined} ack="می‌دانم که این کار برنمی‌گردد"
        onConfirm={async () => { if (!deleteWs) return; try { const r = await dataApi.deleteWorkspace(deleteWs.id, deleteWs.name); onWorkspacesChange(r.workspaces); setDeleteWs(null); toast.show({ intent: 'success', message: `«${deleteWs.name}» برای همیشه حذف شد.` }); } catch (e) { toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'حذف نشد؛ دوباره امتحان کن.' }); } }}
      />
    </>
  );
};
