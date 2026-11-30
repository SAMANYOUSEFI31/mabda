import type { ContextChange } from '../types';

/** the record of one object, fresh from the server, in place of what the page held for it (the rest untouched, oldest first). Pure */
export function mergeChanges(all: ContextChange[], objectId: string, fresh: ContextChange[] | undefined): ContextChange[] {
  if (!fresh) return all;
  return [...all.filter((c) => c.objectId !== objectId), ...fresh].map((c, i) => [c, i] as const)
    .sort(([a, i], [b, j]) => a.at.localeCompare(b.at) || i - j).map(([c]) => c);
}
