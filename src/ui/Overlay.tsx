import { Fragment, cloneElement, createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { holdInert, lockScroll } from './pageLock';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { UiText } from './privacy.tsx';
import { createPortal } from 'react-dom';
import { usePresence } from './presence.ts';
import { isOver, toastDuration } from './toastTime.ts';
import { cx } from './cx.ts';
import { Icon, STATUS_ICON } from './Icon.tsx';
import type { IconName } from './Icon.tsx';
import { Button, DialogFootContext, IconButton } from './Button.tsx';
import { stopAtUnreadDate } from './DateField.tsx';
import { shiftInto } from './keyboard.ts';
import type { StatusIntent } from './Display.tsx';
import { findsAll } from '../core/persianFold';
import { isDialogActivityKey } from '../core/activity';
import type { DialogActivityKey } from '../core/activity';
import { pageHistory } from './pageHistory.ts';
import { FormWait, FormWaitSaid, useFormWait } from './formWait.ts';

/* ---------------- Dialog ---------------- */
export interface DialogProps {
  open: boolean;
  onClose?: () => void;
  title: ReactNode;
  /** A fixed analytics identity, never derived from the visible title or a person's text. */
  activityKey?: DialogActivityKey;
  /** the title can be a person's words beyond a quoted «…» part: it stays masked in a session replay (privacy.tsx) */
  personal?: boolean;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** render in place instead of a portal (docs/previews) */
  inline?: boolean;
  /** destructive confirmation: role=alertdialog, scrim click does not close */
  alert?: boolean;
  /** side panel (full-height, anchored to the inline-end edge on wide screens; a bottom sheet on phones) */
  side?: boolean;
  /** the form has unsaved changes: scrim, Esc and × first ask «تغییرها دور ریخته شود؟» (overlays.md «رفتار») */
  dirty?: boolean;
  /** search and commands: pinned 12% from the top so the list grows downward without the box moving (overlays.md) */
  top?: boolean;
  /** «دور ریختن» was chosen: the caller drops the draft it keeps (called before onClose) */
  onDiscard?: () => void;
  /** the caller keeps these words where she can find them again («ادامهٔ کار» on «خانه»): the question has a third answer, «نگه داشتن برای بعد» */
  keeps?: boolean;
  /** set by the dialog while it is open: another way out of the form (a link to another item) goes through the same question as ×,
   *  so what she wrote is never dropped or carried along unasked */
  leaveRef?: { current: ((go: () => void) => void) | null };
  /** an answer is on its way that no `loading` button in this dialog shows: the words in it stand still until then (formWait.ts) */
  waiting?: boolean;
  /** one of a family of dialogs she switches between (the three kinds of «افزودن»): the same height on wide screens, so switching
   *  never moves or resizes the box; a switch (marked on <html data-add-switch>) plays no exit or enter */
  steady?: boolean;
}

const FOCUSABLE = 'button:not(:disabled),[href],input:not(:disabled),select,textarea,[tabindex]:not([tabindex="-1"])';

/**
 * The dialog's exit (motion.md «دیالوگ»: 200 exit, the sheet 280): a static, inert, aria-hidden copy of the closing layer plays
 * `data-state="closed"` and is removed on animationend — never on a timer. Nothing can be clicked or read in it.
 */
function ghostExit(el: HTMLElement | null) {
  if (!el || typeof document === 'undefined') return;
  // the next shape of the same box is in its place already: nothing left, so nothing plays an exit over it
  if (el.classList.contains('is-steady') && document.querySelector('.mb-dialog-layer.is-steady:not([data-state=closed])')) return;
  const g = el.cloneNode(true) as HTMLElement;
  g.setAttribute('data-state', 'closed');
  g.setAttribute('aria-hidden', 'true');
  g.setAttribute('inert', '');
  g.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  document.body.appendChild(g);
  // «افزودن» switching kinds: the copy stays still, as it is, until the next kind's box is in place (the next one may be a lazy
  // chunk that takes a moment); then it goes without motion, so on a phone the sheet never leaves the screen and comes back
  if (g.classList.contains('is-steady') && document.documentElement.hasAttribute('data-add-switch')) {
    g.setAttribute('data-hold', '');
    window.setTimeout(() => g.remove(), 3000); // safety only: the next box removes it as soon as it opens
    return;
  }
  const panel = g.querySelector<HTMLElement>('.mb-dialog');
  if (!panel || typeof panel.getAnimations !== 'function' || panel.getAnimations().length === 0) { g.remove(); return; }
  const done = (e: AnimationEvent) => { if (e.target === panel) g.remove(); };
  panel.addEventListener('animationend', done);
  panel.addEventListener('animationcancel', done);
}

/**
 * Back closes the top dialog (platform standard: on Android and in a browser, Back dismisses a modal before it leaves the page).
 * While any dialog is open there is one extra history entry over the page (`mbOverlay`); Back consumes it and closes the top
 * dialog through the same path as × (a dirty form still asks first). Closing any other way takes the entry back off, unheard by
 * the rest of the app, so the page's own history (focus, the full-screen canvas) never sees a dialog come or go.
 */
const overlayStack: Array<() => void> = [];
let overlaySync = false;
const hasSentinel = () => !!pageHistory.state<{ mbOverlay: boolean }>().mbOverlay;
function syncOverlayHistory() {
  if (overlaySync) return;
  overlaySync = true;
  // after the commit: a dialog that swaps for another in one step (the kinds of «افزودن») never touches history
  queueMicrotask(() => {
    overlaySync = false;
    pageHistory.write(() => {
      if (overlayStack.length && !hasSentinel()) pageHistory.pushOver({ ...pageHistory.state(), mbOverlay: true }, window.location.href);
      else if (!overlayStack.length && hasSentinel()) pageHistory.backQuietly();
    });
  });
}
if (typeof window !== 'undefined') {
  // capture, so it runs before the page's own listeners and can keep a dialog's entry from reaching them
  window.addEventListener('popstate', (e) => {
    if (!overlayStack.length) return; // a stale entry (a dialog that navigated away): the page handles it as usual
    e.stopImmediatePropagation();
    overlayStack[overlayStack.length - 1]();
    syncOverlayHistory();
  }, true);
}

/**
 * `--dialog-foot`: the height of the top dialog's footer, for a toast that has to sit just above it on a phone (components.css). It is the
 * page's one answer about whichever dialog is on top NOW: closing a second one gives the height back to the first, which stays open.
 */
const feet: Array<{ id: string; height: number | null }> = [];
const sayFoot = () => {
  const height = feet[feet.length - 1]?.height ?? null, root = document.documentElement;
  if (height === null) root.style.removeProperty('--dialog-foot'); else root.style.setProperty('--dialog-foot', `${height}px`);
};
function standFoot(id: string) {
  feet.push({ id, height: null });
  sayFoot();
  return () => { feet.splice(feet.findIndex((f) => f.id === id), 1); sayFoot(); };
}
function measureFoot(id: string, foot: HTMLElement | null) {
  const say = (height: number | null) => { const f = feet.find((x) => x.id === id); if (f) { f.height = height; sayFoot(); } };
  if (!foot || typeof ResizeObserver === 'undefined') { say(null); return; }
  const ro = new ResizeObserver(() => say(Math.round(foot.getBoundingClientRect().height)));
  ro.observe(foot);
  return () => ro.disconnect();
}

export function Dialog({ open, onClose, title, activityKey = 'dialog', description, children, footer, inline = false, size = 'md', alert = false, side = false, dirty = false, top = false, onDiscard, keeps = false, steady = false, personal = false, leaveRef, waiting = false }: DialogProps) {
  const wait = useFormWait(waiting);
  const panel = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();
  const [asking, setAsking] = useState(false);
  const goTo = useRef<(() => void) | null>(null);
  const requestClose = onClose ? () => { goTo.current = null; if (dirty) setAsking(true); else onClose(); } : undefined;
  useLayoutEffect(() => {
    if (!leaveRef || !open) return;
    const leave = (go: () => void) => { if (dirty && onClose) { goTo.current = go; setAsking(true); } else go(); };
    leaveRef.current = leave;
    return () => { if (leaveRef.current === leave) leaveRef.current = null; };
  });
  const closeRef = useRef(requestClose);
  closeRef.current = asking ? undefined : requestClose;
  const [scrolled, setScrolled] = useState(false);
  // a dialog is the next step: the news of the last one does not lie over it (overlays.md «پیام گذرا»). A question about this
  // dialog itself (`alert`) is not a next step
  const settleToasts = useContext(ToastCtx)?.settle;
  useEffect(() => { if (open && !inline && !alert) settleToasts?.(); }, [open, inline, alert, settleToasts]);

  useEffect(() => {
    if (!open || inline) return;
    opener.current = document.activeElement;
    const el = panel.current!;
    const items = () => el.querySelectorAll<HTMLElement>(FOCUSABLE);
    // a confirmation starts on its safest answer, never on the risky one or the × (overlays.md «رفتار»)
    const safe = alert ? el.querySelector<HTMLElement>('.mb-dialog__foot .mb-btn:not(.mb-btn--danger):not(.mb-btn--danger-bold)') : null;
    // a field that already took the focus (React's autoFocus runs before this effect) keeps it; with a mouse and keyboard a form
    // starts in its first text field, ready to type (macOS sheets, WAI-ARIA APG «dialog»: the first input). On a touch screen the
    // first control is focused instead, so a sheet never raises the keyboard unasked; a form that wants it (QuickCapture) says so
    if (!el.contains(document.activeElement)) {
      const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
      const field = !alert && fine ? el.querySelector<HTMLElement>('.mb-dialog__body :is(input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not(:disabled):not([readonly]),textarea:not(:disabled):not([readonly]))') : null;
      // …when it is in sight whole: the browser scrolls to a field it focuses, so one that is cut by the end of the body would push
      // away what stands above it, the very thing she is to read first
      const body = el.querySelector<HTMLElement>('.mb-dialog__body');
      const seen = field && body ? Math.abs(shiftInto(field.getBoundingClientRect(), body.getBoundingClientRect())) < 1 : false;
      (safe || (seen ? field : null) || items()[0] || el).focus();
    }
    // make the rest of the page inert while the dialog is open
    // (reference-counted in pageLock.ts: a dialog over a dialog must not restore a stale value when it unmounts after its parent)
    const releaseInert = holdInert(Array.from(document.body.children).filter((n) => n !== layer.current && !n.matches('.mb-toast-stack')));
    const releaseScroll = lockScroll();
    const onKey = (e: KeyboardEvent) => {
      // only the top layer hears a key: a picker or a second dialog over this one closes alone, and a menu or popover that
      // already took this Escape (useDismiss, capture phase) is not a reason to close the dialog under it too
      if (e.defaultPrevented || overlayStack[overlayStack.length - 1] !== back) return;
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current?.(); }
      // Ctrl/⌘+Enter presses the dialog's main action from anywhere in it (core/shortcuts.ts «ذخیره در فرم»): ONE rule by role,
      // the footer's primary button (one per view), so every form dialog has it and none wires its own. A field with a nearer
      // action of its own (adding an option inside the dialog) takes the key first and prevents it; a disabled or busy main
      // action is not pressed
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !e.isComposing) {
        const main = el.querySelector<HTMLElement>(':scope > .mb-dialog__foot .mb-btn--primary');
        // the reason is said even where the button waits for the day: a key that does nothing explains nothing
        if (main && stopAtUnreadDate(el.querySelector(':scope > .mb-dialog__body'))) { e.preventDefault(); return; }
        if (main && !main.matches(':disabled,[aria-disabled=true]')) { e.preventDefault(); main.click(); }
      }
      if (e.key === 'Tab') {
        const list = Array.from(items());
        if (!list.length) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const back = () => closeRef.current?.();
    overlayStack.push(back);
    syncOverlayHistory();
    return () => {
      const at = overlayStack.lastIndexOf(back);
      if (at >= 0) overlayStack.splice(at, 1);
      syncOverlayHistory();
      document.removeEventListener('keydown', onKey);
      releaseInert();
      releaseScroll();
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open, inline, alert]);

  // No display title crosses this boundary, even when a future caller forgets to mark it personal.
  useEffect(() => {
    if (!open || inline || !isDialogActivityKey(activityKey)) return;
    let visibleMs = 0;
    let since: number | null = typeof document !== 'undefined' && document.visibilityState === 'hidden' ? null : Date.now();
    const onVis = () => {
      const now = Date.now();
      if (document.visibilityState === 'hidden') {
        if (since !== null) { visibleMs += now - since; since = null; }
      } else if (since === null) {
        since = now;
      }
    };
    document.addEventListener('visibilitychange', onVis);
    const elapsed = () => visibleMs + (since !== null ? Date.now() - since : 0);
    const say = (o: boolean) => { window.dispatchEvent(new CustomEvent('mabda:dialog', { detail: { open: o, dialogKey: activityKey, ms: o ? 0 : elapsed() } })); };
    say(true);
    return () => { document.removeEventListener('visibilitychange', onVis); say(false); };
  }, [open, inline, activityKey]);

  const hasFoot = !!footer;
  useEffect(() => { if (open && !inline) return standFoot(id); }, [open, inline, id]);
  useEffect(() => {
    if (open && !inline) return measureFoot(id, hasFoot ? panel.current?.querySelector<HTMLElement>(':scope > .mb-dialog__foot') ?? null : null);
  }, [open, inline, id, hasFoot]);

  // exit: most dialogs are unmounted by their owner (`open ? <X/> : null`), so the exit plays on an inert copy (ghostExit)
  useLayoutEffect(() => {
    if (!open || inline) return;
    const el = layer.current;
    // the next kind of «افزودن» is in place: it arrives without motion, and the held copy of the last one goes (see ghostExit)
    const root = document.documentElement;
    // overlays.md: at most two layers. A third is a design error in the caller, said out loud while developing (the walk fails on it)
    if (import.meta.env?.DEV && document.querySelectorAll('.mb-dialog-layer:not(.is-inline):not([data-state=closed]):not([data-hold])').length > 2) console.warn('[Mabda] a third layer opened over the page (overlays.md: at most two)');
    if (steady && el && root.hasAttribute('data-add-switch')) {
      el.setAttribute('data-noenter', '');
      document.querySelectorAll('.mb-dialog-layer[data-hold]').forEach((h) => h.remove());
      root.removeAttribute('data-add-switch');
    }
    // after the commit: a layer still in the document was not closed (React's StrictMode re-run), so nothing plays
    return () => queueMicrotask(() => { if (el && !el.isConnected) ghostExit(el); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inline]);

  // phones: the sheet follows the finger down (overlays.md «برگه»; iOS sheets, M3 bottom sheets): from its head at any time, and
  // from its body when the body is at its top and the finger moves down first (so the body's own scroll is never taken). A
  // quarter of its height, or a quick flick, closes it like ×; less and it settles back (not a jump). Pulled up it gives a little
  // and no more (rubber band: the sheet is already as high as it goes)
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // one rule with the grab handle (components.css): a sheet that shows the handle closes by a pull, every one of them. A side panel
  // IS a bottom sheet on a phone, and it showed the handle but would not move (the truth table's «فیلترها»); a top sheet and an
  // alert have no handle and no pull
  const canDrag = () => !!panel.current && !inline && !top && !alert && !!closeRef.current && window.matchMedia('(max-width: 767px)').matches;
  const pull = (p: HTMLElement, dy: number) => { p.style.transition = 'none'; p.style.transform = `translateY(${dy >= 0 ? dy : -Math.min(12, -dy / 5)}px)`; };
  const release = (p: HTMLElement, dy: number, ms: number) => {
    const flick = dy > 40 && dy / Math.max(1, ms) > 0.5;
    const closing = dy > p.offsetHeight / 4 || flick;
    // closing: the exit starts from where the finger left it (the inert copy keeps this offset), never a jump back first
    if (!closing || dirtyRef.current) { p.style.transition = 'transform var(--duration-base) var(--ease-standard)'; p.style.transform = ''; window.setTimeout(() => { p.style.transition = ''; }, 300); }
    if (closing) closeRef.current?.();
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = panel.current;
    if (!p || !canDrag()) return;
    if ((e.target as HTMLElement).closest('button,a,input,select,textarea')) return;
    const y0 = e.clientY, t0 = performance.now();
    let dy = 0;
    const move = (ev: PointerEvent) => { dy = ev.clientY - y0; pull(p, dy); };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      release(p, Math.max(0, dy), performance.now() - t0);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  useEffect(() => {
    const p = panel.current;
    const body = p?.querySelector<HTMLElement>('.mb-dialog__body');
    if (!open || !p || !body) return;
    let state: 'off' | 'maybe' | 'drag' = 'off', x0 = 0, y0 = 0, t0 = 0, dy = 0;
    const start = (e: TouchEvent) => {
      state = 'off';
      if (!canDrag() || e.touches.length !== 1 || body.scrollTop > 0) return;
      // a field (selecting text), and anything that scrolls or drags sideways of its own (a chip strip, a canvas), keep the finger
      const t = e.target as HTMLElement;
      if (t.closest('input,textarea,select,[contenteditable],[data-own-drag]')) return;
      state = 'maybe'; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = performance.now(); dy = 0;
    };
    const move = (e: TouchEvent) => {
      if (state === 'off') return;
      const ddy = e.touches[0].clientY - y0, ddx = e.touches[0].clientX - x0;
      if (state === 'maybe') {
        if (Math.abs(ddy) < 6 && Math.abs(ddx) < 6) return;
        state = ddy > 0 && Math.abs(ddy) > Math.abs(ddx) && body.scrollTop <= 0 ? 'drag' : 'off';
        if (state === 'off') return;
        y0 = e.touches[0].clientY; t0 = performance.now();
      }
      e.preventDefault();
      dy = e.touches[0].clientY - y0;
      pull(p, dy);
    };
    const end = () => { if (state === 'drag') release(p, Math.max(0, dy), performance.now() - t0); state = 'off'; };
    body.addEventListener('touchstart', start, { passive: true });
    body.addEventListener('touchmove', move, { passive: false });
    body.addEventListener('touchend', end); body.addEventListener('touchcancel', end);
    return () => { body.removeEventListener('touchstart', start); body.removeEventListener('touchmove', move); body.removeEventListener('touchend', end); body.removeEventListener('touchcancel', end); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inline, top, alert, !!children]);

  if (!open) return null;
  const node = (
    <div ref={layer} data-state="open" className={cx('mb-dialog-layer', inline && 'is-inline', side && 'is-side', top && 'is-top', alert && 'is-alert', steady && 'is-steady')}>
      <div className="mb-scrim" onClick={alert ? undefined : requestClose} aria-hidden="true" />
      <div
        ref={panel}
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal={!inline}
        aria-labelledby={`${id}-t`}
        aria-describedby={description ? `${id}-d` : undefined}
        tabIndex={-1}
        className={cx('mb-dialog', `mb-dialog--${size}`)}
      >
        <div className={cx('mb-dialog__top', scrolled && 'is-scrolled')} onPointerDown={drag}>
          <span className="mb-dialog__grab" aria-hidden="true" />
          <div className="mb-dialog__head">
            <h2 id={`${id}-t`} className="title-2"><UiText personal={personal}>{title}</UiText></h2>
            {/* level with the title's first line (layout.md «تراز»): a title that wraps on a phone kept «×» between its lines */}
            {requestClose && <span className="mb-lead title-2"><IconButton icon="X" label="بستن" onClick={requestClose} /></span>}
          </div>
          {description && <p id={`${id}-d`} className="mb-dialog__desc body-sm">{description}</p>}
        </div>
        <FormWaitSaid waiting={wait.waiting} />
        {children && <div className="mb-dialog__body" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}><DialogFootContext.Provider value={false}>{children}</DialogFootContext.Provider></div>}
        {/* no form is saved over a date it could not read: one rule here, by role (the main action), as Ctrl/⌘+Enter above */}
        {footer && <div className="mb-dialog__foot" onClickCapture={(e) => { if ((e.target as Element).closest('.mb-btn--primary') && stopAtUnreadDate(panel.current?.querySelector(':scope > .mb-dialog__body'))) { e.preventDefault(); e.stopPropagation(); } }}><DialogFootContext.Provider value={true}>{footer}</DialogFootContext.Provider></div>}
      </div>
    </div>
  );
  const discard = dirty && onClose ? (
    <Dialog open={asking} onClose={() => setAsking(false)} alert size="sm" activityKey="discard" title="تغییرها دور ریخته شود؟" description={keeps ? 'اگر نگهش داری، تا این برگه باز است در «ادامهٔ کار» خانه می‌ماند.' : 'آنچه نوشته‌ای و ذخیره نشده از دست می‌رود.'}
      footer={<><Button variant="danger" onClick={() => { setAsking(false); onDiscard?.(); (goTo.current ?? onClose)(); }}>دور ریختن</Button>{keeps && <Button variant="secondary" onClick={() => { setAsking(false); (goTo.current ?? onClose)(); }}>نگه داشتن برای بعد</Button>}<Button variant="primary" onClick={() => setAsking(false)}>ادامهٔ ویرایش</Button></>} />
  ) : null;
  return <><FormWait.Provider value={wait}>{inline ? node : createPortal(node, document.body)}</FormWait.Provider>{discard}</>;
}

/* ---------------- Toast ---------------- */
export interface ToastProps {
  intent?: StatusIntent;
  children: ReactNode;
  action?: { label: string; onClick?: () => void };
  onClose?: () => void;
  className?: string;
  /** a toast with a way back: its time left as a thin line along the foot (overlays.md «پیام گذرا»), ms */
  countdown?: number;
  /** the clock is held (hover, focus, a finger on it, a hidden tab): the line stops with it */
  paused?: boolean;
}

export function Toast({ intent = 'info', children, action, onClose, className, announce = true, countdown, paused, style, ...rest }: ToastProps & { /** false when a persistent live region elsewhere speaks it (ToastProvider) */ announce?: boolean } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div role={announce ? (intent === 'danger' ? 'alert' : 'status') : undefined} className={cx('mb-toast', `mb-toast--${intent}`, className)}
      data-paused={paused ? '' : undefined} style={countdown ? { ...style, ['--toast-ms' as string]: `${countdown}ms` } : style} {...rest}>
      <Icon name={STATUS_ICON[intent]} size="lg" className="mb-toast__icon" draw={intent === 'success'} />
      <span className="mb-toast__text body-sm">{children}</span>
      {action && <Button size="sm" variant="ghost" onClick={action.onClick}>{action.label}</Button>}
      {onClose && <IconButton icon="X" label="بستن" size="sm" onClick={onClose} />}
      {countdown ? <span className="mb-toast__time" aria-hidden="true" /> : null}
    </div>
  );
}

type Hold = 'hover' | 'focus' | 'press' | 'hidden';
interface ToastItem { id: string; intent: StatusIntent; message: ReactNode; action?: { label: string; onClick?: () => void }; ms: number; leaving?: boolean; holds: Hold[]; since: number; /** she has gone on while it was held: it leaves with the last hold */ past?: boolean }
export interface ToastApi {
  show: (t: { intent?: StatusIntent; message: ReactNode; action?: { label: string; onClick?: () => void }; duration?: number }) => string;
  dismiss: (id: string) => void;
  /** she went on (another page; a dialog does it by itself): what was about the last step leaves (toastTime.ts `isOver`) */
  settle: () => void;
}
const ToastCtx = createContext<ToastApi | null>(null);

/** a leaving toast fades, then gives its place back (the ones above glide down) and is removed on `animationend` (motion.md
 *  «پیاده‌سازی»): its height is pinned first, so the collapse has a start; with no animation (a test DOM) it goes at once */
function ToastSlot({ leaving, onGone, children }: { leaving: boolean; onGone: () => void; children: ReactElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!leaving || !el) return;
    el.style.setProperty('--toast-h', `${el.offsetHeight}px`);
    el.dataset.state = 'closed';
    if (typeof el.getAnimations !== 'function' || el.getAnimations().length === 0) { onGone(); return; }
    const done = (e: AnimationEvent) => { if (e.target === el) onGone(); };
    el.addEventListener('animationend', done);
    el.addEventListener('animationcancel', done);
    return () => { el.removeEventListener('animationend', done); el.removeEventListener('animationcancel', done); };
  }, [leaving, onGone]);
  return <div ref={ref} className="mb-toast-slot" inert={leaving || undefined}>{children}</div>;
}

export function ToastProvider({ children, max = 3 }: { children: ReactNode; max?: number }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  // the clock of each toast: time left, and when it last started running (null = held)
  const clocks = useRef<Record<string, { remain: number; since: number | null; timer?: ReturnType<typeof setTimeout> }>>({});
  const forget = (id: string) => { clearTimeout(clocks.current[id]?.timer); delete clocks.current[id]; };
  const dismiss = useCallback((id: string) => {
    forget(id);
    setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
  }, []);
  const gone = useCallback((id: string) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const run = useCallback((id: string) => {
    const c = clocks.current[id];
    if (!c || c.since !== null) return;
    c.since = Date.now();
    c.timer = setTimeout(() => dismiss(id), c.remain);
  }, [dismiss]);
  const stop = (id: string) => {
    const c = clocks.current[id];
    if (!c || c.since === null) return;
    clearTimeout(c.timer);
    c.remain = Math.max(0, c.remain - (Date.now() - c.since));
    c.since = null;
  };
  /** a reason to hold the clock begins or ends; it runs again only when no reason is left */
  const hold = useCallback((id: string, why: Hold, on: boolean) => {
    setItems((list) => list.map((t) => {
      if (t.id !== id || t.leaving || t.holds.includes(why) === on) return t;
      const holds = on ? [...t.holds, why] : t.holds.filter((h) => h !== why);
      // she went on while it was held (or it only slid under a resting pointer): with nothing holding it any more, it goes
      if (t.past && !holds.length) { forget(id); return { ...t, holds, leaving: true }; }
      if (t.ms) { if (holds.length) stop(id); else run(id); }
      return { ...t, holds };
    }));
  }, [run]);
  const show = useCallback<ToastApi['show']>(({ intent = 'info', message, action, duration }) => {
    const id = `${Date.now()}-${Math.random()}`;
    const ms = toastDuration({ intent, message, action, duration });
    const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const since = Date.now();
    setItems((list) => {
      const kept = list.map((t) => (isOver({ ...t, held: t.holds.length > 0 }, since, false) ? { ...t, leaving: true } : t));
      const next = [...kept, { id, intent, message, action, ms, since, holds: hidden ? ['hidden' as Hold] : [] }];
      // more than `max` at once: the oldest leave the same way, never cut off
      const shown = next.filter((t) => !t.leaving);
      const extra = new Set(shown.slice(0, Math.max(0, shown.length - max)).map((t) => t.id));
      extra.forEach(forget);
      return next.map((t) => (extra.has(t.id) ? { ...t, leaving: true } : t));
    });
    if (ms) { clocks.current[id] = { remain: ms, since: null }; if (!hidden) run(id); }
    return id;
  }, [run, max]);
  const settle = useCallback(() => {
    const at = Date.now();
    const over = (t: ToastItem) => !t.leaving && isOver(t, at, true);
    setItems((list) => (list.some(over) ? list.map((t) => (!over(t) ? t : t.holds.length ? { ...t, past: true } : { ...t, leaving: true })) : list));
  }, []);
  // one and the same for as long as the app is open: a new one with each message would make everything that rests on it start again
  const api = useMemo<ToastApi>(() => ({ show, dismiss, settle }), [show, dismiss, settle]);
  // a tab she is not looking at does not spend a toast's time: «واگرد» is still there when she comes back
  useEffect(() => {
    const vis = () => { const h = document.visibilityState === 'hidden'; Object.keys(clocks.current).forEach((id) => hold(id, 'hidden', h)); };
    document.addEventListener('visibilitychange', vis);
    const running = clocks.current; // the one record, filled in place and never replaced
    return () => { document.removeEventListener('visibilitychange', vis); Object.values(running).forEach((c) => clearTimeout(c.timer)); };
  }, [hold]);
  // overlays.md «جای خودش را می‌گیرد»: the room the messages take (--toast-room). On a phone the body of an open sheet gives them
  // that room instead of lying under them, and what she just pressed, with the controls beside it, stays in sight above the message about it
  const stack = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stack.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    let pressed: Element | null = null, had = 0;
    // (a «مطمئنی؟» over the sheet is part of the same press: its button is gone with it, the one that opened it stays)
    const press = (e: PointerEvent) => { const t = e.target as Element | null; if (!el.contains(t) && !t?.closest('.mb-dialog-layer.is-alert')) pressed = t?.closest('button, a, input, textarea, select, label') ?? null; };
    const ro = new ResizeObserver(() => {
      const room = Math.round(el.getBoundingClientRect().height);
      if (room) root.style.setProperty('--toast-room', `${room}px`); else root.style.removeProperty('--toast-room');
      if (room > had) {
        const at = [pressed, document.activeElement].find((x) => x?.isConnected && x.closest('.mb-dialog__body'));
        // with the controls beside it: a refused choice is made again from the same row, whatever it wrapped to
        const row = at?.parentElement, body = at?.closest('.mb-dialog__body');
        (row && body && row !== body && row.offsetHeight <= body.clientHeight ? row : at)?.scrollIntoView({ block: 'nearest' });
      }
      had = room;
    });
    ro.observe(el);
    document.addEventListener('pointerdown', press, true);
    return () => { ro.disconnect(); document.removeEventListener('pointerdown', press, true); root.style.removeProperty('--toast-room'); };
  }, []);
  const live = items.filter((t) => !t.leaving);
  return (
    <ToastCtx.Provider value={api}>
      {children}
      {/* no document on a server render (a test renders cards to text): the stack is only for the browser */}
      {typeof document !== 'undefined' && createPortal(
      <div ref={stack} className="mb-toast-stack" role="region" aria-label="اعلان‌ها">
        {/* A live region that is born already filled is often not read (VoiceOver, some NVDA builds), so two regions stay
            mounted for the app's whole life and only their text changes; the visible toasts stay silent. */}
        <div className="sr-only" aria-live="polite" aria-atomic="true">{live.filter((t) => t.intent !== 'danger').at(-1)?.message}</div>
        <div className="sr-only" aria-live="assertive" aria-atomic="true">{live.filter((t) => t.intent === 'danger').at(-1)?.message}</div>
        {items.map((t) => (
          <ToastSlot key={t.id} leaving={!!t.leaving} onGone={() => gone(t.id)}>
            <Toast
              announce={false}
              intent={t.intent}
              action={t.action && { label: t.action.label, onClick: () => { t.action?.onClick?.(); dismiss(t.id); } }}
              onClose={() => dismiss(t.id)}
              countdown={t.action && t.ms ? t.ms : undefined}
              paused={t.holds.length > 0}
              onMouseEnter={() => hold(t.id, 'hover', true)}
              onMouseLeave={() => hold(t.id, 'hover', false)}
              onFocus={() => hold(t.id, 'focus', true)}
              onBlur={(e: React.FocusEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) hold(t.id, 'focus', false); }}
              // a finger resting on it (a phone has no hover): held while it is down
              onPointerDown={(e: React.PointerEvent<HTMLDivElement>) => { if (e.pointerType !== 'mouse') hold(t.id, 'press', true); }}
              onPointerUp={() => hold(t.id, 'press', false)}
              onPointerCancel={() => hold(t.id, 'press', false)}
            >
              {t.message}
            </Toast>
          </ToastSlot>
        ))}
      </div>
        , document.body)}
    </ToastCtx.Provider>
  );
}

