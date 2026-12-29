/**
 * Before anything else: who is this? (server/auth/http.ts)
 * - local mode: one person, straight in.
 * - invite mode: a personal link in the address bar (`#join=…`) signs this device in once and is removed from the address;
 *   without a sign-in, «ورود یا ثبت‌نام» (SignInScreen: phone and password, or the link pasted).
 * Any later «not signed in» from the server (the link was replaced, the person turned off, the sign-in expired) comes back here.
 *
 * One browser, two people (decisions §۱۳۷): a page that showed one person never goes on to show another. After «خروج», here or in
 * another tab, or when someone else signs in, the tab forgets what it kept and loads as a new page: drafts, toasts and whatever a
 * module still remembers go with the old one. A session that only lapsed is not a sign-out: the same person finds her drafts.
 */
import React, { createContext, useCallback, useMemo, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button, Dialog, ErrorState } from '../../ui';
import { SIGNED_OUT_EVENT, SessionError, forgetDeviceData, forgetInviteCode, forgetTabData, inviteCodeInAddress, sessionApi } from '../../services/session';
import { SignInScreen } from './SignInScreen';
import { ShellSkeleton } from './BootScreen';
import type { SessionInfo } from '../../services/session';
import { startClarity } from '../../services/clarity';
import { visitId } from '../../services/activity';
import { testerCode } from '../../core/testerCode';

type SignInOptions = NonNullable<SessionInfo['signIn']>;
type GateState = { status: 'checking' } | { status: 'in'; session: SessionInfo } | { status: 'out'; reason?: 'invalid_link' | 'signed_out'; options?: SignInOptions } | { status: 'error'; message: string };
/** a server from before self sign-up says nothing about it: sign-in with a phone is offered, sign-up is not */
const DEFAULT_OPTIONS: SignInOptions = { signup: false, sms: false };

const SessionContext = createContext<{ session: SessionInfo | null; signOut: () => Promise<void>; /** the server's newer answer (a phone and password added) */ update: (s: SessionInfo) => void }>({ session: null, signOut: async () => {}, update: () => {} });
/** the signed-in person and «خروج» (null outside the gate, e.g. in a preview) */
export const useSession = () => useContext(SessionContext);
/** may this person build and rebuild the sample space? The owner, or the one person of a local install; an invited tester never
 *  (the server refuses too). One answer for every place that offers a sample action. */
export const useOwnsSamples = (): boolean => { const { session } = useSession(); return session?.mode !== 'invite' || session.user?.role === 'owner'; };

/**
 * Informed consent (principle): a tester learns, before their first use on a device, that this is a test copy and that the
 * owner can read everything on it (the owner's full download and the server's daily backups). Once per person, kept on the
 * server (`POST /api/consent`): a new device does not ask again, and the owner sees in «افراد آزمون» who has accepted.
 */
import { OWNER_ACCESS_NOTICE, OWNER_ACCESS_POINTS } from '../../core/ownerNotice';
export { OWNER_ACCESS_NOTICE };

/** «this device was signed in when it was last open»: the only thing that may draw the app's frame before the server answers. A
 *  guest (or someone who signed out) saw the app's skeleton and then the sign-in page jump in over it. Device-local, a hint only:
 *  the server's answer always decides */
const WAS_IN = 'mabda.wasIn';
const wasIn = () => { try { return localStorage.getItem(WAS_IN) === '1'; } catch { return false; } };
const rememberIn = (on: boolean) => { try { if (on) localStorage.setItem(WAS_IN, '1'); else localStorage.removeItem(WAS_IN); } catch { /* optional */ } };

/** the account this device's drafts belong to: cleared with everything else by an explicit sign-out. `WAS_IN` alone also goes when a
 *  session lapses, and this one alone when she empties her account, so «signed out» is both gone */
const ACCOUNT = 'mabda.account';
const lastAccount = () => { try { return localStorage.getItem(ACCOUNT); } catch { return null; } };
const rememberAccount = (id: string) => { try { localStorage.setItem(ACCOUNT, id); } catch { /* optional */ } };
/** does this browser belong to someone else now, or to no one, than the person this page showed? */
const goneFrom = (id: string) => { const now = lastAccount(); return now ? now !== id : !wasIn(); };

const tabNow = () => { try { const t = (window.history.state as { tab?: unknown } | null)?.tab; return typeof t === 'string' ? t : 'home'; } catch { return 'home'; } };

