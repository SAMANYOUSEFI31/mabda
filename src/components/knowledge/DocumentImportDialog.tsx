/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Names } from '../shared/Names';
import React, { useEffect, useRef, useState } from 'react';
import { clearPendingDocText, pendingDocFileName, pendingDocText, pendingImportFile, setPendingImportFile } from '../../core/addRequest';
import { dataApi, DataApiError } from '../../services/dataApi';
import type { DocumentImportResult, DocumentPreviewInfo } from '../../services/dataApi';
import { mergeWithNext, splitAt } from '../../core/docImportEdit';
import { hasMarkdown } from '../../core/answerStructure';
import type { ImportChunk } from '../../core/docImportEdit';
import { Alert, Badge, Button, Checkbox, Dialog, Markdown, Switch, Textarea, formatJalaliDate, formatNumber, useToast, Caution } from '../../ui';
import { useAiStatus } from '../../services/aiStatus';
import { logUi } from '../../services/activity';
import { reveal } from '../../ui/keyboard';
import { joinNames } from '../../core/said';

interface Props {
  workspaceId: string;
  onClose: () => void;
  /** the notes are saved: the page reloads what it shows */
  onImported: () => void;
  /** «دیدن یادداشت‌ها»: the section the notes went to, with them shown (raw material, listed in «فکر» since decisions §۸۴) */
  onShowNotes?: (nodeId: string) => void;
  /** the other way in of this dialog (memory of another tool) */
  onSwitch: () => void;
}

/** a few lines of a long chunk, the rest behind «بیشتر» */
const PREVIEW_CHARS = 420;

/**
 * Import a document of your own (pasted text, .txt, .md, .docx, text .pdf) as notes. No AI: headings, bullets, blank lines and length
 * only. Step 1 pick → step 2 PREVIEW (merge two chunks, split one, leave one out; headings as suggested sections only if you ask)
 * → step 3 saved. By default everything lands in the default place («تازه‌ها»). The whole text stays as a source file.
 */
