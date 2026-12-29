/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { nowDate } from '../../core/clock';
import React, { useEffect, useMemo, useState } from 'react';
import type { ContextObject, ContextRelationship, TreeNode } from '../../types';
import type { NoteThinkingItem } from '../../core/thinkingMarkers';
import { addOption, askText, optionConflicts, optionsOf, removeOption } from '../../core/decisionOptions';
import type { DecisionOption } from '../../core/decisionOptions';
import { aboutTargets, stripAbout } from '../../core/thoughtAbout';
import { Alert, Badge, Button, Dialog, IconButton, Textarea, formatNumber } from '../../ui';
import { governingRedLines } from '../../core/governingRedLines';
import { GoverningRedLines } from '../shared/GoverningRedLines';
import { MentionTextarea } from '../shared/MentionTextarea';
import { joinNames } from '../../core/said';
import { clearOnceSaved } from '../../core/saveFlow';

interface Props {
  open: boolean;
  onClose: () => void;
  /** the open-decision thought; the options are the bullet lines right under it in its note */
  item: NoteThinkingItem | null;
  noteContent: string;
  objects: ContextObject[];
  nodes: TreeNode[];
  relationships: ContextRelationship[];
  /** saves the changed note text (an option added or taken away) */
  onChangeNote: (content: string) => Promise<boolean>;
  /** «انتخاب»: a PROPOSED decision with the record; the others stay with their reasons */
  onChoose: (p: { question: string; chosen: DecisionOption; others: Array<{ title: string; reason: string }> }) => Promise<boolean>;
  /** opens the AI request (kind: decision) with this text, for the person to read and edit first */
  onAskAi: (text: string) => void;
}

/**
 * «گزینه‌های این تصمیم»: the options side by side (stacked on a phone). Each shows what it rests on and — by the deterministic
 * rules only — a guardrail it contradicts. Choosing asks one short thing: why each of the others was set aside; then it becomes
 * a PROPOSED decision and the rest stay in its record. Nothing here is knowledge until the person approves it.
 */
