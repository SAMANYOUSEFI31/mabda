/**
 * What a write came to, when its answer did not come back (docs/decisions §۱۳۵).
 *
 * A lost answer is not a failure: the server may have stored the act and only the reply was lost on the way (a phone changing masts, a
 * proxy giving up). So it is never said as «ذخیره نشد», and the same act sent again must not happen twice. Each write carries a key,
 * which the server stores with the act (server/db/doneActs.ts); it also keeps the answer it gave for a while (server/db/onceOnly.ts)
 * and gives the same answer to the same key.
 */

/** said only when it is really unknown: never «ذخیره نشد». What to do next is safe to say, since the same press is the same act */
export const UNKNOWN_OUTCOME = 'جواب سرور نرسید و معلوم نیست این کار انجام شد یا نه. دوباره بزن؛ اگر شده باشد، تکرار نمی‌شود.';
/** the same, to an act that carries her own words: every box keeps them until the server says they are stored */
export const UNKNOWN_OUTCOME_WORDS = 'جواب سرور نرسید و معلوم نیست ذخیره شد یا نه. نوشته‌ات سر جایش است؛ دوباره بزن. دو بار ساخته نمی‌شود.';
const WORDS = new Set(['content', 'text', 'title', 'name', 'label', 'instruction', 'note']);
/** «واگرد» and «برگرداندن» carry words too, but not ones she has in a box now */
const BRINGS_BACK = /\/(restore|undo[^/]*|keep-both)$|\/versions\//;
export const unknownOutcomeOf = (path: string, body: unknown): string =>
  body && typeof body === 'object' && !BRINGS_BACK.test(path) && Object.entries(body).some(([k, v]) => WORDS.has(k) && typeof v === 'string' && v.trim()) ? UNKNOWN_OUTCOME_WORDS : UNKNOWN_OUTCOME;

/** the header that names one act (server/db/onceOnly.ts) */
export const ACT_HEADER = 'x-mabda-act';
/** the server's word for «this act is already stored, and its answer is gone» (server/db/doneActs.ts) */
export const ACT_DONE_CODE = 'already_done';
/** how long the server keeps an answer in its memory */
export const ANSWER_LIFE_MS = 10 * 60_000;
/** how long the page keeps a question open: well inside the server's memory of what is done (`DONE_LIFE_MS`, server/db/doneActs.ts) */
export const ACT_LIFE_MS = 12 * 60 * 60_000;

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

/** making one more of something: the path is the list, so another success there says nothing about this one */
const MAKES = /^\/workspaces\/[^/]+\/[^/]+$/;
/** the acts whose outcome is still unknown on this page: the same act pressed again goes under the key it had */
export class OpenActs {
  private readonly open = new Map<string, { key: string; path: string; at: number }>();
  constructor(private readonly newKey: () => string, private readonly now: () => number = () => Date.now()) {}
  keyFor(signature: string): string {
    const was = this.open.get(signature);
    return was && this.now() - was.at < ACT_LIFE_MS ? was.key : this.newKey();
  }
  unknown(signature: string, key: string, path = '') {
    for (const [s, o] of this.open) if (this.now() - o.at >= ACT_LIFE_MS) this.open.delete(s);
    // its age counts from the first press: pressing again does not make the server remember longer
    this.open.set(signature, { key, path, at: this.open.get(signature)?.at ?? this.now() });
  }
  /** answered. Whatever was still open on the same thing is past too: she has gone on from there, so the same words later are a new act */
  settled(signature: string, path = '') {
    this.open.delete(signature);
    if (path && !MAKES.test(path)) for (const [s, o] of this.open) if (o.path === path) this.open.delete(s);
  }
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

/**
 * Several new things under one press, saved one by one: it stops at the first that is not stored, so the caller keeps her text, and the
 * next press goes on from there. What the earlier press stored is not made again, as long as it is still there.
 */
export class Group<T> {
  private stored = new Map<string, string>();
  async save(items: readonly T[], one: (item: T) => Promise<string | undefined>, stillThere: (id: string) => boolean): Promise<boolean> {
    for (const item of items) {
      const words = JSON.stringify(item);
      const was = this.stored.get(words);
      if (was && stillThere(was)) continue;
      const id = await one(item);
      if (!id) return false;
      this.stored.set(words, id);
    }
    this.stored.clear();
    return true;
  }
}
