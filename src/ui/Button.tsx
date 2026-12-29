import { createContext, forwardRef, useContext } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx.ts';
import { Icon, useBecame } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import { useHoldsForm } from './formWait.ts';
import { useShownBusy } from './useShownBusy.ts';
import { UiText } from './privacy.tsx';

type ForceState = 'hover' | 'active' | 'focus';

/** true inside a dialog's footer: there the primary button is what Ctrl/⌘+Enter presses (Overlay.tsx «Dialog»), and says so */
export const DialogFootContext = createContext(false);
/** the one chord that presses a dialog's main action, from anywhere in it (core/shortcuts.ts «ذخیره در فرم») */
export const MAIN_ACTION_KEYS = 'Control+Enter Meta+Enter';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Only ONE `primary` per view. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'inverse' | 'danger' | 'danger-bold';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  iconStart?: IconName;
  iconEnd?: IconName;
  fullWidth?: boolean;
  glow?: boolean;
  /** renders an <a> when set and the button is neither disabled nor loading */
  href?: string;
  forceState?: ForceState;
  /** the label can be a person's words (an item's name): it stays masked in a session replay (privacy.tsx) */
  personal?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, disabled = false, iconStart, iconEnd, fullWidth = false, glow = false,
    href, forceState, personal = false, className, children, type = 'button', ...rest }, ref,
) {
  const inert = disabled || loading;
  const spin = useShownBusy(loading);
  useHoldsForm(loading);
  // «کپی» → «کپی شد»: when the icon turns into a check after a press, the tick is written in (motion.md «آیکن و نشان»)
  const done = useBecame(iconStart === 'Check');
  const asLink = Boolean(href) && !inert;
  const inFoot = useContext(DialogFootContext);
  const Tag = (asLink ? 'a' : 'button') as 'button';
  const tagProps = asLink ? { href } : { type, disabled: inert };
  return (
    <Tag
      ref={ref}
      className={cx('mb-btn', `mb-btn--${variant}`, `mb-btn--${size}`, size === 'lg' ? 'label-lg' : 'label',
        fullWidth && 'mb-btn--full', glow && variant === 'primary' && 'mb-btn--glow', spin && 'is-loading', className)}
      aria-busy={loading || undefined}
      aria-keyshortcuts={inFoot && variant === 'primary' ? MAIN_ACTION_KEYS : undefined}
      data-force={forceState}
      {...tagProps}
      {...rest}
    >
      <span className="mb-btn__content">
        {iconStart && <Icon name={iconStart} size="md" draw={done} />}
        <span className="mb-btn__label"><UiText personal={personal}>{children}</UiText></span>
        {iconEnd && <Icon name={iconEnd} size="md" className="mb-flip" />}
      </span>
      {spin && (
        <span className="mb-btn__spin" aria-hidden="true"><Icon name="LoaderCircle" size="md" className="mb-spin" /></span>
      )}
    </Tag>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** accessible name (also used as tooltip title) */
  label: string;
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger' | 'inverse';
  size?: 'sm' | 'md' | 'lg';
  /** toggle button: aria-pressed + selected surface */
  selected?: boolean;
  /** mirror the icon in LTR (direction-aware icons) */
  flip?: boolean;
  forceState?: ForceState;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, variant = 'ghost', size = 'md', selected, flip = false, forceState, className, ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      data-force={forceState}
      aria-pressed={selected === undefined ? undefined : Boolean(selected)}
      className={cx('mb-iconbtn', `mb-btn--${variant}`, `mb-iconbtn--${size}`, selected && 'is-selected', className)}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 'sm' : 'lg'} className={flip ? 'mb-flip' : undefined} />
    </button>
  );
});

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  external?: boolean;
  children: ReactNode;
  forceState?: ForceState;
}

export function Link({ href = '#', external = false, children, forceState, className, ...rest }: LinkProps) {
  const ext = external ? { target: '_blank', rel: 'noopener noreferrer' } : {};
  return (
    <a href={href} data-force={forceState} className={cx('mb-link', className)} {...ext} {...rest}>
      {children}
      {external && (
        <>
          <Icon name="ExternalLink" size="xs" className="mb-link__ext mb-flip-rtl" />
          <span className="mb-sr"> (در پنجرهٔ تازه باز می‌شود)</span>
        </>
      )}
    </a>
  );
}