/** the same messages, spoken through `api` for everything inside (the app names the space a late message belongs to) */
export const ToastVoice = ToastCtx.Provider;

export function useToast(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

/* ---------------- outside click / Escape ---------------- */
/** the click of the tap that dismissed a layer is eaten (capture, before anything hears it); a tap that makes no click (a
 *  scroll: pointercancel; a drag that ends elsewhere) leaves nothing behind: it is cleared just after the finger lifts */
export function preventClickThrough() {
  let t = 0;
  const kill = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); done(); };
  const lift = () => { clearTimeout(t); t = window.setTimeout(done, 350); };
  const done = () => { document.removeEventListener('click', kill, true); document.removeEventListener('pointerup', lift, true); document.removeEventListener('pointercancel', done, true); clearTimeout(t); };
  document.addEventListener('click', kill, true);
  document.addEventListener('pointerup', lift, true);
  document.addEventListener('pointercancel', done, true);
  t = window.setTimeout(done, 5000);
}

/** how many menus and popovers are open: while one is, what lies under it takes no pointer (components.css «لایهٔ باز») */
let floating = 0;
function useBlockUnder(active: boolean) {
  useEffect(() => {
    if (!active) return;
    floating += 1; document.documentElement.dataset.floating = '';
    return () => { floating -= 1; if (floating <= 0) { floating = 0; delete document.documentElement.dataset.floating; } };
  }, [active]);
}

