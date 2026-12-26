import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMeta, mapAnswer, mapBlock, markWords, nodeByPath } from './answerMapping.ts';
import { contextTypeOf, isContextKind, parseByHeadings } from './answerParser.ts';
import type { ParsedBlock } from './answerParser.ts';
import type { ContextObject, TreeNode } from '../types';

const nodes = [{ id: 'offer', label: 'آفر' }, { id: 'price', label: 'قیمت', parentId: 'offer' }, { id: 'brand', label: 'برند' }, { id: 'price2', label: 'قیمت', parentId: 'brand' }] as unknown as TreeNode[];
const ob = (id: string, p: Partial<ContextObject> = {}) => ({ id, nodeId: 'price', status: 'Confirmed', type: 'Decision', title: id, content: `متن ${id}`, version: 3, ...p }) as unknown as ContextObject;
const blk = (md: string, title = 'عنوان', kind: ParsedBlock['kind'] = 'fact'): ParsedBlock => ({ id: 'b1', kind, title, markdown: md, method: 'headings' });
const objects = [ob('sub', { title: 'قیمت اشتراک ماهانه', content: 'اشتراک ماهانه چهار میلیون تومان است' }), ob('tone', { title: 'لحن برند', content: 'گرم و محترمانه', nodeId: 'brand' }), ob('pend', { title: 'ارسال رایگان', status: 'Proposed', content: 'ارسال بالای دو میلیون رایگان است' })];

test('نشانهٔ صریح: Ref و Section از متن جدا می‌شوند', () => {
  const m = extractMeta('Ref: sub@v3\nبخش: آفر / قیمت\nمتن اصلی\nخط دوم');
  assert.deepEqual([m.ref, m.place, m.body], ['sub@v3', 'آفر / قیمت', 'متن اصلی\nخط دوم']);
  assert.deepEqual(extractMeta('فقط متن'), { body: 'فقط متن' });
});

test('شناسه‌ای که زیرخط دارد و با ** یا ` قاب شده سالم می‌ماند', () => {
  assert.equal(extractMeta('Ref: `dm_day4@v1`\nمتن').ref, 'dm_day4@v1');
  assert.equal(extractMeta('Ref: **ctx_ab_cd@v2**\nمتن').ref, 'ctx_ab_cd@v2');
  const r = mapBlock(blk('Ref: dm_day4@v1\nمتن تازه'), { objects: [ob('dm_day4', { version: 1 })], nodes });
  assert.deepEqual([r.action, r.targetId, r.basis], ['update', 'dm_day4', 'explicit']);
});

test('مسیر بخش: مسیر کامل دقیق است؛ نام تکراری بدون مسیر حدس زده نمی‌شود', () => {
  assert.equal(nodeByPath(nodes, 'آفر/قیمت')?.id, 'price');
  assert.equal(nodeByPath(nodes, 'برند › قیمت')?.id, 'price2');
  assert.equal(nodeByPath(nodes, 'قیمت'), undefined, 'two sections are called «قیمت»');
  assert.equal(nodeByPath(nodes, 'برند')?.id, 'brand');
});

test('شناسهٔ صریح و متن فرق دارد ← به‌روزرسانی؛ متن همان ← تکراری', () => {
  const up = mapBlock(blk('Ref: sub@v3\nاشتراک ماهانه شش میلیون تومان است', 'قیمت اشتراک'), { objects, nodes });
  assert.deepEqual([up.action, up.targetId, up.basis, up.nodeId], ['update', 'sub', 'explicit', 'price']);
  const dup = mapBlock(blk('Ref: sub@v3\nاشتراک ماهانه چهار میلیون تومان است'), { objects, nodes });
  assert.deepEqual([dup.action, dup.targetId], ['duplicate', 'sub']);
});

test('شناسهٔ قدیمی (نسخهٔ قبلی): هنوز به‌روزرسانی است ولی هشدار می‌دهد', () => {
  const r = mapBlock(blk('Ref: sub@v1\nمتن تازه'), { objects, nodes });
  assert.equal(r.action, 'update');
  assert.equal(r.staleRef, true);
  assert.match(r.reason, /نسخهٔ 1|نسخهٔ ۱|نسخهٔ 1/);
});

test('شناسهٔ ناموجود: گفته می‌شود و به شباهت می‌رسد، نه حدس کور', () => {
  const r = mapBlock(blk('Ref: ghost@v1\nلحن ما گرم و دوستانه است', 'لحن برند'), { objects, nodes });
  assert.match(r.reason, /ghost/);
  assert.equal(r.targetId, 'tone');
  assert.equal(r.basis, 'similar');
});

