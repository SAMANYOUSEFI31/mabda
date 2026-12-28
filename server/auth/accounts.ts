/**
 * People and sign-in (docs/current/operations/deploy.md → «ورود با شماره و رمز»).
 *
 * Goal (principle): each tester sees only their own data, and nobody can reach anyone's data without their personal key.
 * Method (chosen here, not a rule): one personal invite link per person. The link carries a random 128-bit code; opening it
 * once on a device exchanges it for a sign-in cookie, so the person never types anything. The owner can make a new link
 * (the old one stops working) or turn a person off (every device of theirs is signed out at once).
 * Standard floor (OWASP ASVS V2/V3): codes and session tokens come from a CSPRNG, are stored only as SHA-256, are compared
 * by hash lookup (no early-exit string compare of secrets), the cookie is HttpOnly + SameSite=Lax + Secure on HTTPS, and
 * sessions expire.
 */
import { tehranDay } from '../../src/core/tehranDate.ts';
import { toLatinDigits } from '../../src/ui/format.ts';
import crypto from 'node:crypto';
import type { SqlLike } from '../db/sql/types.ts';

export type Role = 'owner' | 'tester';
export interface Account {
  id: string; name: string; role: Role; createdAt: string; disabledAt?: string; lastSeenAt?: string; consentedAt?: string;
  /** the notice version accepted (src/core/ownerNotice.ts) */ consentVersion?: number; hasLink: boolean;
  /** E.164 (src/core/phone.ts); only the person sees it whole, the owner sees it masked */ phone?: string;
  hasPassword: boolean; phoneVerified: boolean; joinedVia: 'invite' | 'signup';
}

/** the id the owner signs in as; also the user_id of the owner's own data */
export const OWNER_ID = 'owner';
/**
 * How long one sign-in on one device lasts. Goal: a person who uses Mabda never has to sign in again, and a lost or forgotten device
 * stops being signed in by itself. A sign-in lives while it is used: every day it is used moves its end SESSION_IDLE_DAYS ahead
 * (the cookie too), so only a device left unused that long is signed out; and no sign-in outlives SESSION_MAX_DAYS (Chrome caps a
 * cookie at 400 days anyway). Server-side sessions, not JWT + refresh tokens: one random token per device, kept as a hash, that the
 * server can end at once (sign out, «خروج از دستگاه‌های دیگر», a new password, the owner turning a person off); a signed token
 * cannot be taken back before it expires, and a refresh token would only rebuild what a rolling session already is.
 */
export const SESSION_IDLE_DAYS = 90;
export const SESSION_MAX_DAYS = 365;
/** the expiry moves forward at most once a day per device (no database write on every request) */
const RENEW_AFTER_MS = 86_400_000;
/** a one-time SMS code: 6 digits, alive 3 minutes, 5 wrong tries end it, a new one after 60 seconds */
export const CODE_LIFE_MS = 3 * 60_000;
export const CODE_RESEND_MS = 60_000;
const CODE_TRIES = 5;

export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
/** 16 random bytes → 22 url-safe characters: a link code no one can guess (2^128) */
export const newCode = () => crypto.randomBytes(16).toString('base64url');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const nowIso = (d = new Date()) => d.toISOString();

const rowToAccount = (r: Record<string, unknown>): Account => ({
  id: r.id as string, name: r.name as string, role: r.role as Role, createdAt: r.created_at as string,
  ...(r.disabled_at ? { disabledAt: r.disabled_at as string } : {}), ...(r.last_seen_at ? { lastSeenAt: r.last_seen_at as string } : {}),
  ...(r.consented_at ? { consentedAt: r.consented_at as string } : {}),
  ...(r.consent_version ? { consentVersion: r.consent_version as number } : {}),
  hasLink: !!r.invite_hash,
  ...(r.phone ? { phone: r.phone as string } : {}),
  hasPassword: !!r.password_hash, phoneVerified: !!r.phone_verified_at, joinedVia: r.joined_via === 'signup' ? 'signup' : 'invite',
});
const DAY = 86_400_000;

export class Accounts {
  constructor(private readonly db: SqlLike, private readonly clock: () => Date = () => new Date()) {}

  list(): Account[] {
    return (this.db.prepare('SELECT * FROM accounts ORDER BY created_at, id').all() as Array<Record<string, unknown>>).map(rowToAccount);
  }

  /** the steps of one act (a code used up, a password, the devices signed out, the new sign-in): all of them or none (§۱۳۵) */
  atOnce<T>(act: () => T): T { return this.db.transaction(act)() as T; }