function useDismiss(active: boolean, refs: Array<React.RefObject<HTMLElement | null>>, onDismiss: (viaEscape?: boolean) => void) {
  const cb = useRef(onDismiss);
  cb.current = onDismiss;
  useEffect(() => {
    if (!active) return;
    // a tap outside closes the layer and does nothing else (iOS and Android menus, overlays.md «بستن»): the click that follows
    // the same tap would otherwise land on what was under it (the phone test: closing the space menu opened a truth)
    // a layer opened FROM this one (a section picker inside a filter popover) is a later portal: a press in it is not «outside»
    const nested = (t: Node) => { const layer = (t as Element).closest?.('.is-portal, .mb-dialog-layer'); return !!layer && refs.some((r) => !!r.current?.closest('.is-portal') && !!(r.current.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING)); };
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!refs.some((r) => r.current?.contains(t)) && !nested(t)) { cb.current(); preventClickThrough(); } };
    // capture, and marked as taken: a dialog under the menu hears the same Escape later and leaves it alone
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); cb.current(true); } };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}

/* ---------------- where a floating layer may sit ---------------- */
/** overlays.md «جای لایه‌های شناور»: a menu or popover sits below the bars pinned at the top (the app bar, a page bar that is
 *  stuck), above the phone's bottom bar, and inside the content's own side margins, so it is never nearer the screen's edge
 *  than the text it belongs to. A trigger inside one of those bars is measured against the rest of the window. */
