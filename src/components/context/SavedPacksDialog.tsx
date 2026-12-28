/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { ContextObject, PackSelection, SavedPack, TreeNode } from '../../types';
import { dataApi, DataApiError } from '../../services/dataApi';
import { SectionChecklist } from '../structure/SectionChecklist';
import { SCOPE_LOST_FA, coveredDescendants, pickedSaid, scopeLost, scopeSeeds, togglePickedSection } from '../../core/packScope';
import { KIND_LABEL } from '../../core/aiRequest';
import type { RequestKind } from '../../core/aiRequest';
import { Alert, Badge, Button, Checkbox, Dialog, EmptyState, Spinner, TextField, Textarea, formatNumber, useToast, wordCount } from '../../ui';
import type { Explain } from '../../core/scopeExplain';
import { ClosedSection } from '../shared/ClosedSection';
import { ScopeExplain, scopeMissing } from './ScopeExplain';
import { copyWhenReady } from '../../services/clipboard';
import { track } from '../../services/usage';
import { listNames } from '../../core/said';

type PackRow = SavedPack & { tokens: number; /** the same count as the preview's «واژه» (a token is not a word she knows) */ words?: number; counts: { confirmed: number; proposed: number; assumptions: number; rejected: number } };
interface Props { open: boolean; workspaceId: string; nodes: TreeNode[]; objects: Array<Pick<ContextObject, 'id' | 'facets'>>; onClose: () => void; /** «این خط قرمز را ببین / ویرایش کن» from the preview */ onOpenObject?: (id: string) => void; /** «درخواست»: a request for another tool that starts from this pack (and can take open thoughts along) */ onRequest?: (packId: string) => void }

/** a new pack reads the sub-sections of what is picked (the rule of the node chat and of the audit's gaps); an old one keeps what it had */
const EMPTY: PackSelection = { nodeIds: [], facets: [], statuses: [], includeAssumptions: true, withChildren: true, assumptionsByLabel: true };