test('شباهت بدون نشانه: «به‌روزرسانی» فقط وقتی اثبات‌شدنی است (جای تک‌مقداری؛ همان جمله با عدد دیگر نه، §۷۳)؛ عنوان یکسان به‌تنهایی فقط «شبیه»', () => {
  const priced = [ob('p4', { title: 'قیمت اشتراک ماهانه', content: 'ماهی ۴ میلیون تومان' })];
  assert.deepEqual(['new', 'p4'], ((m) => [m.action, m.targetId])(mapBlock(blk('ماهی ۷ میلیون تومان', 'قیمت اشتراک ماهانه'), { objects: priced, nodes })), 'named, «به‌روزرسانی» one choice away');
  const slot = [ob('aud', { title: 'مخاطب اصلی', content: 'فریلنسرها', slotKey: 'audience' })];
  assert.equal(mapBlock(blk('مدیران کسب‌وکارهای کوچک', 'مخاطب اصلی'), { objects: slot, nodes }).action, 'update', 'a template slot holds one value');
  // the same generic title over two different things (bench B4 / meaning audit: 4 of 6 were wrong): named, never the default
  const generic = [ob('d1', { title: 'تخفیف', content: '۱۰٪ برای دانشجوها' })];
  const g = mapBlock(blk('۲۰٪ برای خرید عمده', 'تخفیف'), { objects: generic, nodes });
  assert.deepEqual([g.action, g.targetId], ['new', 'd1']);
  // the same text under ANOTHER title is not certainly the same item («ساعت کاری دفتر تهران / شیراز: از ۹ تا ۵»): it stays «تازه»
  // and names the look-alike, «تکراری» one choice away (bench B4)
  const other = mapBlock(blk('اشتراک ماهانه چهار میلیون تومان است', 'چیز دیگر'), { objects, nodes });
  assert.equal(other.action, 'new');
  assert.ok(other.targetId, 'the look-alike is named');
  assert.equal(mapBlock(blk('اشتراک ماهانه چهار میلیون تومان است', 'اشتراک ماهانه چهار میلیون تومان است'), { objects, nodes }).action, 'duplicate');
  // «ارسال رایگان برای همه» is not the pending «ارسال بالای دو میلیون رایگان است»: before, the shared title skipped it as a copy
  const p = mapBlock(blk('ارسال رایگان برای همه', 'ارسال رایگان'), { objects, nodes });
  assert.deepEqual([p.action, p.targetId], ['new', 'pend']);
  const pend2 = [ob('pp', { title: 'هزینهٔ ارسال', status: 'Proposed', content: '۵۰ هزار تومان' })];
  assert.deepEqual(((m) => [m.action, m.targetId])(mapBlock(blk('۸۰ هزار تومان', 'هزینهٔ ارسال'), { objects: pend2, nodes })), ['new', 'pp'], 'another number is not a copy of the pending one: named, never skipped');
});

test('دامنه: با بسته فقط داخل دانش همان بسته می‌گردد', () => {
  const b = blk('گرم و محترمانه بنویس', 'لحن برند');
  assert.equal(mapBlock(b, { objects, nodes, pack: [{ id: 'sub', version: 3 }] }).action, 'new', 'tone is not in the pack');
  assert.equal(mapBlock(b, { objects, nodes, pack: [{ id: 'tone', version: 3 }] }).targetId, 'tone');
});

test('مورد تازه: بخش از Section؛ موارد مشابه فقط بخشی را پیشنهاد می‌کنند (فیلد خالی می‌ماند)؛ وگرنه هیچ', () => {
  assert.deepEqual([mapBlock(blk('Section: برند\nچیزی کاملاً نامربوط به همه', 'ایدهٔ نو'), { objects, nodes }).nodeId], ['brand']);
  const sim = mapBlock(blk('لحن برند در شبکه‌های اجتماعی هم همین باشد', 'شبکه‌ها'), { objects, nodes });
  assert.equal(sim.action, 'new');
  assert.deepEqual([sim.nodeId, sim.hintNodeId, sim.basis], ['', 'brand', 'similar'], 'an item named in the text is a one-tap hint, never a choice (gate 3)');
  assert.equal(mapBlock(blk('گرم بودن لحن در شبکه‌های اجتماعی مهم است', 'لحن در شبکه'), { objects, nodes }).hintNodeId, undefined, 'one shared word names nothing (§۱۱۲)');
  const none = mapBlock(blk('کاملاً بی‌ربط qwerty', 'zzz'), { objects, nodes });
  assert.deepEqual([none.action, none.nodeId, none.basis], ['new', '', 'none']);
});

