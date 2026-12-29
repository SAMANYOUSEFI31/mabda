/**
 * Every wait of a browser scenario ends (docs/current/engineering/development.md). Playwright's own waits have a limit; a promise of
 * ours (an answer held back, an event that must come) has none, and one that never came once kept every guard after it from running
 * until CI gave up, with no name to look for. So the limit is here, once, around each guard and around the steps between two guards.
 */
const LIMIT = Number(process.env.GUARD_LIMIT || 120) * 1000; // the longest guard takes about 35 s in CI

/** `stuck(message)` is called when the steps BETWEEN guards never end: nothing after them can run, so the scenario says where and stops */
export function limits(stuck) {
  let running = 0, since = Date.now(), last = 'the start';
  const watch = setInterval(() => {
    if (running || Date.now() - since < LIMIT) return;
    clearInterval(watch); stuck(`the steps after «${last}» did not end in ${LIMIT / 1000} s`);
  }, 1000);
  watch.unref();
  return async (name, fn) => {
    let timer; running++;
    const over = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`did not end in ${LIMIT / 1000} s: it waits for something that never comes`)), LIMIT); });
    try { return await Promise.race([fn(), over]); } finally { clearTimeout(timer); running--; since = Date.now(); last = name; }
  };
}