/** print-friendly copy: a new window with the Markdown as plain RTL text */
export function printPack(name: string, markdown: string) {
  const w = window.open('', '_blank');
  if (!w) return false;
  const esc = markdown.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  w.document.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${name.replace(/</g, '&lt;')}</title><style>body{font:14px/1.9 system-ui,Tahoma,sans-serif;margin:24px}pre{white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${esc}</pre></body></html>`);
  w.document.close(); w.focus(); w.print();
  return true;
}

/** «درخواست‌های ذخیره‌شده» (was «بسته‌های دانش», decisions §۱۲۷): a request kept with its choices, built once and pasted into any outside tool in one click. The AI only gets Confirmed knowledge as fact; assumptions travel apart. */
export const SavedPacksDialog: React.FC<Props> = (props) => (props.open ? <Packs {...props} /> : null);

const Packs: React.FC<Props> = ({ workspaceId, nodes, objects, onClose, onOpenObject, onRequest }) => {
  const toast = useToast();
  const [packs, setPacks] = useState<PackRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  type EditingPack = { id?: string; name: string; instruction: string; selection: PackSelection; kind?: RequestKind; template?: string };
  const [editing, setEditing] = useState<EditingPack | null>(null);
  const [initialSnap, setInitialSnap] = useState('');
  const snapOf = (e: EditingPack) => JSON.stringify({ name: e.name.trim(), instruction: e.instruction.trim(), template: (e.template ?? '').trim(), nodeIds: [...e.selection.nodeIds].sort(), facets: [...e.selection.facets].sort(), statuses: [...e.selection.statuses].sort(), includeAssumptions: e.selection.includeAssumptions, withChildren: e.selection.withChildren });
  const startEdit = (next: EditingPack) => { setInitialSnap(snapOf(next)); setEditing(next); };
  const packDirty = editing !== null && snapOf(editing) !== initialSnap;
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ markdown: string; tokens: number; counts: Record<string, number>; explain: Explain } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const facetNames = useMemo(() => [...new Set(objects.flatMap((o) => o.facets ?? []))].sort((a, b) => a.localeCompare(b)), [objects]);

  const load = useCallback(async () => {
    try { setPacks((await dataApi.listSavedPacks(workspaceId)).packs as PackRow[]); setError(null); } catch (e) { setError(e instanceof DataApiError ? e.message : 'انجام نشد. دوباره امتحان کن.'); }
  }, [workspaceId]);
  useEffect(() => { void load(); }, [load]);

  // the live preview follows the choices (typing waits a moment); it is the same function that renders a saved pack — nothing is stored
  useEffect(() => {
    if (!editing) { setPreview(null); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      dataApi.previewSavedPack(workspaceId, { instruction: editing.instruction, selection: editing.selection, kind: editing.kind, template: editing.template })
        .then((r) => { if (live) { setPreview(r); setPreviewError(null); } })
        .catch((e) => { if (live) setPreviewError(e instanceof DataApiError ? e.message : 'پیش‌نمایش ساخته نشد؛ دوباره.'); });
    }, preview ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, editing?.instruction, editing?.selection, editing?.kind, editing?.template, !!editing]);

  /** what the selection means today: the sections that are left, and how many are gone (core/packScope.ts) */
  const scopeOf = (sel: PackSelection) => scopeSeeds(nodes, sel.nodeIds, sel.withChildren === true);
  const render = async (p: PackRow) => (await dataApi.renderSavedPack(workspaceId, p.id)).markdown;
  const copy = async (p: PackRow) => {
    setBusy(`c${p.id}`);
    try {
      const { ok } = await copyWhenReady(async () => (await dataApi.copySavedPack(workspaceId, p.id)).markdown); // asked inside the tap (iPhone Safari): clipboard.ts
      if (!ok) { toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن، یا دوباره بزن.' }); return; }
      track('action.pack-copy');
      toast.show({ intent: 'success', message: `«${p.name}» کپی شد؛ در هر ابزاری بچسبان.` });
    } catch (e) { toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'کپی نشد؛ دوباره.' }); } finally { setBusy(null); }
  };
  const print = async (p: PackRow) => { setBusy(`p${p.id}`); try { printPack(p.name, await render(p)); } finally { setBusy(null); } };
  const save = async () => {
    if (!editing || !editing.name.trim()) return;
    setBusy('save');
    try {
      if (editing.id) await dataApi.updateSavedPack(workspaceId, editing.id, editing); else await dataApi.createSavedPack(workspaceId, editing);
      setEditing(null); await load();
    } catch (e) { toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'ذخیره نشد؛ دوباره.' }); } finally { setBusy(null); }
  };
  const toggle = <K extends 'nodeIds' | 'facets'>(key: K, v: string) => setEditing((e) => (e ? { ...e, selection: { ...e.selection, [key]: e.selection[key].includes(v) ? e.selection[key].filter((x) => x !== v) : [...e.selection[key], v] } } : e));
  // choosing the labels of an old pack again is a choice made with today's rule, in front of the live preview
  const toggleLabel = (f: string) => { toggle('facets', f); setEditing((e) => (e ? { ...e, selection: { ...e.selection, assumptionsByLabel: true } } : e)); };
  const coveredNodes = useMemo(() => (editing ? coveredDescendants(nodes, editing.selection.nodeIds, editing.selection.withChildren === true) : new Set<string>()), [nodes, editing]);
  const hasSelectedKids = editing ? editing.selection.nodeIds.some((id) => nodes.some((n) => n.parentId === id)) : false;

  return (
    <Dialog
      open onClose={busy === 'save' ? undefined : onClose} dirty={packDirty} onDiscard={() => setEditing(null)} size="xl" activityKey="packs" title="درخواست‌های ذخیره‌شده"
      description="هر بار که کپی کنی، با مبنای همان روز ساخته می‌شود. فقط مبنا به‌عنوان واقعیت می‌رود؛ فرض‌ها جدا و با نشان خودشان."
      footer={editing
        ? <><Button variant="ghost" data-cancel disabled={busy === 'save'} onClick={() => setEditing(null)}>انصراف</Button><Button variant="primary" loading={busy === 'save'} disabled={!editing.name.trim() || scopeLost(scopeOf(editing.selection))} onClick={save}>ذخیرهٔ درخواست</Button></>
        : <><Button variant="secondary" iconStart="Plus" onClick={() => startEdit({ name: '', instruction: '', selection: EMPTY })}>درخواست تازه</Button><Button variant="ghost" data-cancel onClick={onClose}>بستن</Button></>}
    >
      {error && <Alert intent="danger">{error}</Alert>}
      {editing ? (
        <div className="grid grid-cols-1 gap-stack-lg md:grid-cols-2 md:items-start" role="group" aria-label="ویرایش درخواست">
          <div className="flex flex-col gap-stack-md">
          <TextField label="نام درخواست" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="مثلاً: برای نوشتن متن تبلیغ" />
          {editing.kind
            ? <TextField label={`متن درخواست (${KIND_LABEL[editing.kind]})`} value={editing.template ?? ''} onChange={(e) => setEditing({ ...editing, template: e.target.value })} hint="هر بار با مبنای همان روز ساخته می‌شود." />
            : <Textarea label="متن درخواست (اختیاری)" rows={2} value={editing.instruction} onChange={(e) => setEditing({ ...editing, instruction: e.target.value })} placeholder="مثلاً: فقط بر پایهٔ همین‌ها جواب بده و اگر چیزی کم بود بپرس." />}
          <fieldset className="flex flex-col gap-stack-xs">
            <legend className="sr-only">برای کدام بخش‌ها؟</legend>
            <div className="flex flex-wrap items-center justify-between gap-inline-sm rounded-control border border-border-default bg-surface-sunken px-inset-md py-inset-xs">
              <span className="flex min-w-space-0 flex-wrap items-center gap-inline-xs">
                <span className="label text-text-default">برای کدام بخش‌ها؟</span>
                <span className="body-sm text-text-subtle">
                  {pickedSaid(scopeOf(editing.selection), nodes)}
                </span>
              </span>
              {editing.selection.nodeIds.length > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setEditing({ ...editing, selection: { ...editing.selection, nodeIds: [] } })}>کل فضا</Button>
              )}
            </div>
            <SectionChecklist nodes={nodes} picked={editing.selection.nodeIds} covered={coveredNodes}
              onToggle={(id, on) => setEditing((cur) => (cur ? { ...cur, selection: { ...cur.selection, nodeIds: togglePickedSection(nodes, cur.selection.nodeIds, id, on, cur.selection.withChildren === true) } } : cur))} />
          </fieldset>
          {scopeLost(scopeOf(editing.selection)) && <Alert intent="warning">{SCOPE_LOST_FA}</Alert>}
          {hasSelectedKids && <Checkbox label="زیربخش‌های بخش‌های انتخاب‌شده هم بیایند" checked={editing.selection.withChildren === true} onChange={(e) => setEditing({ ...editing, selection: { ...editing.selection, withChildren: e.target.checked } })} />}
          <ClosedSection
            key={editing.id ?? 'new'}
            title="برچسب‌ها و موارد دیگر"
            count={editing.selection.facets.length + editing.selection.statuses.length + (editing.selection.includeAssumptions ? 0 : 1)}
            defaultOpen={editing.selection.facets.length > 0 || editing.selection.statuses.length > 0 || !editing.selection.includeAssumptions}
          >
            <div className="mt-stack-xs flex flex-col gap-stack-md">
              {facetNames.length > 0 && (
                <fieldset className="flex flex-col gap-stack-xs"><legend className="label text-text-default">فقط این برچسب‌ها (هیچ‌کدام = همه)</legend>
                  <div className="flex flex-wrap gap-inline-md">{facetNames.map((f) => <Checkbox key={f} label={f} checked={editing.selection.facets.includes(f)} onChange={() => toggleLabel(f)} />)}</div>
                </fieldset>
              )}
              <fieldset className="flex flex-col gap-stack-xs"><legend className="label text-text-default">غیر از مبنا، چه چیز دیگری بیاید؟</legend>
                <Checkbox label="فرض‌هایی که رویشان کار می‌کنی (جدا، با نشان «فرض»)" checked={editing.selection.includeAssumptions} onChange={(e) => setEditing({ ...editing, selection: { ...editing.selection, includeAssumptions: e.target.checked } })} />
                <Checkbox label="پیشنهادی‌ها (با نشان «تأییدنشده»)" checked={editing.selection.statuses.includes('Proposed')} onChange={(e) => setEditing({ ...editing, selection: { ...editing.selection, statuses: e.target.checked ? [...new Set([...editing.selection.statuses, 'Proposed' as const])] : editing.selection.statuses.filter((x) => x !== 'Proposed') } })} />
                <Checkbox label="قدیمی‌ها (با نشان «تأییدنشده»)" checked={editing.selection.statuses.includes('Needs Review')} onChange={(e) => setEditing({ ...editing, selection: { ...editing.selection, statuses: e.target.checked ? [...new Set([...editing.selection.statuses, 'Needs Review' as const])] : editing.selection.statuses.filter((x) => x !== 'Needs Review') } })} />
              </fieldset>
            </div>
          </ClosedSection>
          {/* no paragraph of the rules here: the preview below says, item by item, what comes and why and what does not (ScopeExplain) */}

          </div>

          <section className="flex flex-col gap-stack-md rounded-control border border-border-default p-inset-lg" aria-label="پیش‌نمایش درخواست" data-testid="pack-preview">
            <h3 className="headline text-text-default">این درخواست چه می‌آورد؟</h3>
            {previewError && <Alert intent="danger">{previewError}</Alert>}
            {!preview && !previewError && <div className="flex items-center gap-inline-sm text-text-subtle"><Spinner label="در حال ساخت" /><span className="body-sm">در حال ساخت…</span></div>}
            {preview && (
              <>
                <div className="flex flex-wrap items-center gap-inline-xs" aria-live="polite">
                  <Badge intent="neutral" icon="Hash">{formatNumber(wordCount(preview.markdown))} واژه</Badge>
                  <Badge icon={false}>{formatNumber(preview.explain.items.length)} مورد می‌آید</Badge>
                  <Badge intent="neutral" icon={false}>{formatNumber(preview.explain.skipped.length)} نمی‌آید</Badge>
                </div>
                <ScopeExplain explain={preview.explain} onOpenObject={onOpenObject} />
                <ClosedSection title="متن دقیقی که کپی می‌شود">
                  <Textarea label="متن درخواست (فقط‌خواندنی)" rows={10} readOnly value={preview.markdown} className="code bidi-plain" />
                </ClosedSection>
              </>
            )}
          </section>
        </div>
      ) : packs === null ? (
        <div className="flex justify-center p-inset-xl"><Spinner /></div>
      ) : packs.length === 0 ? (
        <EmptyState title="درخواست ذخیره‌شده‌ای نداری" description="درخواستی را که تکرار می‌شود یک بار بساز؛ از آن به بعد فقط «کپی» را بزن." />
      ) : (
        <ul className="flex flex-col gap-stack-sm" aria-label="درخواست‌های ذخیره‌شده">
          {packs.map((p) => { const scope = scopeOf(p.selection), lost = scopeLost(scope); return (
            <li key={p.id} className="flex flex-col gap-stack-xs rounded-control border border-border-default p-inset-lg">
              <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                <span className="label text-text-default">{p.name}</span>
                {!lost && <span className="flex flex-wrap items-center gap-inline-xs">
                  {p.words !== undefined && <Badge intent="neutral" icon={false}>{formatNumber(p.words)} واژه</Badge>}
                  <Badge intent="neutral" icon={false}>{formatNumber(p.counts.confirmed)} مورد</Badge>
                  {p.counts.assumptions > 0 && <Badge intent="neutral" icon={false}>{formatNumber(p.counts.assumptions)} فرض</Badge>}
                </span>}
              </div>
              {p.kind && <p className="body-sm text-text-subtle"><Badge intent="neutral" icon={false}>{KIND_LABEL[p.kind]}</Badge> {p.template}</p>}
              {p.instruction && <p className="body-sm text-text-subtle">{p.instruction}</p>}
              {!lost && <p className="caption text-text-subtle">{scope.whole ? 'کل فضا' : `${formatNumber(scope.picked.length)} بخش${p.selection.withChildren ? ' + زیربخش‌ها' : ''}`}{p.selection.facets.length ? `، برچسب: ${listNames(p.selection.facets)}` : ''}</p>}
              {scope.missing.length > 0 && <p className="body-sm text-text-default" data-testid="pack-scope-missing">{lost ? 'بخشی که این درخواست درباره‌اش بود دیگر نیست. از «ویرایش» بخش دیگری انتخاب کن.' : scopeMissing(scope.missing.length)}</p>}
              <div className="flex flex-wrap gap-inline-xs">
                <Button size="sm" variant="secondary" iconStart="Copy" disabled={lost} loading={busy === `c${p.id}`} onClick={() => copy(p)}>کپی</Button>
                {/* the same pack as the start of a request: there, open thoughts can go along with it («افزودن فکرهای باز») */}
                {onRequest && <Button size="sm" variant="ghost" iconStart="PackageOpen" aria-label={`باز کردن درخواست «${p.name}»`} onClick={() => onRequest(p.id)}>باز کردن</Button>}
                <Button size="sm" variant="ghost" iconStart="Pencil" onClick={() => startEdit({ id: p.id, name: p.name, instruction: p.instruction, selection: p.selection, kind: p.kind, template: p.template })}>ویرایش</Button>
                <Button size="sm" variant="ghost" iconStart="Printer" disabled={lost} loading={busy === `p${p.id}`} onClick={() => print(p)}>نسخهٔ چاپی</Button>
                <Button size="sm" variant="ghost" iconStart="Trash2" onClick={async () => { try { const r = await dataApi.deleteSavedPack(workspaceId, p.id); await load(); const gone = r.pack; toast.show({ intent: 'success', message: `درخواست «${p.name}» حذف شد.`, duration: 10000, ...(gone ? { action: { label: 'واگرد', onClick: () => { void dataApi.restoreSavedPack(workspaceId, gone).then(load); } } } : {}) }); } catch (e) { toast.show({ intent: 'danger', message: e instanceof DataApiError ? e.message : 'حذف نشد؛ دوباره.' }); } }}>حذف</Button>
              </div>
            </li>
          ); })}
        </ul>
      )}
    </Dialog>
  );
};
