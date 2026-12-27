/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { StaleReasons } from './StaleReasons';
import { Facts } from '../shared/Facts';
import { Names } from '../shared/Names';
import React, { useState } from 'react';
import { ContextChange, ContextObject, GeneratedDeliverable, TreeNode } from '../../types';
import type { OutputPlace } from '../../core/outputPlace';
import { labelOf } from '../../core/nodeTree';
import { versionTexts } from '../../core/versionHistory';
import { BeforeAfter } from '../shared/BeforeAfter';
import { Alert, Badge, Button, Dialog, Icon, IconButton, cx, Markdown, TextBody, TextField, Menu, ModeBadge, formatJalaliDate, formatNumber, Caution, useToast } from '../../ui';
import { PlanLine } from '../shared/AiNotices';
import { useAiStatus } from '../../services/aiStatus';
import type { StaleAsset } from '../../core/impactEngine';
import { BlockView } from '../shared/BlockView';
import { contextDraftFromBlock } from '../../core/blocks';
import { copyText } from '../../services/clipboard';
import { builtFromSentence } from '../../core/assumptions';
import { kindWord } from '../../core/kinds';
import { outputExcerpt, textFits, textMadeAt } from '../../core/outputText';

interface ContextReplayCardProps {
  deliverable: GeneratedDeliverable;
  allContextObjects: ContextObject[];
  /** where it belongs: its sections and labels (core/outputPlace.ts), said in the line of facts, changed from «⋯» */
  place?: OutputPlace;
  nodes?: TreeNode[];
  onPlace?: (deliverable: GeneratedDeliverable) => void;
  onOpenContextObject: (obj: ContextObject) => void;
  onRebuild: (deliverable: GeneratedDeliverable) => void;
  isRebuilding?: boolean;
  /** present when a Context this asset was built from has changed */
  stale?: StaleAsset;
  /** the change log: with it, a piece of knowledge that moved on since this output was built shows WHAT changed */
  changes?: ContextChange[];
  /** «بایگانی» (comes back) and «حذف» (an output is throwaway; the page offers «واگرد») */
  onArchive?: (deliverable: GeneratedDeliverable) => void;
  /** «وصل کردن»: an output on no truth names the truths it rests on, by hand (OutputBasisDialog) */
  onLinkBasis?: (deliverable: GeneratedDeliverable) => void;
  onDelete?: (deliverable: GeneratedDeliverable) => void;
  /** the outward way back in step (managed AI frozen): a fresh request for another tool from today's truth, to paste its answer back */
  onRerequest?: (deliverable: GeneratedDeliverable) => void;
  /** «هنوز درست است»: the change was seen and the text still stands (impactEngine.answerStale); a later change asks again */
  onStillRight?: (deliverable: GeneratedDeliverable, reasons: StaleAsset['reasons']) => void;
  /** a thought about this output (a question or a critique), tied to the truths it rests on: it goes to «فکر», never into the output */
  onThinkAbout?: (deliverable: GeneratedDeliverable, stale?: StaleAsset) => void;
  /** «به مبنا…»: a piece of the text, or all of it, that others have to go by (decisions §۱۱۶) */
  onToBasis?: (deliverable: GeneratedDeliverable) => void;
  /** «تغییر نام»: the title she gave it (an answer's first heading is often not what she calls it) */
  onRename?: (deliverable: GeneratedDeliverable, title: string) => Promise<boolean>;
  /** the text it had before, back on it (core/outputText.ts): the two swap, so this is its own way back */
  onRestoreText?: (deliverable: GeneratedDeliverable) => Promise<boolean>;
  /** the list already said why (several outputs, one reason): the row keeps only its action */
  reasonAbove?: boolean;
  /** closed, an output is a row to choose from: its name, day, basis and opening words; open, its text and trail (decisions §۱۰۴).
   *  With no `onToggle` (the frozen studio's own history) it is simply open */
  open?: boolean;
  onToggle?: () => void;
  /** «این خروجی به چه حقیقت‌هایی نیاز دارد و کدام کم است»: the required truths its recipe still lacks (from the gap engine) */
  missing?: string[];
}

