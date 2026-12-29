/**
 * Keeps every open copy of Mabda on the latest deploy (pure rules: src/core/freshBuild.ts).
 * - When the app comes back to the screen (a phone resumes the installed app without reloading it) and every 15 minutes while
 *   it is open, it asks the server for the page (never cached, server.ts) and compares the build. A newer build reloads the
 *   app at the first quiet moment: no dialog, no field in use, no written text waiting. Knowledge is on the server, so a
 *   reload loses nothing; a draft in hand is never touched.
 * - A lazy part of an older build that is gone from the server (vite:preloadError) means a deploy happened: reload at once,
 *   once per build, since that part cannot open anyway.
 * The service worker keeps one build's files and drops older caches when the new page arrives (public/sw.js).
 */
import { anyUnsent } from './unsentAdds';
import { dialogOpen } from '../core/addRequest';
import { buildOf, shouldReload } from '../core/freshBuild';

const EVERY = 15 * 60_000;

function currentBuild(): string | null {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  return s ? buildOf(s.getAttribute('src') ?? '') : null;
}

/** input types a person types text into (not buttons, boxes, colours, files, dates picked from a calendar or ranges) */
const TEXT_INPUTS = new Set(['text', 'search', 'tel', 'url', 'email', 'number', 'password', '']);

function pageState() {
  const a = document.activeElement as HTMLElement | null;
  const editing = Boolean(a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['button', 'checkbox', 'radio'].includes((a as HTMLInputElement).type))));
  // written text waiting = ANY editable field holding text, whatever its tag: a one-line field (a name, a title, a number, a search)
  // loses its text on a reload as surely as a textarea does. Read-only and disabled fields hold nothing of hers. (Whether the text is
  // already saved cannot be told from the page, so a field with text always waits: a reload that waits loses nothing.)
  const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input')]
    .filter((f) => (!f.readOnly || f.dataset.still !== undefined) && !f.disabled && (f.tagName === 'TEXTAREA' || TEXT_INPUTS.has((f as HTMLInputElement).type)));
  const unsavedText = anyUnsent() || fields.some((f) => f.value.trim() !== '')
    || [...document.querySelectorAll<HTMLElement>('[contenteditable="true"]')].some((e) => (e.textContent ?? '').trim() !== '');
  return { dialogOpen: dialogOpen(), editing, unsavedText };
}

/** is a dialog open or a text written that leaving this page would lose? */
export const textInHand = (): boolean => { const s = pageState(); return s.dialogOpen || s.unsavedText; };

async function servedBuild(): Promise<string | null> {
  try {
    const r = await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
    return r.ok ? buildOf(await r.text()) : null;
  } catch { return null; }
}

export function keepBuildFresh(): void {
  const mine = currentBuild();
  if (!mine) return;
  let newer: string | null = null;
  let checking = false;
  const tryReload = () => { if (newer && shouldReload(mine, newer, pageState())) location.reload(); };
  const check = async () => {
    if (checking || document.visibilityState !== 'visible') return;
    checking = true;
    try { const b = await servedBuild(); if (b && b !== mine) newer = b; } finally { checking = false; }
    tryReload();
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
  window.addEventListener('focus', () => { if (newer) tryReload(); });
  // a newer build waits for the quiet moment: a dialog closing or a field left is checked again shortly after
  document.addEventListener('focusout', () => { if (newer) setTimeout(tryReload, 400); });
  setInterval(() => { void check(); }, EVERY);

  window.addEventListener('vite:preloadError', (e) => {
    const key = `mabda.reloadedFor.${mine}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* storage off: still reload once */ }
    e.preventDefault();
    location.reload();
  });
}
