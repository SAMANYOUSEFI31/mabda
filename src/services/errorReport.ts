/**
 * Sends what broke on this device to the server (server/diagnostics.ts), so a tester never has to describe it (BETA-05).
 * Never what the person wrote: only the error's name, its message when it is one of the known forms, the code locations of the stack, and
 * the page path without query or hash (the rule: src/core/scrub.ts; the server applies it again). A report never throws and never loops.
 */
import { scrubMessage, scrubName, scrubStack } from '../core/scrub';
import { clarityFlag } from './clarity';

let sent = 0;
let last = '';
export function reportError(err: unknown, extra: { componentStack?: string } = {}) {
  try {
    const e = (err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'non-error thrown')) as Error;
    const key = `${e.name}:${e.message}`;
    // the same error over and over (a render loop) is one report; at most 20 per page load
    if (key === last || sent >= 20) return;
    last = key; sent++;
    // the replay of this moment is the one to watch: a crash of the page (a render error) or any other error
    clarityFlag(extra.componentStack ? 'app_crash' : 'js_error');
    const stack = scrubStack([e.stack ?? '', extra.componentStack ?? ''].join('\n')) ?? '';
    void fetch('/api/client-errors', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ name: scrubName(e.name), message: scrubMessage(e.message), stack, path: window.location.pathname, agent: navigator.userAgent }),
    }).catch(() => { /* reporting is best effort */ });
  } catch { /* never let reporting break anything */ }
}

/** every uncaught error and rejected promise of the page */
export function installErrorReporting() {
  window.addEventListener('error', (ev) => reportError(ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));
}