export function floatArea(trigger: Element, box?: AnchorBox): { top: number; bottom: number; left: number; right: number } { // check:design-ignore: viewport geometry is physical (getBoundingClientRect)
  const vw = document.documentElement.clientWidth, vh = window.innerHeight, gap = 8;
  const gutter = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-lg')) || 16;
  // the part of the screen she can see (iOS: above the keyboard, and not the part a toolbar or the home bar takes)
  const vv = window.visualViewport;
  const visibleTop = vv ? vv.offsetTop : 0, visibleBottom = vv ? vv.offsetTop + vv.height : vh;
  let top = visibleTop + gap, bottom = visibleBottom - gap - safeBottom(), left = gutter, right = vw - gutter;
  const tr = box ?? trigger.getBoundingClientRect();
  for (const bar of document.querySelectorAll<HTMLElement>('[data-sticky], .mb-bottomnav.is-fixed')) {
    if (bar.contains(trigger)) continue;
    // a page's own pinned bar belongs to the page: a menu of the app's shell (the sidebar, the rail) may pass over it, never over the app's bars
    if (bar.closest('main') && !trigger.closest('main')) continue;
    const pos = getComputedStyle(bar).position;
    if (pos !== 'fixed' && pos !== 'sticky') continue;
    const r = bar.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom <= visibleTop || r.top >= visibleBottom) continue;
    // a bar above the trigger bounds the top, one below it the bottom (a page's pinned bar that has not reached the top yet sits
    // mid-screen: counted by where the screen is, it closed the room below a trigger under it, and the menu fell back over the tab bar)
    if (r.top + r.bottom < tr.top + tr.bottom) top = Math.max(top, r.bottom + gap); else bottom = Math.min(bottom, r.top - gap);
  }
  // a layer opened from inside a dialog stays inside the dialog's sides (the 2026-12-07 desktop report: a picker under the
  // compare dialog's field reached past the dialog onto the page). Only its sides: a list may hang below a short dialog,
  // as a menu does, since the dialog's own end is not an edge she navigates by
  const dialog = trigger.closest('.mb-dialog');
  if (dialog) {
    const r = dialog.getBoundingClientRect();
    left = Math.max(left, r.left + gap); right = Math.min(right, r.right - gap); // check:design-ignore: measured box, not a style
  }
  const main = trigger.closest('main');
  if (main && !trigger.closest('[role=dialog], .mb-dialog-layer')) {
    const r = main.getBoundingClientRect(), cs = getComputedStyle(main);
    left = Math.max(left, r.left + parseFloat(cs.paddingLeft)); // check:design-ignore: measured box, not a style
    right = Math.min(right, r.right - parseFloat(cs.paddingRight)); // check:design-ignore: measured box, not a style
  }
  return { top, bottom, left, right };
}

