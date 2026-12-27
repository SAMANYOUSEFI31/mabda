/**
 * The language test (docs/current/design/design-principles.md, principle 6): no screen shows the machinery's words. It reads every string
 * and JSX text of src/App.tsx, src/components and src/ui with the TypeScript parser and fails on a banned word.
 * A word that must stay somewhere goes to EXCEPTIONS with the reason — the list is short on purpose.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface Banned { re: RegExp; word: string; say: string }
/** the banned words and what to say instead (src/ui/bannedWords.json: shared with scripts/scenario-first3.mjs) */
export const BANNED: Banned[] = (JSON.parse(readFileSync('src/ui/bannedWords.json', 'utf8')) as Array<{ pattern: string; flags: string; word: string; say: string }>).map((b) => ({ re: new RegExp(b.pattern, b.flags), word: b.word, say: b.say }));

/** where a banned word may stay, and why. Keep it short. */
export const EXCEPTIONS: Array<{ file: string; includes: string; why: string }> = [];

const ROOTS = ['src/App.tsx', 'src/app', 'src/components', 'src/ui'];
const walk = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : /\.tsx$/.test(p) ? [p] : []);
const PERSIAN = /[؀-ۿ]/;

/**
 * every piece of text a person can read in a file: string literals and template text with Persian in them, and JSX text.
 * A small scanner (no TypeScript API: the toolchain's compiler has none) that skips comments and reads `${…}` holes as code.
 */
export function uiTexts(_file: string, source = readFileSync(_file, 'utf8')): string[] {
  const out: string[] = [];
  const add = (t: string) => { if (PERSIAN.test(t)) out.push(t); };
  let i = 0;
  const n = source.length;
  const readQuoted = (q: string) => { let t = ''; i++; while (i < n && source[i] !== q && source[i] !== '\n') { if (source[i] === '\\') { t += source[i + 1] ?? ''; i += 2; } else t += source[i++]; } i++; return t; };
  // a template is read as ONE text (its static parts joined): «وضعیت ${x} Proposed» is Persian text with a Latin end
  const readTemplate = () => {
    let t = ''; i++;
    while (i < n && source[i] !== '`') {
      if (source[i] === '\\') { t += source[i + 1] ?? ''; i += 2; }
      else if (source[i] === '$' && source[i + 1] === '{') { t += ' _ '; i += 2; let depth = 1; while (i < n && depth > 0) { const c = source[i]; if (c === '{') depth++; else if (c === '}') depth--; else if (c === "'" || c === '"') { add(readQuoted(c)); continue; } else if (c === '`') { readTemplate(); continue; } i++; } }
      else t += source[i++];
    }
    i++; add(t);
  };
  while (i < n) {
    const c = source[i];
    if (c === '/' && source[i + 1] === '/') { while (i < n && source[i] !== '\n') i++; }
    else if (c === '/' && source[i + 1] === '*') { i = source.indexOf('*/', i + 2); i = i < 0 ? n : i + 2; }
    else if (c === "'" || c === '"') add(readQuoted(c));
    else if (c === '`') readTemplate();
    else if (c === '>' && source[i - 1] !== '=' && source[i - 1] !== '-') { // JSX text between a tag's > and the next < or {
      let j = i + 1; let t = '';
      while (j < n && source[j] !== '<' && source[j] !== '{' && source[j] !== '\n') t += source[j++];
      if (/^[^;=()]*$/.test(t)) add(t);
      i++;
    } else i++;
  }
  return out;
}

export function violations(file: string, source?: string): Array<{ file: string; text: string; word: string; say: string }> {
  const bad: Array<{ file: string; text: string; word: string; say: string }> = [];
  for (const text of uiTexts(file, source)) {
    for (const b of BANNED) {
      if (!b.re.test(text)) continue;
      if (EXCEPTIONS.some((e) => file.endsWith(e.file) && text.includes(e.includes))) continue;
      bad.push({ file, text: text.trim().slice(0, 80), word: b.word, say: b.say });
    }
  }
  return bad;
}

test('the checker itself: finds a banned word in a Persian string, in JSX text and in a template; ignores code', () => {
  const src = "const a = 'ثبت شیء جدید'; const b = <p>این Object را ببین</p>; const c = `وضعیت ${x} Proposed`; const d = Object.keys(y); const e = 'Confirmed';";
  const words = violations('x.tsx', src).map((v) => v.word);
  assert.deepEqual(words.sort(), ['Object', 'Proposed', 'شیء'].sort());
});

