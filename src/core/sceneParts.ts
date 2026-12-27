/** small pieces every scene builder shares (a card's extract and badges) */

import type { ContextObject } from '../types';
import { isExpired, reachOf } from './effectiveContext';
import { foldLines, markdownExcerpt } from './markdownPlain';
import { withoutMarkers } from './thinkingMarkers';

export const cleanCardText = (s: string): string =>
  markdownExcerpt(withoutMarkers(s).replace(/\\[ \t]*(?=\r?\n|$)/g, ''));

export const noteCardLabel = (s: string, n = 80): string => {
  const first = cleanCardText(s).split('\n').find((l) => l.trim())?.trim() ?? '';
  return first.length > n ? `${first.slice(0, n)}…` : first;
};

export const extract = (s: string, n = 140) => {
  const t = foldLines(cleanCardText(s).split('\n')).replace(/\s+/g, ' ');
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

export const badges = (o: ContextObject, review: boolean, now: Date) => ({
  ...(review ? { review: true } : {}), ...(isExpired(o, now) ? { expired: true } : {}), ...(reachOf(o) === 'global' && o.reach === 'global' ? { global: true } : {}), ...(o.sample ? { sample: true } : {}),
});
