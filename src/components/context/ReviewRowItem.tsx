/**
 * One row of the review (docs/decisions §۱۸۶): its words, then what it becomes and where it goes. The words are read first; a text of pages
 * stands after its choices, or they would be pages away. Everything she changes here is changed in the draft at once.
 */
import React, { useState } from 'react';
import type { ContextObject, Thought, TreeNode } from '../../types';
import { Alert, Badge, Button, Checkbox, DateField, IconButton, Markdown, Menu, Select, TextField, Textarea, formatNumber } from '../../ui';
import type { MenuItem } from '../../ui';
import { NodePlaceChip } from '../structure/NodePicker';
import { BasisOffer } from '../knowledge/BasisOffer';
import { TruthPicker } from '../knowledge/TruthPicker';
import { Names } from '../shared/Names';
import { NEW_SECTION, tooOldToAsk } from '../../core/addDraft';
import type { ReviewRow, RowChoice } from '../../core/addDraft';
import { contextTypeOf, isContextKind, isThoughtKind } from '../../core/answerParser';
import type { ParsedKind } from '../../core/answerParser';
import { ACTION_FA, markWords } from '../../core/answerMapping';
import type { BlockMapping, MapAction } from '../../core/answerMapping';
import { splitKind } from '../../core/answerStructure';
import { emptyHeadings } from '../../core/emptyPlaces';
import { cutAt, noteText, rawImportTitle, splitLines } from '../../core/importFlow';
import { kindWord } from '../../core/kinds';
import { defaultNodeId, labelOf } from '../../core/nodeTree';
import { clipWords } from '../../core/said';
import { stripAbout } from '../../core/thoughtAbout';
import { todayIso } from '../../core/tehranDate';
import { nowMs } from '../../core/clock';