export function SessionGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<GateState>({ status: 'checking' });
  const [consentError, setConsentError] = useState<string | null>(null);
  const [consenting, setConsenting] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const forget = useCallback(() => {
    try { forgetDeviceData(); setDeviceError(null); return true; }
    catch (e) { setDeviceError(e instanceof Error ? e.message : String(e)); return false; }
  }, []);
  /** the person this page has shown since it was loaded, once the browser holds her mark (a browser that keeps nothing has nothing
   *  to compare) */
  const shown = useRef<string | null>(null);
  /** the page of one person ends here: off the screen first (an open dialog writes its draft as it goes), then the tab's own store,
   *  then a new page */
  const leave = useCallback(() => {
    shown.current = null;
    // an open dialog or full-screen board takes its own step back in the history as it goes, and that step would cancel the load
    // of the new page: this page has no more steps to take
    window.history.back = () => {};
    flushSync(() => setState({ status: 'checking' }));
    const clear = () => { try { forgetTabData(); } catch { /* the browser keeps nothing */ } };
    clear();
    window.addEventListener('pagehide', clear, { once: true });
    window.location.replace('/');
  }, []);
  /** a sign-in on this device: the same account finds its drafts again (a lapsed session is not a sign-out); anyone else starts clean,
   *  and on a new page if this one has shown another person */
  const enter = useCallback((session: SessionInfo) => {
    const id = session.user?.id;
    if (id && lastAccount() !== id) {
      if (!forget()) { setState({ status: 'out', reason: 'signed_out', options: session.signIn }); return; }
      rememberAccount(id);
    }
    if (id && shown.current && shown.current !== id) { rememberIn(true); leave(); return; }
    setState({ status: 'in', session });
  }, [forget, leave]);

  const check = useCallback(async () => {
    setState({ status: 'checking' });
    try {
      const code = inviteCodeInAddress();
      if (code) {
        forgetInviteCode();
        try {
          enter(await sessionApi.join(code)); return;
        } catch (e) {
          if (e instanceof SessionError && e.kind === 'invalid_link') {
            const s = await sessionApi.current().catch(() => undefined);
            setState({ status: 'out', reason: 'invalid_link', options: s?.signIn }); return;
          }
          throw e;
        }
      }
      const s = await sessionApi.current();
      if (s.user?.id && !lastAccount()) rememberAccount(s.user.id);
      if (s.mode === 'local') setState({ status: 'in', session: s });
      else if (s.user) enter(s);
      else setState({ status: 'out', options: s.signIn });
    } catch (e) {
      setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, [enter]);

  useEffect(() => { void check(); }, [check]);
  useEffect(() => {
    // the server said «not signed in» (a lapsed session, a disabled account): the sign-in page, but the drafts stay on this device
    // for the same account (`enter`); only an explicit «خروج» — here or in another tab — clears the device
    const out = () => { setState((s) => (s.status === 'in' && s.session.mode === 'invite' ? { status: 'out', reason: 'signed_out', options: s.session.signIn } : s)); };
    // what another tab did: heard at once, or, if this tab was asleep (a phone, a closed lid), the moment it is looked at again
    const look = () => { if (shown.current && goneFrom(shown.current)) leave(); };
    const onVisible = () => { if (document.visibilityState === 'visible') look(); };
    window.addEventListener(SIGNED_OUT_EVENT, out);
    window.addEventListener('storage', look);
    window.addEventListener('pageshow', look);
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', onVisible);
    // a link opened while the app is already open (pasted into the same tab)
    const onHash = () => { if (inviteCodeInAddress()) void check(); };
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener(SIGNED_OUT_EVENT, out); window.removeEventListener('storage', look); window.removeEventListener('pageshow', look); window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('hashchange', onHash); };
  }, [check, leave]);

  /** «خروج» did not reach the server: she is still signed in. A question over the page she was on, never in place of it: offline,
   *  a page that was taken away could not load its data again */
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const update = useCallback((session: SessionInfo) => setState((s) => (s.status === 'in' ? { status: 'in', session } : s)), []);
  const signOut = useCallback(async () => {
    // the server first: a page that says «signed out» while the cookie still opens the account would mislead her on a shared device
    setSigningOut(true);
    try { await sessionApi.signOut(); }
    catch (e) { setSignOutError(e instanceof Error ? e.message : String(e)); return; }
    finally { setSigningOut(false); }
    setSignOutError(null);
    if (forget()) leave(); else setState({ status: 'out', reason: 'signed_out' });
  }, [forget, leave]);

  useEffect(() => {
    if (state.status === 'out') rememberIn(false);
    if (state.status !== 'in') return;
    rememberIn(true);
    const id = state.session.mode === 'invite' ? state.session.user?.id : undefined;
    if (id && lastAccount() === id) shown.current = id;
  }, [state]);
  const user = state.status === 'in' ? state.session.user : null;
  const clarityId = state.status === 'in' ? state.session.clarityId : undefined;
  // session analytics: only a tester who has accepted the welcome notice, never the owner or the local person
  useEffect(() => {
    if (clarityId && user?.role === 'tester' && user.consented) startClarity(clarityId, { tester: testerCode(user.id), visit: visitId(), build: import.meta.env.VITE_MABDA_BUILD as string | undefined });
  }, [clarityId, user?.role, user?.consented, user?.id]);
  const session = state.status === 'in' ? state.session : undefined;
  const inside = useMemo(() => session && { session, signOut, update }, [session, signOut, update]);
  const accept = async () => {
    setConsenting(true); setConsentError(null);
    try { setState({ status: 'in', session: await sessionApi.consent() }); }
    catch (e) { setConsentError(e instanceof Error ? e.message : String(e)); }
    finally { setConsenting(false); }
  };
  const signOutFailed = (
    <Dialog open={signOutError !== null} onClose={signingOut ? undefined : () => setSignOutError(null)} size="sm" alert title="خروج انجام نشد"
      description={`این مرورگر هنوز به حساب تو وصل است. ${signOutError ?? ''}`}
      footer={<><Button variant="ghost" disabled={signingOut} data-cancel onClick={() => setSignOutError(null)}>برگشت به برنامه</Button><Button variant="secondary" iconStart="RotateCcw" loading={signingOut} onClick={() => void signOut()}>تلاش دوباره</Button></>} />
  );
  if (state.status === 'in' && user?.role === 'tester' && !user.consented) {
    return (
      <div className="min-h-screen bg-surface-page text-text-default">
        <main className="max-w-reading mx-auto w-full px-inset-lg sm:px-inset-2xl py-inset-xl flex flex-col gap-stack-md">
          <h1 className="title-1">پیش از شروع، {user.name}</h1>
          {/* the same words she accepts (versioned), as a lead line and one item per thing she agrees to, so it can be scanned */}
          <p className="body">{OWNER_ACCESS_POINTS[0]}</p>
          <ul className="flex list-disc flex-col gap-stack-sm ps-inset-lg">
            {OWNER_ACCESS_POINTS.slice(1).map((t) => <li key={t} className="body">{t}</li>)}
          </ul>
          {consentError && <p role="alert" className="body-sm text-text-danger">{consentError}</p>}
          {/* consent can be declined: a wrong link or a shared device must not leave her with only «ادامه بده» */}
          <div className="flex flex-wrap items-center gap-inline-sm">
            <Button variant="primary" loading={consenting} onClick={() => void accept()}>{consentError ? 'دوباره' : 'شروع کار'}</Button>
            <Button variant="ghost" iconStart="LogOut" onClick={() => void signOut()}>خروج</Button>
          </div>
        </main>
        {signOutFailed}
      </div>
    );
  }
  if (state.status === 'in') return <SessionContext.Provider value={inside!}>{children}{signOutFailed}</SessionContext.Provider>;
  if (state.status === 'out') return <>{deviceError && <div className="p-inset-lg"><p role="alert" className="body text-text-danger">{deviceError}</p><Button variant="secondary" onClick={() => { if (forget()) void check(); }}>دوباره</Button></div>}<SignInScreen reason={state.reason} options={state.options ?? DEFAULT_OPTIONS} onIn={enter} /></>;
  // while the session is checked, the SAME frame the space's own loading shows (BootScreen): it was a centred page skeleton that
  // jumped to the shell skeleton a moment later, two different shapes for one wait
  // a device that was never signed in (or signed out) waits on the plain page instead: no app frame that the sign-in page replaces.
  // A personal link in the address signs in, so it gets the frame too
  if (state.status === 'checking') return wasIn() || inviteCodeInAddress() ? <ShellSkeleton activeTab={tabNow()} /> : <div className="min-h-screen bg-surface-page" aria-busy="true" />;
  return (
    <div className="min-h-screen bg-surface-page text-text-default">
      <main className="max-w-wide mx-auto w-full px-inset-lg sm:px-inset-2xl py-inset-xl">
        <ErrorState title="مبدأ باز نشد" description={state.message} onRetry={() => void check()} />
      </main>
    </div>
  );
}
