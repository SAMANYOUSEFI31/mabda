/**
 * Who is signed in (server/auth/http.ts). In the local mode there is always one person; in the invite mode a person signs in by
 * opening their personal link (`/#join=<code>`): the code is exchanged for a cookie once, then removed from the address bar.
 */
import { forgetDrafts } from './unsentDrafts';
import { placeError } from '../core/formErrors';
import { deadline } from './deadline';
import { clearDeviceData } from '../core/deviceData';
import { clearActivitySession } from './activity';

export type SessionRole = 'owner' | 'tester' | 'local';
/** `consented`: the person has accepted the owner-access notice (kept on the server, for the person, not the device) */
export interface SessionUser { id: string; role: SessionRole; name: string; consented: boolean; /** their own number, E.164 */ phone?: string; hasPassword?: boolean;
  /** how this device signed in: with a link the old password is not asked for (server/auth/signin.ts) */ signedInWith?: 'link' | 'password' | 'code' | 'owner' }
export interface SessionInfo {
  mode: 'local' | 'invite'; user: SessionUser | null; /** Microsoft Clarity project id, only when the deploy sets one (invite mode) */ clarityId?: string;
  /** what the sign-in screen may offer (server/auth/signin.ts): making an account by oneself, SMS codes */
  signIn?: { signup: boolean; sms: boolean };
}

/** the event every API call raises when the server says «not signed in» (the sign-in screen listens) */
export const SIGNED_OUT_EVENT = 'mabda:signed-out';

export function forgetDeviceData(preserveSessionHint = false): void {
  clearActivitySession();
  forgetDrafts();
  const errors: unknown[] = [];
  for (const kind of ['localStorage', 'sessionStorage'] as const) {
    try { clearDeviceData(window[kind], preserveSessionHint); }
    catch (e) { errors.push(e); }
  }
  if (errors.length) {
    console.error('[Mabda] Device data could not be cleared on sign-out.', ...errors);
    throw new SessionError('پاک‌سازی داده‌های این مرورگر انجام نشد؛ روی دستگاه مشترک، این صفحه را در اختیار دیگری نگذار.', 'server');
  }
}

/** only what this tab kept (drafts): what the browser's tabs share may already be the next person's */
export function forgetTabData(): void {
  clearActivitySession();
  forgetDrafts();
  clearDeviceData(window.sessionStorage);
}

export class SessionError extends Error {
  constructor(message: string, public readonly kind: 'invalid_link' | 'network' | 'server', public readonly code?: string, public readonly field?: string) { super(message); }
}

/** a refused request's message on the form: on its field if that field is showing, else under the form (src/core/formErrors.ts) */
export function errorPlace<F extends string>(e: unknown, shown: readonly F[]): Partial<Record<F | 'form', string>> {
  return placeError(e instanceof SessionError ? e.field : undefined, e instanceof Error ? e.message : String(e), shown);
}

/** `lost`: what to say when the answer does not come to an act that may have been stored anyway (a new password, a new account) */
async function send<T>(method: string, path: string, body?: unknown, lost?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: deadline(15_000).signal });
  } catch {
    throw new SessionError(lost && navigator.onLine !== false ? lost : 'به سرور وصل نشد. اینترنتت را نگاه کن و دوباره امتحان کن.', 'network');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = typeof j?.error?.message === 'string' ? j.error.message : `خطای سرور (${res.status}). دوباره امتحان کن.`;
    throw new SessionError(message, j?.error?.code === 'invalid_link' ? 'invalid_link' : 'server', j?.error?.code, j?.error?.field);
  }
  return j as T;
}

/** the code of a personal link in the address bar (`#join=…`), if any */
export function inviteCodeInAddress(hash: string = window.location.hash): string | undefined {
  const m = /^#join=([^&]+)/.exec(hash);
  return m ? decodeURIComponent(m[1]) : undefined;
}

export { inviteCodeFrom } from '../core/inviteCode';

/** the code never stays in the address bar, the history or a shared screenshot */
export function forgetInviteCode() {
  try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* not important */ }
}

const SIGN_IN_TO_SEE = 'جواب سرور نرسید و معلوم نیست انجام شد یا نه. با همین شماره و رمز وارد شو؛ اگر نشد، دوباره امتحان کن.';

const NEW_PASSWORD_UNSURE = 'جواب سرور نرسید و معلوم نیست رمز عوض شد یا نه. دوباره بزن؛ اگر گفت رمز فعلی درست نیست، رمز تازه از همان بار اول ذخیره شده است.';

export const sessionApi = {
  current: () => send<SessionInfo>('GET', '/session'),
  join: (code: string) => send<SessionInfo>('POST', '/join', { code }),
  signOut: () => send<{ ok: true }>('POST', '/logout', {}),
  consent: () => send<SessionInfo>('POST', '/consent', {}),
  /** phone first: is there an account for this number? (`phone` comes back as E.164) */
  checkPhone: (phone: string) => send<{ phone: string; exists: boolean; disabled?: boolean }>('POST', '/auth/phone', { phone }),
  login: (phone: string, password: string) => send<SessionInfo>('POST', '/auth/login', { phone, password }),
  sendCode: (phone: string, purpose: 'signup' | 'reset') => send<{ sent: true; resendSeconds: number }>('POST', '/auth/code', { phone, purpose }),
  signUp: (input: { phone: string; name: string; password: string; code?: string }) => send<SessionInfo>('POST', '/auth/signup', input, SIGN_IN_TO_SEE),
  reset: (input: { phone: string; code: string; password: string }) => send<SessionInfo>('POST', '/auth/reset', input, SIGN_IN_TO_SEE),
  /** signed in: a phone and a password on this account (or a new password); `currentPassword` when it already has one */
  setCredentials: (input: { phone: string; password: string; currentPassword?: string; code?: string }) => send<SessionInfo>('POST', '/account/credentials', input, NEW_PASSWORD_UNSURE),
  sendAccountCode: (phone: string) => send<{ sent: true; resendSeconds: number }>('POST', '/account/code', { phone }),
  signOutOthers: () => send<{ ended: number }>('POST', '/account/sign-out-others', {}),
};
