/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { StaleReasons } from './StaleReasons';
import { StaleWords } from './StaleWords';
import { Facts } from '../shared/Facts';
import React, { useEffect, useState } from 'react';
import { ACTS } from '../../core/itemActions';
import { itemMenu, notHere } from '../shared/itemMenu';
import { isPastStatus } from '../../core/contextStatus';
import { ContextChange, ContextObject, GeneratedDeliverable, TreeNode } from '../../types';
import type { OutputPlace } from '../../core/outputPlace';
import { labelOf } from '../../core/nodeTree';
import { dataApi } from '../../services/dataApi';
import { BeforeAfter } from '../shared/BeforeAfter';
import { Alert, Badge, Button, Icon, IconButton, cx, Markdown, TextBody, Menu, ModeBadge, formatJalaliDate, formatNumber, Caution, useToast } from '../../ui';
import { PlanLine } from '../shared/AiNotices';
import { useAiStatus } from '../../services/aiStatus';
import type { StaleAsset } from '../../core/impactEngine';
import { BlockView } from '../shared/BlockView';
import { contextDraftFromBlock } from '../../core/blocks';
import { copyText } from '../../services/clipboard';
import { builtFromSentence } from '../../core/assumptions';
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
  /** «ویرایش»: its name and its text, corrected by hand (OutputEditDialog, §۱۱۹) */
  onEdit?: (deliverable: GeneratedDeliverable) => void;
  /** «نسخه‌های قبلی»: what it said before each new text (§۱۱۷) */
  onVersions?: (deliverable: GeneratedDeliverable) => void;
  /** the list already said why (several outputs, one reason): the row keeps only its action */
  reasonAbove?: boolean;
  /** closed, an output is a row to choose from: its name, day, basis and opening words; open, its text and trail (decisions §۱۰۴).
   *  With no `onToggle` (the frozen studio's own history) it is simply open */
  open?: boolean;
  onToggle?: () => void;
}

