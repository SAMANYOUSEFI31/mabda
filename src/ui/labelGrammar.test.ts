/**
 * The label grammar (docs/current/design/system/content.md «دستور نام کارها»): the name of a ACTION (a button, a menu row, an icon button) is an
 * infinitive or a noun, never an imperative («برگرداندن»، نه «برگردان»). An ANSWER to a question the screen asks (a verdict) and a
 * FIELD PROMPT keep their own grammar. This reads every literal button text and menu row in src/app and src/components and fails on an
 * imperative or a first-person/past action name that is not a listed answer. The list is short on purpose; every entry has a reason.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** names that are ANSWERS (a verdict or an acknowledgement), not actions: they say what is the case, so they stay in the first person / past */
export const ANSWERS = new Set([
  'درست بود', 'درست بود…', 'غلط بود', 'غلط بود…', 'هنوز زود است', 'دیگر رویش کار نمی‌کنم', 'رویش کار می‌کنم', // «فرض چه شد؟»
  'فرض درست بود', 'فرض غلط بود', // the same verdict on a contradiction's claim
  'شروع کنم', // the tour's closing answer to «آماده‌ای؟»
  'دارمش', 'فهمیدم', 'دیدم', 'تمام شد', 'بماند', // «چیزی داری؟»، «فهمیدی؟»، the end of a guided step, the answer to «حذف شود؟»
]);

const IMPERATIVE = /(^|\s)(ببر|ببین|ببند|بده|بگذار|بگیر|بزن|بساز|بنویس|بفرست|بپذیر|بچسبان|برگردان|برو|بیا|بردار|بخوان|بپرس|بریز|بشین|بمان|بگو|بذار|کن|کنید)(\s|$|…|:)/;
const FIRST_PERSON_OR_PAST = /(کنم|کنیم|بود)(\s|$|…)/;

const walk = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : /\.tsx$/.test(p) ? [p] : []);

/** the string literals (and template texts) in a piece of code: «a ? 'x' : `y ${n}`» → ['x', 'y  _ '] */
const literals = (code: string): string[] => [...code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
/** index of the `>` that ends an opening tag starting at `i` (arrow functions' `=>` and `{…}` / quotes inside props are skipped) */
const tagEnd = (src: string, i: number): number => {
  let depth = 0; let q = '';
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0 && src[i - 1] !== '=') return i;
  }
  return -1;
};

/**
 * Every name an action can have in the source: the text of a <Button> (plain, conditional or template, on one line or many), a
 * <Button>/<IconButton>'s own label, a menu row's `label:` (plain or conditional), and the labels a dialog helper takes
 * (confirmLabel, cancelLabel, removeLabel). The scanner reads code, not regexes of one shape: a name can no longer slip through by
 * being a ternary or a template.
 */
