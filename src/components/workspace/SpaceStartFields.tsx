import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Checkbox, RadioGroup, SegmentedControl, formatNumber } from '../../ui';
import type { StartTemplate, TemplateNode } from '../../core/startTemplate';
import { PURPOSE_LABEL, type WorkspacePurpose } from '../../core/specs';
import { templatePreview, templatesFor } from '../../core/spaceTemplates';
import { logUi } from '../../services/activity';

/**
 * What a new space is for, and the tree it starts with: two choices, not one (decisions §۵۹).
 *  • «این فضا برای چیست؟» picks the wording and WHICH start templates are offered (a personal space is never offered a shop).
 *  • «ساختار شروع» picks the tree, with a live preview of the sections it makes; the kind's default is already chosen and
 *    «خالی» (no starting branches; was «بدون قالب», but «قالب» is not the interface word) is always the last option. On the first-run screen the list stays folded behind «ساختار دیگر» (Hick): the default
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
  const pick = (p: WorkspacePurpose) => { setPurpose(p); setTemplateId(templatesFor(p)[0].id); setWithSamples(false); logUi('feature', { key: 'first_run.purpose', purpose: p, entry: Boolean(entry) }); onPurposeChange?.(p); };
  return (
    <>
      <div className="flex flex-col gap-stack-xs">
        <span className="label text-text-default">این فضا برای چیست؟</span>
        <SegmentedControl
          label="این فضا برای چیست؟" fullWidth value={purpose} onChange={(id) => pick(id as WorkspacePurpose)}
          items={[...(['personal', 'work', 'project'] as const), ...(entry ? [] : (['other'] as const))].map((id) => ({ id, label: PURPOSE_LABEL[id] }))}
        />
      </div>
      {name}
      <input type="hidden" name="purpose" value={purpose} />
      <input type="hidden" name="startTemplate" value={chosen.id} />
      <input type="hidden" name="withSamples" value={withSamples && chosen.samples.length ? '1' : ''} />
      <div ref={box} className={!entry && options.length > 1 ? 'grid gap-stack-md sm:grid-cols-2' : 'flex flex-col gap-stack-sm'} data-testid="space-start">
        {options.length > 1 && choosing ? (
          <RadioGroup
            legend="ساختار شروع" value={chosen.id} onChange={(id) => { setTemplateId(id); setWithSamples(false); logUi('feature', { key: 'first_run.template', template: id, entry: Boolean(entry) }); }}
            options={options.map((t) => ({ value: t.id, label: <span className="flex flex-col"><span>{t.title}</span><span className="mb-radio__desc body-sm text-text-subtle">{t.description}</span></span> }))}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-inline-sm">
            <span className="label text-text-default">ساختار شروع: {chosen.title}</span>
            {options.length > 1 && <Button size="sm" variant="ghost" aria-expanded={false} onClick={() => { setChoosing(true); logUi('feature', { key: 'first_run.more_templates', purpose, entry: Boolean(entry) }); /* the button goes away: focus moves to the chosen option, not to the page */ requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>('input[type=radio]:checked')?.focus()); }}>ساختار دیگر</Button>}
          </div>
        )}
        <div className="flex flex-col gap-stack-md">
          <TreePreview t={chosen} compact={!!entry} />
          {!entry && chosen.samples.length > 0 && (
            <Checkbox checked={withSamples} onChange={(e) => setWithSamples(e.target.checked)} label={`با ${formatNumber(chosen.samples.length)} نمونهٔ خاکستری`} hint="فقط برای دیدن شکل کارند؛ هر وقت خواستی همه را یک‌جا پاک می‌کنی." />
          )}
        </div>
      </div>
    </>
  );
}

/**
 * The tree this template makes, drawn as the tree it is (the same shape the space's sidebar will show): the root as a heading,
 * its branches indented under a margin line (identity «متن و حاشیه», not a box in a box). Beside the list on a wide dialog; folded
 * (first run) it is `compact`: the branches of one level in two columns, so the screen stays short on a phone.
 */
export function TreePreview({ t, compact }: { t: StartTemplate; compact: boolean }) {
  const count = templatePreview(t).length;
  const root = t.nodes.length === 1 && t.nodes[0].children?.length ? t.nodes[0] : null;
  const level = (list: TemplateNode[]): ReactNode => (
    <ul className={`border-s border-border-default ps-inset-md ${compact && list.every((x) => !x.children?.length) ? 'grid grid-cols-2 gap-x-inline-md gap-y-stack-xxs' : 'flex flex-col gap-stack-xxs'}`}>
      {list.map((x) => (
        <li key={x.key} className="flex flex-col gap-stack-xxs">
          <span className="body-sm text-text-default">{x.label}</span>
          {x.children?.length ? level(x.children) : null}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col gap-stack-xs" aria-live="polite" aria-label={`بخش‌های «${t.title}»`} role="group">
      <span className="body-sm text-text-subtle">{count === 1 ? 'یک بخش ساخته می‌شود؛ بقیه را خودت می‌سازی' : `${formatNumber(count)} بخش ساخته می‌شود؛ بعداً هم عوض می‌شوند`}</span>
      {root ? (
        <div className="flex flex-col gap-stack-xxs">
          <span className="label text-text-default">{root.label}</span>
          {level(root.children ?? [])}
        </div>
      ) : level(t.nodes)}
    </div>
  );
}

export const NAME_EXAMPLE: Record<WorkspacePurpose, string> = {
  personal: 'مثلاً: زندگی من', work: 'مثلاً: استودیو دیزاین نوین', project: 'مثلاً: پایان‌نامه، بازسازی خانه', other: 'یک نام کوتاه',
};
