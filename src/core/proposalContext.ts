/**
 * What to show next to an AI suggestion so the user can see an inconsistency herself (the inbox treats each suggestion as a
 * «proposed change»). Pure. Nothing here judges meaning: it only finds the existing objects the suggestion is about.
 *  • `replaces`: the live object it provably edits — same slot, or the same claim with another amount (valueClaim: «اجارهٔ دفتر ماهی
 *    ۱۸ میلیون» → «… ۲۲ میلیون»). The SAME rule as «به‌روزرسانی» of an outside answer (answerMapping.ts, #178): one question, one rule.
 *  • `sameTitle`: a live object in the same node, of the same type, with the same title that is NOT provably the same thing («تخفیف»،
 *    «جلسه» name a kind of thing; bench B4: same title = same thing was 4 of 6 wrong). Said in a neutral line; replacing it stays her
 *    explicit choice, never the default (algorithm gates 3 and 5, 2026-12-02)
 *  • `related`:  other live objects in the same slot, or in the same node sharing two claim words with it (up to 3)
 */

import type { ContextObject } from '../types';
import { claimTokens, normalizeFa, valueClaim } from './contextEngine';

const live = (o: ContextObject) => o.status === 'Confirmed' || o.status === 'Needs Review';
/** one title written two ways is one title: the shared fold (ی/ي، ـهٔ، hamza, digits, half-space) and end punctuation ignored */
const norm = (s: string) => normalizeFa(s).replace(/[\s.!?؟،,؛;:…«»"'()]+$/u, '').trim();

export interface ProposalContext { replaces?: ContextObject; sameTitle?: ContextObject; related: ContextObject[] }

/** words that carry nothing alone (the glue list of answerMapping's section rule) */
const GLUE = new Set(['ها', 'های', 'هایی', 'است', 'می', 'هم', 'شد', 'شده', 'بود', 'باشد', 'کنیم', 'کند', 'شود']);
/** how many claim words two items share (amounts, prepositions and glue out) */
const shared = (a: Set<string>, o: ContextObject) => { let k = 0; for (const w of claimTokens(`${o.title}\n${o.content}`)) if (a.has(w) && !GLUE.has(w)) k++; return k; };

export function proposalContext(proposal: ContextObject, objects: ContextObject[], maxRelated = 3): ProposalContext {
  const others = objects.filter((o) => o.id !== proposal.id && live(o));
  const sameSlot = proposal.slotKey ? others.filter((o) => o.slotKey === proposal.slotKey) : [];
  const titled = others.filter((o) => o.nodeId === proposal.nodeId && o.type === proposal.type && norm(o.title) === norm(proposal.title));
  const claim = valueClaim(proposal.title, proposal.content);
  const sameClaim = claim ? titled.filter((o) => valueClaim(o.title, o.content)?.key === claim.key) : [];
  const replaces = sameSlot[0] ?? sameClaim[0];
  const sameTitle = replaces ? undefined : titled[0];
  const words = claimTokens(`${proposal.title}\n${proposal.content}`);
  const scored = others
    .filter((o) => o.id !== replaces?.id && o.id !== sameTitle?.id && o.nodeId === proposal.nodeId)
    .map((o) => ({ o, score: shared(words, o) }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score || a.o.id.localeCompare(b.o.id))
    .map((x) => x.o);
  const related = [...sameSlot.filter((o) => o.id !== replaces?.id), ...scored].filter((o, i, a) => a.findIndex((x) => x.id === o.id) === i).slice(0, maxRelated);
  return { ...(replaces ? { replaces } : {}), ...(sameTitle ? { sameTitle } : {}), related };
}
