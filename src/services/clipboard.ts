/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Copies text and says whether it really happened: the Clipboard API first, then the old selection-copy where the API is missing
 * or refused (an http address, an embedded view). «کپی شد» is shown only on `true`; on `false` the caller says it did not copy.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* refused: try the selection copy below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

/**
 * Copies a text that is still being made (a request to the server first). Safari on iPhone allows the clipboard only inside the
 * tap itself: a copy after `await fetch` is refused, and «کپی شد» used to show over an empty clipboard. The standard way through is
 * to hand the clipboard a promise of the text in the tap (`ClipboardItem` with a promise; Safari 13.1+, Chrome, Edge, Firefox 127+),
 * so the permission is taken now and the text arrives when ready. Where that is missing, the text is made and then copied as usual.
 * `true` only when it really copied; the made text is returned either way so the caller can show it.
 */
export async function copyWhenReady(make: () => Promise<string>): Promise<{ ok: boolean; text?: string }> {
  const made = make();
  const Item = (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
  if (Item && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new Item({ 'text/plain': made.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      return { ok: true, text: await made };
    } catch { /* refused or unsupported promise items: the plain copy below */ }
  }
  const text = await made; // a failure to make the text is the caller's error, not «not copied»
  return { ok: await copyText(text), text };
}
