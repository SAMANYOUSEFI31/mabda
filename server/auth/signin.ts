/**
 * Signing in with a phone number and a password, and signing up by oneself (docs/current/operations/deploy.md → «ورود با شماره و رمز»).
 *
 * The decision and what it rejected: docs/decisions/README.md → «ثبت‌نام و ورود».
 * - One way in: the phone number first. The server says whether it has an account (sign in with the password) or not (make one).
 *   Iranian services all start from the mobile number (Snapp, Digikala, Divar); one field and «ادامه» means nobody has to pick
 *   between «ورود» and «ثبت‌نام» first, and a typo cannot silently make a second account.
 * - SMS codes (proof that the number is theirs) switch on with a provider key (server/auth/sms.ts); without one, the number is
 *   taken as typed and a forgotten password goes through the owner (a fresh sign-in link, server/auth/owner.ts).
 * - Invite links keep working, and a person who came with one adds a phone and a password to the same account (same data).
 *
 * Guessing (OWASP Authentication cheat sheet): wrong passwords are counted per number (10 in 15 minutes stops password tries
 * on that number for the rest of the window) and per address; the per-address limits are loose on purpose, because Iranian mobile
 * networks put many people behind one address (CGNAT). A password is never logged, never stored, never sent back.
 */
import express from 'express';
import type { Request, RequestHandler, Response } from 'express';
import { normalizePhone, numberNeedsCode, PHONE_MESSAGES, smsReaches } from '../../src/core/phone.ts';
import type { Accounts, CodePurpose, SessionVia } from './accounts.ts';
import { AuthError } from './accounts.ts';
import { hashPassword, passwordProblem, verifyPassword } from './password.ts';
import type { SmsSender } from './sms.ts';

export interface SignInOptions {
  /** may a new person make an account by themselves (`MABDA_SIGNUP=off` closes it) */
  signup: boolean;
  /** SMS codes; none = numbers are not proven */
  sms?: SmsSender;
}

export const signInOptionsFromEnv = (env: NodeJS.ProcessEnv, sms?: SmsSender): SignInOptions => ({
  signup: !/^(0|off|false|no|closed)$/i.test(env.MABDA_SIGNUP ?? ''),
  ...(sms ? { sms } : {}),
});

/** counts failures (not requests) per key in a sliding window: a person who types right is never slowed down */
export class FailureCounter {
  private readonly fails = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly windowMs: number, private readonly now: () => number = () => Date.now()) {}
  private live(key: string) {
    const t = this.now();
    const list = (this.fails.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length) this.fails.set(key, list); else this.fails.delete(key);
    return list;
  }
  blocked(key: string): number | undefined {
    const list = this.live(key);
    return list.length >= this.max ? Math.ceil((list[0] + this.windowMs - this.now()) / 60_000) : undefined;
  }
  fail(key: string) { const list = this.live(key); list.push(this.now()); this.fails.set(key, list); if (this.fails.size > 20_000) this.fails.clear(); }
  clear(key: string) { this.fails.delete(key); }
}

type Fail = { status: number; code: string; message: string; field?: 'phone' | 'password' | 'code' | 'name' | 'currentPassword' };
const send = (res: Response, f: Fail) => void res.status(f.status).json({ error: { code: f.code, message: f.message, ...(f.field ? { field: f.field } : {}) } });
const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');