export const DocumentImportDialog: React.FC<Props> = ({ workspaceId, onClose, onImported, onShowNotes, onSwitch }) => {
  const { managedEnabled } = useAiStatus(); // reading another tool's memory needs the managed AI; the document import itself does not
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(pendingDocText);
  const [docName, setDocName] = useState(pendingDocFileName);
  const [file, setFile] = useState<File | null>(pendingImportFile);
  useEffect(() => { setPendingImportFile(null); clearPendingDocText(); }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // patterns.md §6: the primary stays live; a press with something missing says what, where it is missing
  const [need, setNeed] = useState<null | 'source' | 'kept'>(null);
  const needKept = useRef<HTMLParagraphElement>(null);
  const [preview, setPreview] = useState<DocumentPreviewInfo | null>(null);
  const [chunks, setChunks] = useState<ImportChunk[]>([]);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [withSections, setWithSections] = useState(false);
  const [splitting, setSplitting] = useState<{ id: string; caret: number } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<DocumentImportResult | null>(null);

  const fail = (e: unknown) => setError(e instanceof Error && e.message ? e.message : 'انجام نشد. دوباره امتحان کن.');
  const kept = chunks.filter((c) => !left.has(c.id));
  const sectionNames = [...new Set(kept.flatMap((c) => (c.sectionHint ? [c.sectionHint] : [])))];

  const runPreview = async () => {
    setBusy(true); setError(null);
    try {
      let body: { text: string; name?: string };
      if (file) { const { readLocalFile } = await import('../../services/localFileReader'); body = { text: await readLocalFile(file, workspaceId), name: file.name }; }
      else body = { text, ...(docName ? { name: docName } : {}) };
      const p = await dataApi.previewDocument(workspaceId, body);
      setPreview(p); setChunks(p.chunks); setLeft(new Set()); setSplitting(null); setExpanded(new Set());
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true); setError(null);
    try {
      const r = await dataApi.importDocument(workspaceId, { name: preview.name, text: preview.text, chunks: kept.map((c) => ({ text: c.text, ...(withSections && c.sectionHint ? { section: c.sectionHint } : {}) })) });
      setDone(r);
      onImported(); // the dialog's own last step says what was made, and where: no toast repeating it under the dialog
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const reset = () => { setPreview(null); setChunks([]); setDone(null); setError(null); };

  // the notes are not where a new user looks first (they wait under their section in «حقیقت»): the step after saving takes her there
  const notesAt = done?.notes[0]?.nodeId;
  const footer = done
    ? notesAt && onShowNotes
      ? <><Button variant="ghost" onClick={onClose}>بستن</Button><Button variant="primary" iconEnd="ChevronLeft" onClick={() => { onClose(); onShowNotes(notesAt); }}>دیدن یادداشت‌ها</Button></>
      : <Button variant="primary" onClick={onClose}>بستن</Button>
    : preview
      ? <><Button variant="ghost" onClick={reset} disabled={busy}>برگشت</Button>{preview.duplicate
          ? <Button variant="primary" onClick={onClose}>بستن</Button>
          : <Button variant="primary" iconStart="Check" loading={busy} onClick={() => { if (!kept.length) { setNeed('kept'); logUi('validation_error', { form: 'doc_import', field: 'kept' }); requestAnimationFrame(() => reveal(needKept.current)); return; } setNeed(null); void save(); }}>{kept.length ? `ساخت ${formatNumber(kept.length)} یادداشت` : 'ساخت یادداشت'}</Button>}</>
      : <><Button variant="ghost" data-cancel onClick={onClose}>بستن</Button><Button variant="primary" iconStart="Eye" loading={busy} onClick={() => { if (!file && !text.trim()) { setNeed('source'); logUi('validation_error', { form: 'doc_import', field: 'source' }); return; } setNeed(null); void runPreview(); }}>پیش‌نمایش</Button></>;

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      dirty={!done && (Boolean(file) || Boolean(text.trim()) || Boolean(preview))}
      size="lg"
      activityKey="doc_import"
      title="سند به یادداشت‌ها"
      description={done ? undefined : 'متن یا فایلت را بیاور تا به یادداشت‌های جدا تقسیم شود؛ پیش از ساخت، تکه‌ها را می‌بینی و درستشان می‌کنی.'}
      footer={footer}
    >
      <div className="flex flex-col gap-stack-lg">
        {error && <Alert intent="danger" action={<Button size="sm" variant="secondary" iconStart="RefreshCw" onClick={preview ? save : runPreview}>دوباره</Button>}>{error}</Alert>}

        {!preview && !done && (
          <div className="flex flex-col gap-stack-md">
            <div className="flex flex-wrap items-center gap-inline-sm">
              <input ref={fileInput} type="file" accept=".txt,.md,.pdf,.docx,.doc" className="sr-only" aria-label="انتخاب فایل سند" tabIndex={-1} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDocName(''); setError(null); }} />
              <Button variant="secondary" iconStart="Upload" onClick={() => fileInput.current?.click()}>انتخاب فایل</Button>
              <span className="body-sm text-text-subtle">{file ? file.name : 'txt، md، docx یا pdf متنی، تا ۱۰۰ مگابایت'}</span>
              {file && <Button size="sm" variant="ghost" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = ''; }}>برداشتن فایل</Button>}
            </div>
            <Textarea pasteShape="keep" label={file ? 'یا متن را بچسبان (با فایل انتخاب‌شده کاری ندارد)' : 'یا متن را بچسبان'} rows={9} value={text} disabled={!!file} onChange={(e) => setText(e.target.value)} error={need === 'source' && !file && !text.trim() ? 'یک فایل انتخاب کن یا متنی اینجا بچسبان.' : undefined} hint="متن بی‌تیتر و نامرتب هم درست وارد می‌شود." />
            {managedEnabled && <div><Button size="sm" variant="ghost" iconStart="FolderInput" onClick={onSwitch}>حافظهٔ ابزار دیگر</Button></div>}
          </div>
        )}

        {preview && !done && (
          <div className="flex flex-col gap-stack-md">
            <div className="flex flex-wrap items-center gap-inline-sm">
              <Badge intent="neutral" icon={false}>{preview.name}</Badge>
              <Badge icon={false}>{formatNumber(chunks.length)} تکه از {formatNumber(preview.chars)} نویسه</Badge>
              {left.size > 0 && <Caution>{formatNumber(left.size)} تکه کنار گذاشته شد</Caution>}
            </div>
            {preview.duplicate && (
              <Alert intent="warning" title="این سند قبلاً وارد شده است">
                «{preview.duplicate.name}» در {formatJalaliDate(preview.duplicate.importedAt)} با {formatNumber(preview.duplicate.noteCount)} یادداشت وارد شد؛ دوباره نمی‌سازم. برای وارد کردن دوباره، فایل قبلی را از «فایل‌ها» حذف کن.
              </Alert>
            )}
            <p className="body-sm text-text-subtle">همه به اولین بخش درخت می‌روند. خود سند در «فایل‌ها» می‌ماند، پس با کنار گذاشتن یا یکی کردن تکه‌ها چیزی گم نمی‌شود.</p>

            {sectionNames.length > 0 && (
              <div className="flex flex-col gap-stack-xs rounded-control-sm border border-border-default bg-surface-sunken p-inset-md">
                <Switch checked={withSections} onChange={(e) => setWithSections(e.target.checked)} label="بخش کردن تیترها" />
                <p className="body-sm text-text-subtle">
                  {withSections ? `بخش‌های تازه (یا هم‌نام موجود) زیر بخش پیش‌فرض: ${joinNames(sectionNames)}` : <>تیترها فقط پیشنهادند: <Names names={sectionNames} first={6} />. تا نخواهی بخشی ساخته نمی‌شود.</>}
                </p>
              </div>
            )}

            {need === 'kept' && !kept.length && <p ref={needKept} className="body-sm text-text-danger" role="alert">همهٔ تکه‌ها کنار گذاشته شده‌اند؛ دست‌کم یکی را نگه دار.</p>}
            <ol className="flex flex-col gap-stack-sm">
              {chunks.map((c, i) => {
                const off = left.has(c.id);
                const long = c.text.length > PREVIEW_CHARS && !expanded.has(c.id);
                return (
                  <li key={c.id} className={`flex flex-col gap-stack-xs rounded-control-sm border border-border-default p-inset-md ${off ? 'bg-surface-sunken opacity-60' : 'bg-surface-raised'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-inline-sm">
                      <Checkbox checked={!off} onChange={(e) => setLeft((p) => { const n = new Set(p); if (e.target.checked) n.delete(c.id); else n.add(c.id); return n; })} label={`تکهٔ ${formatNumber(i + 1)}`} />
                      <span className="flex flex-wrap items-center gap-inline-xs">
                        {withSections && c.sectionHint && <Badge icon={false}>بخش: {c.sectionHint}</Badge>}
                        {c.suggestions?.map((sg, k) => <Badge key={k} intent="neutral" icon={false}>پیشنهاد: {sg.label}</Badge>)}
                      </span>
                    </div>
                    {splitting?.id === c.id ? (
                      <div className="flex flex-col gap-stack-xs">
                        <Textarea
                          label="مکان‌نما را جایی بگذار که تکه از آنجا دو تا شود" rows={6} defaultValue={c.text}
                          onSelect={(e) => setSplitting({ id: c.id, caret: e.currentTarget.selectionStart })}
                          onClick={(e) => setSplitting({ id: c.id, caret: e.currentTarget.selectionStart })}
                        />
                        <div className="flex gap-inline-sm">
                          <Button size="sm" variant="secondary" onClick={() => { setChunks((p) => splitAt(p, c.id, splitting.caret)); setSplitting(null); }}>جدا کردن</Button>
                          <Button size="sm" variant="ghost" onClick={() => setSplitting(null)}>انصراف</Button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* the same view the thought will have in «فکر» (ThinkingList): headings, bullets and tables shown as written, each block in its own direction */}
                        {hasMarkdown(c.text) ? <Markdown>{long ? `${c.text.slice(0, PREVIEW_CHARS)}…` : c.text}</Markdown> : <p className="body whitespace-pre-wrap text-text-default">{long ? `${c.text.slice(0, PREVIEW_CHARS)}…` : c.text}</p>}
                        <div className="flex flex-wrap gap-inline-sm">
                          {c.text.length > PREVIEW_CHARS && <Button size="sm" variant="ghost" onClick={() => setExpanded((p) => { const n = new Set(p); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}>{long ? 'بیشتر' : 'کمتر'}</Button>}
                          <Button size="sm" variant="ghost" onClick={() => setSplitting({ id: c.id, caret: 0 })}>دو تکه کردن</Button>
                          {i < chunks.length - 1 && <Button size="sm" variant="ghost" onClick={() => { setChunks((p) => mergeWithNext(p, c.id)); setLeft((p) => { const n = new Set(p); n.delete(c.id); return n; }); }}>ادغام با بعدی</Button>}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}

        {done && (
          <div className="flex flex-col gap-stack-sm">
            {done.duplicate
              ? <Alert intent="info" title="این سند از قبل وارد شده بود">چیز تازه‌ای ساخته نشد؛ {formatNumber(done.notes.length)} یادداشت قبلی سر جایش است.</Alert>
              : <Alert intent="success" title={`${formatNumber(done.notes.length)} یادداشت ساخته شد`}>{withSections && sectionNames.length ? 'در بخش‌های پیشنهادی و زیر بخش پیش‌فرض. ' : 'در بخش پیش‌فرض (اولین بخش درخت). '}متن کامل سند در «فایل‌ها» نگه داشته شد.</Alert>}
            <p className="body-sm text-text-subtle">جمله‌های پرسشی «سؤال» می‌شوند؛ بقیه یادداشت می‌مانند تا خودت مرتبشان کنی.</p>
          </div>
        )}
      </div>
    </Dialog>
  );
};
