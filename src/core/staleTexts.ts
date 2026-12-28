/**
 * What a change behind «قدیمی» says in words: the text this output was made from and the text of today, so she can correct the output
 * without leaving it (decisions §۱۱۹). A record of the change log, never a guess: with no known text there is nothing to show. Pure.
 */
import { dependencyChange } from './decisionGraph';
import type { StaleReason } from './impactEngine';
import { basisReadAt } from './outputText';
import type { ContextChange, ContextObject, GeneratedDeliverable } from '../types';
import { versionTexts } from './versionHistory';

/** `now` absent: the item left the truth (archived, expired) and nothing took its place */
export interface StaleTexts { title: string; was: string; now?: string }

export function staleTexts(r: StaleReason, d: Pick<GeneratedDeliverable, 'usedContext' | 'createdAt' | 'rebuildCount' | 'source' | 'askedAt'>, objects: ContextObject[], changes: ContextChange[]): StaleTexts | undefined {
  const byId = (id?: string) => objects.find((o) => o.id === id);
  const obj = byId(r.objectId);
  if (r.kind === 'dependency_changed') {
    const dep = byId(r.dependencyId);
    const taken = d.usedContext.find((u) => u.id === r.objectId)?.takenAt, made = basisReadAt(d);
    const c = dep && dependencyChange(dep.id, taken && taken > made ? taken : made, changes, objects);
    return c && { title: dep.title, was: c.before, now: c.after };
  }
  if (!obj || !['version_changed', 'superseded', 'archived', 'expired'].includes(r.kind)) return undefined;
  const was = versionTexts(changes.filter((c) => c.objectId === obj.id)).find((t) => t.version === r.usedVersion)?.content
    ?? (obj.version === r.usedVersion ? obj.content : undefined);
  if (!was?.trim()) return undefined;
  if (r.kind === 'archived' || r.kind === 'expired') return { title: obj.title, was };
  const now = byId(r.currentId ?? r.objectId)?.content ?? '';
  return !now.trim() || now.trim() === was.trim() ? undefined : { title: r.title, was, now };
}