export function installSignIn(app: express.Express, deps: {
  accounts: Accounts; options: SignInOptions; clock?: () => Date;
  rateLimit: (o: { windowMs: number; max: number; key: (req: Request) => string }) => RequestHandler;
  /** writes the sign-in (inside `accounts.atOnce`) and returns what sends the answer after it */
  startSession: (req: Request, accountId: string, via: SessionVia) => (res: Response) => void;
  sessionToken: (req: Request) => string | undefined;
}) {
  const { accounts, options } = deps;
  const now = () => (deps.clock ?? (() => new Date()))().getTime();
  const ip = (req: Request) => req.ip ?? 'unknown';
  const body = express.json({ limit: '4kb' });
  const perNumber = new FailureCounter(10, 15 * 60_000, now);
  const perAddress = new FailureCounter(50, 15 * 60_000, now);
  const codesPerNumber = new FailureCounter(5, 60 * 60_000, now);

  const phoneOf = (raw: unknown): { e164: string; iran: boolean } | Fail => {
    const p = normalizePhone(str(raw, 40));
    return p.ok ? p : { status: 400, code: 'invalid_phone', message: PHONE_MESSAGES[p.reason], field: 'phone' };
  };
  /** a refusal in the middle of an act: nothing of it is stored, and this is the answer */
  class Refused extends Error { constructor(readonly fail: Fail) { super(fail.message); } }
  const orRefuse = (f: Fail | undefined) => { if (f) throw new Refused(f); };
  const wrongPassword = (field: NonNullable<Fail['field']>, message = 'رمز درست نیست.'): Fail => ({ status: 401, code: 'wrong_password', message, field });
  const isFail = (x: unknown): x is Fail => !!x && typeof x === 'object' && 'status' in x;
  const tooMany = (min: number): Fail => ({ status: 429, code: 'rate_limited', message: `تلاش‌ها زیاد شد. ${new Intl.NumberFormat('fa-IR').format(min)} دقیقهٔ دیگر دوباره امتحان کن.` });

  /** sends a code for this number and purpose; a Fail when it cannot */
  const sendCode = async (e164: string, iran: boolean, purpose: CodePurpose): Promise<Fail | { sent: true; resendSeconds: number }> => {
    if (!options.sms) return { status: 404, code: 'sms_off', message: 'پیامک فعلاً روشن نیست.' };
    if (!iran) return { status: 400, code: 'sms_iran_only', message: 'کد فقط به شمارهٔ ایران فرستاده می‌شود.', field: 'phone' };
    const wait = codesPerNumber.blocked(e164);
    if (wait) return tooMany(wait);
    const issued = accounts.issueCode(e164, purpose);
    if ('waitSeconds' in issued) return { status: 429, code: 'code_wait', message: `کد را چند لحظه پیش فرستادیم. ${new Intl.NumberFormat('fa-IR').format(issued.waitSeconds)} ثانیهٔ دیگر می‌شود دوباره خواست.` };
    // the hourly allowance and the minute's wait count codes the provider took, not tries that failed on the way: «دوباره امتحان
    // کن» must be possible right away (the code stays valid in case the message went out after all; a new one replaces it)
    try { await options.sms.sendCode(e164, issued.code); }
    catch (e) {
      accounts.allowResend(e164, purpose);
      console.warn(`[sms] send failed (${purpose}): ${(e as Error).message}`);
      return { status: 502, code: 'sms_failed', message: 'پیامک فرستاده نشد. چند لحظهٔ دیگر دوباره امتحان کن.' };
    }
    codesPerNumber.fail(e164);
    return { sent: true, resendSeconds: 60 };
  };
  /** `look` before the slow work (a wrong code is answered at once and counted); `use` inside the act the code allows */
  const codeOk = (e164: string, purpose: CodePurpose, code: unknown, use: 'use' | 'look'): Fail | undefined => {
    const r = accounts.checkCode(e164, purpose, str(code, 20), use);
    if (r === 'ok') return undefined;
    return r === 'wrong'
      ? { status: 400, code: 'wrong_code', message: 'این کد درست نیست.', field: 'code' }
      : { status: 400, code: 'code_expired', message: 'این کد دیگر کار نمی‌کند. کد تازه بخواه.', field: 'code' };
  };

  // 1. the number: is there an account? (the answer is what every phone-first sign-in says; the number is not secret, guessing is
  //    slowed down per address)
  app.post('/api/auth/phone', deps.rateLimit({ windowMs: 60_000, max: 30, key: ip }), body, (req, res) => {
    const p = phoneOf(req.body?.phone);
    if (isFail(p)) return send(res, p);
    const a = accounts.byPhone(p.e164);
    const usable = !!a && !a.disabledAt && a.hasPassword;
    res.json({ phone: p.e164, exists: usable, ...(a?.disabledAt ? { disabled: true } : {}) });
  });

  // 2a. sign in with the password
  app.post('/api/auth/login', deps.rateLimit({ windowMs: 60_000, max: 30, key: ip }), body, async (req, res, next) => {
    try {
      const p = phoneOf(req.body?.phone);
      if (isFail(p)) return send(res, p);
      const wait = perNumber.blocked(p.e164) ?? perAddress.blocked(ip(req));
      if (wait) return send(res, tooMany(wait));
      const a = accounts.byPhone(p.e164);
      const was = a && !a.disabledAt ? accounts.passwordHashOf(a.id) : undefined;
      const v = await verifyPassword(str(req.body?.password, 1000), was);
      if (!a || a.disabledAt || !v.ok) {
        perNumber.fail(p.e164); perAddress.fail(ip(req));
        return send(res, a?.disabledAt
          ? { status: 403, code: 'disabled', message: 'این حساب خاموش است.' }
          : { status: 401, code: 'wrong_password', message: a ? 'رمز درست نیست.' : 'با این شماره حسابی نیست.', field: a ? 'password' : 'phone' });
      }
      const renewed = v.stale ? await hashPassword(str(req.body?.password, 1000)) : undefined;
      const reply = accounts.atOnce(() => {
        // the password was replaced while this one was being checked (a reset signs everyone out): the old one opens nothing any more
        if (accounts.passwordHashOf(a.id) !== was || accounts.get(a.id)?.disabledAt) throw new Refused(wrongPassword('password'));
        if (renewed) accounts.setPassword(a.id, renewed);
        return deps.startSession(req, a.id, 'password');
      });
      perNumber.clear(p.e164);
      reply(res);
    } catch (e) { if (e instanceof Refused) return send(res, e.fail); next(e); }
  });

  // a one-time code by SMS (only with a provider): for a new account, for a forgotten password
  app.post('/api/auth/code', deps.rateLimit({ windowMs: 60 * 60_000, max: 30, key: ip }), body, async (req, res, next) => {
    try {
      const p = phoneOf(req.body?.phone);
      if (isFail(p)) return send(res, p);
      const purpose = req.body?.purpose === 'reset' ? 'reset' : 'signup';
      const a = accounts.byPhone(p.e164);
      if (purpose === 'signup' && !options.signup) return send(res, { status: 403, code: 'signup_closed', message: 'ثبت‌نام فعلاً بسته است.' });
      if (purpose === 'signup' && a?.hasPassword) return send(res, { status: 409, code: 'taken', message: 'با این شماره حسابی هست. وارد شو.', field: 'phone' });
      if (purpose === 'reset' && (!a || a.disabledAt)) return send(res, { status: 404, code: 'no_account', message: 'با این شماره حسابی نیست.', field: 'phone' });
      const r = await sendCode(p.e164, p.iran, purpose);
      if (isFail(r)) return send(res, r);
      res.json(r);
    } catch (e) { next(e); }
  });

  // 2b. a new account: name, password (and, with SMS on, the code that proves the number)
  app.post('/api/auth/signup', deps.rateLimit({ windowMs: 60 * 60_000, max: 20, key: ip }), body, async (req, res, next) => {
    try {
      if (!options.signup) return send(res, { status: 403, code: 'signup_closed', message: 'ثبت‌نام فعلاً بسته است.' });
      const p = phoneOf(req.body?.phone);
      if (isFail(p)) return send(res, p);
      const name = str(req.body?.name, 200).replace(/\s+/g, ' ').trim();
      if (!name) return send(res, { status: 400, code: 'invalid', message: 'نامت را بنویس.', field: 'name' });
      const pw = str(req.body?.password, 1000);
      const problem = passwordProblem(pw, p.e164);
      if (problem) return send(res, { status: 400, code: 'weak_password', message: problem, field: 'password' });
      if (accounts.byPhone(p.e164)) return send(res, { status: 409, code: 'taken', message: 'با این شماره حسابی هست. وارد شو.', field: 'phone' });
      // a code where SMS reaches (src/core/phone.ts → smsReaches); a number from abroad is taken as typed, as with SMS off
      const proves = smsReaches(!!options.sms, p.e164);
      if (proves) { const bad = codeOk(p.e164, 'signup', req.body?.code, 'look'); if (bad) return send(res, bad); }
      const passwordHash = await hashPassword(pw);
      accounts.atOnce(() => {
        if (proves) orRefuse(codeOk(p.e164, 'signup', req.body?.code, 'use'));
        return deps.startSession(req, accounts.signUp({ name, phone: p.e164, passwordHash, verified: proves }).id, 'password');
      })(res);
    } catch (e) {
      if (e instanceof Refused) return send(res, e.fail);
      if (e instanceof AuthError) return send(res, { status: e.code === 'taken' ? 409 : 400, code: e.code, message: e.message });
      next(e);
    }
  });

  // a forgotten password (SMS on): the code proves the number, the new password replaces the old, every device is signed out
  app.post('/api/auth/reset', deps.rateLimit({ windowMs: 60 * 60_000, max: 30, key: ip }), body, async (req, res, next) => {
    try {
      if (!options.sms) return send(res, { status: 404, code: 'sms_off', message: 'پیامک فعلاً روشن نیست.' });
      const p = phoneOf(req.body?.phone);
      if (isFail(p)) return send(res, p);
      const a = accounts.byPhone(p.e164);
      if (!a || a.disabledAt) return send(res, { status: 404, code: 'no_account', message: 'با این شماره حسابی نیست.', field: 'phone' });
      if (!smsReaches(true, p.e164)) return send(res, { status: 400, code: 'sms_iran_only', message: 'کد فقط به شمارهٔ ایران فرستاده می‌شود.', field: 'phone' });
      const pw = str(req.body?.password, 1000);
      const problem = passwordProblem(pw, p.e164);
      if (problem) return send(res, { status: 400, code: 'weak_password', message: problem, field: 'password' });
      const bad = codeOk(p.e164, 'reset', req.body?.code, 'look');
      if (bad) return send(res, bad);
      const passwordHash = await hashPassword(pw);
      const reply = accounts.atOnce(() => {
        orRefuse(codeOk(p.e164, 'reset', req.body?.code, 'use'));
        accounts.setPassword(a.id, passwordHash, { verifiedPhone: true });
        accounts.endOtherSessions(a.id);
        return deps.startSession(req, a.id, 'code');
      });
      perNumber.clear(p.e164);
      reply(res);
    } catch (e) { if (e instanceof Refused) return send(res, e.fail); next(e); }
  });

  return {
    /** routes for a signed-in person; installed after the sign-in check */
    installSignedIn(sessionBody: (req: Request) => unknown) {
      const accountFail = (req: Request): Fail | undefined => {
        const role = req.mabdaUser?.role;
        // the owner signs in with the owner key (MABDA_OWNER_CODE), which reaches everyone's data: no weaker way in for that account
        if (role === 'owner') return { status: 403, code: 'owner', message: 'صاحب مبدأ با کلید خودش وارد می‌شود.' };
        if (role !== 'tester') return { status: 404, code: 'not_found', message: 'پیدا نشد.' };
        return undefined;
      };
      // a code to prove the number one adds (SMS on)
      app.post('/api/account/code', deps.rateLimit({ windowMs: 60 * 60_000, max: 30, key: ip }), body, async (req, res, next) => {
        try {
          const f = accountFail(req); if (f) return send(res, f);
          const p = phoneOf(req.body?.phone);
          if (isFail(p)) return send(res, p);
          const other = accounts.byPhone(p.e164);
          if (other && other.id !== req.mabdaUser!.id) return send(res, { status: 409, code: 'taken', message: 'این شماره برای حساب دیگری است.', field: 'phone' });
          const r = await sendCode(p.e164, p.iran, 'attach');
          if (isFail(r)) return send(res, r);
          res.json(r);
        } catch (e) { next(e); }
      });
      // a phone and a password on this account (first time: a person who came with a link), or a new password / number
      app.post('/api/account/credentials', deps.rateLimit({ windowMs: 60_000, max: 10, key: ip }), body, async (req, res, next) => {
        try {
          const f = accountFail(req); if (f) return send(res, f);
          const id = req.mabdaUser!.id;
          const before = accounts.get(id)!;
          const was = accounts.passwordHashOf(id);
          const p = phoneOf(req.body?.phone ?? before.phone);
          if (isFail(p)) return send(res, p);
          // the old password is asked for, except on a device that came in with a link the owner made (that is how a person who
          // forgot it without SMS gets back in: docs/current/operations/deploy.md)
          if (before.hasPassword && req.mabdaUser!.signedInWith !== 'link') {
            const wait = perNumber.blocked(`acct:${id}`);
            if (wait) return send(res, tooMany(wait));
            const v = await verifyPassword(str(req.body?.currentPassword, 1000), was);
            if (!v.ok) { perNumber.fail(`acct:${id}`); return send(res, wrongPassword('currentPassword', 'رمز فعلی درست نیست.')); }
            perNumber.clear(`acct:${id}`);
          }
          const pw = str(req.body?.password, 1000);
          const problem = passwordProblem(pw, p.e164);
          if (problem) return send(res, { status: 400, code: 'weak_password', message: problem, field: 'password' });
          const other = accounts.byPhone(p.e164);
          if (other && other.id !== id) return send(res, { status: 409, code: 'taken', message: 'این شماره برای حساب دیگری است.', field: 'phone' });
          // the same rule as the form (src/core/phone.ts → numberNeedsCode): a code for a number new to this account, where SMS reaches
          const verified = numberNeedsCode({ sms: !!options.sms, e164: p.e164, current: before.phone });
          if (verified) { const bad = codeOk(p.e164, 'attach', req.body?.code, 'look'); if (bad) return send(res, bad); }
          const passwordHash = await hashPassword(pw);
          const a = accounts.atOnce(() => {
            // another device changed the password while this one was being checked
            if (accounts.passwordHashOf(id) !== was) throw new Refused(wrongPassword('currentPassword', 'رمز فعلی درست نیست.'));
            if (verified) orRefuse(codeOk(p.e164, 'attach', req.body?.code, 'use'));
            accounts.setCredentials(id, { phone: p.e164, passwordHash, verified });
            // a new password ends every other sign-in of this person (whoever knew the old one is out)
            if (before.hasPassword) accounts.endOtherSessions(id, deps.sessionToken(req));
            // with a password, this device is now a password sign-in: the next change asks for it (the link's «without the old one» was
            // for getting back in once, not for good)
            accounts.setSessionVia(deps.sessionToken(req), 'password');
            return accounts.get(id)!;
          });
          req.mabdaUser = { ...req.mabdaUser!, phone: a.phone, hasPassword: a.hasPassword, signedInWith: 'password' };
          res.json(sessionBody(req));
        } catch (e) {
          if (e instanceof Refused) return send(res, e.fail);
          if (e instanceof AuthError) return send(res, { status: e.code === 'taken' ? 409 : 400, code: e.code, message: e.message, field: 'phone' });
          next(e);
        }
      });
      // «خروج از دستگاه‌های دیگر»: this device stays signed in
      app.post('/api/account/sign-out-others', (req, res) => {
        if (!req.mabdaUser || req.mabdaUser.role === 'local') return send(res, { status: 404, code: 'not_found', message: 'پیدا نشد.' });
        res.json({ ended: accounts.endOtherSessions(req.mabdaUser.id, deps.sessionToken(req)) });
      });
    },
  };
}