test('بلوک غیردانش نادیده؛ جایگزین‌شده به سر زنجیره می‌رود؛ پاسخ بدون ساختار = هیچ نگاشتی', () => {
  assert.equal(mapBlock(blk('متن', 'پاسخ', 'asset'), { objects, nodes }).action, 'ignore');
  const chain = [ob('old', { status: 'Superseded', supersededById: 'newer', content: 'قدیمی' }), ob('newer', { content: 'جدید' })];
  const r = mapBlock(blk('Ref: old@v1\nمتن تازه‌تر'), { objects: chain, nodes });
  assert.deepEqual([r.action, r.targetId], ['update', 'newer']);
  assert.equal(parseByHeadings('فقط یک پاراگراف بدون سرتیتر'), null, 'no structure → the caller keeps one raw block, nothing is mapped');
});

test('mapAnswer یک نگاشت برای هر بلوک می‌سازد و Postel: ی/ك/ارقام فرق نمی‌کنند', () => {
  const blocks = parseByHeadings('## Fact: قیمت اشتراک ماهانه\nRef: sub@v3\nاشتراك ماهانه ۴ ميليون تومان است\n\n## Fact: تازه\nچیز تازه')!;
  const m = mapAnswer(blocks, { objects: [ob('sub', { title: 'قیمت اشتراک ماهانه', content: 'اشتراک ماهانه 4 میلیون تومان است' })], nodes });
  assert.equal(m.size, 2);
  assert.equal([...m.values()][0].action, 'duplicate');
});

test('the product word «خط قرمز» (and «قید») is read as a red line heading, like Constraint (LOGIC-07)', () => {
  for (const h of ['## خط قرمز: تخفیف نمی‌دهیم', '## خط‌قرمز: تخفیف نمی‌دهیم', '## قید: تخفیف نمی‌دهیم']) {
    const blocks = parseByHeadings(`${h}\nهیچ تخفیفی در کار نیست.`);
    assert.equal(blocks?.[0]?.kind, 'constraint', h);
    assert.equal(blocks?.[0]?.title, 'تخفیف نمی‌دهیم');
  }
});

test('سؤالِ پاسخ یک فکر است، نه دانش: بخشش را مثل دانش تازه پیدا می‌کنیم (گفته‌شده، شبیه، هیچ)؛ پاراگراف فقط پیشنهاد جا می‌گیرد', () => {
  const named = mapBlock(blk('بخش: برند\nلحن را برای جوان‌ترها عوض کنیم؟', 'لحن', 'question'), { objects, nodes });
  assert.deepEqual([named.action, named.nodeId, named.basis], ['new', 'brand', 'explicit']);
  const near = mapBlock(blk('اشتراک ماهانه را گران‌تر کنیم؟', 'قیمت اشتراک ماهانه', 'question'), { objects, nodes });
  assert.deepEqual([near.action, near.nodeId, near.hintNodeId, near.basis], ['new', '', 'price', 'similar']);
  const none = mapBlock(blk('هوا فردا چطور است؟', 'هوا', 'question'), { objects, nodes });
  assert.deepEqual([none.action, none.nodeId, none.basis], ['new', '', 'none']);
  const para = mapBlock(blk('قیمت اشتراک ماهانه را باید بازبینی کرد', 'متن', 'paragraph'), { objects, nodes });
  assert.deepEqual([para.action, para.nodeId, para.hintNodeId], ['ignore', '', 'price'], 'a paragraph is not saved unless she asks; its section is offered if she does');
  assert.equal(mapBlock(blk('خروجی', 'خروجی', 'asset'), { objects, nodes }).action, 'ignore');
});

test('بخشی که پاسخ نام برده و نیست: ساختنش پیشنهاد می‌شود، زیر والدی که پیدا شد', () => {
  const r = mapBlock(blk('بخش: آفر / قیمت ویژه\nقیمت ویژهٔ نوروز ده درصد کمتر است', 'تخفیف نوروز'), { objects, nodes });
  assert.deepEqual([r.action, r.nodeId, r.newSection], ['new', '', { label: 'قیمت ویژه', parentId: 'offer' }]);
  const q = mapBlock(blk('بخش: سفر\nبه کجا برویم؟', 'مقصد', 'question'), { objects, nodes });
  assert.deepEqual([q.action, q.newSection], ['new', { label: 'سفر' }]);
  assert.equal(mapBlock(blk('بخش: برند\nلحن گرم', 'لحن'), { objects, nodes }).newSection, undefined, 'an existing section is not made again');
});

