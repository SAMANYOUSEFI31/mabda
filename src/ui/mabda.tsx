import type { ContextObject, ContextProvenance, ContextStatus, ContextType, ExecutionMode, GapItem, LedgerEntry, ReadinessResult } from '../types';
import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import type { KnowledgeState } from './Display.tsx';
import { Nuqta, type NuqtaState } from './Nuqta.tsx';
import { reachOf } from '../core/effectiveContext';
import { defaultReach, hasReachChoice } from '../core/kinds';

/**
 * Mabda domain badges. Colors come ONLY from the mabda.* semantic aliases in src/ui/tokens/semantic.json
 * (roles in the Mabda palette). Each value also carries an icon + Persian label,
 * so meaning never depends on color alone.
 * Class strings are written out in full so Tailwind can see them.
 */
interface Entry { label: string; icon: IconName; cls: string }

/** a kind, not a state (plan 2.6): its name and its sign as plain text — no pill, no colour, for every kind. Colour belongs to a state
 *  that asks for attention (conflict, stale, danger); «خط قرمز» is a kind, so its sign is ink like «واقعیت» and «تصمیم» (it was the one
 *  tinted kind, and on a contradiction card it read as a second alarm beside the real one: the user, 2026-12-02) */
const PLAIN = 'inline-flex items-center gap-inline-xs whitespace-nowrap label-sm text-text-subtle';
function MabdaLabel({ entry, className, iconOnly = false }: { entry: Entry; className?: string; iconOnly?: boolean }) {
  return (
    <span className={cx(PLAIN, className)} {...(iconOnly ? { role: 'img', 'aria-label': entry.label } : {})}>
      <Icon name={entry.icon} size="xs" />
      {!iconOnly && entry.label}
    </span>
  );
}


export const TYPE_META: Record<ContextType, Entry> = {
  Fact: { label: 'واقعیت', icon: 'Anchor', cls: 'bg-bg-neutral-subtle text-text-subtle border-border-default' },
  Observation: { label: 'مشاهده', icon: 'Binoculars', cls: 'bg-bg-neutral-subtle text-text-subtle border-border-default' },
  Decision: { label: 'تصمیم', icon: 'Target', cls: 'bg-bg-neutral-subtle text-text-subtle border-border-default' },
  Principle: { label: 'اصل', icon: 'Signpost', cls: 'bg-bg-neutral-subtle text-text-subtle border-border-default' },
  Constraint: { label: 'خط قرمز', icon: 'Ban', cls: 'bg-bg-neutral-subtle text-text-subtle border-border-default' },
};
/** a kind this build does not know (stored by a newer one): «مورد», with a neutral mark (src/core/kinds.ts) */
const UNKNOWN_KIND: Entry = { label: 'مورد', icon: 'Circle', cls: 'bg-bg-neutral-subtle text-text-subtle border-border-default' };
export const typeMeta = (t: string): Entry => (Object.prototype.hasOwnProperty.call(TYPE_META, t) ? TYPE_META[t as ContextType] : UNKNOWN_KIND);
export function TypeBadge({ value, className, iconOnly }: { value: ContextType; className?: string; iconOnly?: boolean }) {
  return <MabdaLabel entry={typeMeta(value)} className={className} iconOnly={iconOnly} />;
}