export const ContextReplayCard: React.FC<ContextReplayCardProps> = ({
  deliverable,
  allContextObjects,
  place,
  nodes = [],
  onPlace,
  onOpenContextObject,
  onRebuild,
  isRebuilding = false,
  stale,
  changes,
  onArchive,
  onLinkBasis,
  onDelete,
  onRerequest,
  onStillRight,
  onThinkAbout,
  onToBasis,
  onRename,
  onRestoreText,
  reasonAbove = false,
  open: wantOpen = true,
  onToggle,
  missing = [],
}) => {
  const [showCritique, setShowCritique] = useState(false);
  const [showRawContext, setShowRawContext] = useState(false);
  const [copied, setCopied] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameBusy, setRenameBusy] = useState(false);
  const [earlier, setEarlier] = useState(false);
  const [earlierBusy, setEarlierBusy] = useState(false);
  const saveName = async () => {
    const t = renaming?.trim();
    if (!t || !onRename) return;
    if (t === deliverable.title) { setRenaming(null); return; }
    setRenameBusy(true);
    try { if (await onRename(deliverable, t)) setRenaming(null); } finally { setRenameBusy(false); }
  };

  // exactly what was injected: id + the version the model saw; the object may have moved on since
  const usedObjects = (deliverable.usedContext || [])
    .map((ref) => ({ ref, obj: allContextObjects.find((c) => c.id === ref.id) }))
    .filter((x): x is { ref: typeof x.ref; obj: ContextObject } => !!x.obj);
  // what was taken out of this text is linked to it too, but it was not made from that (§۱۱۶)
  const sources = usedObjects.filter((u) => !u.ref.takenAt).map((u) => u.obj);
  const taken = usedObjects.length - sources.length;
  const ai = useAiStatus();
  // chat-made assets have no workstream spec, so there is nothing to rebuild automatically
  // rebuilding is generated by Mabda's own AI: frozen (hidden, not disabled) while MABDA_MANAGED_AI is off
  const canRebuild = ai.managedEnabled && deliverable.workstreamId !== 'chat';
  /** a hand-written example in the showcase workspace: clearly NOT an AI output; with the flag on «ساخت از این دانش» replaces it with a real platform-generated one */
  const sample = deliverable.source?.label === 'نمونهٔ دستی';

  const toast = useToast();
  const handleCopy = async (text = deliverable.content) => {
    // «کپی شد» only when it really copied (a refused clipboard said it anyway)
    if (!(await copyText(text))) { toast.show({ intent: 'danger', message: 'کپی نشد؛ مرورگر اجازه نداد. متن را خودت انتخاب و کپی کن.' }); return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const rebuildLabel = sample ? 'ساخت از این مورد' : 'بازسازی';
  const failed = (deliverable.checks ?? []).filter((c) => !c.passed).length;
  const passedAll = !!deliverable.checks?.length && failed === 0;
  const traceId = `trace-${deliverable.id}`;
  const hasChecks = !!deliverable.checks?.length;
  const bodyId = `output-body-${deliverable.id}`;
  // a text that is already whole in the row has nothing to open: it stands there as it is, and no control promises more (§۱۰۷)
  const whole = !hasChecks && textFits(deliverable.content);
  const toggle = whole ? undefined : onToggle;
  const open = whole || wantOpen;
  const excerpt = open ? '' : outputExcerpt(deliverable.title, deliverable.content);
  const restore = async () => {
    if (!onRestoreText) return;
    setEarlierBusy(true);
    try { if (await onRestoreText(deliverable)) setEarlier(false); } finally { setEarlierBusy(false); }
  };

  return (
    // on the paper, not in a box: a hairline under each one, like the rows of «ساختار»
    <article className="flex flex-col gap-stack-md border-b border-border-subtle pb-inset-lg" aria-label={deliverable.title}>
      {/* one shape for every row (decisions §۱۰۴): the name, its one quiet line of facts, then the opening words over the
          whole width of the row. The facts always sit under the name: beside it they fell to a second line under a long name only */}
      <div className={cx('flex flex-col gap-stack-sm', !open && 'mb-output-row')}>
        <div className="flex flex-col">
          <div className="flex items-start gap-inline-sm">
            <div className="min-w-space-0 flex-1">
            {/* the name opens and closes it; closed, the whole row of words answers the tap (mb-output-row), not the name alone */}
            <h2 className="headline min-w-space-0 text-text-default">
              {!toggle ? deliverable.title : <button type="button" className="mb-output-toggle" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={toggle}>
                {deliverable.title}<Icon name={open ? 'ChevronUp' : 'ChevronDown'} size="sm" className="mb-output-toggle__chev text-icon-subtle" />
              </button>}
            </h2>
            </div>
            <div className="mb-output-acts flex shrink-0 items-center gap-inline-xs">
              {sample && !stale && canRebuild && <Button variant="secondary" size="sm" iconStart="RefreshCw" loading={isRebuilding} onClick={() => onRebuild(deliverable)}>ساخت از مبنا</Button>}
              <Button variant="secondary" size="sm" iconStart={copied ? 'Check' : 'Copy'} onClick={() => void handleCopy()}>{copied ? 'کپی شد' : 'کپی'}</Button>
              <Menu
                label="بیشتر دربارهٔ این خروجی"
                align="end"
                trigger={<IconButton icon="Ellipsis" label={`بیشتر دربارهٔ ${deliverable.title}`} size="sm" />}
                items={[
                  ...(deliverable.critiqueFeedback ? [{ label: 'نقد و چک‌لیست', icon: 'SearchCheck' as const, onSelect: () => { setShowCritique(true); setTraceOpen(true); if (!open) onToggle?.(); } }] : []),
                  ...(canRebuild && !stale && !sample ? [{ label: rebuildLabel, icon: 'RefreshCw' as const, disabled: isRebuilding, onSelect: () => onRebuild(deliverable) }] : []),
                  ...(!canRebuild && !stale && onRerequest ? [{ label: 'درخواست دوباره', icon: 'RefreshCw' as const, onSelect: () => onRerequest(deliverable) }] : []),
                  // not what rebuilds it but what she thinks of it: a gap or a doubt goes to «فکر», tied to the truths it rests on
                  ...(onThinkAbout ? [{ label: 'فکر دربارهٔ این', icon: 'Thought' as const, onSelect: () => onThinkAbout(deliverable, stale) }] : []),
                  // a piece that settles something itself belongs in «مبنا» (§۱۱۶)
                  ...(onToBasis ? [{ label: 'به مبنا…', icon: 'BookUp' as const, onSelect: () => onToBasis(deliverable) }] : []),
                  ...(onLinkBasis && usedObjects.length > 0 ? [{ label: 'وصل کردن', icon: 'Link2' as const, onSelect: () => onLinkBasis(deliverable) }] : []),
                  ...(onPlace ? [{ label: 'بخش و برچسب', icon: 'TagIcon' as const, onSelect: () => onPlace(deliverable) }] : []),
                  ...(onRename ? [{ label: 'تغییر نام', icon: 'Pencil' as const, onSelect: () => setRenaming(deliverable.title) }] : []),
                  ...(deliverable.previous && onRestoreText ? [{ label: 'متن قبلی', icon: 'History' as const, onSelect: () => setEarlier(true) }] : []),
                  // «ردپای دانش» is not here: it is the disclosure under the text, with its count (one way to one thing, round 4)
                  ...((onArchive || onDelete) && (deliverable.critiqueFeedback || (deliverable.previous && onRestoreText) || onThinkAbout || onToBasis || onPlace || onRename || (onLinkBasis && usedObjects.length > 0) || (!stale && (canRebuild ? !sample : onRerequest))) ? [{ divider: true } as const] : []),
                  ...(onArchive ? [{ label: 'بایگانی', icon: 'Archive' as const, onSelect: () => onArchive(deliverable) }] : []),
                  ...(onDelete ? [{ label: 'حذف', icon: 'Trash2' as const, intent: 'danger' as const, onSelect: () => onDelete(deliverable) }] : []),
                ]}
              />
            </div>
          </div>
          {/* under the name and its steps, over the row's whole width: on a phone they left it half a line */}
          <Facts whole={place?.kind === 'whole'} sections={place?.kind === 'sections' ? place.nodeIds.map((n) => labelOf(nodes, n, n)) : []} labels={place?.facets} rest={[
            formatJalaliDate(textMadeAt(deliverable)),
            // who wrote it matters only where Mabda itself writes: with the managed AI off every text here is brought by her (§۱۰۷)
            ai.managedEnabled && (sample ? 'نمونهٔ دستی' : <ModeBadge value={deliverable.executionMode} />),
            // closed, the row still says when it will never be told «به‌روز نیست» (gate 2: silence is not «به‌روز است»)
            !open && !hasChecks && usedObjects.length === 0 && 'به موردی وصل نیست',
            hasChecks && (passedAll ? `${formatNumber(deliverable.checks!.length)} معیار برقرار` : <Caution>{formatNumber(deliverable.checks!.filter((c) => c.passed).length)} از {formatNumber(deliverable.checks!.length)} معیار برقرار</Caution>),
          ]} />
        </div>
        {/* «به‌روز نیست»: the reason, as a line of the row. A filled box outweighed the closed row it was about, once per row
            (decisions §۱۰۴). Said above by the list where several share it (staleTogether), so here only for a screen reader */}
        {stale && <div data-testid="output-stale" className={reasonAbove ? 'sr-only' : undefined}><StaleReasons reasons={stale.reasons} hidden={reasonAbove} /></div>}
        {/* the text in the size and ink it has when it is open, so opening adds the rest of it and changes nothing else. The words
            «بقیهٔ متن» say there is more; the button is the name (one control), and its area covers them */}
        {excerpt && <div className="flex flex-col items-start gap-stack-xs">
          <p className="mb-output-excerpt body max-w-reading text-text-default" data-testid="output-excerpt">{excerpt}</p>
          <span aria-hidden="true" className="body-sm text-text-default underline underline-offset-2">بقیهٔ متن</span>
        </div>}
      </div>

      {deliverable.validationFailed && (
        <Alert intent="warning" title="اعتبارسنج این خروجی را کامل تأیید نکرد">
          بعد از تلاش و ارتقای مدل هم بعضی معیارهای پذیرش یا خط قرمزها برقرار نبود. {ai.managedEnabled ? 'پیش از استفاده خودت بازبینی کن یا دوباره بساز.' : 'پیش از استفاده خودت بازبینی کن.'}
        </Alert>
      )}

      {/* Main content (Markdown; blocks keep per-block actions) */}
      {open && <div id={bodyId} className="flex flex-col gap-stack-md">
      <div className="mb-output-preview flex flex-col gap-stack-md text-text-default">
        {deliverable.blocks && deliverable.blocks.length > 0 ? (
          deliverable.blocks.map((b) => (
            <BlockView key={b.id} block={b} variant="output" onAddToContext={(blk) => onOpenContextObject(contextDraftFromBlock(blk, deliverable.workspaceId))} />
          ))
        ) : (
          <Markdown variant="output">{deliverable.content}</Markdown>
        )}
      </div>
      <PlanLine plan={deliverable.plan} usage={deliverable.usage} />

      {/* the trail (what it was built from) and the criteria: a closed section */}
      <div className="flex flex-col gap-stack-sm">
        {/* §۷۶: an output on no truth is never told «به‌روز نیست», so it says so (silence is not «به‌روز است»; gate 2) and offers
            the one explicit way to fix it: she names its truths (OutputBasisDialog). «بر پایهٔ ۰ حقیقت» over an empty disclosure said nothing */}
        {usedObjects.length === 0 && !hasChecks ? (
          <div className="flex flex-wrap items-center gap-inline-sm" data-testid="output-unlinked">
            <span className="body-sm text-text-subtle">{deliverable.removedSources ? `${formatNumber(deliverable.removedSources)} منبعش حذف شده و به موردی وصل نیست؛ اگر موردی عوض شود خبرت نمی‌کند.` : 'به موردی وصل نیست؛ اگر موردی عوض شود خبرت نمی‌کند.'}</span>
            {onLinkBasis && <Button variant="ghost" size="sm" iconStart="Link2" onClick={() => onLinkBasis(deliverable)}>وصل کردن</Button>}
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-inline-sm">
          <Button variant="ghost" size="sm" iconStart={traceOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={traceOpen} aria-controls={traceId} onClick={() => setTraceOpen((v) => !v)}>
            {hasChecks ? 'از چه ساخته شد و معیارها' : sources.length || !taken ? 'از چه ساخته شد' : 'به چه وصل است'}
          </Button>
          {usedObjects.length > 0 && <span className="body-sm text-text-subtle">{[sources.length ? builtFromSentence(sources) : '', taken ? `${formatNumber(taken)} مورد از همین متن به مبنا رفت.` : ''].filter(Boolean).join(' ')}{deliverable.removedSources ? ` ${formatNumber(deliverable.removedSources)} منبعش حذف‌شده است؛ متن خروجی همان مانده.` : ''}</span>}
        </div>
        )}
        {/* what a new request still lacks: said where the request is one tap away, not on every row */}
        {missing.length > 0 && (
          <p className="body-sm text-text-default" data-testid="output-missing">
            برای درخواست دوبارهٔ این خروجی، {formatNumber(missing.length)} مورد لازم هنوز کم است: <Names names={missing} />.
          </p>
        )}
        {traceOpen && (
          <div id={traceId} className="flex flex-col gap-stack-md rounded-control-sm border border-border-default bg-surface-sunken p-inset-lg">
            <div className="flex flex-wrap gap-inline-sm">
              {usedObjects.map(({ ref, obj: ctx }) => (
                <Button
                  key={`${ref.id}-${ref.version}`}
                  variant="secondary"
                  size="sm"
                  className="h-auto min-h-touch-comfortable max-w-full flex-wrap whitespace-normal py-inset-xs text-start"
                  title="دیدن و اصلاح این مورد"
                  onClick={() => onOpenContextObject(ctx)}
                >
                  {ctx.title}
                  <span className="caption ms-inline-xs text-text-subtle">
                    ({ref.takenAt ? 'از همین متن، ' : ''}{ctx.assumption ? 'فرض' : kindWord(ctx.type)}، نسخهٔ {formatNumber(ref.version)}{ctx.version !== ref.version ? `، اکنون ${formatNumber(ctx.version)}` : ''})
                  </span>
                </Button>
              ))}
            </div>
            {/* what changed since this output was built: the text of the version it saw next to the text now */}
            {usedObjects.filter(({ ref, obj }) => obj.version !== ref.version).map(({ ref, obj }) => {
              const texts = versionTexts((changes ?? []).filter((c) => c.objectId === obj.id));
              const then = texts.find((t) => t.version === ref.version);
              const now = texts.find((t) => t.version === obj.version);
              if (!then || !now || (then.content === now.content && then.title === now.title)) return null;
              return (
                <div key={`${obj.id}-diff`} className="flex flex-col gap-stack-xs" data-testid="replay-diff">
                  <span className="label text-text-default">«{obj.title}» از نسخهٔ {formatNumber(ref.version)} به {formatNumber(obj.version)}</span>
                  <BeforeAfter before={then.content} after={now.content} />
                </div>
              );
            })}
            <div>
              <Button variant="ghost" size="sm" iconEnd={showRawContext ? 'ChevronUp' : 'ChevronDown'} aria-expanded={showRawContext} onClick={() => setShowRawContext(!showRawContext)}>
                {showRawContext ? 'بستن ورودی‌ها' : 'باز کردن ورودی‌ها'}
              </Button>
            </div>
            {showRawContext && (
              <div className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-md">
                {usedObjects.map(({ ref, obj: ctx }) => (
                  <div key={`${ref.id}-${ref.version}`} className="rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md">
                    <span className="label mb-stack-xs block text-text-default">{ctx.title}</span>
                    <TextBody text={ctx.content} className="body-sm text-text-subtle" />
                  </div>
                ))}
              </div>
            )}

            {deliverable.checks && deliverable.checks.length > 0 && (
              <div className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-md" aria-label="نتیجهٔ بررسی معیارها و خط قرمزها">
                <span className="label text-text-default">معیارهای پذیرش و خط قرمزها</span>
                <ul className="flex flex-col gap-stack-xs">
                  {deliverable.checks.map((c, i) => (
                    <li key={i} className="flex items-start gap-inline-sm">
                      {c.passed ? <Badge icon="Check">برقرار</Badge> : <Caution tone="danger">نقض</Caution>}
                      <div className="flex min-w-space-0 flex-col">
                        <span className="body text-text-default">{c.kind === 'guardrail' ? 'خط قرمز: ' : ''}{c.text}</span>
                        <span className="caption text-text-subtle">{c.reason}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {showCritique && deliverable.critiqueFeedback && (
              <div className="flex flex-col gap-stack-md border-t border-border-default pt-inset-md">
                <span className="label text-text-default">ارزیابی منتقد و چک‌لیست پذیرش</span>
                <div className="grid grid-cols-1 gap-inline-md md:grid-cols-2">
                  <div className="flex flex-col gap-stack-xs">
                    <span className="label text-text-success">نقاط قوت محتوا</span>
                    <ul className="body-sm list-inside list-disc text-text-default">{deliverable.critiqueFeedback.strengths.map((x, idx) => (<li key={idx}>{x}</li>))}</ul>
                  </div>
                  <div className="flex flex-col gap-stack-xs">
                    <span className="label text-text-warning">اصلاحات اعمال‌شده</span>
                    <ul className="body-sm list-inside list-disc text-text-default">{deliverable.critiqueFeedback.improvementsMade.map((x, idx) => (<li key={idx}>{x}</li>))}</ul>
                  </div>
                </div>
              </div>
            )}
            {sample && ai.managedEnabled && <p className="body-sm text-text-subtle">این یک نمونهٔ دستی است تا شکل یک خروجی را ببینی. با «ساخت از این مورد» از همین مورد یک خروجی واقعی بساز.</p>}
          </div>
        )}
      </div>
      </div>}
      {/* the step a row that is out of date asks for: its last line in every row, open or closed, whether its reason stands in the
          row or once above several. Between the name and the text it cut one from the other (decisions §۱۰۷) */}
      {stale && (onStillRight || canRebuild || onRerequest) && <div className="flex flex-wrap items-center gap-inline-sm" data-testid="output-again">
        {/* the same two answers in the same order as Home's card: first the one that ends the question here, then the one that starts a new text */}
        {onStillRight && <Button variant="secondary" size="sm" iconStart="Check" onClick={() => onStillRight(deliverable, stale.reasons)}>هنوز درست است</Button>}
        {canRebuild ? <Button variant={onStillRight ? 'ghost' : 'secondary'} size="sm" iconStart="RefreshCw" loading={isRebuilding} onClick={() => onRebuild(deliverable)}>{rebuildLabel}</Button>
          : onRerequest && <Button variant={onStillRight ? 'ghost' : 'secondary'} size="sm" iconStart="RefreshCw" onClick={() => onRerequest(deliverable)}>درخواست دوباره</Button>}
      </div>}
      {earlier && deliverable.previous && (
        <Dialog open onClose={() => { if (!earlierBusy) setEarlier(false); }} size="lg" title={`متن قبلی «${deliverable.title}»`}
          description="با «برگرداندن» این متن جای متن امروز می‌نشیند و متن امروز این‌جا می‌ماند."
          footer={<><Button variant="ghost" data-cancel disabled={earlierBusy} onClick={() => setEarlier(false)}>بستن</Button><Button variant="secondary" iconStart="Copy" onClick={() => void handleCopy(deliverable.previous!.content)}>{copied ? 'کپی شد' : 'کپی'}</Button><Button variant="primary" loading={earlierBusy} onClick={() => void restore()}>برگرداندن</Button></>}>
          <div className="flex flex-col gap-stack-sm">
            <p className="caption text-text-subtle">{formatJalaliDate(textMadeAt({ ...deliverable.previous, rebuildCount: 1 }))}</p>
            <Markdown variant="output">{deliverable.previous.content}</Markdown>
          </div>
        </Dialog>
      )}
      {renaming !== null && (
        <Dialog open onClose={() => { if (!renameBusy) setRenaming(null); }} size="sm" title="تغییر نام خروجی"
          footer={<><Button variant="ghost" data-cancel disabled={renameBusy} onClick={() => setRenaming(null)}>انصراف</Button><Button variant="primary" loading={renameBusy} disabled={!renaming.trim()} onClick={() => void saveName()}>ذخیره</Button></>}>
          <form onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
            <TextField label="نام" value={renaming} autoFocus personal onChange={(e) => setRenaming(e.target.value)} />
          </form>
        </Dialog>
      )}
    </article>
  );
};