// — the thoughts side of an answer (فرض، ایده، تصمیم باز، سؤال) —
import { extractRejected } from './answerMapping.ts';
import type { Thought } from '../types';

const th = (id: string, kind: Thought['kind'], text: string, nodeId = 'price', status: Thought['status'] = 'open') => ({ id, kind, text, nodeId, status });

test('سرتیترهای فکر: فرض، ایده، تصمیم باز (فارسی و انگلیسی)، و «تصمیم» هنوز تصمیم است', () => {
  const md = '## فرض: الف\nx\n## Idea: ب\ny\n## تصمیم باز: ج\nz\n## Open decision: د\nw\n## تصمیم: ه\nv\n## Assumption: و\nu\n## تصمیم‌باز: ز\nt';
  assert.deepEqual(parseByHeadings(md)!.map((b) => b.kind), ['assumption', 'idea', 'open_decision', 'open_decision', 'decision', 'assumption', 'open_decision']);
});

test('فرض و ایده به «فکر» می‌روند، نه پیشنهاد حقیقت', () => {
  const m = mapBlock(blk('بخش: آفر / قیمت\nمشتری سالانه می‌خرد', 'سالانه', 'assumption'), { objects, nodes });
  assert.deepEqual([m.action, m.nodeId, m.targetId], ['new', 'price', undefined]);
});

test('تکرار در فکرهای باز: همان فکر دوباره نوشته نمی‌شود؛ فکر حل‌شده تکرار حساب نمی‌شود', () => {
  const thoughts = [th('t1', 'question', 'قیمت اشتراک سه‌ماهه چقدر باشد؟'), th('t2', 'idea', 'بستهٔ هدیهٔ عید', 'brand', 'resolved')];
  const dup = mapBlock(blk('قیمت اشتراک سه‌ماهه چقدر باشد؟', 'قیمت سه‌ماهه', 'question'), { objects, nodes, thoughts });
  assert.deepEqual([dup.action, dup.thoughtId, dup.nodeId], ['duplicate', 't1', 'price']);
  const again = mapBlock(blk('بستهٔ هدیهٔ عید', 'هدیه', 'idea'), { objects, nodes, thoughts });
  assert.equal(again.action, 'new');
});

test('فکر پاسخِ درخواستی که از فکرها ساخته شد از همان‌ها مشتق می‌شود و در بخششان می‌نشیند', () => {
  const thoughts = [th('t1', 'question', 'کانال اصلی جذب چیست؟', 'brand')];
  const m = mapBlock(blk('اینستاگرام را با تبلیغ همکار امتحان کنیم', 'تبلیغ همکار', 'idea'), { objects, nodes, thoughts, fromThoughts: ['t1', 'gone'] });
  assert.deepEqual([m.action, m.parentIds, m.nodeId], ['new', ['t1'], 'brand']);
  const named = mapBlock(blk('Ref: t1\nتبلیغ همکار', 'تبلیغ', 'idea'), { objects, nodes, thoughts });
  assert.deepEqual([named.parentIds, named.basis], [['t1'], 'explicit']);
});

test('دانشی که پاسخ صریحاً جواب یک فکر می‌گوید، آن فکر را می‌بندد (روشن)؛ فرض هرگز', () => {
  const thoughts = [th('t_od', 'open_decision', 'کانال فروش کارگاه چه باشد؟', 'brand'), th('t_as', 'assumption', 'مشتری سالانه می‌خرد'), th('t_q', 'question', 'مخاطب کیست؟')];
  const d = mapBlock(blk('Ref: t_od\nاینستاگرام', 'کانال فروش: اینستاگرام', 'decision'), { objects, nodes, thoughts });
  assert.deepEqual([d.action, d.thoughtId, d.closesThought, d.nodeId, d.basis], ['new', 't_od', true, 'brand', 'explicit']);
  // a fact cannot close an open decision (only a decision can)
  const f = mapBlock(blk('Ref: t_od\nاینستاگرام', 'اینستاگرام', 'fact'), { objects, nodes, thoughts });
  assert.equal(f.thoughtId, undefined);
  assert.ok(!f.reason.includes('در این فضا نیست'), 'a thought id is not «an unknown id»');
  const a = mapBlock(blk('Ref: t_as\nبله سالانه می‌خرند', 'سالانه', 'fact'), { objects, nodes, thoughts });
  assert.deepEqual([a.action, a.thoughtId, a.closesThought], ['ignore', 't_as', undefined]);
  assert.ok(a.reason.includes('درست بود'));
});