export const STATUS_META: Record<ContextStatus, Entry> = {
  Confirmed: { label: 'تأییدشده', icon: 'CircleCheck', cls: 'bg-mabda-status-confirmed-bg text-mabda-status-confirmed-fg border-mabda-status-confirmed-border' },
  Proposed: { label: 'پیشنهاد', icon: 'CircleDashed', cls: 'bg-mabda-status-proposed-bg text-mabda-status-proposed-fg border-mabda-status-proposed-border' },
  'Needs Review': { label: 'قدیمی', icon: 'Clock', cls: 'bg-mabda-status-needs-review-bg text-mabda-status-needs-review-fg border-mabda-status-needs-review-border' },
  Superseded: { label: 'گذشته (جایگزین شد)', icon: 'Replace', cls: 'bg-mabda-status-superseded-bg text-mabda-status-superseded-fg border-mabda-status-superseded-border' },
  Archived: { label: 'گذشته (بایگانی)', icon: 'Archive', cls: 'bg-mabda-status-archived-bg text-mabda-status-archived-fg border-mabda-status-archived-border' },
};
/** a status is the knowledge-state dot and its word — one state, one sign, everywhere (plan 2.2); no coloured pill */
const STATUS_NUQTA: Record<ContextStatus, NuqtaState> = { Confirmed: 'truth', Proposed: 'proposed', 'Needs Review': 'stale', Superseded: 'past', Archived: 'past' };
/** `conflict`: the contradiction engine's verdict (src/core/displayState.ts) wins over the stored status */
export function StatusBadge({ value, className, iconOnly, conflict }: { value: ContextStatus; className?: string; iconOnly?: boolean; conflict?: boolean }) {
  const shown = conflict && value !== 'Superseded' && value !== 'Archived';
  const label = shown ? 'تناقض' : STATUS_META[value].label;
  return (
    <span className={cx('inline-flex items-start gap-inline-xs body-sm text-text-default', className)}>
      <span className="mb-lead"><Nuqta state={shown ? 'conflict' : STATUS_NUQTA[value]} size="sm" label={iconOnly ? label : false} /></span>
      {!iconOnly && <span>{label}</span>}
    </span>
  );
}

export const GAP_META: Record<GapItem['importance'], Entry> = {
  required: { label: 'ضروری', icon: 'OctagonAlert', cls: 'bg-mabda-gap-required-bg text-mabda-gap-required-fg border-mabda-gap-required-border' },
  suggested: { label: 'پیشنهادی', icon: 'CircleDashed', cls: 'bg-mabda-gap-suggested-bg text-mabda-gap-suggested-fg border-mabda-gap-suggested-border' },
  optional: { label: 'اختیاری', icon: 'Minus', cls: 'bg-mabda-gap-optional-bg text-mabda-gap-optional-fg border-mabda-gap-optional-border' },
};
export function GapBadge({ value, className, iconOnly }: { value: GapItem['importance']; className?: string; iconOnly?: boolean }) {
  return <MabdaLabel entry={GAP_META[value]} className={className} iconOnly={iconOnly} />;
}

export const READY_META: Record<ReadinessResult['status'], Entry> = {
  ready: { label: 'آماده', icon: 'CircleCheck', cls: 'bg-mabda-ready-ready-bg text-mabda-ready-ready-fg border-mabda-ready-ready-border' },
  'needs_work': { label: 'نیازمند تکمیل', icon: 'TriangleAlert', cls: 'bg-mabda-ready-needs-work-bg text-mabda-ready-needs-work-fg border-mabda-ready-needs-work-border' },
  blocked: { label: 'مسدود', icon: 'OctagonAlert', cls: 'bg-mabda-ready-blocked-bg text-mabda-ready-blocked-fg border-mabda-ready-blocked-border' },
};
export function ReadinessBadge({ value, className, iconOnly }: { value: ReadinessResult['status']; className?: string; iconOnly?: boolean }) {
  return <MabdaLabel entry={READY_META[value]} className={className} iconOnly={iconOnly} />;
}

export const MODE_META: Record<ExecutionMode, Entry> = {
  fast: { label: 'سریع', icon: 'Gauge', cls: 'bg-mabda-mode-fast-bg text-mabda-mode-fast-fg border-mabda-mode-fast-border' },
  auto: { label: 'متعادل (خودکار)', icon: 'CircleDot', cls: 'bg-mabda-mode-auto-bg text-mabda-mode-auto-fg border-mabda-mode-auto-border' },
  critique: { label: 'عمیق (نقد)', icon: 'SearchCheck', cls: 'bg-mabda-mode-critique-bg text-mabda-mode-critique-fg border-mabda-mode-critique-border' },
  sensitive: { label: 'اجرای حساس', icon: 'Shield', cls: 'bg-mabda-mode-sensitive-bg text-mabda-mode-sensitive-fg border-mabda-mode-sensitive-border' },
};
export function ModeBadge({ value, className, iconOnly }: { value: ExecutionMode; className?: string; iconOnly?: boolean }) {
  return <MabdaLabel entry={MODE_META[value]} className={className} iconOnly={iconOnly} />;
}