/** what a row can be: the same words as everywhere (knowledge is suggested, a thought is hers, an output goes to outputs) */
export const KIND_OPTIONS: Array<{ value: ParsedKind; label: string; group?: string }> = [
  { value: 'note', label: 'یادداشت' }, { value: 'thought', label: 'فکر' }, { value: 'asset', label: 'خروجی' },
  ...([['idea', 'ایده'], ['question', 'سؤال'], ['assumption', 'فرض'], ['open_decision', 'تصمیم باز']] as const).map(([value, label]) => ({ value, label, group: 'فکر، با نوع' })),
  ...(['fact', 'observation', 'decision', 'principle', 'constraint'] as const).map((value) => ({ value, label: kindWord(contextTypeOf(value)), group: 'پیشنهاد برای مبنا' })),
];
export const kindName = (k: ParsedKind): string => KIND_OPTIONS.find((o) => o.value === k)?.label ?? 'فکر';
/** the value of «به‌روزرسانی یک مورد…»: an update whose target she picks */
const UPDATE_OTHER = 'update-other';
const BASIS_FA: Record<BlockMapping['basis'], string> = { explicit: 'نشانهٔ صریح', similar: 'از روی متن', none: 'بدون سرنخ' };
const LONG_ROW = 800;
const clip = (s: string, n = 40) => clipWords(stripAbout(s), n);
/** a note and a thought are one text; only an item of مبنا and an output have a title of their own */
export const hasTitle = (k: ParsedKind): boolean => k === 'asset' || isContextKind(k);
export const rowWords = (r: Pick<ReviewRow, 'kind' | 'title' | 'markdown'>, body = r.markdown): string => (hasTitle(r.kind) ? r.title : clip(noteText({ title: r.title, markdown: body }).replace(/\s+/g, ' '), 80));
/** the row already names the item: a first line that only repeats that name is not shown twice (the stored text keeps it) */
const withoutTitleLine = (md: string, title: string) => {
  const lines = md.split('\n'), first = lines[0].replace(/^#{1,6}\s+/, '').replace(/[*_]/g, '').trim();
  return first === title.trim() && lines.slice(1).some((l) => l.trim()) ? lines.slice(1).join('\n').replace(/^\s*\n/, '') : md;
};

export interface RowActs {
  /** her change to this row */
  change: (id: string, patch: Partial<ReviewRow>) => void;
  /** in place of this row, these */
  cut: (id: string, into: ReviewRow[]) => void;
  split: (row: ReviewRow) => void;
  mergeWith: (id: string) => void;
  store: (id: string) => void;
  /** after a day nobody can say whether it was stored: she looked, and says it */
  known: (id: string, stored: boolean) => void;
}
interface Props {
  row: ReviewRow; mapping?: BlockMapping; choice?: RowChoice; nodes: TreeNode[]; objects: ContextObject[]; thoughts: Thought[]; truths: ContextObject[];
  /** what the request of this text carried, as it stands today: a new item may rest on some of it */
  carried: ContextObject[];
  /** the output this row takes the place of, and what an output lands as when it takes no place */
  replaces?: string; lands: string;
  busy: boolean; saving: boolean; alone: boolean; canMergeFar: boolean; acts: RowActs;
  onCreateSection?: (label: string, parentId?: string) => Promise<string | null>;
  innerRef: (el: HTMLElement | null) => void;
}

export const ReviewRowItem: React.FC<Props> = ({ row, mapping: m, choice: c, nodes, objects, thoughts, truths, carried, replaces, lands, busy, saving, alone, canMergeFar, acts, onCreateSection, innerRef }) => {
  const [editing, setEditing] = useState<{ title: string; markdown: string } | null>(null); // the words as they were when she began
  const [cursor, setCursor] = useState(0);
  const isAsset = row.kind === 'asset', isThought = isThoughtKind(row.kind), isNote = row.kind === 'note', isTruth = isContextKind(row.kind);
  const titled = hasTitle(row.kind);
  const body = isNote || isAsset ? row.markdown : m?.body ?? row.markdown;
  const shown = titled ? row.title : noteText({ title: row.title, markdown: body });
  const name = rowWords(row, body);
  const set = (patch: Partial<RowChoice>) => c && acts.change(row.id, { choice: { ...c, ...patch }, why: undefined });
  const titleOf = (id?: string) => objects.find((o) => o.id === id)?.title ?? '';
  const thoughtText = (id?: string) => clip(thoughts.find((t) => t.id === id)?.text ?? '');
  const openThought = (id?: string) => !!id && thoughts.some((t) => t.id === id && t.status === 'open');

  if (row.unknownSince !== undefined && !row.sending) {
    const old = tooOldToAsk(row, nowMs());
    return (
      <li ref={innerRef} tabIndex={-1} className="flex flex-col gap-stack-sm py-inset-md" data-testid="answer-block" data-state="unknown" aria-label={name}>
        <Alert intent="warning" action={old
          ? <span className="flex flex-wrap gap-inline-xs"><Button size="sm" variant="secondary" onClick={() => acts.known(row.id, true)}>ثبت شده</Button><Button size="sm" variant="ghost" onClick={() => acts.known(row.id, false)}>ثبت نشده</Button></span>
          : <Button size="sm" variant="secondary" loading={saving} disabled={busy} onClick={() => acts.store(row.id)}>دوباره</Button>}>
          {old ? 'جواب ثبت این مورد نرسید و از آن خیلی گذشته. در فهرست خودش ببین هست یا نه، و همین‌جا بگو.' : 'جواب سرور نرسید و معلوم نیست این مورد ثبت شد یا نه. «دوباره» را بزن؛ دو بار ساخته نمی‌شود.'}
        </Alert>
        <p className="body text-text-default"><Badge intent="neutral" icon={false}>{kindName(row.kind)}</Badge> {name}</p>
      </li>
    );
  }

  const write = (markdown: string) => acts.change(row.id, { markdown, why: undefined, ...(row.titleEdited || row.title !== rawImportTitle(row.markdown) ? {} : { title: rawImportTitle(markdown) }) });
  const cutHere = editing ? cutAt(row, cursor) : null;
  const kindOfSplit = splitKind(row.markdown, row.atom), lines = !kindOfSplit && !!splitLines({ ...row, kind: 'thought' });
  const actions = !m || !c || !isTruth && !isThought ? [] : isThought ? [
    { value: 'new', label: 'فکر تازه' },
    ...(m.thoughtId && m.action === 'duplicate' ? [{ value: 'duplicate', label: `${ACTION_FA.duplicate} با «${thoughtText(m.thoughtId)}» (ثبت نشود)` }] : []),
    ...(c.action === 'ignore' ? [{ value: 'ignore', label: ACTION_FA.ignore }] : []),
  ] : [
    { value: 'new', label: 'مورد تازه' },
    ...(m.targetId ? [{ value: 'update', label: `متن تازه برای «${titleOf(m.targetId)}»` }, { value: 'duplicate', label: `${ACTION_FA.duplicate} با «${titleOf(m.targetId)}» (ثبت نشود)` }] : []),
    ...(truths.length ? [{ value: UPDATE_OTHER, label: m.targetId ? 'متن تازه برای موردی دیگر…' : 'متن تازه برای یک مورد موجود…' }] : []),
    ...(m.action === 'ignore' || c.action === 'ignore' ? [{ value: 'ignore', label: ACTION_FA.ignore }] : []),
  ];
  const fallback = defaultNodeId(nodes);
  const hasPlace = isAsset ? !replaces : !!c && c.action === 'new';
  // why this was chosen sits with what it explains: a new item's reason is about its section, any other is about what happens to it
  const ofSection = !!m && m.action === 'new' && c?.action === 'new';
  const offers = ofSection && c && !isAsset ? [...new Set([m!.hintNodeId, m!.altNodeId])].filter((id): id is string => !!id && id !== (c.nodeId || fallback)) : [];
  const quiet = !m || isAsset || !!c?.pick || (ofSection && (m.basis === 'none' || (m.hintNodeId ? offers.length === 0 : false)));
  const emptyParts = isAsset ? [...new Set(emptyHeadings(row.markdown))] : [];
  const more: MenuItem[] = [
    { label: 'ویرایش متن', icon: 'Pencil', onSelect: () => setEditing({ title: row.title, markdown: row.markdown }) },
    ...(kindOfSplit || lines ? [{ label: kindOfSplit === 'rows' ? 'هر سطر جدا' : kindOfSplit ? 'هر مورد جدا' : 'هر خط جدا', icon: 'Split' as const, onSelect: () => acts.split(row) }] : []),
    ...(canMergeFar ? [{ label: 'ادغام با…', icon: 'Combine' as const, onSelect: () => acts.mergeWith(row.id) }] : []),
    ...(!alone && c?.action !== 'duplicate' && c?.action !== 'ignore' ? [{ label: 'ثبت همین یکی', icon: 'Check' as const, disabled: busy, onSelect: () => acts.store(row.id) }] : []),
    { divider: true as const },
    { label: 'کنار گذاشتن', icon: 'X', onSelect: () => acts.change(row.id, { removed: true }) },
  ];
  const words = editing ? (
    <div className="flex flex-col gap-stack-sm">
      {(titled || editing.title !== '' && noteText(editing) !== editing.markdown) && <TextField personal label="عنوان" value={row.title} onChange={(e) => acts.change(row.id, { title: e.target.value, titleEdited: true, why: undefined })} />}
      <Textarea label="متن مورد" rows={5} value={row.markdown} onSelect={(e) => setCursor(e.currentTarget.selectionStart)} onChange={(e) => { setCursor(e.target.selectionStart); write(e.target.value); }} />
      <div className="flex flex-wrap gap-inline-xs">
        <Button size="sm" variant="secondary" iconStart="Check" onClick={() => setEditing(null)}>تمام</Button>
        {/* one row that is really two: the cursor says where the second begins; offered only when both sides hold words */}
        {cutHere && <Button size="sm" variant="ghost" iconStart="Split" onClick={() => { setEditing(null); acts.cut(row.id, cutHere as ReviewRow[]); }}>جدا کردن از جای نشانگر</Button>}
        {(editing.markdown !== row.markdown || editing.title !== row.title) && <Button size="sm" variant="ghost" iconStart="Undo2" onClick={() => { acts.change(row.id, editing); setEditing(null); }}>برگرداندن متن</Button>}
      </div>
    </div>
  ) : titled ? (body.trim() !== row.title.trim() && <div className="body-sm text-text-subtle"><Markdown>{withoutTitleLine(body, row.title)}</Markdown></div>)
    : isNote ? <p className="body whitespace-pre-wrap text-text-default" data-testid="note-whole">{shown}</p> : <Markdown>{shown}</Markdown>;
  const textFirst = row.markdown.length < LONG_ROW;
  return (
    <li ref={innerRef} tabIndex={-1} aria-label={name} className="flex flex-col gap-stack-sm py-inset-md" data-testid="answer-block" data-state={row.sending ? 'sending' : 'open'}>
      <div className="flex items-start justify-between gap-inline-sm">
        <div className="flex min-w-space-0 flex-1 flex-col gap-stack-xs">
          {titled && !editing && <span className="label text-text-default">{row.title}</span>}
          {textFirst && words}
        </div>
        {!editing && <Menu label="کارهای این مورد" align="end" trigger={<IconButton icon="Ellipsis" label={`کارهای «${clip(name)}»`} size="sm" disabled={saving} />} items={more} />}
      </div>
      <div className="flex flex-col gap-stack-sm" data-testid="block-mapping">
        <div className="flex flex-wrap items-center gap-inline-sm">
          <span><Select label={<span className="sr-only">چیست؟</span>} size="sm" value={row.kind === 'paragraph' ? 'thought' : row.kind} onChange={(e) => acts.change(row.id, { kind: e.target.value as ParsedKind, kindGuessed: false, why: undefined })} options={KIND_OPTIONS} /></span>
          {hasPlace && <NodePlaceChip prefix="در: " nodes={nodes} value={c?.nodeId || (isAsset ? '' : fallback)} marks={!isAsset && fallback ? { [fallback]: 'پیش‌فرض' } : undefined} onChange={(v) => set({ nodeId: v, ...(v === NEW_SECTION && !c?.newLabel ? { newLabel: row.title.slice(0, 80) } : {}) })} onCreate={onCreateSection}
            extra={[...(isAsset ? [{ value: '', label: 'کل فضا' }] : []), ...(c?.nodeId === NEW_SECTION ? [{ value: NEW_SECTION, label: `بخش تازه: «${c.newLabel || row.title}»` }] : [])]} />}
          {c && actions.length > 1 && <span className="min-w-space-0"><Select label={<span className="sr-only">چه شود؟</span>} size="sm" value={c.pick ? UPDATE_OTHER : c.action} options={actions}
            onChange={(e) => set(e.target.value === UPDATE_OTHER ? { action: 'update', pick: true } : { action: e.target.value as MapAction, pick: false })} /></span>}
        </div>
        {row.why && <Alert intent="danger">{row.why}</Alert>}
        {row.kindGuessed && row.kind === 'question' && <p className="body-sm text-text-subtle">سؤال، چون «؟» دارد.</p>}
        {!quiet && <p className="body-sm text-text-subtle"><Badge intent="neutral" icon={false}>{BASIS_FA[m!.basis]}</Badge> {m!.reason}</p>}
        {offers.length > 0 && <div className="flex flex-wrap gap-inline-xs">{offers.map((id) => <Button key={id} personal size="sm" variant="ghost" iconStart="FolderTree" onClick={() => set({ nodeId: id })}>{`انتخاب «${labelOf(nodes, id, '')}»`}</Button>)}</div>}
        {hasPlace && c?.nodeId === NEW_SECTION && <TextField label={c.parentId ? `نام بخش تازه، زیر «${labelOf(nodes, c.parentId, '')}»` : 'نام بخش تازه'} value={c.newLabel ?? ''} onChange={(e) => set({ newLabel: e.target.value })} hint="با ثبت ساخته می‌شود." />}
        {c?.pick && <TruthPicker options={truths} nodes={nodes} value={c.targetId} onChange={(id) => set({ targetId: id })} />}
        {row.kind === 'observation' && c?.action === 'new' && <DateField label="کی؟" value={c.observedOn ?? ''} max={todayIso()} onValueChange={(v) => set({ observedOn: v })} hint="روزی که این اتفاق افتاد یا دیده شد." />}
        {isAsset && <p className="body-sm text-text-subtle">{replaces ? `جای متن خروجی «${clip(replaces)}» می‌نشیند؛ متن قبلی می‌ماند.` : lands}</p>}
        {/* a part that came with no text (§۱۲۹): seen here, she can still ask for it */}
        {emptyParts.length > 0 && <p className="body-sm text-text-subtle" data-testid="import-empty">زیر <Names names={emptyParts} noun="تیتر" /> چیزی نوشته نشده.</p>}
        {isTruth && m && c && (<>
          {c.action === 'new' && m.targetId && m.alike && (
            <p className="body-sm text-text-subtle">
              {'words' in m.alike
                ? <>واژه‌های مشترک با «{markWords(titleOf(m.targetId), m.alike.words).map((w, i) => (w.shared ? <span key={i} className="label-sm text-text-default">{w.text}</span> : w.text))}»</>
                : <>بیشتر واژه‌های این متن در «<span className="text-text-default">{titleOf(m.targetId)}</span>» هم هست</>}
            </p>
          )}
          {c.action === 'update' && <p className="body-sm text-text-subtle">متن فعلی عوض نمی‌شود تا در «خانه» «جایگزینی» را بزنی.</p>}
          {c.action === 'new' && openThought(m.thoughtId) && <Checkbox label={`فکر «${thoughtText(m.thoughtId)}» با همین پیشنهاد بسته شود`} hint="فکر از فکرهای باز بیرون می‌رود؛ پیشنهاد هنوز منتظر تأیید توست." checked={!!c.closes} onChange={(e) => set({ closes: e.target.checked })} />}
          {/* a closed question on each row, not a list on each. An observation is the record of a day and never goes stale, so it is not asked */}
          {row.kind !== 'observation' && c.action === 'new' && carried.length > 0 && (c.asksBasis
            ? <BasisOffer focus items={carried} nodes={nodes} picked={c.dependsOn ?? []} from="درخواست این متن این‌ها را داشت." onChange={(ids) => set({ dependsOn: ids })} />
            : <div><Button size="sm" variant="ghost" iconStart="ChevronDown" className="-ms-inset-md" aria-expanded={false} onClick={() => set({ asksBasis: true })}>به کدام وابسته است؟</Button></div>)}
          {!!m.rejected?.length && (
            <div className="flex flex-col gap-stack-xs" data-testid="block-rejected">
              <span className="body-sm text-text-default">گزینه‌های کنارگذاشته ({formatNumber(m.rejected.length)}):</span>
              <ul className="body-sm list-disc ps-inset-lg text-text-subtle">{m.rejected.map((r) => <li key={r.title}>{r.title}{r.reason ? `: ${r.reason}` : ''}</li>)}</ul>
            </div>
          )}
        </>)}
      </div>
      {!textFirst && words}
    </li>
  );
};
