import type { Workspace } from '../types';

/**
 * Which space opens when the app starts (a reload, a new tab, the next day). The one she was last in on this device, if it is
 * still there; otherwise her own newest space, never the sample one: a tester who made «زندگی من» and reloaded used to land in
 * «قهوهٔ تخصصی آنلاین» (the sample is created first, so it was first in the list) and think her writing was gone.
 */
export function openingSpace(list: Workspace[], remembered?: string | null): string {
  const live = list.filter((w) => !w.archivedAt);
  if (remembered && live.some((w) => w.id === remembered)) return remembered;
  const own = live.filter((w) => !w.isDemo);
  return (own[own.length - 1] ?? live[0])?.id ?? '';
}