export const LEDGER_META: Record<LedgerEntry['status'], Entry> = {
  completed: { label: 'انجام‌شده', icon: 'CircleCheck', cls: 'bg-mabda-ledger-completed-bg text-mabda-ledger-completed-fg border-mabda-ledger-completed-border' },
  refunded: { label: 'برگشت‌خورده', icon: 'Undo2', cls: 'bg-mabda-ledger-refunded-bg text-mabda-ledger-refunded-fg border-mabda-ledger-refunded-border' },
};
export function LedgerStatusBadge({ value, className, iconOnly }: { value: LedgerEntry['status']; className?: string; iconOnly?: boolean }) {
  return <MabdaLabel entry={LEDGER_META[value]} className={className} iconOnly={iconOnly} />;
}

export const PROVENANCE_LABEL: Record<ContextProvenance, string> = {
  Onboarding: 'شروع سریع',
  'User Input': 'نوشتهٔ خودت',
  'AI Suggested': 'پیشنهاد هوش مصنوعی',
  'Asset Derived': 'برگرفته از یک خروجی',
  Imported: 'وارد شده از بیرون',
  Sample: 'نمونهٔ مبدأ',
};

/**
 * The one quiet marker of Mabda's own example, appended to a knowledge item's meta line (type · section) everywhere it is listed:
 * same text style as the rest of the line, no badge, no colour (it is a fact about the author, not a state). Empty for her own items.
 */
export const sampleMark = (o: Pick<ContextObject, 'provenance'>): string => (o.provenance === 'Sample' ? `، ${PROVENANCE_LABEL.Sample}` : '');

export const CONTEXT_TYPE_OPTIONS = (Object.keys(TYPE_META) as ContextType[]).map((value) => ({ value, label: TYPE_META[value].label }));
export const CONTEXT_STATUS_OPTIONS = (Object.keys(STATUS_META) as ContextStatus[]).map((value) => ({ value, label: STATUS_META[value].label }));

/** where an object applies: a kind whose reach she chooses (خط قرمز، اصل) always says it; any other only when it differs from its kind's */
const REACH_GLOBAL: Entry = { label: 'همه‌جا', icon: 'Layers', cls: 'bg-surface-sunken text-text-default border-border-default' };
const REACH_POSITION: Entry = { label: 'فقط این بخش', icon: 'MapPin', cls: 'bg-surface-sunken text-text-default border-border-default' };
export function ReachBadge({ object, className }: { object: Pick<ContextObject, 'type' | 'reach'>; className?: string }) {
  const reach = reachOf(object);
  if (!hasReachChoice(object.type) && reach === defaultReach(object.type)) return null;
  return <MabdaLabel entry={reach === 'global' ? REACH_GLOBAL : REACH_POSITION} className={className} />;
}

/** why an object is (or is not) in force at a node — src/core/effectiveContext.ts. Label + icon, never colour alone. */
export const ORIGIN_META: Record<'own' | 'inherited' | 'global' | 'overridden' | 'expired', Entry> = {
  own: { label: 'مال این بخش', icon: 'MapPin', cls: 'bg-surface-sunken text-text-default border-border-default' },
  inherited: { label: 'از بخش بالاتر', icon: 'ArrowDownFromLine', cls: 'bg-surface-sunken text-text-default border-border-default' },
  global: { label: 'همه‌جا', icon: 'Layers', cls: 'bg-surface-sunken text-text-default border-border-default' },
  overridden: { label: 'کنار گذاشته‌شده', icon: 'Minus', cls: 'bg-surface-sunken text-text-subtle border-border-default' },
  expired: { label: 'اعتبارش گذشته', icon: 'CalendarX', cls: 'bg-surface-sunken text-text-subtle border-border-default' },
};
export function OriginBadge({ value, className }: { value: keyof typeof ORIGIN_META; className?: string }) {
  return <MabdaLabel entry={ORIGIN_META[value]} className={className} />;
}