/** the home bar's height (env() is not readable from script: measured once on a probe) */
let safeAreaBottomCache: number | null = null;
function safeBottom(): number {
  if (safeAreaBottomCache !== null) return safeAreaBottomCache;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom, 0px)';
  document.body.appendChild(probe); safeAreaBottomCache = probe.offsetHeight; probe.remove();
  return safeAreaBottomCache;
}

/** a menu that scrolls ends in the middle of a row (never on a row's edge, which reads as «this is all») */
function peek(m: HTMLElement, h: number, natural: number): number {
  if (natural <= h + 1) return h;
  const rows = Array.from(m.querySelectorAll<HTMLElement>('[role^=menuitem], [role=option], [role=treeitem]'));
  let best = h;
  for (const r of rows) {
    const mid = r.offsetTop + r.offsetHeight / 2;
    if (mid <= h) best = mid; else break;
  }
  return Math.max(Math.min(h, 160), Math.round(best));
}

/** a box in the window's coordinates (from getBoundingClientRect) */
export interface AnchorBox { top: number; bottom: number; left: number; right: number } // check:design-ignore: viewport geometry is physical

/** place a floating panel against its trigger inside floatArea: preferred side, flips when there is no room, slides to fit,
 *  scrolls itself only when taller than the room there is */
function placeAgainst(t: HTMLElement, m: HTMLElement, align: 'start' | 'end', side: 'top' | 'bottom', fill = false, keepSide = false, at?: AnchorBox): CSSProperties {
  // `at`: a box of its own to stand against (a context menu: the held card's visible part, or the pointer), measured like a trigger;
  // the element still says which side reads first and which bars count
  const tr = at ? { ...at, width: at.right - at.left, height: at.bottom - at.top } : t.getBoundingClientRect();
  const gap = 8;
  let a = floatArea(t, at);
  // the app's bars never give way (round 3, the iPhone test: a long «⋯» lay over the top bar and the tab bar, and the frame
  // she navigates by vanished): a menu taller than the room between them scrolls inside it, and its last row in view is cut
  // through its middle, so it is seen that more follow (iOS menus, M3 menus). Only a room too short to hold a few rows at all
  // (a phone on its side with the keyboard up) lets the bars go
  m.style.maxBlockSize = '';
  if (a.bottom - a.top < 160) { const vv = window.visualViewport; a = { ...a, top: (vv?.offsetTop ?? 0) + gap, bottom: (vv ? vv.offsetTop + vv.height : window.innerHeight) - gap }; }
  const kept = m.scrollTop;
  // put back only a scroll the measuring lost (it clamps to 0 while the height is free), never one made since (a row brought into view)
  requestAnimationFrame(() => { if (m.scrollTop === 0) m.scrollTop = kept; });
  m.style.maxBlockSize = '';
  m.style.minInlineSize = fill ? `${Math.min(Math.max(tr.width, 240), 320)}px` : '';
  // the width is measured under the SAME cap it is then given (the bug of 2026-12-07: measured under the class's cap of 400px,
  // then handed `max-inline-size: room` inline, a section picker under a 900px field grew to 900px after it had been placed for
  // 400px, and ran 300px past its dialog and the screen). The cap is the tighter of the layer's own (its class) and the room
  const room = a.right - a.left;
  m.style.maxInlineSize = '';
  const own = parseFloat(getComputedStyle(m).maxInlineSize);
  const cap = Math.min(Number.isFinite(own) ? own : room, room);
  m.style.maxInlineSize = `${cap}px`;
  const mw = Math.min(m.offsetWidth, cap);
  // the room is what lies between the trigger and the area's edge, and never more than the area itself: a trigger above a pinned
  // bar (the panel then starts under the bar) must not count the part the bar takes, or the panel runs off the screen's bottom
  const above = Math.min(tr.top - gap, a.bottom) - a.top, below = a.bottom - Math.max(tr.bottom + gap, a.top);
  const natural = m.scrollHeight + 2;
  // a panel whose content grew while open (a section unfolded in the picker) stays on the side it opened on and only grows
  // there: a panel that jumped over its field mid-tap would lose her place (keepSide; the side is kept on the panel itself)
  const stay = keepSide ? m.dataset.place : undefined;
  const up = stay ? stay === 'up' : side === 'top' ? above >= natural || above > below : !(below >= natural || below > above);
  // neither side holds the whole menu (a short window: phone landscape) but the area does: use all of it, over the trigger,
  // so nothing is hidden behind the menu's own scroll; only a menu taller than the whole area scrolls
  const whole = a.bottom - a.top;
  const cover = stay ? stay === 'cover' : natural > Math.max(above, below) && whole > Math.max(above, below);
  m.dataset.place = cover ? 'cover' : up ? 'up' : 'down';
  const mh = peek(m, cover ? Math.min(natural, whole) : Math.max(Math.min(natural, up ? above : below), Math.min(natural, 160)), natural);
  let y = cover ? (up ? tr.bottom - mh : tr.top) : up ? tr.top - gap - mh : tr.bottom + gap;
  y = Math.max(a.top, Math.min(y, a.bottom - mh));
  // a box of its own reads in the page's direction (the panel's, in the overlay layer): a canvas card sits on a board laid out left to right
  const rtl = getComputedStyle(at ? m : t).direction === 'rtl';
  let x = rtl === (align === 'start') ? tr.right - mw : tr.left;
  x = Math.max(a.left, Math.min(x, a.right - mw));
  // the height was freed by hand above; React does not write a style it believes unchanged, so put it back here too
  m.style.maxBlockSize = `${mh}px`;
  m.scrollTop = kept;
  // measured from the LEFT edge in both directions (inline-end is the left in RTL): counting from the right would include the
  // scrollbar gutter, which a fixed layer's containing block leaves out, and push the layer 10px past the content margin
  return { position: 'fixed', insetBlockStart: y, ...(rtl ? { insetInlineEnd: x, insetInlineStart: 'auto' } : { insetInlineStart: x, insetInlineEnd: 'auto' }), maxBlockSize: mh, maxInlineSize: cap, overflowY: 'auto' };
}

