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
const carriesWords = (path: string, body: unknown): boolean => {
  if (!body || typeof body !== 'object' || BRINGS_BACK.test(path)) return false;
  const { acts } = body as { acts?: unknown };
  if (Array.isArray(acts)) return (acts as Array<{ path: string; body?: unknown }>).some((a) => carriesWords(a.path, a.body));
  return Object.entries(body).some(([k, v]) => WORDS.has(k) && typeof v === 'string' && !!v.trim());
};
export const unknownOutcomeOf = (path: string, body: unknown): string => (carriesWords(path, body) ? UNKNOWN_OUTCOME_WORDS : UNKNOWN_OUTCOME);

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
/** an act by a mark that says nothing of its words: what is kept across a refresh is never her text */
function markOf(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57, c = 0x9e3779b9, d = 0x85ebca6b;
  for (let i = 0; i < s.length; i++) {
    const n = s.charCodeAt(i);
    a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); c = Math.imul(c ^ n, 2246822507); d = Math.imul(d ^ n, 3266489909);
    a ^= a >>> 15; b ^= b >>> 13; c ^= c >>> 16; d ^= d >>> 14;
  }
  return [a, b, c, d, s.length].map((n) => (n >>> 0).toString(36)).join('.');
}
/** where the open ones are kept, so a refresh of the page does not turn the same press into a new act (§۱۸۷) */
export interface ActShelf { read: () => string | null; write: (all: string) => void }
type OpenAct = { key: string; path: string; at: number };
/** the acts whose outcome is still unknown on this page: the same act pressed again goes under the key it had */
export class OpenActs {
  private readonly open = new Map<string, OpenAct>();
  /** `known`: told each question that was open and has its answer now, so what said «معلوم نیست» can be taken back */
  constructor(private readonly newKey: () => string, private readonly now: () => number = () => Date.now(), private readonly known: (key: string) => void = () => {}, private readonly shelf?: ActShelf) {
    try { for (const [m, o] of JSON.parse(shelf?.read() || '[]') as Array<[string, OpenAct]>) if (typeof o?.key === 'string' && typeof o.at === 'number') this.open.set(m, { key: o.key, path: String(o.path ?? ''), at: o.at }); } catch { /* nothing kept */ }
  }
  private keep() { this.shelf?.write(this.open.size ? JSON.stringify([...this.open]) : ''); }
  keyFor(signature: string): string {
    const was = this.open.get(markOf(signature));
    return was && this.now() - was.at < ACT_LIFE_MS ? was.key : this.newKey();
  }
  unknown(signature: string, key: string, path = '') {
    const mark = markOf(signature);
    for (const [s, o] of this.open) if (this.now() - o.at >= ACT_LIFE_MS) this.open.delete(s);
    // its age counts from the first press: pressing again does not make the server remember longer
    this.open.set(mark, { key, path, at: this.open.get(mark)?.at ?? this.now() });
    this.keep();
  }
  /** answered. Whatever was still open on the same thing is past too: she has gone on from there, so the same words later are a new act */
  settled(signature: string, path = '') {
    if (!this.open.size) return;
    const mark = markOf(signature);
    for (const [s, o] of this.open) if (s === mark || (path && !MAKES.test(path) && o.path === path)) { this.open.delete(s); this.known(o.key); }
    this.keep();
  }
}
