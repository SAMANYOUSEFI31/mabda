import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cx } from './cx.ts';
import { Icon } from './Icon.tsx';
import { pasteShaped } from './pasteShape.ts';
import type { PasteShape } from './pasteShape.ts';
import type { IconName } from './Icon.tsx';
import { formatNumber } from './format.ts';
import { IconButton } from './Button.tsx';
import { UiText } from './privacy.tsx';
import { useStandsStill } from './formWait.ts';

type ForceState = 'hover' | 'active' | 'focus';
type Size = 'sm' | 'md' | 'lg';
const SIZE_CLS: Record<Size, string> = { sm: 'mb-field__input--sm', md: '', lg: 'mb-field__input--lg' };

interface FieldShellProps {
  id: string; label?: ReactNode; required?: boolean; hint?: ReactNode; error?: ReactNode;
  disabled?: boolean; className?: string; children: ReactNode; counter?: ReactNode; personal?: boolean;
  labelEnd?: ReactNode;
}

export function FieldShell({ id, label, required, hint, error, disabled, className, children, counter, personal = false, labelEnd }: FieldShellProps) {
  const lab = label && (
    <label htmlFor={id} className="mb-field__label label">
      <UiText personal={personal}>{label}</UiText>
      {required && <span className="mb-field__req" aria-hidden="true"> *</span>}
    </label>
  );
  return (
    <div className={cx('mb-field', error && 'is-invalid', disabled && 'is-disabled', className)}>
      {/* a control that belongs to the whole field (Textarea «پیش‌نمایش», GitHub's Write / Preview) sits at the end of its label row */}
      {labelEnd ? <div className="flex items-center justify-between gap-inline-sm">{lab}{labelEnd}</div> : lab}
      {children}
      <div className="mb-field__foot">
        {error ? (
          <span id={`${id}-err`} className="mb-field__error body-sm"><Icon name="OctagonAlert" size="sm" />{error}</span>
        ) : hint ? (
          <span id={`${id}-hint`} className="mb-field__hint body-sm">{hint}</span>
        ) : <span />}
        {counter}
      </div>
    </div>
  );
}

const describedBy = (id: string, hint: ReactNode, error: ReactNode) => (error ? `${id}-err` : hint ? `${id}-hint` : undefined);

/* ---------------- TextField ---------------- */
export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: ReactNode; hint?: ReactNode; error?: ReactNode; size?: Size;
  /** the label can be a person's words: it stays masked in a session replay (privacy.tsx) */
  personal?: boolean;
  iconStart?: IconName; iconEnd?: IconName; forceState?: ForceState;
  /** a small control inside the field's end (PasswordField's «نمایش»); takes iconEnd's place */
  endAction?: ReactNode;
}

export function TextField({ personal, label, hint, error, required, disabled, id, forceState, className, type = 'text', size = 'md', iconStart, iconEnd, endAction, readOnly, ...rest }: TextFieldProps) {
  const still = useStandsStill();
  const auto = useId();
  const fid = id || auto;
  return (
    <FieldShell id={fid} personal={personal} label={label} aria-required={required || undefined} hint={hint} error={error} disabled={disabled} className={className}>
      <span className={cx('mb-inputwrap', iconStart && 'has-start', (iconEnd || endAction) && 'has-end')}>
        {iconStart && <Icon name={iconStart} size="md" className="mb-inputwrap__icon is-start" />}
        <input
          id={fid} type={type} disabled={disabled} readOnly={readOnly || still} data-still={still || undefined} aria-required={required || undefined} data-force={forceState}
          aria-invalid={error ? true : undefined} aria-describedby={describedBy(fid, hint, error)}
          className={cx('mb-field__input', 'body', SIZE_CLS[size])} {...rest}
        />
        {iconEnd && !endAction && <Icon name={iconEnd} size="md" className="mb-inputwrap__icon is-end" />}
        {endAction && <span className="mb-inputwrap__action">{endAction}</span>}
      </span>
    </FieldShell>
  );
}