  get(id: string): Account | undefined {
    const r = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? rowToAccount(r) : undefined;
  }

  /** the owner's account exists from the first sign-in; its key is MABDA_OWNER_CODE (never stored) */
  /** the owner key changed since the last start: end every owner session (the hash is kept in the owner's invite_hash slot) */
  rememberOwnerKey(hash: string): void {
    const owner = this.ensureOwner();
    const was = (this.db.prepare('SELECT invite_hash FROM accounts WHERE id = ?').get(OWNER_ID) as { invite_hash: string | null } | undefined)?.invite_hash ?? null;
    if (was === hash) return;
    // together: the hash kept without the sessions ended would say «done» at the next start, and the old key's devices would stay in
    this.atOnce(() => {
      this.db.prepare('UPDATE accounts SET invite_hash = ? WHERE id = ?').run(hash, owner.id);
      if (was !== null) this.db.prepare('DELETE FROM auth_sessions WHERE account_id = ?').run(OWNER_ID);
    });
  }

  ensureOwner(): Account {
    this.db.prepare("INSERT OR IGNORE INTO accounts (id, name, role, created_at) VALUES (?, 'صاحب محصول', 'owner', ?)").run(OWNER_ID, nowIso(this.clock()));
    return this.get(OWNER_ID)!;
  }