test('no screen shows the words of the machinery', () => {
  const all = ROOTS.flatMap(walk).flatMap((f) => violations(f));
  const report = all.map((v) => `${v.file}: «${v.text}» — «${v.word}» → ${v.say}`).join('\n');
  assert.equal(all.length, 0, `\n${report}\n`);
});

test('every exception says why, and still applies (a stale exception is removed)', () => {
  for (const e of EXCEPTIONS) {
    assert.ok(e.why.length > 10, `${e.file}: explain the exception`);
    const f = ROOTS.flatMap(walk).find((p) => p.endsWith(e.file));
    assert.ok(f && readFileSync(f, 'utf8').includes(e.includes), `${e.file}: «${e.includes}» no longer exists`);
  }
});

// one separator in Persian text: «،». The middle dot «·» beside a Persian numeral reads as the zero «۰» («دانش · ۱» → «۱۰»; found
// on the canvas, 2026-11-28), and Persian typography lists with «،» anyway. A count that names its label goes in «(n)»
test('no middle dot as a separator in the interface text', () => {
  const bad: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) { walk(p); continue; }
      if (!f.name.endsWith('.tsx')) continue;
      readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
        // comments are not interface text: a line comment, a block or JSX comment (to its end when it runs on), a regex class
        const code = l.replace(/\/\/.*$/, '').replace(/\{?\/\*.*?(\*\/\}?|$)/g, '').replace(/\/\[[^\]]*\]\//g, '');
        if (/^\s*\*/.test(l)) return;
        if (/·/.test(code)) bad.push(`${p}:${i + 1}`);
      });
    }
  };
  walk(join(import.meta.dirname, '..'));
  assert.deepEqual(bad, []);
});

// the same for the engines' user-facing strings (search results, the Markdown export, sample data); a comment or a regex class is not text
test('no middle dot as a separator in src/core text', () => {
  const bad: string[] = [];
  for (const f of readdirSync(join(import.meta.dirname, '..', 'core'))) {
    if (!f.endsWith('.ts') || f.endsWith('.test.ts')) continue;
    readFileSync(join(import.meta.dirname, '..', 'core', f), 'utf8').split('\n').forEach((l, i) => {
      const code = l.replace(/\/\/.*$/, '').replace(/\/\*.*?(\*\/|$)/g, '').replace(/\/\[[^\]]*\]\//g, '');
      if (/^\s*\*/.test(l)) return;
      if (/·/.test(code)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('an arrow in a Persian text points the way it is read: «قبل ← بعد», never →', () => {
  const bad: string[] = [];
  const look = (dir: string) => {
    for (const f of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, f.name);
      if (f.isDirectory()) { look(p); continue; }
      if (!/\.tsx?$/.test(f.name) || /\.test\./.test(f.name)) continue;
      let comment = false;
      readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
        const starts = /\/\*/.test(l), ends = /\*\//.test(l);
        const code = comment ? (ends ? l.slice(l.indexOf('*/') + 2) : '') : l.replace(/\/\*.*?(\*\/|$)/g, '').replace(/(^|\s)\/\/.*$/, '');
        comment = starts && l.lastIndexOf('/*') > l.lastIndexOf('*/') ? true : comment && !ends;
        if (/→/.test(code) && PERSIAN.test(code)) bad.push(`${p}:${i + 1}`);
      });
    }
  };
  look(join(import.meta.dirname, '..'));
  assert.deepEqual(bad, []);
});

/** «هنوز … نیست» claims nothing was ever there; an emptied place is empty too, so it is false there (decisions §۹۹, §۱۲۳) */
const NEVER = /هنوز [^.؛:«»]*(نیست|نداری|ندارد|نگذاشته‌ای|نساخته‌ای|ننوشته‌ای|نکرده‌ای)(?=$|[.؛:\s])/;
/** true whenever they show: they speak of one thing that is there, or of a record that only grows */
const STILL = ['روشن', 'تأیید', 'قفل', 'منتظر', 'قطعی', 'مطمئن', 'تصمیم', 'پایش', 'مبنا نیستند', 'رویداد'];
test('an empty place says it is empty, never that it always was (§۱۲۳)', () => {
  const bad = ROOTS.flatMap(walk).flatMap((f) => uiTexts(f).filter((t) => NEVER.test(t) && !STILL.some((w) => t.includes(w))).map((t) => `${f}: «${t.match(NEVER)![0]}»`));
  assert.deepEqual(bad, []);
  assert.ok(NEVER.test('هنوز چیزی از مبنا در این بخش نیست.') && NEVER.test('هنوز بسته‌ای نساخته‌ای') && !NEVER.test('چیزی در این بخش نیست.'));
});