/* ---------------- PasswordField ---------------- */
/**
 * A password with «نمایش» at its end (NIST SP 800-63B §5.1.1.2: let the person see what they typed, instead of a second «repeat»
 * field). Paste and the browser's password manager work (no blocking); `autoComplete` says which: `current-password` to sign in,
 * `new-password` to make one (the manager then offers a strong one). LTR, as a password is mostly Latin and its dots have no direction.
 */
export function PasswordField({ type: _type, ...rest }: Omit<TextFieldProps, 'iconEnd'>) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...rest} type={shown ? 'text' : 'password'} autoCapitalize="off" autoCorrect="off" spellCheck={false} dir="ltr"
      endAction={<IconButton size="sm" icon={shown ? 'EyeOff' : 'Eye'} label={shown ? 'پنهان کردن رمز' : 'نمایش رمز'} selected={shown} onClick={() => setShown((v) => !v)} disabled={rest.disabled} />}
    />
  );
}

/* ---------------- Textarea ---------------- */
export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'size'> {
  label: ReactNode; hint?: ReactNode; error?: ReactNode; forceState?: ForceState; personal?: boolean;
  /** what sits right under the box, above the hint (the structure bar and its preview: MentionTextarea) */
  below?: ReactNode;
  /** the box grows with what it holds (never below `rows`): a text filled in for her is read whole without scrolling inside it.
   *  `room`: only into what the window it stands in has free, so what follows the box and the window's foot stay in sight */
  autoGrow?: boolean | 'room';
  /** a control for the whole field at the end of the label row («پیش‌نمایش»: MentionTextarea) */
  labelEnd?: ReactNode;
  ref?: Ref<HTMLTextAreaElement>;
  /** a box whose text is shown as Markdown keeps the shape of a pasted page or document (pasteShape.ts): `box` writes headings
   *  as the bar's two levels, `keep` keeps a document's own levels (the importers cut sections by them) */
  pasteShape?: PasteShape;
}

const ROOM = '.mb-dialog__body';
/** as tall as its words, never below its rows; with `room`, less by exactly what would not fit in the window's body */
function fitToWords(el: HTMLTextAreaElement, room: boolean): void {
  if (!el.offsetParent) return; // it stands aside for its preview
  const body = room ? el.closest(ROOM) : null, at = body?.scrollTop ?? 0, own = el.scrollTop;
  el.style.height = 'auto';
  const least = el.offsetHeight, whole = Math.max(least, el.scrollHeight + el.offsetHeight - el.clientHeight);
  el.style.height = `${whole}px`;
  if (body) {
    const over = body.scrollHeight - body.clientHeight;
    if (over > 0) el.style.height = `${Math.max(least, whole - over)}px`;
    body.scrollTop = at;
  }
  el.scrollTop = own;
}

export function Textarea({ personal, label, hint, error, required, disabled, id, rows = 4, maxLength, value, defaultValue, onChange, forceState, className, below, labelEnd, pasteShape, onPaste, ref, autoGrow, readOnly, ...rest }: TextareaProps) {
  const still = useStandsStill();
  const auto = useId();
  const fid = id || auto;
  const [typed, setLen] = useState(String(value ?? defaultValue ?? '').length);
  // a controlled box counts its value (a text set from outside, e.g. a ready request, changed it without a keystroke)
  const len = value !== undefined ? String(value).length : typed;
  const own = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => { if (autoGrow && own.current) fitToWords(own.current, autoGrow === 'room'); }, [autoGrow, value]);
  // the free room changes without a keystroke: a phone's keyboard, a line that appears under the box
  useEffect(() => {
    const el = own.current, body = autoGrow === 'room' ? el?.closest(ROOM) : null;
    if (!el || !body) return;
    let frame = 0;
    const seen = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => fitToWords(el, true)); });
    seen.observe(body); if (body.firstElementChild) seen.observe(body.firstElementChild);
    return () => { cancelAnimationFrame(frame); seen.disconnect(); };
  }, [autoGrow]);
  const setRef = (el: HTMLTextAreaElement | null) => { own.current = el; if (typeof ref === 'function') ref(el); else if (ref) (ref as { current: HTMLTextAreaElement | null }).current = el; };
  const counter = maxLength ? <span className="mb-field__count caption" aria-live="polite">{formatNumber(len)} / {formatNumber(maxLength)}</span> : null;
  return (
    <FieldShell id={fid} personal={personal} label={label} aria-required={required || undefined} hint={hint} error={error} disabled={disabled} className={className} counter={counter} labelEnd={labelEnd}>
      <textarea
        ref={setRef} id={fid} rows={rows} maxLength={maxLength} value={value} defaultValue={defaultValue} disabled={disabled} readOnly={readOnly || still} data-still={still || undefined} aria-required={required || undefined}
        data-force={forceState} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fid, hint, error)}
        onChange={(e) => { setLen(e.target.value.length); onChange?.(e); }}
        onPaste={(e) => { if (still) return; if (pasteShape && pasteShaped(e, pasteShape)) return; onPaste?.(e); }}
        className={cx('mb-field__input mb-field__input--multi body', autoGrow === 'room' && 'resize-none')} {...rest}
      />
      {below}
    </FieldShell>
  );
}

