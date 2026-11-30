/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { Tour, markTourDone, tourDue } from '../../ui';
import type { TourStep } from '../../ui';

/**
 * The first-visit walk (decisions.md §۴۸): four stops, one sentence each, in the order of the product's one loop — write it down
 * (افزودن → فکر), confirm it (حقیقت), use it (خروجی). Everything else («قدیمی», پیشنهاد, پیش‌نویس, ردپا) is taught where it first
 * shows up, not here (copy pass 2026-11-30). Shown once on this device; «گشت کوتاه» in the account menu shows it again.
 */
const navButton = (label: string) => () => {
  const all = document.querySelectorAll<HTMLElement>('nav[aria-label="بخش‌های اصلی نرم‌افزار"] button, nav[aria-label="منوی پایینی موبایل"] button');
  for (const b of all) {
    const r = b.getBoundingClientRect();
    if (r.width > 0 && ((b.getAttribute('aria-label') ?? '').startsWith(label) || (b.textContent ?? '').trim().startsWith(label))) return b;
  }
  return null;
};
const firstShown = (selector: string) => () => [...document.querySelectorAll(selector)].find((e) => e.getBoundingClientRect().width > 0) ?? null;

export const WELCOME_STEPS: TourStep[] = [
  { find: firstShown('[aria-keyshortcuts="N"], [data-testid="quick-capture-fab"]'), title: 'افزودن', body: 'هرچه به ذهنت رسید با «افزودن» بنویس؛ لازم نیست کامل یا درست باشد.' },
  { find: navButton('فکر'), title: 'فکر', body: 'چیزهایی که هنوز از آن‌ها مطمئن نیستی این‌جا می‌مانند: ایده، سؤال، فرض.' },
  { find: navButton('حقیقت'), title: 'حقیقت', body: 'هر فکری که مطمئن شدی، تأییدش کن تا حقیقت شود و این‌جا بیاید.' },
  { find: navButton('خروجی'), title: 'خروجی‌ها', body: 'از حقیقت‌هایت برای یک ابزار دیگر درخواست بساز و جوابش را این‌جا نگه دار.' },
];

export function WelcomeTour({ request }: { /** a number that changes when the person asks to see it again */ request: number }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (tourDue()) { const t = window.setTimeout(() => setOpen(true), 900); return () => window.clearTimeout(t); } return undefined; }, []);
  useEffect(() => { if (request) setOpen(true); }, [request]);
  return <Tour steps={WELCOME_STEPS} open={open} onClose={() => { markTourDone(); setOpen(false); }} />;
}