test('بدون نشانهٔ صریح: نزدیک‌ترین فکرِ درخواست پیشنهاد می‌شود ولی خاموش', () => {
  const thoughts = [th('t_od', 'open_decision', 'کانال فروش کارگاه چه باشد؟', 'brand'), th('t_q', 'question', 'لحن پیام‌ها چه باشد؟', 'brand')];
  const d = mapBlock(blk('فروش کارگاه از اینستاگرام', 'کانال فروش کارگاه', 'decision'), { objects, nodes, thoughts, fromThoughts: ['t_od', 't_q'] });
  assert.deepEqual([d.action, d.thoughtId, d.closesThought], ['new', 't_od', false]);
  const none = mapBlock(blk('ارسال با پست پیشتاز', 'ارسال', 'decision'), { objects, nodes, thoughts });
  assert.equal(none.thoughtId, undefined, 'nothing similar, no marker: no thought');
  // «the only thought that fits» is no evidence (§۱۱۲): a fact of the answer is not an answer to her idea because she sent one idea
  const idea = [th('t_i', 'idea', 'شاید برای زعفران بسته‌بندی کوچک بزنیم')];
  assert.equal(mapBlock(blk('برداشت از نیمهٔ آبان شروع می‌شود.', 'برداشت', 'fact'), { objects, nodes, thoughts: idea, fromThoughts: ['t_i'] }).thoughtId, undefined);
});

test('گزینه‌های ردشدهٔ تصمیم از متن جدا و در پرونده نگه داشته می‌شوند', () => {
  const r = extractRejected('اینستاگرام را می‌گیریم.\nRejected: سایت — هزینهٔ ساخت بالاست\n- ردشده: «فروش حضوری»: وقت نداریم\nRejected: تلگرام');
  assert.equal(r.body, 'اینستاگرام را می‌گیریم.');
  assert.deepEqual(r.rejected, [{ title: 'سایت', reason: 'هزینهٔ ساخت بالاست' }, { title: 'فروش حضوری', reason: 'وقت نداریم' }, { title: 'تلگرام', reason: '' }]);
  const m = mapBlock(blk('Rejected: سایت — گران\nکانال اینستاگرام است', 'کانال', 'decision'), { objects, nodes });
  assert.deepEqual([m.body, m.rejected], ['کانال اینستاگرام است', [{ title: 'سایت', reason: 'گران' }]]);
  assert.equal(mapBlock(blk('Rejected: x — y\nمتن', 'ف', 'fact'), { objects, nodes }).rejected, undefined, 'only a decision keeps options');
});

test('a default that acts needs certainty: a look-alike is named, never skipped or replaced (precision rule, 2026-11-30)', () => {
  const offices = [ob('teh', { title: 'ساعت کاری دفتر تهران', content: 'دفتر تهران از ۹ تا ۵ باز است', type: 'Fact' }), ob('bud', { title: 'بودجهٔ کمپین', content: 'بودجهٔ کمپین بازاریابی پاییز ۲۰ میلیون تومان است', type: 'Fact' })];
  const shiraz = mapBlock(blk('دفتر شیراز از ۹ تا ۵ باز است', 'ساعت کاری دفتر شیراز'), { objects: offices, nodes });
  assert.deepEqual([shiraz.action, shiraz.targetId], ['new', 'teh'], 'another office is new knowledge; the look-alike is one choice away');
  assert.deepEqual(shiraz.alike, { words: ['ساعت', 'کاری', 'دفتر'] }, 'the likeness is said by its evidence: the shared title words');
  assert.doesNotMatch(shiraz.reason, /شبیه|ساعت کاری دفتر تهران/, 'once, on its own line, not inside the reason');
  assert.deepEqual(markWords('ساعت کاری دفتر تهران', shiraz.alike && 'words' in shiraz.alike ? shiraz.alike.words : []).filter((w) => w.shared).map((w) => w.text), ['ساعت', 'کاری', 'دفتر']);
  const more = mapBlock(blk('بودجهٔ کمپین بازاریابی پاییز ۳۰ میلیون تومان است', 'بودجه'), { objects: offices, nodes });
  assert.equal(more.action, 'new', 'another number is not a copy');
  const same = mapBlock(blk('بودجهٔ کمپین بازاریابی پاییز، ۲۰ میلیون تومان است.', 'بودجه'), { objects: offices, nodes });
  assert.equal(same.action, 'duplicate', 'the same words are');
  const thoughts = [th('t1', 'question', 'قیمت بستهٔ پایه را ۲۰۰ هزار تومان کنیم؟')];
  assert.equal(mapBlock(blk('قیمت بستهٔ ویژه را ۲۰۰ هزار تومان کنیم؟', 'ویژه', 'question'), { objects, nodes, thoughts }).action, 'new');
});

