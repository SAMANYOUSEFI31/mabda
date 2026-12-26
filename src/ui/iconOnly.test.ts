/**
 * components.md «آیکن تنها»: a button with no words shows only an icon people already know from every app. The list is closed: a
 * new icon-only button with a Mabda icon (a box, a folder with an arrow, a book) fails here and keeps its words instead.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const UNIVERSAL = new Set(['Ellipsis', 'X', 'Search', 'Plus', 'Pencil', 'Trash2', 'ChevronUp', 'ChevronDown', 'ChevronLeft', 'ChevronRight',
  'ArrowRight', 'ZoomIn', 'ZoomOut', 'Fullscreen', 'Maximize', 'Minimize2', 'Undo2', 'Redo2', 'PanelLeft', 'PanelRight', 'PictureInPicture2',
  'Filter', 'SlidersHorizontal', 'CalendarDays', 'Check', 'Info', 'User', 'Link2', 'TagIcon',
  // show / hide a password: the eye is the platforms' own convention (iOS, Android, every browser's password field)
  'Eye', 'EyeOff']);

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') && !/\.test\./.test(p) ? [p] : []; });

test('every icon-only button shows a universal icon', () => {
  const bad: string[] = [];
  for (const f of walk('src')) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/<IconButton\b[^>]*?\bicon=(?:"([A-Za-z0-9]+)"|\{([^}]*)\})/g)) {
      // a literal, or a choice between literals (`fullscreen ? 'Minimize2' : 'Maximize'`); the text-structure bar's `o.icon` is its own family
      const names = m[1] ? [m[1]] : [...m[2].matchAll(/'([A-Za-z0-9]+)'/g)].map((x) => x[1]);
      if (!m[1] && names.length === 0) { if (!(f.endsWith('MentionTextarea.tsx') && m[2].trim() === 'o.icon')) bad.push(`${f}: icon={${m[2]}}`); continue; }
      for (const n of names) if (!UNIVERSAL.has(n)) bad.push(`${f}: ${n}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('a page step is never icon-only and never folded into «⋯» for want of room (PageHead)', () => {
  const src = readFileSync('src/ui/PageHead.tsx', 'utf8');
  assert.doesNotMatch(src, /<IconButton[^>]*icon=\{a\.icon\}/);
  assert.doesNotMatch(src, /pinned/);
});
