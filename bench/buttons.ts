/**
 * The label of every <Button> in src (Persian ones), read from the JSX without a compiler: the text children and every string
 * literal in its child expressions (the two sides of «a ? 'x' : 'y'» are two labels). `${…}` inside a template counts as one word.
 * A compound verb («باز کردن»، «جدا کن»، «نگه دار») counts as one word (docs/current/design/system/content.md, the button row of the size table).
 * A disclosure (aria-expanded) names the part it opens, like a heading: it is held to the heading limit, not the verb one.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface ButtonLabel { file: string; line: number; label: string; words: number; /** aria-expanded: it names what it opens, like a heading, not an action */ disclosure: boolean }

const LIGHT = new Set(['کردن', 'کن', 'کنم', 'کنیم', 'شدن', 'شود', 'دادن', 'بده', 'گرفتن', 'بگیر', 'زدن', 'بزن', 'آوردن', 'بیاور', 'بردن', 'ببر', 'گذاشتن', 'داشتن', 'دار', 'بدار']);
export function wordCount(label: string): number {
  const w = label.replace(/\$\{[^}]*\}/g, 'X').replace(/[()…:؟?!،.]/g, ' ').split(/\s+/).filter((x) => /[\p{L}\p{N}X]/u.test(x));
  let n = 0;
  for (let i = 0; i < w.length; i++) if (!(i > 0 && LIGHT.has(w[i]))) n++;
  return n;
}

function skipString(s: string, i: number): number {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (q === '`' && s[j] === '$' && s[j + 1] === '{') { j = skipBraces(s, j + 1) - 1; continue; }
    if (s[j] === q) return j + 1;
  }
  return s.length;
}
function skipBraces(s: string, i: number): number {
  let d = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || c === '`') { j = skipString(s, j) - 1; continue; }
    if (c === '{') d++;
    else if (c === '}') { d--; if (!d) return j + 1; }
  }
  return s.length;
}
const literals = (expr: string): string[] => [...expr.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');

export function buttonLabels(root = 'src'): ButtonLabel[] {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx') && !p.includes('.test.')) files.push(p); } };
  walk(root);
  const out: ButtonLabel[] = [];
  for (const file of files) {
    const s = fs.readFileSync(file, 'utf8');
    for (const m of s.matchAll(/<Button\b/g)) {
      let i = m.index! + 7;
      // the attributes, up to the «>» that closes the tag
      let selfClosing = false;
      for (; i < s.length; i++) {
        const c = s[i];
        if (c === '{') { i = skipBraces(s, i) - 1; continue; }
        if (c === '"' || c === "'") { i = skipString(s, i) - 1; continue; }
        if (c === '/' && s[i + 1] === '>') { selfClosing = true; break; }
        if (c === '>') break;
      }
      if (selfClosing) continue;
      const end = s.indexOf('</Button>', i);
      if (end < 0) continue;
      const body = s.slice(i + 1, end);
      let text = '';
      const lits: string[] = [];
      for (let j = 0; j < body.length; j++) {
        if (body[j] === '{') { const k = skipBraces(body, j); lits.push(...literals(body.slice(j, k)).filter((x) => /[؀-ۿ]/.test(x))); text += ' '; j = k - 1; continue; }
        if (body[j] === '<') { const k = body.indexOf('>', j); j = k < 0 ? body.length : k; text += ' '; continue; }
        text += body[j];
      }
      const base = text.replace(/\s+/g, ' ').trim();
      const variants = lits.length ? lits.map((l) => `${base} ${l}`.trim()) : [base];
      const line = s.slice(0, m.index).split('\n').length;
      const disclosure = /aria-expanded=/.test(s.slice(m.index!, i));
      for (const v of variants) if (/[؀-ۿ]/.test(v)) out.push({ file, line, label: v, words: wordCount(v), disclosure });
    }
  }
  return out;
}