export const DecisionOptionsDialog: React.FC<Props> = (p) => {
  const [draft, setDraft] = useState('');
  const [chosen, setChosen] = useState<DecisionOption | null>(null);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // patterns.md §6: «انتخاب این گزینه» stays live; a press with a reason missing marks each empty one where it is
  const [tried, setTried] = useState(false);
  useEffect(() => { if (p.open) { setDraft(''); setChosen(null); setReasons({}); setError(null); setTried(false); } }, [p.open, p.item?.key]);

  const item = p.item;
  const options = useMemo(() => (item ? optionsOf(p.noteContent, item.endLine ?? item.line, p.objects, p.nodes) : []), [item, p.noteContent, p.objects, p.nodes]);
  const conflicts = useMemo(() => (item ? options.map((o) => optionConflicts(o, item.nodeId, p.objects, p.nodes, p.relationships, nowDate())) : []), [item, options, p.objects, p.nodes, p.relationships]);
  const redLines = useMemo(() => (item ? governingRedLines([item.nodeId], p.objects, p.nodes, p.relationships, nowDate()) : []), [item, p.objects, p.nodes, p.relationships]);
  if (!item) return null;
  const question = stripAbout(item.text) || item.text;
  const title = (id: string) => p.objects.find((o) => o.id === id)?.title ?? id;

  /** false = not stored: said here, and what she wrote stays */
  const run = async (fn: () => Promise<boolean>) => { setBusy(true); setError(null); try { if (!(await fn())) setError('انجام نشد. دوباره امتحان کن.'); } catch { setError('انجام نشد. دوباره امتحان کن.'); } finally { setBusy(false); } };
  const add = () => run(() => clearOnceSaved(() => p.onChangeNote(addOption(p.noteContent, item.endLine ?? item.line, draft, p.objects, p.nodes)), () => setDraft('')));
  const others = chosen ? options.filter((o) => o.line !== chosen.line) : [];
  const ready = !!chosen && others.every((o) => (reasons[o.line] ?? '').trim());
  const confirm = () => chosen && run(() => clearOnceSaved(() => p.onChoose({ question, chosen, others: others.map((o) => ({ title: o.title, reason: reasons[o.line] ?? '' })) }), p.onClose));

  return (
    <Dialog
      open={p.open} onClose={busy ? undefined : p.onClose} dirty={Boolean(draft.trim()) || Object.values(reasons).some((v) => Boolean(v.trim()))} size="xl" title={chosen ? 'چرا بقیه کنار رفتند؟' : 'گزینه‌های این تصمیم'}
      description={chosen ? `«${chosen.title}» انتخاب می‌شود. برای هر گزینهٔ دیگر یک دلیل کوتاه بنویس؛ با تصمیم می‌ماند.` : question}
      footer={chosen
        ? <><Button variant="ghost" onClick={() => { setChosen(null); setTried(false); }}>برگشت</Button><Button variant="primary" loading={busy} onClick={() => { if (!ready) { setTried(true); return; } void confirm(); }}>انتخاب این گزینه</Button></>
        : <><Button variant="ghost" iconStart="PackageOpen" disabled={options.length < 2} onClick={() => p.onAskAi(askText(question, options))}>پرسیدن از ابزار</Button><Button variant="secondary" data-cancel onClick={p.onClose}>بستن</Button></>}
    >
      <div className="flex flex-col gap-stack-lg">
        {error && <Alert intent="danger" action={<Button size="sm" variant="secondary" iconStart="RefreshCw" onClick={() => void (chosen ? confirm() : add())}>دوباره</Button>}>{error}</Alert>}
        {!chosen && (
          <>
            {/* every line that applies, for her to judge; the badge on an option is only what the rule can prove (§۹۵) */}
            <GoverningRedLines lines={redLines} nodes={p.nodes} open />
            {options.length === 0 && <p className="body text-text-subtle">گزینه‌ای این‌جا نیست. دست‌کم دو گزینه بنویس، هرکدام یک جملهٔ کوتاه.</p>}
            {options.length > 0 && (
              <ul className="grid grid-cols-1 gap-inline-lg md:grid-cols-2 xl:grid-cols-3" data-testid="decision-options">
                {options.map((o, i) => (
                  <li key={o.line} className="flex flex-col gap-stack-sm rounded-control border border-border-default bg-surface-raised p-inset-lg">
                    <div className="flex items-start justify-between gap-inline-sm">
                      <p className="headline min-w-space-0 flex-1 text-text-default">{o.title}</p>
                      <IconButton icon="X" label={`برداشتن گزینه «${o.title}»`} size="sm" onClick={() => void run(() => p.onChangeNote(removeOption(p.noteContent, o.line)))} />
                    </div>
                    {o.restsOn.length > 0 && <p className="body-sm text-text-subtle">تکیه دارد بر: {joinNames(o.restsOn.map(title))}</p>}
                    {aboutTargets(o.text, p.objects, p.nodes).filter((t) => t.kind === 'node').length > 0 && <p className="body-sm text-text-subtle">دربارهٔ: {joinNames(aboutTargets(o.text, p.objects, p.nodes).filter((t) => t.kind === 'node').map((t) => t.label))}</p>}
                    {/* only a conflict the rules can prove is said; finding none is NOT «no conflict» (the rules read the same sentence
                        said and denied, not meaning), so nothing is said then */}
                    {conflicts[i].length > 0 && <div className="flex flex-col gap-stack-xs" data-testid="option-conflict">{conflicts[i].map((c) => <Badge key={c.constraint.id} intent="warning" icon="TriangleAlert">با «{c.constraint.title}» تناقض دارد</Badge>)}<p className="body-sm text-text-subtle">{conflicts[i][0].reason}</p></div>}
                    <div className="mt-stack-xs"><Button size="sm" variant="secondary" iconStart="Check" onClick={() => setChosen(o)}>انتخاب</Button></div>
                  </li>
                ))}
              </ul>
            )}
            {/* Ctrl/⌘+Enter adds it (the same key as saving a truth, ContextDetailModal), so several options are written in a row;
                plain Enter stays a new line, and while the @ list is open Enter/Tab pick from it (MentionTextarea handles those first) */}
            <div className="flex flex-col gap-stack-xs" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing && !e.defaultPrevented && draft.trim() && !busy) { e.preventDefault(); void add(); } }}>
              <MentionTextarea label="گزینهٔ تازه" rows={2} value={draft} onValueChange={setDraft} objects={p.objects} placeholder="مثلاً: اول با یک نمونهٔ کوچک امتحان کنیم" hint="با @ نام موردی را بیاور که این گزینه روی آن تکیه دارد." />
              <div><Button size="sm" variant="secondary" iconStart="Plus" loading={busy} disabled={!draft.trim()} aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl+Enter" onClick={add}>افزودن گزینه</Button></div>
            </div>
          </>
        )}
        {chosen && (
          <ul className="flex flex-col gap-stack-md">
            {others.length === 0 && <li className="body text-text-subtle">گزینهٔ دیگری نیست؛ تصمیم همین‌طور ثبت می‌شود.</li>}
            {others.map((o) => (
              <li key={o.line} className="flex flex-col gap-stack-xs rounded-control border border-border-default bg-surface-raised p-inset-lg">
                <p className="headline text-text-default">{o.title}</p>
                {(conflicts[options.findIndex((x) => x.line === o.line)] ?? []).length > 0 && <p className="body-sm text-text-subtle">با «{conflicts[options.findIndex((x) => x.line === o.line)][0].constraint.title}» تناقض دارد.</p>}
                <Textarea label="چرا کنار رفت؟" required rows={2} error={tried && !(reasons[o.line] ?? '').trim() ? 'یک دلیل کوتاه بنویس.' : undefined} value={reasons[o.line] ?? ''} onChange={(e) => setReasons((r) => ({ ...r, [o.line]: e.target.value }))} />
              </li>
            ))}
          </ul>
        )}
        {!chosen && options.length > 0 && <p className="body-sm text-text-subtle">{formatNumber(options.length)} گزینه. با «انتخاب»، یک تصمیم پیشنهادی ساخته می‌شود و بقیه با دلیلشان در سابقهٔ تصمیم می‌مانند.</p>}
      </div>
    </Dialog>
  );
};
