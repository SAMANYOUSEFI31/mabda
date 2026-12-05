/** small pieces every scene builder shares (a card's extract and badges) */

import type { ContextObject } from '../types';
import { isExpired, reachOf } from './effectiveContext';
import { markdownPlain } from './markdownPlain';

const MARKER_LINE_RE = /^\s*(?:[-*•]\s*)?\[(?:ایده|سؤال|سوال|فرض|تصمیم\s*باز|idea|question|assumption|open\s*decision)\]\s*[:：\-–—]?\s*/gim;

export const cleanCardText = (s: string): string =>
  markdownPlain(s.replace(MARKER_LINE_RE, '').replace(/\\[ \t]*(?=\r?\n|$)/g, ''));

export const noteCardLabel = (s: string, n = 80): string => {
  const first = cleanCardText(s).split('\n').find((l) => l.trim())?.trim() ?? '';
  return first.length > n ? `${first.slice(0, n)}…` : first;
};

export const extract = (s: string, n = 140) => {
  const t = cleanCardText(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

export const badges = (o: ContextObject, review: boolean, now: Date) => ({
  ...(review ? { review: true } : {}), ...(isExpired(o, now) ? { expired: true } : {}), ...(reachOf(o) === 'global' && o.reach === 'global' ? { global: true } : {}), ...(o.sample ? { sample: true } : {}),
});
