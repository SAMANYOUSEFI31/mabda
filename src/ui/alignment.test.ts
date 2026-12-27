/**
 * «تراز» (layout.md): ONE rule for everything that sits beside a line of text. A sign (icon, nuqta) or a control sits in a box one
 * line of that text tall (`.mb-lead`, 1lh) and is centred in it; the row is top-aligned, so it is level with the FIRST line, one line
 * or five. Before, each place picked its own nudge (mt-stack-xs, mt-space-1, space-0.5, 0.5rem) and the signs sat 1 to 9px off the
 * line's centre, differently on every page (the user, 2026-12-02). These checks keep the nudges from coming back; the pixels are
 * measured in the browser by `bun run screens` («misaligned»).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync('src/ui/components.css', 'utf8');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : []; });
const tsx = files('src').map((p) => ({ p, s: readFileSync(p, 'utf8') }));

test('the lead box is one line of the text it stands beside', () => {
  assert.match(css, /\.mb-lead\{[^}]*display:inline-flex;align-items:center;block-size:1lh\}/);
});

test('no sign is nudged into place by a hand-picked margin or offset', () => {
  const nudged = tsx.flatMap(({ p, s }) => [...s.matchAll(/<(Icon|Nuqta)\b[^>]*className="[^"]*\b(-?mt-|-?mb-space|translate-y|top-)[^"]*"/g)].map((m) => `${p}: ${m[0].slice(0, 90)}`));
  assert.deepEqual(nudged, []);
  // the lead of a row is the lead box, not a span with a top margin
  const spans = tsx.flatMap(({ p, s }) => [...s.matchAll(/className="[^"]*\bmt-(?:stack|space|inset)-[^"]*"[^>]*>\s*\{?[^<{}]{0,40}(?:\{lead\}|<(?:Icon|Nuqta)\b)/g)].map((m) => `${p}: ${m[0].slice(0, 90)}`));
  assert.deepEqual(spans, []);
  const cssNudges = [...css.matchAll(/([^{}\n]*(?:__icon|__nuqta|__lead)[^{}\n]*)\{[^}]*(?:margin-block-start|margin-top):(?!0)[^;}]*/g)].map((m) => m[1].trim());
  assert.deepEqual(cssNudges, [], 'a sign in components.css takes its place from the lead box or from the line it labels');
});

test('the knowledge nuqta is placed from the card padding and the height of its first line, not a constant', () => {
  assert.match(css, /\.mb-knowledge__nuqta\{[^}]*inset-block-start:calc\(var\(--knowledge-dot\) - var\(--nuqta-size-md\) \/ 2\)/);
  assert.match(css, /--knowledge-dot:calc\(var\(--card-pad, var\(--space-3\)\) \+ var\(--knowledge-line\) \/ 2\)/);
  // every knowledge item that is not a Card gets its padding from the card's own classes, so the nuqta knows it
  const raw = tsx.flatMap(({ p, s }) => [...s.matchAll(/className=\{?[^>]*'?\bmb-knowledge\b(?!__)[^>]*/g)].map((m) => m[0]).filter((c) => !/mb-card--pad-(md|lg|xl)/.test(c)).map((c) => `${p}: ${c.slice(0, 80)}`));
  assert.deepEqual(raw, []);
});

test('controls in a page or section head are level with the title\'s first line', () => {
  assert.match(css, /\.mb-page-head\{--head-line:calc\(var\(--type-title-1-size\) \* var\(--type-title-1-lh\)\)\}/);
  assert.match(css, /\.mb-page-head__tools,\.mb-page-head__title > \.mb-page-head__overflow--narrow\{block-size:var\(--head-line\);align-items:center\}/);
  assert.match(css, /\.mb-page-head__actions\{[^}]*block-size:var\(--head-line\)/);
  assert.match(css, /\.mb-section-head\{[^}]*--head-line:calc\(var\(--type-title-3-size\) \* var\(--type-title-3-lh\)\)/);
  assert.doesNotMatch(css, /\.mb-section-head(\.mb-section-head)?\{flex-direction:row;align-items:center/, 'a wrapped section title keeps «⋯» on its first line');
});

test('a list row: its sign, what stands at its end and its chevron are on the title\'s line, not in the middle of title and description', () => {
  // §۱۲۱: the row centred them, so with a second line they sat 12px under the title they mark. This file did not look at `.mb-li`, and the
  // browser's measure (`bun run screens`) is not in CI; the pixels are now measured there too (scenario-guards.mjs)
  assert.match(css, /\.mb-li__row\{display:flex;align-items:flex-start/);
  for (const part of ['lead', 'trail']) assert.match(css, new RegExp(`\\.mb-li__${part}\\{[^}]*block-size:1lh`));
  const nav = readFileSync('src/ui/Navigation.tsx', 'utf8');
  assert.match(nav, /<span className="mb-lead"><Icon [^>]*'mb-li__chev'/);
  assert.doesNotMatch(nav, /className="mb-li__row"/, 'the row carries the title\'s own type, or its 1lh is another line\'s');
});

test('a button inside a sentence does not make its line taller (its hit area comes from the role rule, invisibly)', () => {
  const tall = tsx.flatMap(({ p, s }) => [...s.matchAll(/<MarginNote[^]*?<\/MarginNote>/g)].map((m) => m[0]).filter((m) => /action=\{<button[^>]*min-h-touch/.test(m)).map(() => p));
  assert.deepEqual(tall, []);
});
