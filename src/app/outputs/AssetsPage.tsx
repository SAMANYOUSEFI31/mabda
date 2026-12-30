/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * «خروجی‌ها»: using the truth elsewhere and staying in step with it — the last loop of the cycle (docs/current/product/product-scope.md).
 * What she sent to another tool (a request, a pack), the text she brought back, which truths it rests on, and whether it is still
 * up to date. The production workshop (workstreams, specs, the library, generation) is no longer reachable from here; its code and
 * data stay (docs/decisions/later.md «نامزدهای محصول خانواده»), and its gap engine still says what each output needs and lacks.
 */

import { PendingAnswer } from '../../components/shared/PendingAnswer';
import { Button, EmptyState, PageHead, useToast } from '../../ui';
import { useAiStatus } from '../../services/aiStatus';
import type { ReadyScope } from '../shared';
import { OutputsList } from './OutputsList';
import type { OutputsListProps } from './OutputsList';

export type AssetsPageProps = Omit<OutputsListProps, 'within'> & Pick<ReadyScope, 'openSpecEditor' | 'openArchive' | 'setIsImportOpen' | 'setImportPackId' | 'pendingExternalWorkspace' | 'setPendingExternalWorkspace' | 'setIsPacksOpen' | 'setIsSpecLibraryOpen' | 'specs' | 'vf'>;

export function AssetsPage(p: AssetsPageProps) {
  const { currentWorkspace, deliverables, openSpecEditor, openArchive, setActiveTab, setAiRequest, setIsImportOpen, setImportPackId, pendingExternalWorkspace, setPendingExternalWorkspace, setIsPacksOpen, setIsSpecLibraryOpen, setSelectedSpecId, specs, vf } = p;
  const toast = useToast();
  const { managedEnabled } = useAiStatus();
  const live = deliverables.filter((d) => d.workspaceId === currentWorkspace.id && !d.archivedAt);
  const exportJson = () => {
    // a Blob, not a data: address: a space with many long outputs is past what an address can carry (like «دانلود» of the document)
    const url = URL.createObjectURL(new Blob([JSON.stringify(live, null, 2)], { type: 'application/json;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `mabda_outputs_${currentWorkspace.slug}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast.show({ intent: 'success', message: 'فایل JSON همهٔ خروجی‌ها دانلود شد.' });
  };
  return (
    <div className="mb-page-frame space-y-stack-lg">
      {/* the loop's two halves live here: send (the request) and bring back (the answer); the answer's way in sat under «⋯» and
          could not be found (decisions §۴۹), so both are visible, with their words, at every width (PageHead) */}
      <PageHead
        title="خروجی‌ها" context={currentWorkspace.name}
        info={{ term: 'خروجی‌ها', text: 'هرچه از مبنایت ساختی این‌جا می‌ماند؛ اگر موردی که در آن هست عوض شود، خبرت می‌کند.' }}
        moreLabel="بیشتر دربارهٔ خروجی‌ها"
        // the list's «فیلترها (n)», the same control in the same place as «فکر» (AssetLibrary puts it here: its state is the list's)
        tools={<span id="outputs-filter-slot" className="contents" />}
        actions={[
          // the page's two main steps, with their words at every width (PageHead: a row of their own on a phone); the answer's way
          // back is also «افزودن › پاسخ ابزار»
          ...(live.length > 0 ? [{ label: 'درخواست برای ابزار دیگر', icon: 'PackageOpen' as const, onSelect: () => setAiRequest({ scopeNodeId: '' }) }] : []),
          { label: 'وارد کردن متن', icon: 'FolderInput', onSelect: () => setIsImportOpen(true) },
        ]}
        more={[
          // a saved pack is a saved request for another tool: the send half of this page's loop, so it lives here (§۷۶)
          ...(vf.packs ? [{ label: 'درخواست‌های ذخیره‌شده', icon: 'Bookmark' as const, onSelect: () => setIsPacksOpen(true) }] : []),
          ...(live.length > 0 ? [{ label: 'دانلود JSON', icon: 'Download' as const, onSelect: exportJson }] : []),
          { label: 'خروجی‌های بایگانی‌شده', icon: 'Archive', onSelect: () => openArchive('outputs') },
        ]}
      />
      {pendingExternalWorkspace?.wid === currentWorkspace.id && <PendingAnswer onImport={() => { setImportPackId(pendingExternalWorkspace.packId ?? null); setPendingExternalWorkspace(null); setIsImportOpen(true); }} onDismiss={() => setPendingExternalWorkspace(null)} />}
      {managedEnabled && <FrozenBuild specs={specs} openSpecEditor={openSpecEditor} setIsSpecLibraryOpen={setIsSpecLibraryOpen} setSelectedSpecId={setSelectedSpecId} setActiveTab={setActiveTab} />}
      <OutputsList {...p} />
    </div>
  );
}

/**
 * Mabda's own generation (managed AI, frozen behind MABDA_MANAGED_AI, off by default): its entry stays exactly as it was so the
 * frozen path keeps working, and it neither grows nor shows when the flag is off (docs/current/product/product-scope.md, docs/decisions/later.md).
 */
function FrozenBuild({ specs, openSpecEditor, setIsSpecLibraryOpen, setSelectedSpecId, setActiveTab }: Pick<AssetsPageProps, 'specs' | 'openSpecEditor' | 'setIsSpecLibraryOpen' | 'setSelectedSpecId' | 'setActiveTab'>) {
  return (
    <section className="flex flex-col gap-stack-md" aria-label="ساخت" data-testid="outputs-build">
      <h2 className="title-3 text-text-default">ساخت</h2>
      {specs.length === 0 ? (
        <EmptyState title="چیزی برای ساختن انتخاب نشده" description="از کتابخانه یکی را بردار یا خودت یکی بنویس." action={<Button variant="secondary" iconStart="Library" onClick={() => setIsSpecLibraryOpen(true)}>افزودن از کتابخانه</Button>} />
      ) : (
        <ul className="flex flex-col" aria-label="جریان‌های کار">
          {specs.map((sp) => (
            <li key={sp.id} className="flex flex-col gap-stack-sm border-b border-border-subtle py-inset-md sm:flex-row sm:items-center sm:justify-between sm:gap-inline-lg">
              <div className="flex min-w-space-0 flex-col gap-stack-xs">
                <span className="headline text-text-default">{sp.title}</span>
                <p className="body-sm text-pretty text-text-subtle">{sp.description}</p>
              </div>
              <div className="shrink-0"><Button size="sm" variant="secondary" iconStart="Package" data-testid={`build-${sp.id}`} aria-label={`ساخت: ${sp.title}`} onClick={() => { setSelectedSpecId(sp.id); setActiveTab('workstreams'); }}>ساخت</Button></div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-inline-sm">
        <Button size="sm" variant="ghost" iconStart="Plus" onClick={() => openSpecEditor()}>جریان کار تازه</Button>
        {specs.length > 0 && <Button size="sm" variant="ghost" iconStart="Library" onClick={() => setIsSpecLibraryOpen(true)}>افزودن از کتابخانه</Button>}
      </div>
    </section>
  );
}
