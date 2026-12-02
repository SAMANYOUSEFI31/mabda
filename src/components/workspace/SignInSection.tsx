/**
 * «ورود» in «حساب و داده‌ها» (online only): how this person gets in.
 * - Came with an invite link and has no password: add a phone number and a password to the same account (the same data), so any
 *   device, an iPhone's home-screen app or Telegram's browser, can sign in without the link.
 * - Has them: the number, «تغییر رمز» (the old one is asked for, unless this device came in with a link the owner made).
 * - «خروج از دستگاه‌های دیگر»: every other device is signed out; this one stays.
 * The owner signs in with the owner key and has no password here (server/auth/signin.ts).
 */
import { useEffect, useState } from 'react';
import { Button, PasswordField, TextField, toFaDigits } from '../../ui';
import { errorPlace, sessionApi } from '../../services/session';
import type { SessionInfo } from '../../services/session';
import { displayPhone, normalizePhone, numberNeedsCode, PHONE_MESSAGES } from '../../core/phone';
import { passwordProblem } from '../../core/passwordRules';

type Field = 'phone' | 'password' | 'currentPassword' | 'code';

export function SignInSection({ session, onSession }: { session: SessionInfo; onSession: (s: SessionInfo) => void }) {
  const user = session.user!;
  const sms = !!session.signIn?.sms;
  const isTester = user.role === 'tester';
  const askCurrent = !!user.hasPassword && user.signedInWith !== 'link';
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(user.phone ? displayPhone(user.phone) : '');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field | 'form', string>>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [others, setOthers] = useState<'idle' | 'busy' | string>('idle');
  useEffect(() => { if (!open) { setCurrent(''); setPassword(''); setCode(''); setCodeSent(false); setErrors({}); } }, [open]);

  const p = normalizePhone(phone);
  // a code proves a number new to this account (SMS on, Iranian numbers): the server's own rule, src/core/phone.ts
  const needsCode = p.ok && numberNeedsCode({ sms, e164: p.e164, current: user.phone });
  // a refusal goes on its field when that field is on the form now, otherwise under the form (never on a hidden field)
  const shown: Field[] = ['phone', 'password', ...(needsCode ? ['code' as const] : []), ...(askCurrent ? ['currentPassword' as const] : [])];
  const fail = (e: unknown) => setErrors(errorPlace(e, shown));

  const save = async () => {
    const missing: Partial<Record<Field, string>> = {};
    if (!p.ok) missing.phone = PHONE_MESSAGES[p.reason];
    if (askCurrent && !current) missing.currentPassword = 'رمز فعلی را بنویس.';
    const weak = passwordProblem(password, p.ok ? p.e164 : undefined);
    if (weak) missing.password = weak;
    if (needsCode && !code.trim()) missing.code = codeSent ? 'کدی را که پیامک شد بنویس.' : 'اول کد بگیر.';
    if (Object.keys(missing).length) { setErrors(missing); return; }
    setBusy(true); setErrors({});
    try {
      const had = user.hasPassword;
      onSession(await sessionApi.setCredentials({ phone, password, ...(askCurrent ? { currentPassword: current } : {}), ...(needsCode ? { code } : {}) }));
      setOpen(false);
      setDone(had ? 'رمز تازه ذخیره شد. دستگاه‌های دیگر از حساب بیرون رفتند.' : 'از این به بعد با شماره و رمز هم وارد می‌شوی.');
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const sendCode = async () => {
    if (!p.ok) { setErrors({ phone: PHONE_MESSAGES[p.reason] }); return; }
    setBusy(true); setErrors({});
    try { await sessionApi.sendAccountCode(phone); setCodeSent(true); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const signOutOthers = async () => {
    setOthers('busy');
    try { const r = await sessionApi.signOutOthers(); setOthers(r.ended ? `${toFaDigits(r.ended)} دستگاه دیگر بیرون رفت.` : 'دستگاه دیگری وارد نبود.'); }
    catch (e) { setOthers(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div className="flex flex-col gap-stack-sm border-t border-border-default pt-inset-lg">
      <div className="flex flex-col gap-stack-xs">
        <span className="label text-text-default">ورود</span>
        <p className="body-sm text-text-subtle">
          {!isTester ? 'با کلید صاحب مبدأ.'
            : user.hasPassword && user.phone ? <>با شمارهٔ <span dir="ltr" className="whitespace-nowrap">{toFaDigits(displayPhone(user.phone))}</span> و رمز.</>
            : 'فقط با لینک دعوت. با شماره و رمز، روی هر دستگاهی بی‌لینک وارد می‌شوی.'}
        </p>
        {done && <p role="status" className="body-sm text-text-success">{done}</p>}
      </div>

      {isTester && !open && (
        <Button variant="secondary" iconStart={user.hasPassword ? undefined : 'Plus'} fullWidth onClick={() => { setOpen(true); setDone(''); }}>
          {user.hasPassword ? 'تغییر رمز' : 'افزودن شماره و رمز'}
        </Button>
      )}

      {isTester && open && (
        <form noValidate className="flex flex-col gap-stack-md" onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
          <TextField
            label="شمارهٔ موبایل" name="username" type="tel" inputMode="tel" autoComplete="username" dir="ltr" placeholder="۰۹۱۲ ۳۴۵ ۶۷۸۹"
            value={phone} error={errors.phone} onChange={(e) => { setPhone(e.target.value); setCodeSent(false); setErrors({}); }}
          />
          {needsCode && (
            <div className="flex flex-col gap-stack-xs">
              <TextField label="کد پیامک‌شده" name="one-time-code" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={8}
                value={code} error={errors.code} onChange={(e) => { setCode(e.target.value); setErrors({}); }} />
              <div><Button size="sm" variant="ghost" disabled={busy} onClick={() => void sendCode()}>{codeSent ? 'کد تازه' : 'گرفتن کد'}</Button></div>
            </div>
          )}
          {askCurrent && (
            <PasswordField label="رمز فعلی" name="current-password" autoComplete="current-password" value={current} error={errors.currentPassword}
              onChange={(e) => { setCurrent(e.target.value); setErrors({}); }} />
          )}
          <PasswordField label={user.hasPassword ? 'رمز تازه' : 'رمز'} name="new-password" autoComplete="new-password" hint="دست‌کم ۸ نویسه"
            value={password} error={errors.password} onChange={(e) => { setPassword(e.target.value); setErrors({}); }} />
          {errors.form && <p role="alert" className="body-sm text-text-danger">{errors.form}</p>}
          <div className="flex flex-wrap gap-inline-sm">
            <Button type="submit" variant="secondary" loading={busy}>ذخیره</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>انصراف</Button>
          </div>
        </form>
      )}

      <div className="flex flex-col items-start gap-stack-xs">
        <Button size="sm" variant="ghost" iconStart="LogOut" loading={others === 'busy'} onClick={() => void signOutOthers()}>خروج از دستگاه‌های دیگر</Button>
        {others !== 'idle' && others !== 'busy' && <p role="status" className="body-sm text-text-subtle">{others}</p>}
      </div>
    </div>
  );
}
