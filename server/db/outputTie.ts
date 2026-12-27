/**
 * An item taken out of an output is what the output goes by from then on (decisions §۱۱۶): written with the item and taken back with it.
 */
import type { ContextObject } from '../../src/types/index.ts';
import type { Repo, Scope } from './repo.ts';
import { goingBy, notGoingBy } from '../../src/core/outputTaken.ts';

export function tieToOutput(repo: Repo, s: Scope, o: ContextObject): void {
  const d = o.source?.kind === 'asset' && o.source.outputId && o.status === 'Confirmed' ? repo.getDeliverable(s, o.source.outputId) : undefined;
  if (d) repo.saveDeliverable(s, { ...goingBy(d, o, o.createdAt), updatedAt: new Date().toISOString() });
}

export function untieFromOutput(repo: Repo, s: Scope, o: ContextObject): void {
  const d = o.source?.kind === 'asset' && o.source.outputId ? repo.getDeliverable(s, o.source.outputId) : undefined;
  if (!d) return;
  if (d.usedContext?.some((u) => u.id === o.id && u.takenAt)) repo.saveDeliverable(s, { ...notGoingBy(d, o.id), updatedAt: new Date().toISOString() });
  // the text it was taken from may be an earlier one by now (§۱۱۷): brought back, it must not point at an item that was taken back
  repo.untieTextVersions(s, d.id, o.id);
}