/** an assumption she works on («رویش کار می‌کنم»): it is a thought, never a fact (decisions §۵۸). Label + icon, never colour alone. */
const WORKING: Entry = { label: 'رویش کار می‌کنم', icon: 'CircleDot', cls: 'bg-surface-sunken text-text-default border-border-default' };
export function WorkingAssumptionBadge({ thought, className }: { thought: { workingSince?: string }; className?: string }) {
  return thought.workingSince ? <MabdaLabel entry={WORKING} className={className} /> : null;
}

/** the kinds of a thinking item (derived from a note line): idea, question, assumption, open decision */
const THINKING: Record<'idea' | 'question' | 'assumption' | 'open_decision', Entry> = {
  idea: { label: 'ایده', icon: 'Lightbulb', cls: 'bg-surface-sunken text-text-default border-border-default' },
  question: { label: 'سؤال', icon: 'MessageCircleQuestion', cls: 'bg-surface-sunken text-text-default border-border-default' },
  assumption: { label: 'فرض', icon: 'FlaskConical', cls: 'bg-surface-sunken text-text-default border-border-default' },
  open_decision: { label: 'تصمیم باز', icon: 'Target', cls: 'bg-surface-sunken text-text-default border-border-default' },
};
/** a thought with no kind yet (decisions §۸۴): it is simply «فکر» */
const UNTYPED: Entry = { label: 'فکر', icon: 'Thought', cls: 'bg-surface-sunken text-text-default border-border-default' };
export function ThinkingBadge({ kind, className }: { kind: keyof typeof THINKING | null; className?: string }) {
  return <MabdaLabel entry={kind ? THINKING[kind] : UNTYPED} className={className} />;
}
export const THINKING_LABEL = Object.fromEntries(Object.entries(THINKING).map(([k, v]) => [k, v.label])) as Record<keyof typeof THINKING, string>;
/** the word for a thought's kind; an untyped thought is just «فکر» */
export const thinkingLabel = (kind: keyof typeof THINKING | null): string => (kind ? THINKING[kind].label : UNTYPED.label);

/** the icon of a thought's kind, where the label stands beside it without a chip (a canvas card) */
export const thinkingIcon = (kind: keyof typeof THINKING | null): IconName => (kind ? THINKING[kind] : UNTYPED).icon;

/** an example that came with a starter / template: grey, «نمونه». It is never knowledge and no AI or engine sees it. */
const SAMPLE: Entry = { label: 'نمونه', icon: 'Shapes', cls: 'bg-surface-sunken text-text-subtle border-border-default' };
export function SampleBadge({ className }: { className?: string }) {
  return <MabdaLabel entry={SAMPLE} className={className} />;
}

/** a knowledge object's visual state (docs/current/design/system/patterns.md §۱): one mapping for every view */
export function knowledgeState(object: Pick<ContextObject, 'status'>): KnowledgeState {
  switch (object.status) {
    case 'Confirmed': return 'truth';
    case 'Needs Review': return 'stale';
    case 'Proposed': return 'proposed';
    default: return 'past';
  }
}

/* ---------------- SpaceMark: a space's tile, its first letter on its own colour (color.md «رنگ فضا») ---------------- */
/** the first letter of a space's name (a whole grapheme: a letter with its marks, an emoji), after any opening quote or bracket; «؟» for an empty name */
export const spaceInitial = (name: string): string => {
  const t = name.trim();
  if (!t) return '؟';
  const segs = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? Array.from(new Intl.Segmenter('fa', { granularity: 'grapheme' }).segment(t), (x) => x.segment) : Array.from(t);
  // a quote, a bracket or a dash before the name is not its first letter: the first grapheme that is a letter, a digit or a picture;
  // a name of marks only keeps its first one
  return segs.find((g) => /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(g)) ?? segs[0];
};
export function SpaceMark({ name, color, size = 'md', className }: { name: string; color?: number; size?: 'sm' | 'md'; className?: string }) {
  // decorative: the space's name is always written next to it
  return <span aria-hidden="true" data-swatch={color} className={cx('mb-spacemark', size === 'sm' && 'mb-spacemark--sm', className)}>{spaceInitial(name)}</span>;
}
