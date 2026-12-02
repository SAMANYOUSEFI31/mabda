/**
 * Before anything else: who is this? (server/auth/http.ts)
 * - local mode: one person, straight in.
 * - invite mode: a personal link in the address bar (`#join=…`) signs this device in once and is removed from the address;
 *   without a sign-in the page says how to get in (there is no password to type: the link is the key).
 * Any later «not signed in» from the server (the link was replaced, the person turned off, the sign-in expired) comes back here.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Button, EmptyState, ErrorState, PageSkeleton, TextField } from '../../ui';
import { SIGNED_OUT_EVENT, SessionError, forgetInviteCode, inviteCodeFrom, inviteCodeInAddress, sessionApi } from '../../services/session';
import type { SessionInfo } from '../../services/session';
import { startClarity } from '../../services/clarity';
import { visitId } from '../../services/activity';
import { testerCode } from '../../core/testerCode';

type GateState = { status: 'checking' } | { status: 'in'; session: SessionInfo } | { status: 'out'; reason?: 'invalid_link' | 'signed_out' } | { status: 'error'; message: string };

const SessionContext = createContext<{ session: SessionInfo | null; signOut: () => Promise<void> }>({ session: null, signOut: async () => {} });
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

export function SessionGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<GateState>({ status: 'checking' });
  const [consentError, setConsentError] = useState<string | null>(null);
  const [consenting, setConsenting] = useState(false);

  const check = useCallback(async () => {
    setState({ status: 'checking' });
    try {
      const code = inviteCodeInAddress();
      if (code) {
        forgetInviteCode();
        try { setState({ status: 'in', session: await sessionApi.join(code) }); return; } catch (e) {
          if (e instanceof SessionError && e.kind === 'invalid_link') { setState({ status: 'out', reason: 'invalid_link' }); return; }
          throw e;
        }
      }
      const s = await sessionApi.current();
      setState(s.mode === 'local' || s.user ? { status: 'in', session: s } : { status: 'out' });
    } catch (e) {
      setState({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => { void check(); }, [check]);
  useEffect(() => {
    const out = () => setState((s) => (s.status === 'in' && s.session.mode === 'invite' ? { status: 'out', reason: 'signed_out' } : s));
    window.addEventListener(SIGNED_OUT_EVENT, out);
    // a link opened while the app is already open (pasted into the same tab)
    const onHash = () => { if (inviteCodeInAddress()) void check(); };
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener(SIGNED_OUT_EVENT, out); window.removeEventListener('hashchange', onHash); };
  }, [check]);

  const signOut = useCallback(async () => {
    try { await sessionApi.signOut(); } finally { setState({ status: 'out', reason: 'signed_out' }); }
  }, []);

  const user = state.status === 'in' ? state.session.user : null;
  const clarityId = state.status === 'in' ? state.session.clarityId : undefined;
  // session analytics: only a tester who has accepted the notice (it names Clarity), never the owner or the local person
  useEffect(() => {
    if (clarityId && user?.role === 'tester' && user.consented) startClarity(clarityId, { tester: testerCode(user.id), visit: visitId(), build: import.meta.env.VITE_MABDA_BUILD as string | undefined });
  }, [clarityId, user?.role, user?.consented, user?.id]);
  const accept = async () => {
    setConsenting(true); setConsentError(null);
    try { setState({ status: 'in', session: await sessionApi.consent() }); }
    catch (e) { setConsentError(e instanceof Error ? e.message : String(e)); }
    finally { setConsenting(false); }
  };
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
          <p className="body-sm text-text-subtle">جز صاحب مبدأ کسی نوشته‌هایت را نمی‌بیند، آزمون‌گرهای دیگر هم نه.</p>
          {consentError && <p role="alert" className="body-sm text-text-danger">{consentError}</p>}
          {/* consent can be declined: a wrong link or a shared device must not leave her with only «ادامه بده» */}
          <div className="flex flex-wrap items-center gap-inline-sm">
            <Button variant="primary" loading={consenting} onClick={() => void accept()}>{consentError ? 'دوباره' : 'فهمیدم، ادامه بده'}</Button>
            <Button variant="ghost" iconStart="LogOut" onClick={() => void signOut()}>خروج</Button>
          </div>
        </main>
      </div>
    );
  }
  if (state.status === 'in') return <SessionContext.Provider value={{ session: state.session, signOut }}>{children}</SessionContext.Provider>;
  return (
    <div className="min-h-screen bg-surface-page text-text-default">
      <main className="max-w-wide mx-auto w-full px-inset-lg sm:px-inset-2xl py-inset-xl">
        {state.status === 'checking' && <PageSkeleton label="در حال باز کردن مبدأ" />}
        {state.status === 'error' && <ErrorState title="مبدأ باز نشد" description={state.message} onRetry={() => void check()} />}
        {/* one column, one sentence, one field: the notice she must accept comes right after the link, on its own screen */}
        {state.status === 'out' && (
          <div className="mx-auto flex w-full max-w-form flex-col gap-stack-xl">
          <EmptyState
            title={state.reason === 'invalid_link' ? 'این لینک دعوت کار نمی‌کند' : 'ورود با لینک دعوت'}
            description={state.reason === 'invalid_link'
              ? 'شاید عوض یا خاموش شده است؛ از فرستنده لینک تازه بخواه.'
              : 'لینک شخصی‌ای را که برایت فرستاده‌اند باز کن، یا همین‌جا بچسبان.'}
          />
          <PasteLink onIn={(session) => setState({ status: 'in', session })} />
          </div>
        )}
      </main>
    </div>
  );
}

/**
 * The same link, pasted: for a place where it cannot be opened (an app on an iPhone's home screen has no address bar and its own
 * sign-in; Telegram's browser does not hand its sign-in to the browser it opens). One field, one step; a wrong paste says why.
 */
function PasteLink({ onIn }: { onIn: (s: SessionInfo) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    const code = inviteCodeFrom(text);
    if (!code) { setError(text.trim() ? 'این لینک دعوت نیست. کل لینکی را که برایت فرستاده‌اند کپی کن و این‌جا بچسبان.' : 'اول لینک دعوت را این‌جا بچسبان.'); return; }
    setBusy(true); setError('');
    try { onIn(await sessionApi.join(code)); }
    catch (e) { setError(e instanceof SessionError && e.kind === 'invalid_link' ? 'این لینک دعوت کار نمی‌کند؛ شاید عوض شده یا خاموش شده است. از فرستنده لینک تازه بخواه.' : e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <form className="flex flex-col gap-stack-sm" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <TextField
        label="لینک دعوت" value={text} onChange={(e) => { setText(e.target.value); setError(''); }} error={error || undefined}
        dir="ltr" autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" placeholder="https://…/#join=…"
      />
      <div><Button type="submit" variant="primary" loading={busy}>ورود</Button></div>
    </form>
  );
}