/* ---------------- Select ---------------- */
/** `group`: options that share it are listed under it (a native optgroup), in the order the groups first appear */
export interface SelectOption { value: string; label: ReactNode; disabled?: boolean; group?: string }
export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  label: ReactNode; size?: Size; options: SelectOption[]; placeholder?: string; personal?: boolean;
  hint?: ReactNode; error?: ReactNode; forceState?: ForceState;
}

export function Select({ personal, label, hint, error, required, disabled, id, options, placeholder, value, defaultValue, onChange, forceState, size = 'md', className, ...rest }: SelectProps) {
  const auto = useId();
  const fid = id || auto;
  return (
    <FieldShell id={fid} personal={personal} label={label} aria-required={required || undefined} hint={hint} error={error} disabled={disabled} className={className}>
      <span className="mb-select">
        <select
          id={fid} disabled={disabled} aria-required={required || undefined} value={value}
          defaultValue={value === undefined ? (defaultValue ?? (placeholder ? '' : undefined)) : undefined}
          onChange={onChange} data-force={forceState} aria-invalid={error ? true : undefined} aria-describedby={describedBy(fid, hint, error)}
          className={cx('mb-field__input', 'mb-select__input', 'body', SIZE_CLS[size])} {...rest}
        >
          {placeholder && <option value="" disabled>{placeholder}</option>}
          {(() => {
            const one = (o: SelectOption) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>;
            const groups = [...new Set(options.map((o) => o.group).filter(Boolean) as string[])];
            return [...options.filter((o) => !o.group).map(one), ...groups.map((g) => <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map(one)}</optgroup>)];
          })()}
        </select>
        <Icon name="ChevronDown" size="md" className="mb-select__chev" />
      </span>
    </FieldShell>
  );
}

/* ---------------- Checkbox ---------------- */
export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: ReactNode; indeterminate?: boolean; hint?: ReactNode; error?: ReactNode; forceState?: ForceState;
}

export function Checkbox({ label, checked, defaultChecked, indeterminate = false, disabled, error, hint, onChange, forceState, className, ...rest }: CheckboxProps) {
  const [inner, setInner] = useState(Boolean(defaultChecked));
  const isOn = checked !== undefined ? checked : inner;
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return (
    <div className="mb-check-wrap">
      <label className={cx('mb-check', disabled && 'is-disabled', error && 'is-invalid', className)}>
        <input
          ref={ref} type="checkbox" className="mb-check__input" checked={isOn} disabled={disabled} data-force={forceState}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
          onChange={(e) => { setInner(e.target.checked); onChange?.(e); }} {...rest}
        />
        <span className="mb-check__box" aria-hidden="true">
          {indeterminate ? <Icon name="Minus" size="sm" strokeWidth={3} /> : isOn && <Icon name="Check" size="sm" strokeWidth={3} />}
        </span>
        {label && <span className="mb-check__label body">{label}</span>}
      </label>
      {error ? (
        <span id={`${id}-err`} className="mb-field__error body-sm"><Icon name="OctagonAlert" size="sm" />{error}</span>
      ) : hint && <span id={`${id}-hint`} className="mb-field__hint body-sm">{hint}</span>}
    </div>
  );
}

