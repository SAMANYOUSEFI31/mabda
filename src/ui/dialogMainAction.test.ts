/**
 * Ctrl/⌘+Enter («ذخیره در فرم», core/shortcuts.ts) is ONE rule by role in the Dialog primitive: it presses the footer's primary
 * button, the dialog's one main action. Before, five dialogs wired it on their own and every other form dialog silently lacked it,
 * though the shortcut list promises it everywhere. A component may still give a FIELD a nearer action of its own (adding an option
 * inside a dialog): that handler takes the key first and prevents the dialog's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.tsx?$/.test(name) && !name.endsWith('.test.ts')) yield p;
  }
}

test('the Dialog presses its footer primary on Ctrl/⌘+Enter, and a dialog primary says the chord to assistive tech', () => {
  const overlay = readFileSync('src/ui/Overlay.tsx', 'utf8');
  assert.match(overlay, /e\.key === 'Enter' && \(e\.ctrlKey \|\| e\.metaKey\)[\s\S]{0,200}\.mb-dialog__foot \.mb-btn--primary/);
  assert.match(overlay, /<DialogFootContext\.Provider value=\{true\}>\{footer\}/);
  assert.match(readFileSync('src/ui/Button.tsx', 'utf8'), /aria-keyshortcuts=\{inFoot && variant === 'primary' \? MAIN_ACTION_KEYS : undefined\}/);
});

test('no screen wires a dialog-wide save on Ctrl/⌘+Enter of its own', () => {
  const bad: string[] = [];
  for (const f of [...files('src/components'), ...files('src/app')]) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/'Enter'/.test(line) && /ctrlKey|metaKey/.test(line) && /\b(?:save|requestSubmit|submit)\w*\(/.test(line)) bad.push(`${f}:${i + 1}`);
      if (/aria-keyshortcuts="Control\+Enter/.test(line) && /variant="primary"/.test(line)) bad.push(`${f}:${i + 1} (the Dialog says it)`);
    });
  }
  assert.deepEqual(bad, []);
});