  /** a new person and their personal link code (returned once: only its hash is kept) */
  invite(name: string): { account: Account; code: string } {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean) throw new AuthError('invalid', 'یک نام برای این نفر بنویس.');
    const id = `u_${crypto.randomBytes(8).toString('hex')}`;
    const code = newCode();
    this.db.prepare("INSERT INTO accounts (id, name, role, invite_hash, created_at) VALUES (?, ?, 'tester', ?, ?)").run(id, clean, sha256(code), nowIso(this.clock()));
    return { account: this.get(id)!, code };
  }

  /** a new link for the same person and the same data; the old link stops working and every device is signed out */
  rotate(id: string): string {
    const a = this.get(id);
    if (!a || a.role !== 'tester') throw new AuthError('not_found', 'این نفر پیدا نشد.');
    const code = newCode();
    this.db.transaction(() => {
      this.db.prepare('UPDATE accounts SET invite_hash = ? WHERE id = ?').run(sha256(code), id);
      this.db.prepare('DELETE FROM auth_sessions WHERE account_id = ?').run(id);
    })();
    return code;
  }

  /** off: the link stops working and every device is signed out; their data stays (on again = the same data) */
  setDisabled(id: string, disabled: boolean): Account {
    const a = this.get(id);
    if (!a || a.role !== 'tester') throw new AuthError('not_found', 'این نفر پیدا نشد.');
    this.db.transaction(() => {
      this.db.prepare('UPDATE accounts SET disabled_at = ? WHERE id = ?').run(disabled ? nowIso(this.clock()) : null, id);
      if (disabled) this.db.prepare('DELETE FROM auth_sessions WHERE account_id = ?').run(id);
    })();
    return this.get(id)!;
  }

  /** the tester whose link this is (none for a wrong, replaced or turned-off link) */
  /** the person read the owner-access notice of `version` and accepted it (accepting the same version again never moves the date) */
  consent(id: string, version: number): Account | undefined {
    this.db.prepare('UPDATE accounts SET consented_at = ?, consent_version = ? WHERE id = ? AND (consent_version IS NULL OR consent_version < ?)').run(nowIso(this.clock()), version, id, version);
    return this.get(id);
  }

  byCode(code: string): Account | undefined {
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(code)) return undefined;
    const r = this.db.prepare('SELECT * FROM accounts WHERE invite_hash = ? AND disabled_at IS NULL').get(sha256(code)) as Record<string, unknown> | undefined;
    return r ? rowToAccount(r) : undefined;
  }

  startSession(accountId: string, via: SessionVia = 'link'): { token: string; maxAgeSeconds: number } {
    const token = newToken();
    const now = this.clock();
    const expires = new Date(now.getTime() + SESSION_IDLE_DAYS * DAY);
    this.db.prepare('INSERT INTO auth_sessions (token_hash, account_id, created_at, expires_at, last_used_at, via) VALUES (?, ?, ?, ?, ?, ?)').run(sha256(token), accountId, nowIso(now), nowIso(expires), nowIso(now), via);
    // expired sessions are cleared on the way (no timer needed at this size)
    this.db.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').run(nowIso(now));
    return { token, maxAgeSeconds: SESSION_IDLE_DAYS * 86_400 };
  }

  /** the signed-in account of a cookie value (none = signed out, expired or turned off); `renewSeconds` = send the cookie again with this life */
  bySession(token: string | undefined): (Account & { renewSeconds?: number; via?: SessionVia }) | undefined {
    if (!token || token.length > 128) return undefined;
    const now = this.clock();
    const r = this.db.prepare(`SELECT a.*, s.created_at AS s_created, s.last_used_at AS s_used, s.via AS s_via FROM auth_sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND a.disabled_at IS NULL`).get(sha256(token), nowIso(now)) as Record<string, unknown> | undefined;
    if (!r) return undefined;
    const a: Account & { renewSeconds?: number; via?: SessionVia } = { ...rowToAccount(r), via: (r.s_via as SessionVia | null) ?? 'link' };
    const used = Date.parse((r.s_used ?? r.s_created) as string);
    if (now.getTime() - used >= RENEW_AFTER_MS) {
      const end = Math.min(now.getTime() + SESSION_IDLE_DAYS * DAY, Date.parse(r.s_created as string) + SESSION_MAX_DAYS * DAY);
      this.db.prepare('UPDATE auth_sessions SET expires_at = ?, last_used_at = ? WHERE token_hash = ?').run(nowIso(new Date(end)), nowIso(now), sha256(token));
      a.renewSeconds = Math.max(0, Math.floor((end - now.getTime()) / 1000));
    }
    // "last seen" per day is enough to tell the owner who is testing; it is not a tracking log
    const day = tehranDay(this.clock());
    if (!a.lastSeenAt || tehranDay(a.lastSeenAt) !== day) this.db.prepare('UPDATE accounts SET last_seen_at = ? WHERE id = ?').run(nowIso(this.clock()), a.id);
    return a;
  }

  endSession(token: string | undefined) {
    if (token) this.db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(sha256(token));
  }

  /** every device of this person is signed out except the one this token is (none = every device); returns how many */
  endOtherSessions(accountId: string, keepToken?: string): number {
    const keep = keepToken ? sha256(keepToken) : '';
    const n = (this.db.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE account_id = ? AND token_hash <> ?').get(accountId, keep) as { n: number }).n;
    this.db.prepare('DELETE FROM auth_sessions WHERE account_id = ? AND token_hash <> ?').run(accountId, keep);
    return Number(n);
  }

  /* ---------------- phone and password (self sign-up) ---------------- */

  byPhone(e164: string): Account | undefined {
    const r = this.db.prepare('SELECT * FROM accounts WHERE phone = ?').get(e164) as Record<string, unknown> | undefined;
    return r ? rowToAccount(r) : undefined;
  }

  passwordHashOf(id: string): string | undefined {
    return (this.db.prepare('SELECT password_hash FROM accounts WHERE id = ?').get(id) as { password_hash: string | null } | undefined)?.password_hash ?? undefined;
  }

  /** a person makes their own account (a tester: the same test copy, the same owner-access notice) */
  signUp(input: { name: string; phone: string; passwordHash: string; verified: boolean }): Account {
    const clean = input.name.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean) throw new AuthError('invalid', 'نامت را بنویس.');
    if (this.byPhone(input.phone)) throw new AuthError('taken', 'با این شماره حسابی هست. وارد شو.');
    const id = `u_${crypto.randomBytes(8).toString('hex')}`;
    const now = nowIso(this.clock());
    this.db.prepare("INSERT INTO accounts (id, name, role, created_at, phone, password_hash, phone_verified_at, joined_via) VALUES (?, ?, 'tester', ?, ?, ?, ?, 'signup')")
      .run(id, clean, now, input.phone, input.passwordHash, input.verified ? now : null);
    return this.get(id)!;
  }

  /**
   * A phone and a password on an existing account (a person who came with an invite link adds them; their data does not move,
   * because the account is the same). A number another account already uses is refused.
   */
  setCredentials(id: string, input: { phone: string; passwordHash: string; verified: boolean }): Account {
    const other = this.byPhone(input.phone);
    if (other && other.id !== id) throw new AuthError('taken', 'این شماره برای حساب دیگری است.');
    const was = this.get(id);
    if (!was) throw new AuthError('not_found', 'این حساب پیدا نشد.');
    const verifiedAt = input.verified ? nowIso(this.clock()) : was.phone === input.phone && was.phoneVerified ? (this.db.prepare('SELECT phone_verified_at AS v FROM accounts WHERE id = ?').get(id) as { v: string }).v : null;
    // a password replaces the invite link: the link was a key without a password, and it lives on in a chat. The owner can still
    // make a fresh one (rotate) to let someone back in who forgot the password.
    this.db.prepare('UPDATE accounts SET phone = ?, password_hash = ?, phone_verified_at = ?, invite_hash = NULL WHERE id = ?').run(input.phone, input.passwordHash, verifiedAt, id);
    return this.get(id)!;
  }

  setPassword(id: string, passwordHash: string, opts: { verifiedPhone?: boolean } = {}): void {
    // as in setCredentials: once there is a password, no standing link lets anyone in without it (the owner's key is not a password)
    this.db.prepare("UPDATE accounts SET password_hash = ?, invite_hash = CASE WHEN role = 'tester' THEN NULL ELSE invite_hash END WHERE id = ?").run(passwordHash, id);
    if (opts.verifiedPhone) this.db.prepare('UPDATE accounts SET phone_verified_at = COALESCE(phone_verified_at, ?) WHERE id = ?').run(nowIso(this.clock()), id);
  }

  /** a new one-time code for this number and purpose (the old one stops working); refused within CODE_RESEND_MS of the last one */
  issueCode(phone: string, purpose: CodePurpose): { code: string } | { waitSeconds: number } {
    const now = this.clock().getTime();
    const last = this.db.prepare('SELECT created_at FROM auth_codes WHERE phone = ? AND purpose = ?').get(phone, purpose) as { created_at: string } | undefined;
    if (last && now - Date.parse(last.created_at) < CODE_RESEND_MS) return { waitSeconds: Math.ceil((CODE_RESEND_MS - (now - Date.parse(last.created_at))) / 1000) };
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM auth_codes WHERE phone = ? AND purpose = ?').run(phone, purpose);
      this.db.prepare('DELETE FROM auth_codes WHERE expires_at < ?').run(nowIso(new Date(now - CODE_LIFE_MS)));
      this.db.prepare('INSERT INTO auth_codes (phone, purpose, code_hash, tries, created_at, expires_at) VALUES (?, ?, ?, 0, ?, ?)')
        .run(phone, purpose, sha256(`${phone}:${code}`), nowIso(new Date(now)), nowIso(new Date(now + CODE_LIFE_MS)));
    })();
    return { code };
  }

  /** the provider did not take the code: a new one may be asked for at once (this one stays valid in case it arrived after all) */
  allowResend(phone: string, purpose: CodePurpose): void {
    this.db.prepare('UPDATE auth_codes SET created_at = ? WHERE phone = ? AND purpose = ?').run(nowIso(new Date(this.clock().getTime() - CODE_RESEND_MS)), phone, purpose);
  }

  /** how this device counts as signed in from now on (a link device that set a password is a password device) */
  setSessionVia(token: string | undefined, via: SessionVia): void {
    if (token) this.db.prepare('UPDATE auth_sessions SET via = ? WHERE token_hash = ?').run(via, sha256(token));
  }

  /**
   * Is this the live code? A wrong one counts, and the fifth wrong one ends the code. A right one is used up only with `use`, inside
   * the act it allows (`atOnce`): if that act fails, the person still has a code that works.
   */
  checkCode(phone: string, purpose: CodePurpose, code: string, use: 'use' | 'look' = 'use'): 'ok' | 'wrong' | 'expired' {
    const r = this.db.prepare('SELECT code_hash, tries, expires_at FROM auth_codes WHERE phone = ? AND purpose = ?').get(phone, purpose) as { code_hash: string; tries: number; expires_at: string } | undefined;
    if (!r || Date.parse(r.expires_at) <= this.clock().getTime() || r.tries >= CODE_TRIES) return 'expired';
    // Persian AND Arabic-Indic digits (an Arabic keyboard, a pasted SMS): the one shared conversion, never a local copy
    const clean = toLatinDigits(code).replace(/\D/g, '');
    if (sha256(`${phone}:${clean}`) === r.code_hash) {
      if (use === 'use') this.db.prepare('DELETE FROM auth_codes WHERE phone = ? AND purpose = ?').run(phone, purpose);
      return 'ok';
    }
    this.db.prepare('UPDATE auth_codes SET tries = tries + 1 WHERE phone = ? AND purpose = ?').run(phone, purpose);
    return r.tries + 1 >= CODE_TRIES ? 'expired' : 'wrong';
  }
}

export type CodePurpose = 'signup' | 'reset' | 'attach';
/** how a device signed in (sessions from before migration 35 came from a link) */
export type SessionVia = 'link' | 'password' | 'code' | 'owner';

export class AuthError extends Error {
  constructor(public code: 'invalid' | 'not_found' | 'forbidden' | 'unauthenticated' | 'taken', message: string) { super(message); }
}
