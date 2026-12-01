/**
 * Target vs paint (components.css, accessibility.md): every control that is PRESSED is hit through at least the idiom's minimum
 * (--touch-target-min: 44 on touch, 32 with a mouse). ONE rule by role, so a new control has it by construction; before, a list of
 * five component classes had it and anything else (a bare button, a summary, a menu row drawn small) had to remember its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/ui/components.css', 'utf8');

test('the hit area is one rule keyed to roles, centred, never smaller than the drawing', () => {
  const rule = css.match(/:where\(([^{]*)\)::after\{content:"";position:absolute;inset-block-start:50%;inset-inline-start:50%;inline-size:max\(100%, var\(--touch-target-min\)\);block-size:max\(100%, var\(--touch-target-min\)\)/);
  assert.ok(rule, 'the role rule');
  for (const role of ['button', 'summary', '[role=button]', '[role=tab]', '[role=switch]', '[role=radio]:not(input)', '[role=checkbox]:not(input)', '[role^=menuitem]', '[role=option]', '[role=link]', 'a[href]']) {
    assert.ok(rule![1].includes(role), `role ${role} is covered`);
  }
  assert.match(rule![1], /a\[href\]:not\(:is\(p,li,td,th,dd,blockquote\) a\)/, 'a link inside running text keeps its own box (WCAG 2.5.8 inline)');
});

test('no component carries a hit area of its own (a list of classes is how controls got left out)', () => {
  const own = [...css.matchAll(/([^{}\n]*)::after\{[^}]*--touch-target-min/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith(':where('));
  assert.deepEqual(own, []);
});
