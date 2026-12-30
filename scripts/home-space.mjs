/**
 * A space whose «منتظر تو» holds what a test or a picture of «خانه» asks for (docs/decisions §۱۸۲): every kind the queue can hold, a chain and
 * a concurrent decision among the suggestions, several numbers whose day came. Made through the same routes the app writes with, on a
 * server that is already up; used by scenario-guards.mjs and home-screens.mjs, so both look at the same thing.
 */
const day = (back) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);

/** `few`: 3 plain suggestions · `mid`: every kind, 18 in all · `many`: the same and a large import on top · `none`: a basis with nothing to ask */
export async function homeSpace(base, wid, name, size) {
  const api = async (method, path, body) => {
    const r = await fetch(`${base}/api/workspaces/${wid}${path}`, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
    return r.json();
  };
  await api('PUT', '', { id: wid, name, slug: wid.replace(/_/g, '-'), description: '', purpose: 'work', startTemplate: 'work', enabledSpecIds: [], todayChatCount: 0, createdAt: new Date().toISOString() });
  const section = async (label) => (await api('POST', '/nodes', { label })).node.id;
  const sales = await section('فروش آنلاین'), team = await section('تیم و کارها'), money = await section('پول');
  const put = async (o) => (await api('POST', '/objects', { type: 'Fact', status: 'Confirmed', provenance: 'User Input', ...o })).object;
  const ask = (title, content, nodeId, more = {}) => put({ type: 'Decision', status: 'Proposed', provenance: 'Imported', title, content, nodeId, source: { kind: 'paste', at: new Date().toISOString() }, ...more });
  const thought = async (text, nodeId) => { await api('POST', '/notes', { nodeId, content: text }); return (await api('GET', '/state')).thoughts.find((t) => text.includes(t.text)); };
  const ids = {};

  await put({ title: 'محل کار', content: 'کارگاه در خیابان کارگر شمالی است.', nodeId: team });
  await put({ title: 'روزهای ارسال', content: 'شنبه، دوشنبه و چهارشنبه بسته‌ها را می‌فرستیم.', nodeId: sales });
  if (size === 'none') return { api, ids, sections: { sales, team, money } };

  if (size === 'few') {
    for (const [t, c, n] of [['ساعت پاسخ‌گویی', 'پیام مشتری‌ها از ۹ تا ۱۸ جواب داده می‌شود.', sales], ['جلسهٔ هفتگی', 'هر یکشنبه نیم ساعت کارهای هفته را مرور می‌کنیم.', team], ['مرز خرید مواد', 'خرید مواد در هر ماه از ۴۰ میلیون تومان بیشتر نشود.', money]]) await ask(t, c, n);
    return { api, ids, sections: { sales, team, money } };
  }

  // 1 · two that disagree
  await put({ type: 'Constraint', title: 'تخفیف', content: 'تخفیف نداریم.', nodeId: sales });
  await put({ type: 'Decision', title: 'کمپین پاییز', content: '۲۰٪ تخفیف داریم.', nodeId: sales });
  // 2 · a day that came: a truth past its date, a decision that asks how it went, a thought to look at again, four numbers
  await put({ title: 'قرارداد پست', content: 'هر بسته تا دو کیلو ۶۵ هزار تومان است.', nodeId: sales, validUntil: day(12) });
  ids.outcome = (await put({ type: 'Decision', title: 'بسته‌بندی کاغذی', content: 'همهٔ بسته‌ها کاغذی‌اند.', nodeId: sales, record: { reviewOn: day(20), expectation: 'شکایت از بسته‌بندی کم شود.' } })).id;
  // work left undone: a thought whose session holds a text
  const left = await thought('- [سؤال] برای نوروز چه بسته‌ای بفروشیم؟', sales);
  await api('PUT', `/thoughts/${left.id}/session`, { session: { sources: [], draft: 'سه بسته، هر کدام با یک کارت تشکر.' }, seen: null });
  ids.session = left.id;
  const due = await thought('- [ایده] پنج‌شنبه‌ها فروش حضوری داشته باشیم', team);
  await api('POST', `/thoughts/${due.id}/working`, { reviewBy: day(3) });
  ids.numbers = [];
  for (const [i, [t, unit, v]] of [['سفارش هفتگی', 'سفارش', 42], ['بازدید سایت', 'بازدید', 1350], ['مرجوعی', 'بسته', 3], ['موجودی کاغذ', 'برگ', 800]].entries()) {
    const o = await put({ title: t, content: `${t} را هفته‌ای یک بار نگاه می‌کنیم.`, nodeId: i < 2 ? sales : team });
    const m = (await api('POST', '/metrics', { name: t, unit, direction: 'up', objectId: o.id, cadence: 'week' })).metric;
    await api('POST', '/measurements/batch', { entries: [{ metricId: m.id, value: v }], at: day(9 + i * 5) });
    ids.numbers.push(m.id);
  }
  // 3 · something under them changed: an item, and an output
  const base1 = await put({ title: 'مشتری اصلی', content: 'کافه‌های کوچک تهران.', nodeId: sales });
  await put({ type: 'Decision', title: 'کانال فروش', content: 'فروش از راه مراجعهٔ حضوری به کافه‌ها.', nodeId: sales, dependsOn: [base1.id] });
  const hours = await put({ title: 'زمان تحویل', content: 'سفارش سه‌روزه می‌رسد.', nodeId: sales });
  await api('PUT', `/deliverables/out_${wid}`, { id: `out_${wid}`, workspaceId: wid, workstreamId: '', deliverableId: '', title: 'معرفی کوتاه برای کافه‌ها', content: 'سفارش شما سه‌روزه می‌رسد و هر هفته سر می‌زنیم.', executionMode: 'balanced', usedContext: [{ id: hours.id, version: 1 }], rebuildCount: 0, createdAt: new Date().toISOString() });
  await new Promise((r) => setTimeout(r, 30));
  await api('PATCH', `/objects/${base1.id}`, { content: 'کافه‌های کوچک تهران و کرج.' });
  await api('PATCH', `/objects/${hours.id}`, { content: 'سفارش دوروزه می‌رسد.' });
  // 4 · the rest: a rewrite, a chain, a decision made of two, plain ones, a number on nothing
  const rent = await put({ title: 'اجارهٔ کارگاه', content: 'ماهی ۲۵ میلیون تومان.', nodeId: money });
  const first = await ask('بودجهٔ سه ماه', 'برای زمستان ۹۰ میلیون تومان کنار می‌گذاریم.', money);
  const second = await ask('نیروی تازه', 'یک نفر نیمه‌وقت برای بسته‌بندی می‌گیریم.', team, { dependsOn: [first.id] });
  await ask('شیفت عصر', 'عصرها هم بسته‌بندی داریم.', team, { dependsOn: [second.id] });
  const a = await ask('ارسال رایگان', 'بالای یک میلیون تومان ارسال رایگان است.', sales);
  const b = await ask('حداقل سفارش', 'کمتر از سیصد هزار تومان سفارش نمی‌گیریم.', sales, { dependsOn: [a.id] });
  await api('PUT', `/objects/${a.id}/dependencies`, { dependsOn: [b.id] });
  await ask('رنگ بسته', ['بستهٔ زمستان سرمه‌ای است.', ...['جعبه', 'روبان', 'کارت', 'برچسب', 'کاغذ داخل', 'چسب', 'مهر روی در', 'نامهٔ تشکر', 'کیسهٔ خرید', 'جعبهٔ هدیه'].map((x) => `- ${x} سرمه‌ای باشد و نشان کارگاه رویش سفید چاپ شود.`)].join('\n'), sales);
  await api('PATCH', `/objects/${rent.id}`, { asDraft: true, title: rent.title, content: 'از دی ماهی ۳۰ میلیون تومان.', reason: 'قرارداد تازه' });
  await api('POST', '/metrics', { name: 'دنبال‌کننده', unit: 'نفر', direction: 'up' });
  Object.assign(ids, { chain: [first.id, second.id], unit: [a.id, b.id] });
  if (size === 'many') {
    const about = ['نشانی فرستنده', 'مهلت بازگشت', 'هدیهٔ سفارش اول', 'خرید چسب', 'عکس محصول', 'پاسخ به نظرها', 'روز تعطیل', 'کارت تشکر', 'انبار کوچک', 'فاکتور رسمی', 'بیمهٔ بسته', 'سفارش تلفنی'];
    for (let i = 0; i < 48; i++) await ask(`${about[i % 12]}${i < 12 ? '' : ` (${['', 'کافه‌ها', 'کرج', 'نوروز'][Math.floor(i / 12)]})`}`, 'این را برای زمستان همین‌طور نگه می‌داریم و آخر فصل دوباره نگاه می‌کنیم.', [sales, team, money][i % 3], { type: i % 3 ? 'Fact' : 'Decision' });
  }
  return { api, ids, sections: { sales, team, money } };
}