/** follow the trigger while open: the page or a container scrolled, or the window changed; the panel's own scroll is not a move */
function useFollow(open: boolean, panel: React.RefObject<HTMLElement | null>, place: () => void) {
  useEffect(() => {
    if (!open) return;
    const on = (e?: Event) => { if (e && e.type === 'scroll' && e.target instanceof Node && panel.current?.contains(e.target)) return; place(); };
    window.addEventListener('resize', on);
    window.addEventListener('scroll', on, true);
    window.visualViewport?.addEventListener('resize', on);
    window.visualViewport?.addEventListener('scroll', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('scroll', on, true); window.visualViewport?.removeEventListener('resize', on); window.visualViewport?.removeEventListener('scroll', on); };
  }, [open, place, panel]);
}

/* ---------------- Popover ---------------- */
export interface PopoverProps {
  trigger: ReactElement<Record<string, unknown>>;
  children: ReactNode;
  label?: string;
  align?: 'start' | 'end';
  side?: 'bottom' | 'top';
  className?: string;
}

export function Popover({ trigger, children, label, align = 'start', side = 'bottom', className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const id = useId();
  // in the document's overlay layer (a portal), like a menu: no container of the trigger (a canvas, a scrolling card) can
  // clip it or draw over it, and it obeys the same placement rule
  const place = useCallback(() => { if (btn.current && panel.current) setPos(placeAgainst(btn.current, panel.current, align, side)); }, [align, side]);
  useLayoutEffect(() => { if (open) place(); else setPos(null); }, [open, place]);
  useFollow(open, panel, place);
  useDismiss(open, [root, panel], (esc) => { setOpen(false); if (esc) btn.current?.focus(); });
  useBlockUnder(open);
  return (
    <span className={cx('mb-popover', className)} ref={root}>
      {cloneElement(trigger, {
        ref: btn, 'aria-expanded': open, 'aria-controls': `${id}-p`, 'aria-haspopup': 'dialog', onClick: () => setOpen((o) => !o),
      })}
      {open && createPortal(
        <div id={`${id}-p`} ref={panel} role="dialog" aria-label={label}
          style={pos ?? { position: 'fixed', insetBlockStart: 0, insetInlineStart: 0, visibility: 'hidden' }}
          className={cx('mb-popover__panel', 'is-portal', side === 'top' && 'is-top')}>{children}</div>, document.body)}
    </span>
  );
}

/* ---------------- AnchoredPanel ---------------- */
/**
 * A panel held against a field it belongs to (a picker inside a form or a dialog), in the overlay layer like a popover.
 * Unlike Popover the caller owns the trigger and the open state. It is a layer of its own: Back and Escape close it before
 * the dialog under it (overlayStack), an outside press closes it, and Tab past its edge returns to the field.
 */
export function AnchoredPanel({ anchor, open, onClose, label, children, className, minWidth = 320 }: {
  anchor: React.RefObject<HTMLElement | null>; open: boolean; onClose: () => void; label: string; children: ReactNode; className?: string; minWidth?: number;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // «more below»: the panel's lower edge fades while some of it is out of view (a tree that grew past the room there is)
  const more = useCallback(() => { const m = panel.current; if (m) m.toggleAttribute('data-more', m.scrollTop + m.clientHeight < m.scrollHeight - 1); }, []);
  const place = useCallback((grown = false) => {
    const a = anchor.current, m = panel.current;
    if (!a || !m) return;
    // the width is fixed once: a section that unfolds never narrows or widens the panel (the bar's place is kept in CSS)
    if (!grown) m.style.inlineSize = `${Math.max(a.getBoundingClientRect().width, minWidth)}px`;
    setPos({ ...placeAgainst(a, m, 'start', 'bottom', false, grown), inlineSize: m.style.inlineSize });
    requestAnimationFrame(more);
  }, [anchor, minWidth, more]);
  useLayoutEffect(() => { if (open) place(); else setPos(null); }, [open, place]);
  useFollow(open, panel, place);
  useDismiss(open, [panel, anchor], (esc) => { closeRef.current(); if (esc) anchor.current?.focus(); });
  useBlockUnder(open);
  // its content grew or shrank (a section unfolded, a search narrowed the list): the panel follows, up to the room on its side
  useEffect(() => {
    const body = panel.current?.firstElementChild;
    if (!open || !body || typeof ResizeObserver === 'undefined') return;
    let first = true;
    const ro = new ResizeObserver(() => { if (first) { first = false; return; } place(true); });
    ro.observe(body);
    return () => ro.disconnect();
  }, [open, place, pos === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const back = () => closeRef.current();
    overlayStack.push(back);
    syncOverlayHistory();
    return () => { const at = overlayStack.lastIndexOf(back); if (at >= 0) overlayStack.splice(at, 1); syncOverlayHistory(); };
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return;
    const list = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.tabIndex >= 0);
    if (!list.length) return;
    if ((e.shiftKey && document.activeElement === list[0]) || (!e.shiftKey && document.activeElement === list[list.length - 1])) {
      e.preventDefault(); closeRef.current(); anchor.current?.focus();
    }
  };
  if (!open) return null;
  return createPortal(
    <div ref={panel} role="dialog" aria-label={label} onKeyDown={onKey} onScroll={more}
      style={pos ?? { position: 'fixed', insetBlockStart: 0, insetInlineStart: 0, visibility: 'hidden' }}
      className={cx('mb-popover__panel', 'is-portal', 'mb-anchored', className)}>{children}</div>, document.body);
}

/* ---------------- Menu ---------------- */
/** choice: a row of mutually exclusive options shown together (e.g. appearance); choosing one does not close the menu */
export interface MenuChoice { value: string; label: string; /** a colour swatch (1–6, «رنگ فضا») drawn instead of the label; the label is its name for screen readers and the tooltip */ swatch?: number }
export interface MenuItem { /** a mark drawn before the label instead of the icon (a space's tile); `icon` then shows at the row's end (the current one's ✓) */ lead?: ReactNode; /** the item moves the focus itself (into a text box): the menu does not give it back to its button after, so on iOS the keyboard rises inside the tap */ focusAway?: boolean; label?: ReactNode; /** plain text the menu's search matches (when `label` is not a string) */ text?: string; /** never hidden by the search */ keep?: boolean; icon?: IconName; onSelect?: () => void; disabled?: boolean; intent?: 'danger'; divider?: boolean; /** with `divider`: a small name for the group that follows (Apple HIG menus: only when it helps scanning a long menu) */ heading?: string; choice?: { options: MenuChoice[]; value: string; onChoose: (value: string) => void } }

/** a labelled group of radio items; used inside Menu and in drawers so both read the same */
export function MenuChoiceRow({ item, labelId }: { item: MenuItem; labelId: string }) {
  const c = item.choice!;
  return (
    <div className="mb-menu__choice" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="mb-menu__choice-label body">{item.icon && <Icon name={item.icon} size="md" />}<span>{item.label}</span></span>
      {c.options.some((o) => o.swatch) ? (
        <span className="mb-swatches">
          {c.options.map((o) => (
            <button key={o.value} type="button" role="menuitemradio" aria-checked={o.value === c.value} aria-label={o.label} title={o.label} tabIndex={-1}
              data-swatch={o.swatch} className="mb-swatch"
              onClick={(e) => { e.stopPropagation(); c.onChoose(o.value); }} />
          ))}
        </span>
      ) : (
      <span className="mb-tabs mb-seg mb-tabs--full">
        {c.options.map((o) => (
          <button key={o.value} type="button" role="menuitemradio" aria-checked={o.value === c.value} tabIndex={-1}
            className="mb-tab label"
            onClick={(e) => { e.stopPropagation(); c.onChoose(o.value); }}>{o.label}</button>
        ))}
      </span>
      )}
    </div>
  );
}
export interface MenuProps {
  trigger: ReactElement<Record<string, unknown>>;
  items: MenuItem[];
  /** a search field above the rows once there are more than `over` of them (navigation.md «انتخابگر فضا»: more than 7 spaces);
   *  rows with `keep` (e.g. «فضای تازه…») always stay */
  filter?: { label: string; over?: number };
  label?: string;
  align?: 'start' | 'end';
  side?: 'bottom' | 'top';
  className?: string;
}

/** one grammar for the lines: no line first or last, and two in a row are one (the one that has a heading wins), so a group that
 *  is empty at the moment (a row left out by a condition) never leaves a double line; a heading may open the menu (its line is not drawn) */
export function tidyMenuItems(list: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const it of list) {
    const prev = out[out.length - 1];
    if (it.divider && prev?.divider) { if (it.heading && !prev.heading) out[out.length - 1] = it; continue; }
    out.push(it);
  }
  while (out.length && out[out.length - 1].divider) out.pop();
  while (out.length > 1 && out[0].divider && !out[0].heading) out.shift();
  return out;
}

/** a menu's own keys (overlays.md «منو»): ↑ ↓ wrap around, Home and End, and the first letter of a row moves to it */
function menuKeyStep(e: React.KeyboardEvent, list: HTMLElement[]) {
  if (!list.length) return;
  const i = list.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length].focus(); }
  if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length].focus(); }
  // a row of choices (the colour circles, the theme) is a horizontal radio group: ← → move along it as the eye sees it (in an RTL
  // page the first option is at the start edge, so the arrow towards the start goes to the one before it), wrapping at the ends (WAI-ARIA radio group)
  const here = document.activeElement as HTMLElement | null;
  const group = here?.getAttribute('role') === 'menuitemradio' ? here.closest<HTMLElement>('.mb-menu__choice') : null;
  if (group && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const radios = Array.from(group.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
    const rtl = getComputedStyle(group).direction === 'rtl';
    const step = (e.key === 'ArrowRight') === rtl ? -1 : 1;
    e.preventDefault();
    radios[(radios.indexOf(here!) + step + radios.length) % radios.length]?.focus();
    return;
  }
  if (e.key === 'Home') { e.preventDefault(); list[0].focus(); }
  if (e.key === 'End') { e.preventDefault(); list[list.length - 1].focus(); }
  if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const k = e.key.toLocaleLowerCase('fa');
    const next = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((el) => (el.textContent ?? '').trim().toLocaleLowerCase('fa').startsWith(k));
    if (next) { e.preventDefault(); next.focus(); }
  }
}
const menuEnabled = (m: HTMLElement | null) => Array.from(m?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled),[role="menuitemradio"]') ?? []);

