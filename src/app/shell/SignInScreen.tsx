/**
 * «ورود یا ثبت‌نام» (server/auth/signin.ts; the decision: docs/decisions/README.md → «ثبت‌نام و ورود»).
 *
 * One way in, phone first (Snapp, Digikala, Divar): the number, then either the password (an account exists) or a name and a new
 * password (none yet). Nobody picks between «ورود» and «ثبت‌نام» before knowing which applies, and a mistyped number cannot quietly
 * make a second account. With SMS on (a provider key on the server), a new number and a forgotten password are proven by a code.
 * The personal invite link still works: opened, it signs in by itself; pasted here («لینک دعوت دارم»), the same.
 *
 * Details that are standards, not taste: the number field is a plain `tel` field (paste and autofill bring the whole number; a fixed
 * «09» would double it), read in any digits (src/core/phone.ts); `autocomplete` username / current-password / new-password /
 * one-time-code so password managers and the SMS code fill in; the password can be shown instead of typed twice; every error sits
 * on its field and says what to do.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Alert, BrandMark, Button, PasswordField, TextField, toFaDigits } from '../../ui';
import { SessionError, errorPlace, inviteCodeFrom, sessionApi } from '../../services/session';
import type { SessionInfo } from '../../services/session';
import { displayPhone, normalizePhone, PHONE_MESSAGES, smsReaches } from '../../core/phone';
import { passwordProblem } from '../../core/passwordRules';

type Step = 'phone' | 'password' | 'signup' | 'reset' | 'link';
type Field = 'phone' | 'password' | 'code' | 'name' | 'link';
type Errors = Partial<Record<Field | 'form', string>>;


export function SignInScreen({ reason, options, onIn }: {
  reason?: 'invalid_link' | 'signed_out';
  options: { signup: boolean; sms: boolean };
  onIn: (s: SessionInfo) => void;
}) {
  const [step, setStep] = useState<Step>('phone');
  const [phoneText, setPhoneText] = useState('');
  const [phone, setPhone] = useState(''); // E.164, once the server has read it
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [link, setLink] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // Android Chrome reads the code from the SMS by itself when the message ends with «@host #code» (WebOTP); elsewhere the keyboard
  // offers it (autocomplete=one-time-code)
  const otpAbort = useRef<AbortController | null>(null);
  const listenForCode = () => {
    otpAbort.current?.abort();
    if (!('OTPCredential' in window)) return;
    const ac = new AbortController();
    otpAbort.current = ac;
    (navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal } as CredentialRequestOptions) as Promise<(Credential & { code?: string }) | null>)
      .then((c) => { if (c?.code) setCode(c.code); }).catch(() => { /* she types it */ });
  };
  useEffect(() => () => otpAbort.current?.abort(), []);

  // a code where SMS reaches this number (src/core/phone.ts: Iranian mobiles); a number from abroad goes on as with SMS off
  const withCode = smsReaches(options.sms, phone);
  // the fields on screen at each step: a refusal goes on its field only if that field is showing, otherwise under the form
  const shownOn = (st: Step): Field[] => st === 'phone' ? ['phone'] : st === 'link' ? ['link'] : st === 'password' ? ['password']
    : [...(withCode ? ['code' as const] : []), ...(st === 'signup' ? ['name' as const] : []), 'password'];
  const run = async (fn: () => Promise<void>, at: Step = step) => {
    setBusy(true); setErrors({});
    try { await fn(); } catch (e) { setErrors(errorPlace(e, shownOn(at))); } finally { setBusy(false); }
  };

  const sendCode = (purpose: 'signup' | 'reset', to = phone) => run(async () => {
    const r = await sessionApi.sendCode(to, purpose);
    setResendIn(r.resendSeconds); setCode(''); listenForCode();
  });

  const submitPhone = () => {
    const p = normalizePhone(phoneText);
    if (!p.ok) { setErrors({ phone: PHONE_MESSAGES[p.reason] }); return; }
    void run(async () => {
      const r = await sessionApi.checkPhone(phoneText);
      setPhone(r.phone); setPassword(''); setForgot(false);
      if (r.disabled) { setErrors({ phone: 'این حساب خاموش است.' }); return; }
      if (r.exists) { setStep('password'); return; }
      if (!options.signup) { setErrors({ phone: 'با این شماره حسابی نیست، و ثبت‌نام فعلاً بسته است.' }); return; }
      setStep('signup');
      if (smsReaches(options.sms, r.phone)) {
        // the code field is on screen now: a failed send says so on it (anything else, under the form)
        try { const s = await sessionApi.sendCode(r.phone, 'signup'); setResendIn(s.resendSeconds); setCode(''); listenForCode(); }
        catch (e) { const at = errorPlace(e, ['code']); setErrors(at.form ? { code: at.form } : at); }
      }
    });
  };

  const submit = () => {
    if (step === 'phone') return submitPhone();
    if (step === 'link') {
      const c = inviteCodeFrom(link);
      if (!c) { setErrors({ link: link.trim() ? 'این لینک دعوت نیست. کل لینک را کپی کن و این‌جا بچسبان.' : 'لینک دعوت را این‌جا بچسبان.' }); return; }
      return void run(async () => {
        try { onIn(await sessionApi.join(c)); }
        catch (e) { throw e instanceof SessionError && e.kind === 'invalid_link' ? new SessionError('این لینک کار نمی‌کند؛ شاید عوض یا خاموش شده است. از فرستنده لینک تازه بخواه.', 'invalid_link', undefined, 'link') : e; }
      });
    }
    if (step === 'password') {
      if (!password) { setErrors({ password: 'رمزت را بنویس.' }); return; }
      return void run(async () => onIn(await sessionApi.login(phone, password)));
    }
    const missing: Errors = {};
    if (withCode && !code.trim()) missing.code = 'کدی را که پیامک شد بنویس.';
    if (step === 'signup' && !name.trim()) missing.name = 'نامت را بنویس.';
    const weak = passwordProblem(password, phone);
    if (weak) missing.password = weak;
    if (Object.keys(missing).length) { setErrors(missing); return; }
    if (step === 'signup') return void run(async () => onIn(await sessionApi.signUp({ phone, name, password, ...(withCode ? { code } : {}) })));
    return void run(async () => onIn(await sessionApi.reset({ phone, code, password })));
  };

  const back = () => { otpAbort.current?.abort(); setStep('phone'); setErrors({}); setPassword(''); setCode(''); setForgot(false); };
  const shownPhone = <span dir="ltr" className="whitespace-nowrap">{toFaDigits(displayPhone(phone))}</span>;
  const title = step === 'phone' ? 'ورود یا ثبت‌نام' : step === 'password' ? 'ورود' : step === 'signup' ? 'ساختن حساب' : step === 'reset' ? 'رمز تازه' : 'ورود با لینک دعوت';

  return (
    <main className="flex min-h-screen items-start justify-center bg-surface-page p-inset-lg sm:items-center" data-testid="sign-in">
      <div className="flex w-full max-w-overlay-sm flex-col gap-stack-lg py-inset-xl">
        <BrandMark size="lg" word className="self-start" />
        {reason === 'invalid_link' && step !== 'link' && <Alert intent="warning" title="این لینک دعوت کار نمی‌کند">شاید عوض یا خاموش شده است. با شماره‌ات وارد شو، یا از فرستنده لینک تازه بخواه.</Alert>}
        <div className="flex flex-col gap-stack-xs">
          <h1 className="title-2 text-text-default">{title}</h1>
          {step !== 'phone' && step !== 'link' && (
            <p className="body text-text-subtle flex flex-wrap items-center gap-inline-xs">
              {shownPhone}
              <Button size="sm" variant="ghost" onClick={back}>تغییر</Button>
            </p>
          )}
        </div>

        <form noValidate className="flex flex-col gap-stack-md" onSubmit={(e) => { e.preventDefault(); if (!busy) submit(); }}>
          {/* the number travels with the password, so a password manager saves the pair (and fills it next time) */}
          {step !== 'phone' && step !== 'link' && <input type="text" name="username" autoComplete="username" value={phone} readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />}

          {step === 'phone' && (
            <TextField
              label="شمارهٔ موبایل" name="username" type="tel" inputMode="tel" autoComplete="username" dir="ltr" autoFocus
              placeholder="۰۹۱۲ ۳۴۵ ۶۷۸۹" value={phoneText} error={errors.phone}
              onChange={(e) => { setPhoneText(e.target.value); if (errors.phone) setErrors({}); }}
            />
          )}

          {step === 'link' && (
            <TextField
              label="لینک دعوت" value={link} error={errors.link} autoFocus dir="ltr" autoComplete="off" autoCapitalize="off" spellCheck={false}
              inputMode="url" placeholder="https://…/#join=…" onChange={(e) => { setLink(e.target.value); setErrors({}); }}
            />
          )}

          {(step === 'signup' || step === 'reset') && withCode && (
            <TextField
              label="کد پیامک‌شده" name="one-time-code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={8} autoFocus
              value={code} error={errors.code} onChange={(e) => { setCode(e.target.value); if (errors.code) setErrors({}); }}
              hint={resendIn > 0 ? `کد تازه تا ${toFaDigits(resendIn)} ثانیهٔ دیگر` : undefined}
            />
          )}
          {(step === 'signup' || step === 'reset') && withCode && resendIn <= 0 && (
            <div><Button size="sm" variant="ghost" iconStart="RefreshCw" disabled={busy} onClick={() => void sendCode(step === 'reset' ? 'reset' : 'signup')}>کد تازه</Button></div>
          )}

          {step === 'signup' && (
            <TextField label="نام" name="name" autoComplete="name" personal maxLength={60} autoFocus={!withCode} value={name} error={errors.name}
              onChange={(e) => { setName(e.target.value); if (errors.name) setErrors({}); }} />
          )}

          {(step === 'password' || step === 'signup' || step === 'reset') && (
            <PasswordField
              label={step === 'password' ? 'رمز' : step === 'reset' ? 'رمز تازه' : 'رمز'} name="password"
              autoComplete={step === 'password' ? 'current-password' : 'new-password'} autoFocus={step === 'password'}
              hint={step === 'password' ? undefined : 'دست‌کم ۸ نویسه'} value={password} error={errors.password}
              onChange={(e) => { setPassword(e.target.value); if (errors.password) setErrors({}); }}
            />
          )}

          {errors.form && <p role="alert" className="body-sm text-text-danger">{errors.form}</p>}

          <Button type="submit" variant="primary" fullWidth loading={busy}>
            {step === 'phone' ? 'ادامه' : step === 'signup' ? 'ساختن حساب' : step === 'reset' ? 'ذخیره و ورود' : 'ورود'}
          </Button>
        </form>

        {/* the quiet ways out of the main path */}
        <div className="flex flex-col items-start gap-stack-xs">
          {step === 'phone' && <Button size="sm" variant="ghost" iconStart="Link2" onClick={() => { setStep('link'); setErrors({}); }}>لینک دعوت دارم</Button>}
          {step === 'link' && <Button size="sm" variant="ghost" onClick={back}>ورود با شماره</Button>}
          {step === 'password' && (withCode
            ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setStep('reset'); setPassword(''); void sendCode('reset'); }}>فراموشی رمز</Button>
            : forgot
              ? <p className="body-sm text-text-subtle">از کسی که مبدأ را برایت فرستاده لینک ورود بخواه. با آن وارد شو و در «حساب و داده‌ها» رمز تازه بگذار.</p>
              : <Button size="sm" variant="ghost" onClick={() => setForgot(true)}>فراموشی رمز</Button>)}
        </div>
      </div>
    </main>
  );
}
