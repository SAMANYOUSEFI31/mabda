/**
 * What a write came to, when its answer did not come back (docs/decisions §۱۳۴).
 *
 * A lost answer is not a failure: the server may have stored the act and only the reply was lost on the way (a phone changing masts, a
 * proxy giving up). So it is never said as «ذخیره نشد», and the same act sent again must not happen twice. Each write carries a key;
 * the server keeps the answer it gave to a key for a while (server/db/onceOnly.ts) and gives the same answer to the same key.
 */

/** said only when it is really unknown; never «چیزی از دست نرفت» or «ذخیره نشد», since neither is known */
export const UNKNOWN_OUTCOME = 'جواب سرور نرسید و معلوم نیست این کار ذخیره شد یا نه. اینترنتت را نگاه کن و دوباره امتحان کن.';

/** the header that names one act (server/db/onceOnly.ts) */
export const ACT_HEADER = 'x-mabda-act';
/** how long a key is worth keeping: the server's memory of an answer, and the page's memory of a question left open */
export const ACT_LIFE_MS = 10 * 60_000;

/** when it was pressed, not what was asked: another press of the same act differs only in these */
const STAMPS = new Set(['at', 'createdAt', 'updatedAt']);
/** an id made here at the press (src/core/ids.ts `clientId`) names the same new thing under another name at the next press */
const MADE_HERE = /\b([a-z]+(?:_[a-z]+)*)_(?:[0-9a-z]{8}[0-9a-f]{16}|\d{13})\b/g;

/** the act in words that stay the same when she presses the same button again */
export function actSignature(method: string, path: string, body: unknown): string {
  const said = body instanceof FormData
    ? JSON.stringify([...body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : [(v as File).name, v.size, (v as File).lastModified]]))
    : JSON.stringify(body, (k, v) => (STAMPS.has(k) ? undefined : v)) ?? '';
  return `${method} ${path} ${said}`.replace(MADE_HERE, '$1_*');
}

/** the acts whose outcome is still unknown on this page: the same act pressed again goes under the key it had */
export class OpenActs {
  private readonly open = new Map<string, { key: string; at: number }>();
  constructor(private readonly newKey: () => string, private readonly now: () => number = () => Date.now()) {}
  keyFor(signature: string): string {
    const was = this.open.get(signature);
    return was && this.now() - was.at < ACT_LIFE_MS ? was.key : this.newKey();
  }
  unknown(signature: string, key: string) {
    for (const [s, o] of this.open) if (this.now() - o.at >= ACT_LIFE_MS) this.open.delete(s);
    this.open.set(signature, { key, at: this.now() });
  }
  settled(signature: string) { this.open.delete(signature); }
}

/** the lists that changed, with each row once (the first one stays): the same new row can come twice, from the state read again and from the answer */
export function rowsOnce<T extends object>(next: T, was: T): T {
  if (next === was) return next;
  const out = next as Record<string, unknown>;
  let fixed: Record<string, unknown> | undefined;
  for (const [k, v] of Object.entries(out)) {
    if (!Array.isArray(v) || v === (was as Record<string, unknown>)[k]) continue;
    const seen = new Set<unknown>();
    const once = v.filter((r) => { const id = (r as { id?: unknown } | null)?.id; if (typeof id !== 'string') return true; if (seen.has(id)) return false; seen.add(id); return true; });
    if (once.length !== v.length) (fixed ??= { ...out })[k] = once;
  }
  return (fixed ?? next) as T;
}
