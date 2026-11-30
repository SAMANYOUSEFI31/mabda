/**
 * The code in what she pasted: the whole personal link (`…/#join=<code>`) or the code alone. For a device that cannot open the link
 * itself: an app added to an iPhone's home screen keeps its own sign-in apart from Safari and has no address bar, and a page opened
 * from Telegram's own browser into another browser arrives without its sign-in. Anything else (a plain web address, words) is none.
 */
export function inviteCodeFrom(text: string): string | undefined {
  const t = text.trim();
  const m = /#join=([^&\s]+)/.exec(t);
  if (m) { try { return decodeURIComponent(m[1]); } catch { return m[1]; } }
  return /^[^\s/#?]{8,200}$/.test(t) ? t : undefined;
}
