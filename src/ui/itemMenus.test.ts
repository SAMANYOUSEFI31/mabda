/**
 * The «⋯» of an item is never written by hand (docs/decisions §۱۲۶): its rows come from core/itemActions.ts through
 * components/shared/itemMenu.ts. This reads every menu of the app. One that is not built from the source is a menu of a page, a
 * list to go by, or a set of answers, and is named below with the reason: a new menu fails here until it is one or the other.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FROM_SOURCE = /items=\{(?:mctx \? cardMenu\(mctx\.item\)|itemMenu\(|menu\(it\))/;

/** `file · the menu's label as written` → why its rows are its own */
const OWN_ROWS: Record<string, string> = {
  // the page or the app, not an item
  'canvas/ContextCanvas.tsx · بیشتر': 'the board: zoom, layout, file, help',
  'shell/AppNavigation.tsx · فضاها': 'the spaces to go to, and what is done with this one',
  'shell/AppNavigation.tsx · حساب کاربری': 'the account',
  'knowledge/DocReader.tsx · بیشتر دربارهٔ سند': 'the text being read: copy, print',
  'outputs/WorkstreamStudio.tsx · *': 'the frozen studio (managed AI)',
  // a request or an answer that is not kept yet
  'context/AiRequestDialog.tsx · بیشتر': 'the request being written: it is not an item yet',
  'context/ReviewRowItem.tsx · *': 'a row under review: it is not an item yet (§۱۸۶)',
  'shared/AddWays.tsx · راه‌های دیگر': 'the ways to bring a text into «افزودن» (§۱۸۵)',
  // one step with several answers or targets
  'thinking/ThinkingList.tsx · انتقال فکر به مبنا': '«به مبنا»: which of the five kinds',
  'session/SessionPage.tsx · ثبت نتیجه به‌عنوان': '«ثبت نتیجه»: what the draft becomes (§۱۸۰)',
  'session/SourceRow.tsx · *': 'a thing standing beside a thought: open it, take it off, propose its next text (§۱۸۰); its own menu is on its own page',
  'thinking/AssumptionActions.tsx · *': 'the answers of a review (§۵۸)',
  'knowledge/ProposalInbox.tsx · *': 'the answers to a proposal',
  'thinking/NoteLines.tsx · علامت‌گذاری': 'which kind of thought a line is',
  'home/WaitingDecisions.tsx · پیش‌نمایش تأیید': 'two ways to look ahead',
  'workspace/PeopleDialog.tsx · نقش در آمار آزمون': 'a value to choose',
  'canvas/ContextCanvas.tsx · frame-menu': 'where a frame goes on the board',
  // lists to go by
  'shared/MentionTextarea.tsx · *': 'what can be inserted in a text',
  'knowledge/ContextTreeDocView.tsx · فهرست بخش‌ها': 'the sections to go to',
  'section/SectionCrumbs.tsx · بخش‌های میانی مسیر': 'the sections to go to',
  'knowledge/DocReader.tsx · فهرست سند': 'the parts to go to',
  'reading/ReadTogether.tsx · چه چیزی را بخوانی؟': 'the labels and sections to read',
};

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(p) ? [p] : []; });
/** the opening tag that starts at `i`, braces and quotes balanced */
const tag = (s: string, i: number): string => {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++; else if (s[j] === '}') depth--;
    else if (s[j] === '>' && depth === 0 && s[j - 1] !== '=') return s.slice(i, j + 1);
  }
  return s.slice(i);
};
/** the menus of one source that neither come from the list of acts nor are named above */
function strays(file: string, source: string): string[] {
  const code = source.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...code.matchAll(/<(?:Menu|ContextMenu)[\s\n]/g)].flatMap((m) => {
    const t = tag(code, m.index!);
    if (FROM_SOURCE.test(t)) return [];
    const label = t.match(/\btestId="([^"]+)"/)?.[1] ?? t.match(/\blabel="([^"]+)"/)?.[1] ?? '?';
    return OWN_ROWS[`${file} · ${label}`] || OWN_ROWS[`${file} · *`] ? [] : [`${file} · ${label}`];
  });
}

test('every menu of an item is built from core/itemActions.ts, and any other menu says what it is', () => {
  const files = ['src/app', 'src/components'].flatMap(walk);
  assert.deepEqual(files.flatMap((f) => strays(f.replace(/^src\/(components|app)\//, ''), readFileSync(f, 'utf8'))), [], 'build it with itemMenu(), or name it in OWN_ROWS with the reason');
  const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
  for (const kind of ['thought', 'note', 'basis', 'output', 'section', 'card']) assert.ok(all.includes(`itemMenu('${kind}'`), `no menu is built for ${kind}`);
});

test('the reader sees a menu written by hand, so an empty pass means something', () => {
  assert.deepEqual(strays('x/New.tsx', `<Menu label="کارهای یادداشت" items={[{ label: 'پاک کردن', onSelect: () => f(1 > 0) }]} />`), ['x/New.tsx · کارهای یادداشت']);
  assert.deepEqual(strays('x/New.tsx', `<Menu label="کارهای یادداشت" items={itemMenu('note', s, h)} />`), []);
});

/** names an act had before it had one name; none of them comes back on a button, a row or a title */
const RETIRED: Record<string, string> = {
  'بازنگری': 'ویرایش', 'بازنگری فکر': 'ویرایش فکر', 'ذخیرهٔ بازنگری': 'ذخیره', 'ساخت فکر مشتق': 'فکر تازه از این', 'ساخت فکر تازه از این': 'فکر تازه از این',
  'دیدن در مبنا': 'رفتن به بخش', 'فکر کردن': 'فکرها', 'بردن به بخش دیگر': 'تغییر بخش', 'جابه‌جایی به بخش…': 'تغییر بخش', 'انتقال به بخش': 'تغییر بخش',
  'انتقال و اتصال': 'تغییر بخش، وصل کردن', 'پاک کردن انتخاب': 'لغو انتخاب',
};
test('a retired name of an act stays retired', () => {
  const bad = ['src/app', 'src/components'].flatMap(walk).flatMap((f) => {
    const s = readFileSync(f, 'utf8');
    return Object.keys(RETIRED).filter((n) => [`'${n}'`, `"${n}"`, `>${n}<`, `\`${n}`].some((q) => s.includes(q))).map((n) => `${f}: «${n}» → «${RETIRED[n]}»`);
  });
  assert.deepEqual(bad, []);
});