/* ---------------- Switch ---------------- */
export interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> { label?: ReactNode; forceState?: ForceState }

export function Switch({ label, checked, defaultChecked, disabled, onChange, forceState, className, ...rest }: SwitchProps) {
  const [inner, setInner] = useState(Boolean(defaultChecked));
  const on = checked !== undefined ? checked : inner;
  return (
    <label className={cx('mb-switch', disabled && 'is-disabled', className)}>
      <input
        type="checkbox" role="switch" className="mb-switch__input" checked={on} disabled={disabled} data-force={forceState}
        onChange={(e) => { setInner(e.target.checked); onChange?.(e); }} {...rest}
      />
      <span className="mb-switch__track" aria-hidden="true"><span className="mb-switch__thumb" /></span>
      {label && <span className="mb-switch__label body">{label}</span>}
    </label>
  );
}

/* ---------------- RadioGroup ---------------- */
export interface RadioGroupProps {
  legend?: ReactNode; name?: string; options: SelectOption[]; value?: string; defaultValue?: string;
  onChange?: (value: string) => void; orientation?: 'vertical' | 'horizontal'; required?: boolean; disabled?: boolean;
  hint?: ReactNode; error?: ReactNode; className?: string;
}

export function RadioGroup({ legend, name, options, value, defaultValue, onChange, orientation = 'vertical', disabled, required, error, hint, className }: RadioGroupProps) {
  const [inner, setInner] = useState(defaultValue);
  const current = value !== undefined ? value : inner;
  const id = useId();
  return (
    <div className={cx('mb-check-wrap', error && 'is-invalid-group', className)}>
      <fieldset
        className={cx('mb-radiogroup', orientation === 'horizontal' && 'is-horizontal')} disabled={disabled}
        aria-required={required || undefined} aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
      >
        {legend && <legend className="label">{legend}{required && <span className="mb-field__req" aria-hidden="true"> *</span>}</legend>}
        {options.map((o) => (
          <label key={o.value} className={cx('mb-radio', o.disabled && 'is-disabled')}>
            <input
              type="radio" className="mb-radio__input" name={name || id} value={o.value} disabled={o.disabled} checked={current === o.value}
              onChange={() => { setInner(o.value); onChange?.(o.value); }}
            />
            <span className="mb-radio__dot" aria-hidden="true" />
            <span className="mb-radio__label body">{o.label}</span>
          </label>
        ))}
      </fieldset>
      {error ? (
        <span id={`${id}-err`} className="mb-field__error body-sm"><Icon name="OctagonAlert" size="sm" />{error}</span>
      ) : hint && <span id={`${id}-hint`} className="mb-field__hint body-sm">{hint}</span>}
    </div>
  );
}

/* ---------------- OptionCard (single-choice card inside a labelled group) ---------------- */
export interface OptionCardProps {
  title: ReactNode;
  description?: ReactNode;
  /** small trailing facts, e.g. credit cost */
  meta?: ReactNode;
  badge?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}

export function OptionCard({ title, description, meta, badge, selected, disabled, onClick, className }: OptionCardProps) {
  return (
    <button
      type="button"
      aria-pressed={Boolean(selected)}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'flex min-h-touch flex-col gap-stack-xs rounded-control border p-inset-md text-start transition-colors',
        selected
          ? 'border-border-selected bg-bg-selected'
          : 'border-border-default bg-surface-sunken hover:border-border-default-hover hover:bg-interaction-hover active:bg-interaction-pressed',
        disabled && 'cursor-not-allowed border-border-disabled bg-bg-disabled text-text-disabled hover:bg-bg-disabled',
        className,
      )}
    >
      <span className="flex items-center justify-between gap-inline-xs">
        <span className="label text-text-default">{title}</span>
        {badge}
      </span>
      {description && <span className="caption text-text-subtle">{description}</span>}
      {meta && <span className="label-sm tabular-nums text-text-default">{meta}</span>}
    </button>
  );
}