export function actionLabels(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/<(Button|IconButton)\b/g)) {
    const end = tagEnd(source, m.index! + m[0].length);
    if (end < 0) continue;
    const open = source.slice(m.index!, end);
    for (const p of open.matchAll(/\b(?:aria-label|label)=("[^"]*"|\{`[^`]*`\}|\{'[^']*'\})/g)) out.push(...literals(p[1]));
    if (source[end - 1] === '/') continue;
    const close = source.indexOf(`</${m[1]}>`, end);
    if (close < 0) continue;
    const inner = source.slice(end + 1, close);
    // JSX text outside braces + literals inside braces
    let depth = 0; let text = ''; let code = '';
    for (const c of inner) { if (c === '{') { depth++; code += depth === 1 ? ' ' : c; } else if (c === '}') { code += depth === 1 ? ' ' : c; depth--; } else if (depth > 0) code += c; else text += c; }
    if (!/<[A-Za-z]/.test(inner)) { const t = text.replace(/\s+/g, ' ').trim(); if (t) out.push(t); out.push(...literals(code)); }
  }
  // a menu row: `label: <expression>` up to its `icon:` / `onSelect:` / `disabled:` (same line)
  for (const m of source.matchAll(/\blabel:\s*([^\n]*?)(?:,\s*(?:icon|onSelect|disabled|intent|always)\b|\s*\}\s*[,)\]]|$)/gm)) {
    const line = source.slice(source.lastIndexOf('\n', m.index!) + 1, source.indexOf('\n', m.index!) < 0 ? undefined : source.indexOf('\n', m.index!));
    if (/onSelect/.test(line)) out.push(...literals(m[1]));
  }
  for (const m of source.matchAll(/\b(?:confirmLabel|cancelLabel|removeLabel)\s*[=:]\s*(\{?(?:'[^'\n]*'|"[^"\n]*"|`[^`]*`)(?:\s*\?[^,}\n]*)?)/g)) out.push(...literals(m[1]));
  return out.filter((t) => /[؀-ۿ]/.test(t));
}

test('no action is named with an imperative or a first-person/past verb (answers excepted)', () => {
  const bad: string[] = [];
  for (const f of ['src/app', 'src/components', 'src/ui'].flatMap(walk)) {
    for (const t of actionLabels(readFileSync(f, 'utf8'))) {
      if (ANSWERS.has(t)) continue;
      if (IMPERATIVE.test(t) || FIRST_PERSON_OR_PAST.test(t)) bad.push(`${f}: «${t}»`);
    }
  }
  assert.deepEqual(bad, [], 'name the action with an infinitive or a noun («برگرداندن»), or list it as an answer with the reason');
});

/** a button's visible words that its own accessible name leaves out: [name, words] */
export function unnamedWords(source: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const m of source.matchAll(/<Button\b/g)) {
    const end = tagEnd(source, m.index! + m[0].length);
    if (end < 0 || source[end - 1] === '/') continue;
    const name = source.slice(m.index!, end).match(/aria-label=("[^"]*"|\{(?:`[^`]*`|[^{}`]*)\})/)?.[1];
    if (!name || !/["'`]/.test(name)) continue; // a name handed in is checked where it is written
    const inner = source.slice(end + 1, source.indexOf('</Button>', end)).trim();
    // plain words, or the two sides of a condition; words that are data are the caller's
    const words = inner.startsWith('{') ? [...inner.matchAll(/[?:]\s*'([^']+)'/g)].map((x) => x[1]) : [inner.replace(/\{[^}]*\}/g, '')];
    for (const w of words.map((x) => x.replace(/…/g, '').replace(/\s+/g, ' ').trim())) if (/[؀-ۿ]/.test(w) && !name.includes(w)) out.push([name, w]);
  }
  return out;
}

test('what a button shows is in what it is called (WCAG 2.5.3): she can say it aloud, and hears what she sees (§۱۲۳)', () => {
  const bad = ['src/app', 'src/components', 'src/ui'].flatMap(walk).flatMap((f) => unnamedWords(readFileSync(f, 'utf8')).map(([n, w]) => `${f}: shows «${w}», is called ${n}`));
  assert.deepEqual(bad, [], 'drop the aria-label, or begin it with the visible words');
  assert.deepEqual(unnamedWords('<Button aria-label="اگر همه را تأیید کنم">پیش‌نمایش تأیید</Button>'), [['"اگر همه را تأیید کنم"', 'پیش‌نمایش تأیید']]);
  assert.deepEqual(unnamedWords('<Button aria-label={`تأیید «${t}»`} onClick={() => f()}>تأیید…</Button>'), []);
});

test('the scanner sees what it should (so an empty pass means something)', () => {
  const sample = `<Button>برگردان</Button> { label: 'جمع کن', icon: 'X', onSelect: f } <IconButton icon="X" label="ببند" />`;
  assert.deepEqual(actionLabels(sample).sort(), ['برگردان', 'جمع کن', 'ببند'].sort());
  // the shapes a one-line regex missed: a conditional name, a template, a name over several lines, a menu row that is conditional, a helper's label
  assert.deepEqual(actionLabels('<Button size="sm" onClick={() => f(a > b)}>{open ? \'جمع کن\' : `باز (${n})`}</Button>'), ['جمع کن', 'باز ( )']);
  assert.deepEqual(actionLabels(`<Button\n  onClick={go}\n>\n  بدون تأیید ادامه بده\n</Button>`), ['بدون تأیید ادامه بده']);
  assert.deepEqual(actionLabels(`{ label: on ? 'پایان' : 'وصل کن', icon: 'Link2', onSelect: f }`), ['پایان', 'وصل کن']);
  assert.deepEqual(actionLabels(`confirm({ confirmLabel: 'دور بریز' })`), ['دور بریز']);
  assert.ok(IMPERATIVE.test('جمع کن') && IMPERATIVE.test('این را انتخاب کن') && !IMPERATIVE.test('جمع کردن') && !IMPERATIVE.test('برگرداندن'));
});
