/**
 * What to show next to an AI suggestion so the user can see an inconsistency herself (the inbox treats each suggestion as a
 * «proposed change»). Pure. Nothing here judges meaning: it only finds the existing objects the suggestion is about.
 *  • `replaces`: the live object it provably edits — the one answer of its slot, or the same claim with another amount (valueClaim: «اجارهٔ دفتر ماهی
 *    ۱۸ میلیون» → «… ۲۲ میلیون»). The SAME rule as «به‌روزرسانی» of an outside answer (answerMapping.ts, PR ۱۷۸): one question, one rule.
 *  • `sameTitle`: a live object in the same node, of the same type, with the same title that is NOT provably the same thing («تخفیف»،
 *    «جلسه» name a kind of thing; bench B4: same title = same thing was 4 of 6 wrong). Said in a neutral line; replacing it stays her
 *    explicit choice, never the default (algorithm gates 3 and 5, 2026-12-02)
 *  • `related`:  other live objects that answer the SAME slot (the template's question): a fact of the structure (up to 3). Display only.
 *    Until 1405/09/12 it also listed objects of the same node whose titles shared 40% of their words, under «نزدیک به این از قبل
 *    داری؛ با هم می‌خوانند؟». Removed (algorithm gates 2, 7, 10): shared title words are not closeness, the question framed a word
 *    overlap as a consistency check — so where no box showed, «nothing to check» was read into its silence — and 0.4 was a tuned
 *    number, not a rule. What two items provably disagree on is the contradiction engine's (contextEngine.ts), said by its evidence.
 */

import type { ContextObject, Contradiction } from '../types';
import { normalizeFa, valueClaim } from './contextEngine';

const live = (o: ContextObject) => o.status === 'Confirmed' || o.status === 'Needs Review';
/** one title written two ways is one title: the shared fold (ی/ي، ـهٔ، hamza, digits, half-space) and end punctuation ignored */
const norm = (s: string) => normalizeFa(s).replace(/[\s.!?؟،,؛;:…«»"'()]+$/u, '').trim();

export interface ProposalContext { replaces?: ContextObject; sameTitle?: ContextObject; related: ContextObject[] }

export function proposalContext(proposal: ContextObject, objects: ContextObject[], maxRelated = 3): ProposalContext {
  const others = objects.filter((o) => o.id !== proposal.id && live(o));
  const sameSlot = proposal.slotKey ? others.filter((o) => o.slotKey === proposal.slotKey) : [];
  const titled = others.filter((o) => o.nodeId === proposal.nodeId && o.type === proposal.type && norm(o.title) === norm(proposal.title));
  const claim = valueClaim(proposal.title, proposal.content);
  const sameClaim = claim ? titled.filter((o) => valueClaim(o.title, o.content)?.key === claim.key) : [];
  // one live answer in the slot, or the one same claim: provably the thing it edits. Two answers in the slot and no same claim among
  // them: which one it edits is not known, so it replaces none and both are shown (1405/09/13: it replaced the first one found)
  const slotClaim = sameSlot.length > 1 && claim ? sameSlot.filter((o) => valueClaim(o.title, o.content)?.key === claim.key) : [];
  const replaces = (sameSlot.length === 1 ? sameSlot[0] : slotClaim.length === 1 ? slotClaim[0] : undefined) ?? (sameSlot.length ? undefined : sameClaim[0]);
  const sameTitle = replaces ? undefined : titled[0];
  const related = sameSlot.filter((o) => o.id !== replaces?.id && o.id !== sameTitle?.id).slice(0, maxRelated);
  return { ...(replaces ? { replaces } : {}), ...(sameTitle ? { sameTitle } : {}), related };
}

/**
 * The PROVABLE contradictions a proposal brings: the rule engine's pairs (one number said two ways, a sentence said and denied, a
 * red line), from the same list «تناقض‌ها» shows. A model's verdict is not proof, so it is not said here. Shown on the card, where
 * the proposal is approved (decisions.md §۷۰); having none is never said as «no contradiction» (gate 2).
 */
export function proposalConflicts(proposal: Pick<ContextObject, 'id'>, contradictions: readonly Contradiction[]): Array<{ other: ContextObject; reason: string }> {
  return contradictions
    .filter((c) => c.source === 'rule' && (c.itemA.id === proposal.id || c.itemB.id === proposal.id))
    .map((c) => ({ other: c.itemA.id === proposal.id ? c.itemB : c.itemA, reason: c.reason }));
}

