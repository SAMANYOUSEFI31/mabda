/**
 * Sending a one-time code by SMS: the only way to prove a phone number belongs to the person typing it.
 *
 * Off unless the deploy sets a provider (docs/current/operations/deploy.md → «ورود با شماره و رمز»). Without it, sign-up still works with a phone
 * number and a password, but the number is not proven and a forgotten password goes through the owner (a fresh sign-in link).
 * With it: a new account proves its number first, and «فراموشی رمز» works by itself.
 *
 * Provider: Kavenegar's «verify/lookup» (a template approved in the Kavenegar panel; the code is its %token). Other Iranian providers
 * fit the same `SmsSender` shape. Only Iranian mobile numbers (+989…) are sent to: an international SMS costs many times more and is
 * the usual target of «SMS pumping» fraud.
 */

export interface SmsSender {
  /** sends `code` to an Iranian mobile (`+989…`); throws when the provider refused or did not answer */
  sendCode(e164: string, code: string): Promise<void>;
}

export function kavenegarSender(opts: { apiKey: string; template: string; fetch?: typeof fetch }): SmsSender {
  const f = opts.fetch ?? fetch;
  return {
    async sendCode(e164, code) {
      const receptor = e164.replace(/^\+98/, '0');
      const url = `https://api.kavenegar.com/v1/${encodeURIComponent(opts.apiKey)}/verify/lookup.json`;
      const body = new URLSearchParams({ receptor, token: code, template: opts.template });
      const r = await f(url, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000) });
      const j = await r.json().catch(() => ({})) as { return?: { status?: number } };
      if (!r.ok || j.return?.status !== 200) throw new Error(`kavenegar ${r.status} ${j.return?.status ?? ''}`.trim());
    },
  };
}

/** the provider the deploy chose, or none (SMS off) */
export function smsFromEnv(env: NodeJS.ProcessEnv): SmsSender | undefined {
  const key = env.KAVENEGAR_API_KEY?.trim();
  const template = env.KAVENEGAR_TEMPLATE?.trim();
  return key && template ? kavenegarSender({ apiKey: key, template }) : undefined;
}