/** the rows of a menu, one grammar for every menu (a trigger's, a card's context menu): lines, small group names, choices, rows */
function MenuRows({ items, id, quiet, close }: { items: MenuItem[]; id: string; quiet: boolean; close: (refocus?: boolean) => void }) {
  // a row's accessible description is its group's heading («فکر» … «افزودن»): the heading is only drawn, so a one-word row still says
  // what it is for a screen reader (the name stays the row's own words)
  const groupOf: number[] = []; { let g = -1; items.forEach((it, i) => { if (it.divider) g = it.heading ? i : -1; groupOf.push(g); }); }
  return (
    <>
      {items.map((it, i) => it.divider ? <Fragment key={i}>{i > 0 && <div role="separator" className="mb-menu__sep" />}{it.heading && !quiet && <div role="none" id={`${id}-h${i}`} className="mb-menu__head caption">{it.heading}</div>}</Fragment> : it.choice ? <MenuChoiceRow key={i} item={it} labelId={`${id}-c${i}`} /> : (
        <button key={i} type="button" role="menuitem" tabIndex={-1} disabled={it.disabled}
          aria-describedby={groupOf[i] >= 0 && !quiet ? `${id}-h${groupOf[i]}` : undefined}
          className={cx('mb-menu__item', 'body', it.intent === 'danger' && 'is-danger')}
          onClick={() => { if (it.focusAway) { close(false); it.onSelect?.(); } else { it.onSelect?.(); close(true); } }}>
          {it.lead ?? (it.icon && <Icon name={it.icon} size="md" />)}
          <span>{it.label}</span>
          {it.lead && it.icon && <Icon name={it.icon} size="md" className="ms-auto" />}
        </button>
      ))}
    </>
  );
}

