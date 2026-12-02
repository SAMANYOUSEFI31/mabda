/**
 * Passwords: how they are checked when chosen, and how they are kept.
 *
 * Standard: OWASP Password Storage cheat sheet. What a new password must be: src/core/passwordRules.ts (NIST SP 800-63B).
 * - Kept as scrypt (memory-hard; Node ships it, so no native dependency on the host): OWASP's N=2^15, r=8, p=3 (32 MiB). The
 *   parameters are written into the stored value, so they can be raised later and old hashes still verify (and are upgraded on the
 *   next sign-in).
 * - At most SCRYPT_AT_ONCE run at the same time, the rest wait their turn. Node runs scrypt on libuv's small thread pool (4 threads),
 *   the same pool that reads files and compresses responses: a burst of sign-ins filled all four and a page file waited ~1–2 s
 *   behind them (scripts/measure-scrypt.ts). Two at a time keeps half the pool for everyone else and memory at 2 × 32 MiB.
 */
import crypto from 'node:crypto';
import { canonicalPassword } from '../../src/core/passwordRules.ts';
export { passwordProblem, PASSWORD_MIN, PASSWORD_MAX } from '../../src/core/passwordRules.ts';

const PARAMS = { N: 2 ** 15, r: 8, p: 3 };
const KEYLEN = 32;
export const SCRYPT_AT_ONCE = 2;
let running = 0;
const waiting: Array<() => void> = [];
/** runs `job` when one of the SCRYPT_AT_ONCE places is free (first come, first served) */
async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (running >= SCRYPT_AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  else running += 1;
  try { return await job(); } finally { const next = waiting.shift(); if (next) next(); else running -= 1; }
}
const scrypt = (pw: string, salt: Buffer, p: { N: number; r: number; p: number }) => inTurn(() => new Promise<Buffer>((resolve, reject) =>
  crypto.scrypt(canonicalPassword(pw), salt, KEYLEN, { ...p, maxmem: 256 * p.N * p.r }, (e, key) => (e ? reject(e) : resolve(key)))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** true when `pw` is the password; `stale` = it was kept with weaker parameters than today's (re-hash it now that we have it) */
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<{ ok: boolean; stale: boolean }> {
  const m = stored ? /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored) : null;
  if (!m) {
    // no password on this account (or none at all): spend the same time, so the answer's timing says nothing
    await scrypt(pw, Buffer.alloc(16), PARAMS);
    return { ok: false, stale: false };
  }
  const p = { N: Number(m[1]), r: Number(m[2]), p: Number(m[3]) };
  const want = Buffer.from(m[5], 'base64url');
  const got = await scrypt(pw, Buffer.from(m[4], 'base64url'), p);
  const ok = got.length === want.length && crypto.timingSafeEqual(got, want);
  return { ok, stale: ok && (p.N < PARAMS.N || p.r < PARAMS.r || p.p < PARAMS.p) };
}

