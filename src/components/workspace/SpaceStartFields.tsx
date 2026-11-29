import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Checkbox, RadioGroup, SegmentedControl, formatNumber } from '../../ui';
import type { WorkspacePurpose } from '../../core/specs';
import { templatePreview, templatesFor } from '../../core/spaceTemplates';

/**
 * What a new space is for, and the tree it starts with: two choices, not one (decisions §۵۸).
 *  • «این فضا برای چیست؟» picks the wording and WHICH start templates are offered (a personal space is never offered a shop).
 *  • «ساختار شروع» picks the tree, with a live preview of the sections it makes; the kind's default is already chosen and
 *    «بدون قالب» is always the last option. On the first-run screen the list stays folded behind «ساختار دیگر» (Hick): the default
 *    and its preview are shown, one tap starts.
 *  • grey examples, only for a template that has them and only when she ticks the box (her own space starts clean, §۳۷).
 * The choices travel with the form as hidden fields (`purpose`, `startTemplate`, `withSamples`); the server checks them again.
 */
export function SpaceStartFields({ onPurposeChange, entry, name }: { onPurposeChange?: (purpose: WorkspacePurpose) => void; /** the name field: right after the kind, before the (optional) tree, so the two required things come first */ name: ReactNode; /** the first-run screen: no «دیگر» (§۳۷: Hick; it stays in «فضای تازه…») and the template list folded */ entry?: boolean }) {
  const [purpose, setPurpose] = useState<WorkspacePurpose>('personal');
  const options = templatesFor(purpose);
  const [templateId, setTemplateId] = useState(options[0].id);
  const [choosing, setChoosing] = useState(!entry);
  const [withSamples, setWithSamples] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chosen = options.find((t) => t.id === templateId) ?? options[0];
  const preview = templatePreview(chosen);
  const pick = (p: WorkspacePurpose) => { setPurpose(p); setTemplateId(templatesFor(p)[0].id); setWithSamples(false); onPurposeChange?.(p); };
  return (
    <>
      <div className="flex flex-col gap-stack-xs">
        <span className="label text-text-default">این فضا برای چیست؟</span>
        <SegmentedControl
          label="این فضا برای چیست؟" fullWidth value={purpose} onChange={(id) => pick(id as WorkspacePurpose)}
          items={[{ id: 'personal', label: 'شخصی' }, { id: 'work', label: 'کسب‌وکار' }, { id: 'project', label: 'پروژه' }, ...(entry ? [] : [{ id: 'other', label: 'دیگر' }])]}
        />
      </div>
      {name}
      <input type="hidden" name="purpose" value={purpose} />
      <input type="hidden" name="startTemplate" value={chosen.id} />
      <input type="hidden" name="withSamples" value={withSamples && chosen.samples.length ? '1' : ''} />
      <div ref={box} className="flex flex-col gap-stack-xs" data-testid="space-start">
        {options.length > 1 && choosing ? (
          <RadioGroup
            legend="ساختار شروع" value={chosen.id} onChange={(id) => { setTemplateId(id); setWithSamples(false); }}
            options={options.map((t) => ({ value: t.id, label: <span className="flex flex-col"><span>{t.title}</span><span className="body-sm text-text-subtle">{t.description}</span></span> }))}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-inline-sm">
            <span className="label text-text-default">ساختار شروع: {chosen.title}</span>
            {options.length > 1 && <Button size="sm" variant="ghost" aria-expanded={false} onClick={() => { setChoosing(true); /* the button goes away: focus moves to the chosen option, not to the page */ requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>('input[type=radio]:checked')?.focus()); }}>ساختار دیگر</Button>}
          </div>
        )}
        {/* the preview: the sections this template makes, as a short outline in the margin (identity «متن و حاشیه», not a box in a box) */}
        <div className="flex flex-col gap-stack-xxs border-s border-border-default ps-inset-md" aria-live="polite">
          <span className="body-sm text-text-subtle">{preview.length === 1 ? 'یک بخش ساخته می‌شود؛ بقیه را خودت می‌سازی:' : `${formatNumber(preview.length)} بخش ساخته می‌شود؛ هر کدام را بعداً می‌شود عوض کرد:`}</span>
          {/* one line per top section, its sub-sections after it: a short outline, not a tall tree (the phone dialog stays short) */}
          <ul className="flex flex-col gap-stack-xxs" aria-label={`بخش‌های «${chosen.title}»`}>
            {(preview.every((r) => r.depth === 0) ? [preview.map((r) => r.label).join('\u00a0· ')] : groups(preview)).map((line, i) => <li key={i} className="body-sm text-text-default">{line}</li>)}
          </ul>
        </div>
        {!entry && chosen.samples.length > 0 && (
          <Checkbox checked={withSamples} onChange={(e) => setWithSamples(e.target.checked)} label={`با ${formatNumber(chosen.samples.length)} نمونهٔ خاکستری`} hint="مثال‌اند، نه دانش تو؛ هر وقت خواستی همه را با هم پاک می‌کنی." />
        )}
      </div>
    </>
  );
}

/** «فروشگاه: کالاها · سفارش، ارسال و پرداخت · …»: each top section with the ones under it */
function groups(rows: Array<{ label: string; depth: number }>): string[] {
  const out: Array<{ head: string; kids: string[] }> = [];
  for (const r of rows) if (r.depth === 0 || !out.length) out.push({ head: r.label, kids: [] }); else out[out.length - 1].kids.push(r.label);
  return out.map((g) => (g.kids.length ? `${g.head}: ${g.kids.join('\u00a0· ')}` : g.head));
}

export const NAME_EXAMPLE: Record<WorkspacePurpose, string> = {
  personal: 'مثلاً: زندگی من', work: 'مثلاً: استودیو دیزاین نوین', project: 'مثلاً: پایان‌نامه، بازسازی خانه', other: 'یک نام کوتاه',
};