test('five kinds: «مشاهده» and «اصل» are read from an explicit heading, in both languages, and from nothing else', () => {
  const kinds = (md: string) => parseByHeadings(md)?.map((b) => b.kind) ?? null;
  assert.deepEqual(kinds('## Observation: الف\nمتن\n## Principle: ب\nمتن'), ['observation', 'principle']);
  assert.deepEqual(kinds('## مشاهده: الف\nمتن\n## اصل: ب\nمتن'), ['observation', 'principle']);
  for (const md of ['## مشاهدات هفته\nمتن', '## اصل ماجرا\nمتن', '## اصل‌های طراحی\nمتن', '## Principles of design\nمتن', 'اصل حرفش این بود که مشاهده کردیم فروش افتاد.']) assert.equal(kinds(md), null, md);
  assert.deepEqual(['observation', 'principle'].map((k) => contextTypeOf(k as 'observation')), ['Observation', 'Principle']);
  assert.ok(isContextKind('observation') && isContextKind('principle'));
});

test('§۱۱۲: a section is offered only by a name standing in the text, and the sentence quotes that name as she wrote it', () => {
  const tree = [{ id: 'h', label: 'سلامت' }, { id: 'm', label: 'مالی شخصی' }, { id: 'e', label: 'مدرسه' }] as unknown as TreeNode[];
  const mine = [
    ob('a', { title: 'قرص آهن', content: 'روزی یک قرص آهن بعد از ناهار', nodeId: 'h' }),
    ob('b', { title: 'قسط ماشین', content: 'هر ماه ۱۵ام ۸ میلیون', nodeId: 'm' }),
    ob('c', { title: 'مدرسهٔ آرتین', content: 'ساعت ۷ و نیم شروع می‌شود', nodeId: 'e' }),
  ];
  for (const kind of ['fact', 'idea'] as const) {
    const at = (t: string) => mapBlock(blk(t, t, kind), { objects: mine, nodes: tree });
    // everyday words («ساعت»، «ماه»، «شروع») are in every text: they name nothing
    for (const t of ['جلسه ساعت ۷ شروع می‌شود', 'ماشین را هر ماه ببرم کارواش', 'یک قرص بعد از ناهار']) assert.equal(at(t).hintNodeId, undefined, t);
    const iron = at('قرص آهن را با چای نخورم');
    assert.equal(iron.hintNodeId, 'h');
    assert.equal(iron.reason, 'بخش را خودت انتخاب کن؛ «قرص آهن» در متن آمده و جایش بخش «سلامت» است.');
    // one ordinary word standing in the text proves nothing; the text has to point at it, or a second name of the section agree
    for (const t of ['برنامهٔ سلامت امسال', 'سلامت باشید', 'تا سلامت شوم، صبر می‌کنم']) assert.equal(at(t).hintNodeId, undefined, t);
    for (const t of ['سلامت: نوبت دکتر را عقب انداختم', 'این را در بخش سلامت بگذار', '## سلامت\nهر شش ماه آزمایش خون']) assert.equal(at(t).reason, 'بخش را خودت انتخاب کن؛ نام بخش «سلامت» در متن آمده.', t);
    const pair = mapBlock(blk('سلامت و متفورمین', 'x', kind), { objects: [...mine, ob('d', { title: 'متفورمین', content: 'روزی دو تا', nodeId: 'h' })], nodes: tree });
    assert.equal(pair.reason, 'بخش را خودت انتخاب کن؛ «سلامت» و «متفورمین» در متن آمده‌اند و هر دو نشانهٔ بخش «سلامت»‌اند.');
    // two names of the same length: both, each with its own evidence; never «هم به همان اندازه»
    const two = at('قسط ماشین و قرص آهن یادم نرود');
    assert.deepEqual([two.hintNodeId, two.altNodeId].sort(), ['h', 'm']);
    assert.doesNotMatch(two.reason, /اندازه|دانش/);
  }
});