/** the rows of a long menu that the typed words find, by the one rule of every search box (persianFold.findsAll); `keep` rows always stay */
export const filterMenuItems = (items: MenuItem[], query: string): MenuItem[] => (query.trim()
  ? items.filter((it) => it.keep || (!it.divider && !it.choice && findsAll(it.text ?? (typeof it.label === 'string' ? it.label : ''), query)))
  : items);

export function Menu({ trigger, items: rawItems, label = 'منو', align = 'start', side = 'bottom', className, filter }: MenuProps) {
  const allItems = tidyMenuItems(rawItems);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchable = !!filter && allItems.filter((it) => it.onSelect && !it.keep).length > (filter.over ?? 7);
  const items = searchable ? filterMenuItems(allItems, query) : allItems;
  const search = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const id = useId();
  const presence = usePresence(open, menu);
  // the position is kept while the menu fades out; it is measured again on the next open
  const close = (refocus?: boolean) => { setOpen(false); if (refocus) btn.current?.focus(); };
  useDismiss(open, [root, menu], (esc) => close(esc));
  useBlockUnder(open);
  const enabled = () => menuEnabled(menu.current);
  // The panel lives in the document's overlay layer (a portal), never inside the trigger's container (a scrolling
  // sidebar would clip it). Placed by placeAgainst inside floatArea: below the pinned bars, above the bottom bar, within
  // the content margins; scrolls itself only when taller than the room there is (overlays.md «جای لایه‌های شناور»).
  const place = useCallback(() => {
    const t = btn.current, m = menu.current;
    if (!t || !m) return;
    setPos(placeAgainst(t, m, align, side, !!root.current?.classList.contains('w-full')));
  }, [align, side]);
  useLayoutEffect(() => { if (open) place(); }, [open, place, items.length]);
  useEffect(() => { if (!presence.mounted) setPos(null); }, [presence.mounted]);
  useFollow(open, menu, place);
  // on touch the search field is not focused at once: that would raise the keyboard over half the list before the person chose to type
  // once, when it is first in place: a list that grows past the search's threshold while open does not take the focus from the row she is on
  const placed = pos !== null;
  useEffect(() => { if (open && placed) (searchable && !matchMedia('(pointer: coarse)').matches ? search.current : enabled()[0])?.focus(); }, [open, placed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) setQuery(''); }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    const list = enabled();
    // in the search field: typing filters, ↓ goes to the first row, Enter takes the only (or first) match
    if (e.target === search.current) {
      if (e.key === 'ArrowDown' && list.length) { e.preventDefault(); list[0].focus(); }
      if (e.key === 'Enter' && list.length) { e.preventDefault(); list[0].click(); }
      if (e.key === 'Tab') close(false);
      return;
    }
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowUp' && i === 0 && search.current) { e.preventDefault(); search.current.focus(); return; }
    if (e.key === 'Tab') close(false);
    menuKeyStep(e, list);
  };
  return (
    <span className={cx('mb-popover', className)} ref={root}>
      {cloneElement(trigger, {
        ref: btn, id: `${id}-b`, 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': `${id}-m`,
        onClick: () => (open ? close() : setOpen(true)),
        onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); } },
      })}
      {presence.mounted && createPortal(
        <div id={`${id}-m`} role="menu" aria-label={label} aria-labelledby={`${id}-b`} ref={menu} onKeyDown={onKey} data-state={presence.state}
          style={pos ?? { position: 'fixed', insetBlockStart: 0, insetInlineStart: 0, visibility: 'hidden' }}
          className={cx('mb-popover__panel', 'mb-menu', 'is-portal')}>
          {searchable && (
            // the field is not a row: role «none» keeps the menu's own rows the only thing a screen reader lists in it
            <div role="none" className="mb-menu__search">
              <input ref={search} type="text" role="searchbox" dir="auto" aria-label={filter!.label} placeholder={filter!.label} value={query}
                onChange={(e) => setQuery(e.target.value)} className="mb-field__input body" />
            </div>
          )}
          {searchable && query.trim() && items.every((it) => it.keep || it.divider) && <p role="none" className="mb-menu__empty body-sm">چیزی پیدا نشد.</p>}
          <MenuRows items={items} id={id} quiet={searchable && !!query.trim()} close={close} />
        </div>,
        document.body,
      )}
    </span>
  );
}

/* ---------------- ContextMenu ---------------- */
/**
 * The menu of a thing held or opened with the secondary button (a card on the canvas), with no button of its own. The same rows, keys and layer as
 * Menu, and the same placement rule (overlays.md «جای لایه‌های شناور»): it stands against `at` (on touch the held card's visible
 * part, so the finger never covers it and it opens below or above the card the way iOS and Android do; with a mouse the pointer),
 * flips to the side with room, slides to stay inside the window and its bars, and scrolls itself only when taller than the room.
 * `anchor` is the thing itself: its writing direction places the menu, and Escape gives the focus back to it.
 */
export function ContextMenu({ open, anchor, at, items: rawItems, label, onClose, testId = 'context-menu' }: {
  open: boolean; anchor: HTMLElement | null; at: AnchorBox | null; items: MenuItem[]; label: string; onClose: () => void; testId?: string;
}) {
  const items = tidyMenuItems(rawItems);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const id = useId();
  const presence = usePresence(open, menu);
  const shut = useRef(onClose);
  shut.current = onClose;
  const close = (refocus?: boolean) => { shut.current(); if (refocus && anchor?.isConnected) anchor.focus({ preventScroll: true }); };
  useDismiss(open, [menu], (esc) => close(esc));
  useBlockUnder(open);
  const place = useCallback(() => { if (anchor && at && menu.current) setPos(placeAgainst(anchor, menu.current, 'start', 'bottom', false, false, at)); }, [anchor, at]);
  useLayoutEffect(() => { if (open) place(); }, [open, place, items.length]);
  useEffect(() => { if (!presence.mounted) setPos(null); }, [presence.mounted]);
  // the window changed (a phone turned, the keyboard went down): placed again; a scroll or a wheel elsewhere moves what it belongs
  // to out from under it, so it closes, the way a desktop context menu does
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!(e.target instanceof Node && menu.current?.contains(e.target))) shut.current(); };
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.addEventListener('wheel', away, { capture: true, passive: true });
    window.addEventListener('scroll', away, true);
    return () => { window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); window.removeEventListener('wheel', away, true); window.removeEventListener('scroll', away, true); };
  }, [open, place]);
  useEffect(() => { if (open && pos) menuEnabled(menu.current)[0]?.focus({ preventScroll: true }); }, [open, pos !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Tab') { e.preventDefault(); close(true); return; } menuKeyStep(e, menuEnabled(menu.current)); };
  if (!presence.mounted) return null;
  return createPortal(
    <div id={`${id}-m`} role="menu" aria-label={label} ref={menu} onKeyDown={onKey} data-state={presence.state} data-testid={testId}
      style={pos ?? { position: 'fixed', insetBlockStart: 0, insetInlineStart: 0, visibility: 'hidden' }}
      className={cx('mb-popover__panel', 'mb-menu', 'is-portal')}>
      <MenuRows items={items} id={id} quiet={false} close={close} />
    </div>,
    document.body,
  );
}
