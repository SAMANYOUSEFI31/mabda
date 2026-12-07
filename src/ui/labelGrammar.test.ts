/**
 * The label grammar (docs/design-system/content.md «دستور نام کارها»): the name of a ACTION (a button, a menu row, an icon button) is an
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
  'دارمش', 'فهمیدم', 'دیدم', 'تمام شد', 'بماند', // «چیزی داری؟»، «فهمیدی؟»، the end of a guided step, the answer to «حذف شود؟»
]);

const IMPERATIVE = /(^|\s)(ببر|ببین|ببند|بده|بگذار|بگیر|بزن|بساز|بنویس|بفرست|بپذیر|بچسبان|برگردان|برو|بیا|بردار|بخوان|بپرس|بگو|بذار|کن|کنید)(\s|$|…|:)/;
const FIRST_PERSON_OR_PAST = /(کنم|کنیم|بود)(\s|$|…)/;

const walk = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : /\.tsx$/.test(p) ? [p] : []);

export function actionLabels(source: string): string[] {
  const out: string[] = [];
  // a literal button text:  <Button …>متن</Button>
  for (const m of source.matchAll(/<Button\b(?:=>|[^>\n])*>([^<{\n]+)<\/Button>/g)) out.push(m[1].trim());
  // a menu row:  { label: 'متن', … onSelect  (and the two sides of a ternary label)
  for (const m of source.matchAll(/label:\s*(?:[^'`\n{}]{0,60}\?\s*)?(['`])([^'`$\n]+)\1[^\n]*onSelect/g)) out.push(m[2].trim());
  for (const m of source.matchAll(/label:\s*[^'`\n{}]{0,60}\?\s*'[^'\n]+'\s*:\s*'([^'\n]+)'[^\n]*onSelect/g)) out.push(m[1].trim());
  // an icon button's name:  <IconButton … label="…"
  for (const m of source.matchAll(/<IconButton\b[^>\n]*\blabel=(?:"([^"]+)"|\{`([^`$]+)[^`]*`\})/g)) out.push((m[1] ?? m[2]).trim());
  return out.filter((t) => /[؀-ۿ]/.test(t));
}

test('no action is named with an imperative or a first-person/past verb (answers excepted)', () => {
  const bad: string[] = [];
  for (const f of ['src/app', 'src/components'].flatMap(walk)) {
    for (const t of actionLabels(readFileSync(f, 'utf8'))) {
      if (ANSWERS.has(t)) continue;
      if (IMPERATIVE.test(t) || FIRST_PERSON_OR_PAST.test(t)) bad.push(`${f}: «${t}»`);
    }
  }
  assert.deepEqual(bad, [], 'name the action with an infinitive or a noun («برگرداندن»), or list it as an answer with the reason');
});

test('the scanner sees what it should (so an empty pass means something)', () => {
  const sample = `<Button>برگردان</Button> { label: 'جمع کن', icon: 'X', onSelect: f } <IconButton icon="X" label="ببند" />`;
  assert.deepEqual(actionLabels(sample), ['برگردان', 'جمع کن', 'ببند']);
  assert.ok(IMPERATIVE.test('جمع کن') && IMPERATIVE.test('این را انتخاب کن') && !IMPERATIVE.test('جمع کردن') && !IMPERATIVE.test('برگرداندن'));
});
