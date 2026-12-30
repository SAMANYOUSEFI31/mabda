/**
 * «ادامهٔ کار» on «خانه» (docs/decisions §۱۸۳): work she began and did not finish, the latest first. Only what holds something of hers that would
 * be lost sight of: words still in «افزودن», and a thought whose session holds a text or a source. That a record was opened is not work left
 * undone: those places are in «آخرین‌ها» of the search. Pure.
 */
import type { NoteThinkingItem } from './thinkingMarkers';
import { thoughtTitle } from './openDecisions';
import type { AddKind } from './addRequest';

/** one text kept in «افزودن» (services/unsentDrafts.ts) */
export interface KeptDraft { id?: string; kind: Extract<AddKind, 'note' | 'thought' | 'truth' | 'output'>; text: string; at?: string; /** how many items of a text already cut in pieces are still unsaved */ rows?: number }

export type ResumeWork = { key: string; title: string; at?: string } & ({ of: 'draft'; draft: KeptDraft } | { of: 'session'; thoughtId: string; nodeId: string });

export function resumeWork(drafts: readonly KeptDraft[], thoughts: readonly NoteThinkingItem[]): ResumeWork[] {
  const kept = drafts.map((draft): ResumeWork => ({ of: 'draft', key: `draft:${draft.id ?? draft.kind}`, title: draft.text.trim(), at: draft.at, draft }));
  const open = thoughts.flatMap((t): ResumeWork[] => (t.id && t.status !== 'resolved' && t.session && (t.session.draft?.trim() || t.session.sources.length > 0)
    ? [{ of: 'session', key: `session:${t.id}`, title: thoughtTitle(t), at: t.session.at, thoughtId: t.id, nodeId: t.nodeId }] : []));
  // words that carry no time are the ones in the box of this very tab: nothing is later than they are
  return [...kept, ...open].sort((a, b) => (a.at === b.at ? 0 : !a.at ? -1 : !b.at ? 1 : b.at.localeCompare(a.at)));
}