const FROZEN = notHere('the history of the (frozen) studio');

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
  onEdit,
  onVersions,
  reasonAbove = false,
  open: wantOpen = true,
  onToggle,
}) => {
  const [showCritique, setShowCritique] = useState(false);
  const [showRawContext, setShowRawContext] = useState(false);
  const [copied, setCopied] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const { id, workspaceId, usedContext, updatedAt } = deliverable;
  const [replay, setReplay] = useState<{ key: string; versions?: Awaited<ReturnType<typeof dataApi.outputBasisVersions>>['versions'] }>();
  const replayKey = JSON.stringify([workspaceId, id, updatedAt, usedContext, retry]);
  const hasRefs = !!usedContext?.length;
  useEffect(() => {
    if (!traceOpen || !hasRefs) return;
    let live = true;
    void dataApi.outputBasisVersions(workspaceId, id).then(({ versions }) => {
      if (live) setReplay({ key: replayKey, versions });
    }).catch(() => { if (live) setReplay({ key: replayKey }); });
    return () => { live = false; };
  }, [id, replayKey, traceOpen, hasRefs, workspaceId]);
  const versions = replay?.key === replayKey ? replay.versions : undefined;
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

  /** the page of outputs hands every act in; the frozen studio's own history hands in only some */
  const here = (act?: (d: GeneratedDeliverable) => void) => (act ? () => act(deliverable) : FROZEN);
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
              {onEdit && !stale && <Button variant="secondary" size="sm" iconStart="Pencil" onClick={() => onEdit(deliverable)}>ویرایش</Button>}
              <Menu
                label="بیشتر دربارهٔ این خروجی"
                align="end"
                trigger={<IconButton icon="Ellipsis" label={`بیشتر دربارهٔ ${deliverable.title}`} size="sm" />}
                items={itemMenu('output', { stale: !!stale, managed: canRebuild && !sample, critique: !!deliverable.critiqueFeedback, linked: usedObjects.length > 0, earlier: !!deliverable.earlierTexts }, {
                  edit: notHere('the button beside «کپی»'),
                  critique: () => { setShowCritique(true); setTraceOpen(true); if (!open) onToggle?.(); },
                  rebuild: () => { if (!isRebuilding) onRebuild(deliverable); },
                  rerequest: here(onRerequest),
                  // not what rebuilds it but what she thinks of it: a gap or a doubt goes to «فکر», tied to the truths it rests on
                  thinkAbout: onThinkAbout ? () => onThinkAbout(deliverable, stale) : FROZEN,
                  toBasis: here(onToBasis), linkBasis: here(onLinkBasis), place: here(onPlace), versions: here(onVersions), archive: here(onArchive), delete: here(onDelete),
                })}
              />
            </div>
          </div>
          {/* under the name and its steps, over the row's whole width: on a phone they left it half a line */}
          <Facts whole={place?.kind === 'whole'} sections={place?.kind === 'sections' ? place.nodeIds.map((n) => labelOf(nodes, n, n)) : []} labels={place?.facets} rest={[
            formatJalaliDate(textMadeAt(deliverable)),
            deliverable.editedAt && `ویرایش ${formatJalaliDate(deliverable.editedAt)}`,
            // who wrote it matters only where Mabda itself writes: with the managed AI off every text here is brought by her (§۱۰۷)
            ai.managedEnabled && (sample ? 'نمونهٔ دستی' : <ModeBadge value={deliverable.executionMode} />),
            // closed, the row still says when it will never be told «قدیمی» (gate 2: silence is not «به‌روز است»)
            !open && !hasChecks && usedObjects.length === 0 && 'به موردی وصل نیست',
            hasChecks && (passedAll ? `${formatNumber(deliverable.checks!.length)} معیار برقرار` : <Caution>{formatNumber(deliverable.checks!.filter((c) => c.passed).length)} از {formatNumber(deliverable.checks!.length)} معیار برقرار</Caution>),
          ]} />
        </div>
        {/* «قدیمی»: the reason, as a line of the row. A filled box outweighed the closed row it was about, once per row
            (decisions §۱۰۴). Said above by the list where several share it (staleTogether), so here only for a screen reader */}
        {stale && <div data-testid="output-stale" className={reasonAbove ? 'sr-only' : undefined}><StaleReasons reasons={stale.reasons} hidden={reasonAbove} /></div>}
        {stale && <StaleWords output={deliverable} reasons={stale.reasons} objects={allContextObjects} changes={changes} />}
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
        {/* §۷۶: an output on no truth is never told «قدیمی», so it says so (silence is not «به‌روز است»; gate 2) and offers
            the one explicit way to fix it: she names its truths (OutputBasisDialog). «بر پایهٔ ۰ حقیقت» over an empty disclosure said nothing */}
        {!hasRefs && !hasChecks ? (
          <div className="flex flex-wrap items-center gap-inline-sm" data-testid="output-unlinked">
            <span className="body-sm text-text-subtle">{deliverable.removedSources ? 'تکیه‌گاه حذف شده است' : 'به موردی وصل نیست؛ اگر موردی عوض شود خبرت نمی‌کند.'}</span>
            {onLinkBasis && <Button variant="ghost" size="sm" iconStart="Link2" onClick={() => onLinkBasis(deliverable)}>وصل کردن</Button>}
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-inline-sm">
          <Button variant="ghost" size="sm" iconStart={traceOpen ? 'ChevronUp' : 'ChevronDown'} aria-expanded={traceOpen} aria-controls={traceId} onClick={() => setTraceOpen((v) => !v)}>
            {hasChecks ? 'از چه ساخته شد و معیارها' : sources.length || !taken ? 'از چه ساخته شد' : 'به چه وصل است'}
          </Button>
          {usedObjects.length > 0 && <span className="body-sm text-text-subtle">{[sources.length ? builtFromSentence(sources) : '', taken ? `${formatNumber(taken)} مورد از همین متن به مبنا رفت.` : ''].filter(Boolean).join(' ')}</span>}
          {!!deliverable.removedSources && <span className="body-sm text-text-subtle">تکیه‌گاه حذف شده است</span>}
        </div>
        )}
        {traceOpen && (
          <div id={traceId} className="flex flex-col gap-stack-md rounded-control-sm border border-border-default bg-surface-sunken p-inset-lg">
            <div className="flex flex-wrap gap-inline-sm">
              {hasRefs && !versions && (replay?.key === replayKey
                ? <Alert intent="danger" action={<Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>دوباره</Button>}>نسخه‌های تکیه‌گاه خوانده نشدند.</Alert>
                : <span role="status" className="body-sm text-text-subtle">در حال خواندن نسخه‌های تکیه‌گاه…</span>)}
              {versions && usedContext.map((ref) => {
                const saved = versions.find((v) => v.id === ref.id && v.version === ref.version);
                const current = usedObjects.find((u) => u.obj.id === ref.id)?.obj;
                const key = `${ref.id}-${ref.version}`;
                if (!saved) return <span key={key} className="body-sm text-text-subtle">{deliverable.removedSources ? 'تکیه‌گاه حذف شده است' : 'تکیه‌گاه در دسترس نیست'}</span>;
                const description = `${saved.title}، نسخهٔ ${formatNumber(saved.version)}`;
                const past = current && (isPastStatus(current.status) || current.status !== 'Confirmed');
                return current?.version === ref.version && !past
                  ? <Button personal key={key} variant="secondary" size="sm" onClick={() => onOpenContextObject(current)}>{description}</Button>
                  : <span key={key} className="body-sm text-text-default">{description}{past ? ` (${isPastStatus(current!.status) ? (current!.status === 'Archived' ? 'بایگانی' : 'جایگزین‌شده') : 'تاریخی'})` : !current ? ' (تاریخی)' : ''}</span>;
              })}
            </div>
            {/* what changed since this output was built: the text of the version it saw next to the text now */}
            {usedObjects.filter(({ ref, obj }) => obj.version !== ref.version).map(({ ref, obj }) => {
              const then = versions?.find((t) => t.id === ref.id && t.version === ref.version);
              if (!then || (then.content === obj.content && then.title === obj.title)) return null;
              return (
                <div key={`${obj.id}-diff`} className="flex flex-col gap-stack-xs" data-testid="replay-diff">
                  <span className="label text-text-default">«{obj.title}» از نسخهٔ {formatNumber(ref.version)} به {formatNumber(obj.version)}</span>
                  <BeforeAfter before={then.content} after={obj.content} />
                </div>
              );
            })}
            {!!versions?.length && <div>
              <Button variant="ghost" size="sm" iconEnd={showRawContext ? 'ChevronUp' : 'ChevronDown'} aria-expanded={showRawContext} onClick={() => setShowRawContext(!showRawContext)}>
                {showRawContext ? 'بستن ورودی‌ها' : 'باز کردن ورودی‌ها'}
              </Button>
            </div>}
            {showRawContext && !!versions?.length && (
              <div className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-md">
                {versions.map((saved) => (
                  <div key={`${saved.id}-${saved.version}`} className="rounded-control-sm border border-border-subtle bg-surface-raised p-inset-md">
                    <span className="label mb-stack-xs block text-text-default">{saved.title}، نسخهٔ {formatNumber(saved.version)}</span>
                    <TextBody text={saved.content} className="body-sm text-text-subtle" />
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
      {stale && (onStillRight || onEdit || canRebuild || onRerequest) && <div className="flex flex-wrap items-center gap-inline-xs" data-testid="output-again">
        {/* first the answer that ends the question here, then correcting the words herself, then the one that starts a new text */}
        {onStillRight && <Button variant="secondary" size="sm" iconStart="Check" onClick={() => onStillRight(deliverable, stale.reasons)}>هنوز درست است</Button>}
        {onEdit && <Button variant="ghost" size="sm" iconStart="Pencil" onClick={() => onEdit(deliverable)}>ویرایش</Button>}
        {canRebuild ? <Button variant={onStillRight ? 'ghost' : 'secondary'} size="sm" iconStart="RefreshCw" loading={isRebuilding} onClick={() => onRebuild(deliverable)}>{ACTS.rebuild.label}</Button>
          : onRerequest && <Button variant={onStillRight ? 'ghost' : 'secondary'} size="sm" iconStart="RefreshCw" onClick={() => onRerequest(deliverable)}>درخواست دوباره</Button>}
      </div>}
    </article>
  );
};
