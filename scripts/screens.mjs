#!/usr/bin/env node
/**
 * Screenshot every main view at 390px and 1280px, light and dark, into docs/screens/ and print layout audit findings
 * (horizontal overflow, overlap, clipping, text < 12px, long text < 14px, touch targets < 44px, WCAG + APCA contrast, more than one primary).
 * Light files are <view>-<width>.png, dark files <view>-<width>-dark.png. SCHEMES=light (or dark) runs one mode only.
 * Usage: node scripts/screens.mjs [baseUrl]   (default http://localhost:3100)
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:3100';
const OUT = process.env.SCREENS_OUT || 'docs/screens';
mkdirSync(OUT, { recursive: true });

// a phone is a phone: touch and no hover (a 390 shot taken with a mouse showed hover, keyboard hints and focus rings no phone shows)
const SIZES_ALL = process.env.ALL_WIDTHS
  ? [[320, 640], [360, 740], [390, 844], [430, 932], [844, 390], [768, 1024], [1024, 768], [1280, 900], [1440, 900], [1920, 1080]].map(([width, height]) => ({ name: String(width) + (width > height ? 'l' : ''), width, height, touch: Math.min(width, height) < 600 }))
  // plus a short laptop and a short phone: menus and dialogs that fit 900/844 can still break at 768/667 (implementation-plan 0.7)
  // plus 768 (day and night, for the gallery), 1440, 1920 and 2560 (light only: the app frame is centred past 1728, the widest laptop): no page, dialog, sheet or tab bar may scroll sideways, or a tab bar up and down, at any of the five widths
  : [{ name: '390', width: 390, height: 844, touch: true }, { name: '1280', width: 1280, height: 900 }, { name: '1024', width: 1024, height: 768, touch: true }, { name: '390s', width: 390, height: 667, touch: true }, { name: '768', width: 768, height: 1024 }, { name: '1440', width: 1440, height: 900, lightOnly: true }, { name: '1920', width: 1920, height: 1080, lightOnly: true }, { name: '2560', width: 2560, height: 1440, lightOnly: true }, { name: '844l', width: 844, height: 390, touch: true }].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.name));
const SIZES = process.env.ALL_WIDTHS && process.env.ONLY ? SIZES_ALL.filter((s) => process.env.ONLY.split(',').includes(s.name)) : SIZES_ALL;
const TABS = [
  { id: 'home', label: 'خانه' },
  { id: 'context', label: 'مبنا', desktopLabel: 'مبنا' },
  { id: 'assets', label: 'خروجی‌ها' },
  { id: 'thinking', label: 'فکر' },
];

const audit = () => {
  const out = { overflow: null, tiny: [], smallBody: [], touch: [], contrast: [], edges: [], canvas: [], overlap: [], clipped: [], primaries: 0, dimmedChecked: 0, wrapped: [], misaligned: [] };
  // contrast: composite ancestor backgrounds, compare with text color (WCAG relative luminance)
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const bgOf = (el) => { const chain = []; for (let e = el; e; e = e.parentElement) chain.push(e); let bg = { r: 255, g: 255, b: 255, a: 1 }; for (const e of chain.reverse()) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) bg = over(c, bg); } return bg; };
  // lapis actions actually painted: primary buttons that still wear the brand fill, plus «افزودن» in the bottom bar
  const lapis = getComputedStyle(document.documentElement).getPropertyValue('--button-primary-bg').trim();
  const probe = document.createElement('i'); probe.style.background = lapis; document.body.append(probe);
  const lapisRgb = getComputedStyle(probe).backgroundColor; probe.remove();
  out.primaries = [...document.querySelectorAll('.mb-btn--primary, .mb-bottomnav .is-action .mb-bottomnav__icon')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('[inert]') && getComputedStyle(e).backgroundColor === lapisRgb; }).length;
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) {
    const wide = [...document.querySelectorAll('body *')].filter((e) => (e.getBoundingClientRect().right > de.clientWidth + 1 || e.getBoundingClientRect().left < -1) && e.getBoundingClientRect().width > 0 && !e.closest('[data-testid=canvas-stage]')).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''}[${(e.getAttribute('data-testid') || e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 20)}]`);
    out.overflow = `${de.scrollWidth} > ${de.clientWidth} ← ${wide.join(' | ')}`;
  }
  // the body of a closed <details> is not drawn (Chrome keeps its boxes under content-visibility), so it is not measured either
  // above the page's top edge (a skip link parked out of sight until it has focus) can never be seen by scrolling, so it is not measured
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && (cs.position === 'fixed' ? r.bottom > 0 : r.bottom + scrollY > 0) && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('details:not([open]) > :not(summary)'); };
  // sideways scroll inside the page: any box that can scroll (or clips) and is wider inside than outside, except the few places made to
  // scroll sideways on purpose (a wide table, the canvas, code). A tab bar never scrolls up and down.
  out.scrollX = [];
  const MEANT = '.mb-table-wrap, [data-testid=canvas-stage], pre, code, [data-scroll-x]';
  const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}${e.getAttribute('role') ? `[${e.getAttribute('role')}]` : ''}"${(e.getAttribute('aria-label') || '').slice(0, 24)}"`;
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('[inert]') || el.closest(MEANT)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const ox = cs.overflowX;
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) out.scrollX.push(`${name(el)} ${el.scrollWidth}>${el.clientWidth}`);
    if (el.matches('[role=tablist], [role=radiogroup].mb-seg, .mb-tabs') && /auto|scroll/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0) out.scrollX.push(`tab bar scrolls up/down: ${name(el)} ${el.scrollHeight}>${el.clientHeight}`);
  }
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || el.closest(".sr-only, .mb-sr")) continue; // text only a screen reader hears has no contrast to see
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').trim();
    if (own) {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      const fg = parse(getComputedStyle(el).color);
      // transparency of any ancestor (opacity-*) lowers the real contrast too — it is part of the measurement
      if (fg) { let op = 1; for (let a = el; a; a = a.parentElement) op *= parseFloat(getComputedStyle(a).opacity); fg.a *= op; }
      if (fg && !el.closest('[disabled], .is-disabled, :disabled')) {
        const bg = bgOf(el); const f = over(fg, bg);
        const l1 = lum(f), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        const large = fs >= 24 || (fs >= 18.66 && parseInt(getComputedStyle(el).fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5)) out.contrast.push(`${ratio.toFixed(2)}:1 ${fs}px "${own.slice(0, 30)}"`);
        // APCA (perceptual, polarity-aware) floor next to WCAG: Lc 45 is the least for any readable text, 60 for running text ≥ 14px
        const ay = (c) => 0.2126729 * (c.r / 255) ** 2.4 + 0.7151522 * (c.g / 255) ** 2.4 + 0.072175 * (c.b / 255) ** 2.4;
        const cl = (v) => (v > 0.022 ? v : v + (0.022 - v) ** 1.414);
        const yt = cl(ay(f)), yb = cl(ay(bg));
        const lc = Math.abs((yb > yt ? (yb ** 0.56 - yt ** 0.57) * 1.14 - 0.027 : (yb ** 0.65 - yt ** 0.62) * 1.14 + 0.027) * 100);
        if (lc < (own.length > 30 && fs < 18 ? 60 : 45) && ratio >= (large ? 3 : 4.5)) out.contrast.push(`APCA Lc ${lc.toFixed(0)} ${fs}px "${own.slice(0, 30)}"`);
      }
      const key = `${fs}|${own.slice(0, 24)}`;
      if (!seen.has(key)) {
        seen.add(key);
        if (fs < 12) out.tiny.push(`${fs}px "${own.slice(0, 40)}"`);
        // a sentence: never under 14px on any platform: secondary text (body-sm) is 14 on every idiom (Vazirmatn eye, Taaghche, Divar)
        else if (own.length > 45 && fs < 14 && !el.closest('pre, code')) out.smallBody.push(`${fs}px "${own.slice(0, 40)}"`);
      }
    }
    if (el.matches('button, a[href], input, select, textarea, [role=button], [role=tab], [role=radio], [role=menuitem], summary') && !el.matches('input[type=file]')) {
      const r = el.getBoundingClientRect();
      // the TARGET is measured, not the paint (WCAG 2.5.5/2.5.8): a control drawn at 32 or 36 on touch is hit through its invisible
      // 44px ::after (components.css «target vs paint»); a few form controls carry their hit area on a wrapper (hitPseudo)
      const hitPseudo = /mb-tag__remove|mb-page|mb-check__input|mb-radio__input|mb-switch__input/.test(el.className);
      const af = getComputedStyle(el, '::after');
      const hit = af.content !== 'none' && af.position === 'absolute' ? { width: Math.max(r.width, parseFloat(af.width) || 0), height: Math.max(r.height, parseFloat(af.height) || 0) } : r;
      // controls INSIDE the canvas stage scale with the zoom by design (docs/current/design/canvas-design.md); every one has a ≥ 44px equivalent in the inspector / menu
      if (el.closest('[data-testid=canvas-stage]')) continue;
      // touch: 44 (HIG 44pt, M3 48dp). A fine pointer: a control is drawn ≥ 32 (Fluent and GitHub 32) and a dense row 32
      // (Fitts; WCAG 2.5.8 floor 24; GitHub and Linear use 32), so 31.5 is the floor there
      const coarse = matchMedia('(pointer: coarse)').matches;
      const min = coarse ? 43.5 : 31.5;
      if ((hit.height < min || hit.width < min) && !hitPseudo && !(el.type === 'checkbox' || el.type === 'radio')) {
        out.touch.push(`${Math.round(r.width)}x${Math.round(r.height)} <${el.tagName.toLowerCase()}> "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}"`);
      }
    }
  }
  // overlap: two visible, unrelated pieces (controls, icons, own-text elements) drawn on top of each other —
  // a badge over its icon, a floating button over a card, two-line rows spilling into each other
  const label = (e) => `<${e.tagName.toLowerCase()}> "${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24)}"`;
  const live = (e) => vis(e) && !e.closest('[inert], [aria-hidden=true]:not(svg), [data-testid=canvas-stage], .mb-sr, .sr-only') && parseFloat(getComputedStyle(e).opacity) > 0.05;
  // the TOP layer is the last one opened (a picker held against a field of a dialog is over that dialog, not beside it)
  const topLayer = [...document.querySelectorAll('[role=dialog], [role=alertdialog], [role=menu]')].filter(vis).pop();
  const pieces = [...document.querySelectorAll('button, a[href], input, select, textarea, svg, body *')].filter((e, i, a) => a.indexOf(e) === i).filter((e) => {
    if (!live(e)) return false;
    if (topLayer && !topLayer.contains(e)) return false; // behind a modal, an open menu or a picker
    if (e.matches('button, a[href], input, select, textarea, svg')) return true;
    return [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  });
  // a decorative glyph laid inside a field (search icon, select chevron) does not take clicks: it is part of the field
  const deco = (e) => e.matches('svg') && getComputedStyle(e).pointerEvents === 'none';
  // a fixed / sticky bar over flowing content is fine while the page can scroll that content clear (checked below)
  const pinned = (e) => { for (let a = e; a && a !== document.body; a = a.parentElement) { const p = getComputedStyle(a).position; if (p === 'fixed' || p === 'sticky') return a; } return null; };
  // what is actually drawn: the box cut by every scrolling / clipping ancestor (a row scrolled out of a list is not on screen)
  const shown = (e) => {
    let r = e.getBoundingClientRect(); let { left, top, right, bottom } = r;
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (!/auto|scroll|hidden|clip/.test(cs.overflowX + cs.overflowY)) continue;
      const ar = a.getBoundingClientRect();
      left = Math.max(left, ar.left); top = Math.max(top, ar.top); right = Math.min(right, ar.right); bottom = Math.min(bottom, ar.bottom);
    }
    return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  };
  // a run of inline text that wraps onto several lines has one box over all of them: it is laid out, not overlapping
  const boxes = pieces.filter((e) => !deco(e) && !(getComputedStyle(e).display === 'inline' && e.getClientRects().length > 1)).map((e) => ({ e, r: shown(e), pin: pinned(e) })).filter((b) => b.r.width > 0 && b.r.height > 0);
  for (let i = 0; i < boxes.length && out.overlap.length < 12; i++) for (let j = i + 1; j < boxes.length; j++) {
    const A = boxes[i], B = boxes[j];
    if (A.e.contains(B.e) || B.e.contains(A.e)) continue;
    if (A.pin !== B.pin && (!A.pin || !B.pin)) continue;
    const w = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), h = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
    if (w <= 1 || h <= 1) continue;
    const small = Math.min(A.r.width * A.r.height, B.r.width * B.r.height);
    if (w * h > 0.2 * small) out.overlap.push(`${label(A.e)} × ${label(B.e)} (${Math.round(w)}x${Math.round(h)})`);
  }
  // clipped: a control or text cut by a non-scrolling ancestor, or a menu / dialog that runs past the viewport or needs scrolling
  for (const { e } of boxes) {
    const r = e.getBoundingClientRect();
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      // inside a scrolling box the user can reach it: what clips that box above it does not cut this element
      if (/auto|scroll/.test(cs.overflowX + cs.overflowY)) break;
      if (!/hidden|clip/.test(cs.overflowX + cs.overflowY)) continue;
      const ar = a.getBoundingClientRect();
      if (r.top < ar.top - 2 || r.bottom > ar.bottom + 2 || r.left < ar.left - 2 || r.right > ar.right + 2) { out.clipped.push(`${label(e)} cut by <${a.tagName.toLowerCase()}.${String(a.className).split(' ')[0]}>`); }
      break;
    }
    if (out.clipped.length > 8) break;
  }
  // the last content must be able to scroll clear of a bar pinned to the bottom (no floating control may cover it for good)
  const bottomBar = [...document.querySelectorAll('nav, [data-testid]')].find((e) => vis(e) && getComputedStyle(e).position === 'fixed' && Math.abs(e.getBoundingClientRect().bottom - innerHeight) < 2 && e.getBoundingClientRect().width > innerWidth / 2 && e.getBoundingClientRect().height < innerHeight / 3);
  if (bottomBar && de.scrollHeight > innerHeight) {
    const room = parseFloat(getComputedStyle(document.querySelector('#root > div') || document.body).paddingBottom) || 0;
    if (room + 1 < bottomBar.getBoundingClientRect().height) out.clipped.push(`page end has ${room}px under a ${Math.round(bottomBar.getBoundingClientRect().height)}px bottom bar`);
  }
  for (const m of document.querySelectorAll('[role=menu], .mb-popover__panel, .mb-dialog')) {
    if (!vis(m)) continue;
    const r = m.getBoundingClientRect();
    if (r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) out.clipped.push(`${m.getAttribute('role') || 'panel'} "${(m.getAttribute('aria-label') || '').slice(0, 20)}" runs past the viewport`);
    if (m.matches('[role=menu]') && m.scrollHeight > m.clientHeight + 2) out.clipped.push(`menu "${(m.getAttribute('aria-label') || '').slice(0, 20)}" hides ${m.scrollHeight - m.clientHeight}px below its edge`);
  }
  // canvas toolbar: controls are GROUPED (view · history · camera · note · details · «⋯»); more than 9 loose children means it grew back into a bar
  const tb = document.querySelector('[data-testid=canvas-toolbar]');
  if (tb && vis(tb)) {
    const controls = [...tb.children].filter((c) => vis(c) && !c.hasAttribute('data-toolbar-overflow'));
    if (controls.length > 9) out.canvas.push(`toolbar shows ${controls.length} groups/controls (max 9)`);
  }
  // focus mode: a card outside the selection is quieter by background and border — its title must stay readable (≥ 3:1, opacity counted)
  for (const t of document.querySelectorAll('[data-dimmed=true] [data-card-title]')) {
    if (!vis(t)) continue;
    out.dimmedChecked++;
    const fg = parse(getComputedStyle(t).color); let op = 1;
    for (let a = t; a; a = a.parentElement) op *= parseFloat(getComputedStyle(a).opacity);
    if (!fg) continue;
    fg.a *= op; const bg = bgOf(t); const f = over(fg, bg);
    const ratio = (Math.max(lum(f), lum(bg)) + 0.05) / (Math.min(lum(f), lum(bg)) + 0.05);
    if (ratio < 3) out.canvas.push(`dimmed card title ${ratio.toFixed(2)}:1 "${t.textContent.trim().slice(0, 24)}"`);
  }
  // inspector first view: one plain sentence, at most two actions
  const ins = document.querySelector('[data-testid=inspector-object]');
  if (ins && vis(ins)) {
    if (!ins.querySelector('[data-testid=inspector-about]')) out.canvas.push('inspector: no plain sentence');
    const acts = [...(ins.querySelector('[data-testid=inspector-actions]')?.querySelectorAll('button') ?? [])].filter(vis);
    if (acts.length > 2) out.canvas.push(`inspector shows ${acts.length} actions (max 2)`);
  }
  // canvas lines: contrast ≥ 3:1 against the canvas background, stroke ≥ 1.5px, arrow head ≥ 10px
  const stage = document.querySelector('[data-testid=canvas-stage]');
  if (stage) {
    const sbg = bgOf(stage);
    const kinds = new Set();
    for (const line of document.querySelectorAll('[data-testid=canvas-edges] path[data-line]')) {
      const cs = getComputedStyle(line);
      const kind = line.closest('[data-kind]')?.getAttribute('data-kind') ?? '?';
      if (kinds.has(kind)) continue;
      kinds.add(kind);
      const fg = parse(cs.stroke);
      const dim = line.closest('g')?.classList.contains('opacity-35');
      if (!fg) { out.edges.push(`${kind}: no stroke colour`); continue; }
      const f = over(fg, sbg);
      const ratio = (Math.max(lum(f), lum(sbg)) + 0.05) / (Math.min(lum(f), lum(sbg)) + 0.05);
      if (ratio < 3 && !dim) out.edges.push(`${kind}: ${ratio.toFixed(2)}:1`);
      if (parseFloat(cs.strokeWidth) < 1.5) out.edges.push(`${kind}: stroke ${cs.strokeWidth}`);
      const marker = document.querySelector(`#canvas-arrow-${kind}`);
      if (!marker || parseFloat(marker.getAttribute('markerWidth')) < 10) out.edges.push(`${kind}: arrow head too small`);
    }
  }
  // a view switch or tab bar is one row at every width (typography.md «گوشی کوچک»: adapt, then wrap): a second row is a finding
  for (const t of document.querySelectorAll('.mb-tabs')) {
    const tabs = [...t.querySelectorAll(':scope > .mb-tab')].filter((e) => e.getBoundingClientRect().width > 0);
    if (tabs.length > 1 && new Set(tabs.map((e) => Math.round(e.getBoundingClientRect().top))).size > 1) out.wrapped.push(`${t.getAttribute('aria-label') ?? 'tabs'}: ${tabs.map((e) => e.textContent.trim()).join('، ')}`);
  }
  // the bar and the page are one unit (layout.md «قاب برنامه»): the page frame starts one page padding from the side bar at every
  // width, never floating in the middle of what the bar leaves (it was 603px from the bar at 2560); the unit is centred past the cap
  const bar = [...document.querySelectorAll('aside')].find((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).position === 'sticky');
  const frame = document.querySelector('main .mb-page-frame');
  if (bar && frame) {
    const b = bar.getBoundingClientRect(), f = frame.getBoundingClientRect();
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
    const gap = Math.round(rtl ? b.left - f.right : f.left - b.right);
    if (gap > 48) out.edges.push(`shell: page frame ${gap}px from the side bar`);
    const sh = bar.closest('.mb-shell'), host = sh?.parentElement?.getBoundingClientRect(), r = sh?.getBoundingClientRect();
    if (!sh) out.edges.push('shell: side bar outside .mb-shell');
    else if (Math.abs((r.left - host.left) - (host.right - r.right)) > 1) out.edges.push(`shell: not centred (${Math.round(r.left - host.left)} vs ${Math.round(host.right - r.right)})`);
  }
  // «تراز» (layout.md): a sign (icon or nuqta) beside text in a row is level with that text's FIRST line: its centre within 1px of the
  // line box's centre (the line's own text range; Vazirmatn's line centre is its letters' centre). A figure that stands for a whole
  // block (an avatar in a tile, a sign drawn bigger than the line) and text that is above or below the sign are not measured.
  for (const svg of document.querySelectorAll('main svg.mb-icon, main svg.mb-nuqta, aside svg.mb-icon, aside svg.mb-nuqta, [role=dialog] svg.mb-icon, [role=dialog] svg.mb-nuqta')) {
    const r = svg.getBoundingClientRect(); if (!vis(svg) || r.width < 6 || r.width > 26 || svg.closest('[inert], .mb-knowledge__go, [data-testid=canvas-stage], [data-align=block]')) continue;
    let host = svg.parentElement, hit = null;
    for (let i = 0; i < 3 && host && !hit; i++, host = host.parentElement) {
      const cs = getComputedStyle(host);
      if (/flex/.test(cs.display) && cs.flexDirection.startsWith('column')) break;
      const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) {
        if (!n.textContent.trim() || n.parentElement.closest('.sr-only, .mb-sr, svg')) continue;
        const rg = document.createRange(); rg.selectNodeContents(n); const q = rg.getClientRects()[0];
        if (!q || !q.width) continue;
        if (q.bottom <= r.top || q.top >= r.bottom) break; // above or below the sign, not beside it
        hit = q; break;
      }
      if (hit) break;
    }
    if (!hit) continue;
    const tile = svg.parentElement; const tr = tile.getBoundingClientRect();
    if (tr.height > 1.5 * hit.height && getComputedStyle(tile).backgroundColor !== 'rgba(0, 0, 0, 0)') continue; // a figure for the block
    const d = (r.top + r.bottom) / 2 - (hit.top + hit.bottom) / 2;
    if (Math.abs(d) > 1) out.misaligned.push(`${(svg.getAttribute('class') || '').match(/lucide-([a-z0-9-]+)|mb-nuqta--\w+/)?.[0] ?? 'sign'} ${d > 0 ? '+' : ''}${d.toFixed(1)}px beside «${(host?.textContent ?? '').trim().slice(0, 20)}»`);
  }
  return out;
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
let problems = 0;
const SCHEMES = (process.env.SCHEMES || 'light,dark').split(',');
for (const scheme of SCHEMES) for (const baseSize of SIZES) {
  if (scheme === 'dark' && baseSize.lightOnly) continue;
  const size = { ...baseSize, name: baseSize.name + (scheme === 'dark' ? '-dark' : '') };
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, locale: 'fa-IR', colorScheme: scheme, ...(size.touch ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => { if (!/WebSocket closed without opened/.test(e.message)) errors.push(e.message); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text() + ' ' + (m.location().url || '')); });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  // the same open sidebar at 1024 as at 1280 for the regular shots (1024 defaults to the rail; the rail has its own shots)
  await page.evaluate((wide) => { localStorage.clear(); if (wide) localStorage.setItem('mabda.sidebar', 'docked'); }, size.width >= 1024);
  await page.reload({ waitUntil: 'networkidle' });

  const shoot = async (name) => {
    // pages and dialogs are separate chunks (src/app/lazy.tsx): wait until none is still loading, then let animations settle
    await page.waitForFunction(() => ![...document.querySelectorAll('[role=status]')].some((e) => /در حال (بار|باز) شدن/.test(e.textContent ?? '')), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${name}-${size.name}.png`, fullPage: false });
    const r = await page.evaluate(audit);
    if (r.dimmedChecked) console.log(`  [${size.name}] ${name}: ${r.dimmedChecked} dimmed card titles measured`);
    const bad = r.overflow || r.scrollX.length || r.tiny.length || r.smallBody.length || r.touch.length || r.contrast.length || r.edges.length || r.canvas.length || r.overlap.length || r.clipped.length || r.wrapped.length || r.misaligned.length || r.primaries > 1;
    if (bad) { problems++; console.log(`\n[${size.name}] ${name}`); if (r.overflow) console.log('  overflow-x:', r.overflow); if (r.primaries > 1) console.log('  primary buttons visible:', r.primaries); for (const k of ['scrollX', 'tiny', 'smallBody', 'touch', 'contrast', 'edges', 'canvas', 'overlap', 'clipped', 'wrapped', 'misaligned']) if (r[k].length) console.log(`  ${k}:`, [...new Set(r[k])].slice(0, 8).join(' | ')); }
  };
  const goTab = async (t) => {
    const mobile = size.width < 768;
    // by accessible name: at 768 the sidebar is the rail, whose buttons show only an icon
    const nav = page.getByRole('navigation', { name: mobile ? 'منوی پایینی موبایل' : 'بخش‌های اصلی نرم‌افزار' });
    await nav.getByRole('button', { name: mobile ? t.label : t.desktopLabel || t.label, exact: true }).first().click();
  };
  // a dialog with unsaved writing asks «تغییرها دور ریخته شود؟» (Overlay.tsx): the screenshot run throws its typing away
  const closeDialog = async () => {
    await page.keyboard.press('Escape'); await page.waitForTimeout(350);
    const discard = page.getByRole('alertdialog').getByRole('button', { name: 'دور ریختن' });
    if (await discard.count()) { await discard.first().click(); await page.waitForTimeout(350); }
  };

  await goTab(TABS[0]); await shoot('home');
  // truth compare (the weekly review was removed, decisions §۷۴): «۷ روز اخیر», then «این ماه»
  await page.getByRole('button', { name: 'بیشتر', exact: true }).first().click(); await page.getByRole('menuitem', { name: 'مقایسهٔ مبنا' }).click(); await page.waitForTimeout(300); await shoot('compare-week');
  await page.getByRole('dialog').getByRole('radio', { name: 'این ماه' }).click(); await page.waitForTimeout(200); await shoot('compare-month');
  await closeDialog();
  await goTab(TABS[1]); await shoot('context-doc');
  // table view
  await page.locator('main .mb-seg [role=radio]', { hasText: 'جدول' }).first().click(); await page.waitForTimeout(600); await shoot('context-table');
  await page.locator('main .mb-seg [role=radio]', { hasText: 'سند' }).first().click(); await page.waitForTimeout(600); await shoot('context-read');
  await page.locator('[role=radio]').filter({ hasText: /^Markdown$/ }).first().click(); await shoot('context-markdown');
  await page.locator('[role=radio]').filter({ hasText: /^ساختار$/ }).first().click(); await page.waitForTimeout(800);
  // add context dialog
  // a section's «افزودن حقیقت»: a button where the head is wide, the first item of the section's «⋯» on a phone
  const addTruth = page.getByRole('button', { name: /^افزودن حقیقت به / }).locator('visible=true').first();
  if (await addTruth.count()) await addTruth.click();
  else { await page.getByRole('button', { name: /^کارهای بخش / }).locator('visible=true').first().click(); await page.getByRole('menuitem', { name: /^(افزودن )?حقیقت$/ }).first().click({ timeout: 5000 }).catch(async () => { await page.keyboard.press('Escape'); await page.getByRole('button', { name: /^کارهای بخش / }).locator('visible=true').first().click(); await page.getByRole('menuitem', { name: /^(افزودن )?حقیقت$/ }).first().click(); }); }
  await shoot('dialog-context');
  // the section picker over it: a panel at the inline-end edge / a sheet on a phone, with the tree and a search (NodePicker)
  await page.getByRole('dialog').getByRole('button', { name: /^کجا برود؟/ }).first().click(); await shoot('picker-node');
  // the search shows only past 7 sections (NodePicker): a fresh, small first space has none, and that is not a failure
  await page.getByRole('tree').first().waitFor({ timeout: 3000 }).catch(() => {});
  if (await page.getByLabel('جستجوی بخش').count()) { await page.getByLabel('جستجوی بخش').fill('مال'); await shoot('picker-node-search'); } await closeDialog(); await closeDialog();

  await goTab(TABS[2]); await shoot('assets');

  // everything that is not daily work lives in the account menu (desktop) / account drawer (mobile)
  const mobile = size.width < 768;
  const openAccount = async () => {
    if (mobile) await page.getByRole('button', { name: 'حساب کاربری' }).first().click();
    else await page.getByRole('button', { name: /^حساب کاربری/ }).first().click();
    await page.waitForTimeout(150);
  };
  const accountItem = async (name) => {
    await openAccount();
    await (mobile ? page.getByRole('dialog').getByRole('button', { name }) : page.getByRole('menuitem', { name })).first().click();
    await page.waitForTimeout(250);
  };
  await openAccount(); await shoot(mobile ? 'drawer-account' : 'menu-account'); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  // the space picker (head of the bar / top bar on phones)
  const spaceItem = async (name) => { await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.waitForTimeout(150); await page.getByRole('menuitem', { name }).first().click(); await page.waitForTimeout(250); };
  await page.getByRole('button', { name: /^فضا: / }).first().click(); await page.waitForTimeout(150); await shoot('menu-space'); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  // the personal sample («زندگی من», docs/current/product/audience.md): its truth and its thoughts
  await spaceItem(/زندگی من/); await goTab(TABS[1]); await page.waitForTimeout(300); await shoot('life-truth'); await goTab(TABS[3]); await page.waitForTimeout(300); await shoot('life-thinking'); await goTab(TABS[0]);
  if (size.width >= 1024) {
    // the narrow rail (icons only): its account menu must sit fully inside the window; then open the bar again
    await page.getByRole('button', { name: 'باریک کردن نوار کناری' }).click(); await page.waitForTimeout(200); await shoot('sidebar-narrow');
    await page.getByTestId('sidebar-rail').getByRole('button', { name: /^حساب کاربری/ }).click(); await page.waitForTimeout(150); await shoot('menu-account-narrow');
    await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'باز کردن نوار کناری' }).click(); await page.waitForTimeout(300);
  }
  // «مصرف» and «پلن و ارتقا» exist only with the managed AI on (the plan model is gone, #63): shot when there, skipped when not
  const accountItemIf = async (name) => { await openAccount(); const l = (mobile ? page.getByRole('dialog').getByRole('button', { name }) : page.getByRole('menuitem', { name })).first(); if (await l.count()) { await l.click(); await page.waitForTimeout(250); return true; } await page.keyboard.press('Escape'); await page.waitForTimeout(200); return false; };
  if (await accountItemIf('مصرف')) await shoot('ledger');
  // plan / economics tabs exist only when MABDA_MANAGED_AI is on
  const maybe = async (loc, fn) => { if (await loc.count()) await fn(loc.first()); };
  await maybe(page.getByRole('tab', { name: /پلن‌ها و اعتبار/ }), async (l) => { await l.click(); await shoot('ledger-plans'); });
  await maybe(page.getByRole('tab', { name: /خطوط قرمز/ }), async (l) => { await l.click(); await shoot('ledger-economics'); });
  await maybe(page.getByRole('tab', { name: /مصرف و سهمیه/ }), async (l) => { await l.click(); await shoot('ledger-usage'); });

  if (await accountItemIf('پلن و ارتقا')) { await shoot('dialog-plans'); await closeDialog(); }
  await accountItem('راهنما و شروع سریع'); await shoot('dialog-onboarding'); await closeDialog();
  await accountItem('حساب و داده‌ها'); await shoot('dialog-account'); await closeDialog();
  // the truth overview, its focused lineage view, and the free thinking canvas
  await spaceItem('بازسازی فضای نمونه');
  await page.getByRole('dialog').getByRole('button', { name: 'بازنشانی' }).click({ timeout: 2500 }).catch(() => {});
  await page.getByText('خانه: قهوهٔ تخصصی آنلاین').waitFor();
  await page.getByRole('button', { name: 'بستن' }).first().click({ timeout: 800 }).catch(() => {});
  await page.getByRole('region', { name: 'اعلان‌ها' }).getByRole('button', { name: 'بستن' }).first().click({ timeout: 800 }).catch(() => {});
  await goTab(TABS[1]); await shoot('context-doc-cafe');
  // «واردِ یک بخش شدن»: a section alone, a sub-section deeper, then back out with the on-screen button
  await (async (pg) => { const b = pg.locator('main').getByRole('button', { name: /^رفتن به بخش/ }).locator('visible=true').first(); if (await b.count()) return b.click(); await pg.locator('main').getByRole('button', { name: /^کارهای بخش / }).locator('visible=true').first().click(); return pg.getByRole('menuitem', { name: 'رفتن به بخش' }).first().click(); })(page); await shoot('context-focus');
  await page.getByTestId('sub-section').first().click(); await shoot('context-focus-deep');
  await page.getByRole('button', { name: /^برگشت به/ }).first().click(); await page.getByRole('button', { name: /^برگشت به/ }).first().click({ timeout: 1500 }).catch(() => {});
  await page.getByRole('radiogroup', { name: 'نمای حقیقت' }).getByRole('radio', { name: 'نمای کلی' }).click();
  const layoutTab = async (name) => { await page.locator('[role=radio]').filter({ hasText: new RegExp(`^${name}$`) }).first().evaluate((n) => n.click()); await page.waitForTimeout(500); };
  await page.getByTestId('canvas-stage').waitFor();
  await page.waitForTimeout(500); await shoot('canvas-relations');
  await page.locator('[data-item-id^="o:"]').first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(350); await shoot('canvas-relations-selected');
  await page.getByTestId('canvas-inspector').getByRole('button', { name: /^به چه چیزی وابسته است/ }).click({ timeout: 2000 }).catch(() => {}); await page.getByTestId('canvas-inspector').getByRole('button', { name: /^چه چیزی روی آن سوار است/ }).click({ timeout: 2000 }).catch(() => {}); await shoot('canvas-inspector-open');
  // «دور یک مورد» and back
  await page.getByTestId('canvas-inspector').getByRole('button', { name: 'دور این مورد' }).click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(900); await shoot('canvas-lineage');
  await page.getByRole('button', { name: 'برگشت به نمای کلی' }).click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(300);
  // the inspector floating over the canvas (desktop; a phone has the bottom sheet)
  await page.locator('[data-item-id^="o:"]').first().focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  if (await page.getByRole('button', { name: 'شناور کردن روی بوم' }).count()) {
    await page.getByRole('button', { name: 'شناور کردن روی بوم' }).first().click(); await page.waitForTimeout(400); await shoot('canvas-inspector-floating');
    await page.getByRole('button', { name: 'جا دادن کنار بوم' }).first().click({ timeout: 800 }).catch(() => {});
  }
  // the three levels of detail (canvasLod.ts): far and near next to the mid level above (desktop: the zoom buttons; a phone pinches)
  if (!mobile) {
    for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'کوچک‌نمایی' }).click({ timeout: 800 }).catch(() => {});
    await page.waitForTimeout(400); await shoot('canvas-far');
    for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'بزرگ‌نمایی' }).click({ timeout: 800 }).catch(() => {});
    await page.waitForTimeout(400); await shoot('canvas-near');
    await page.getByRole('button', { name: /^متناسب/ }).first().click({ timeout: 800 }).catch(() => {});
  }
  // the thinking canvas: one free canvas (with the tray and section frames)
  await goTab(TABS[3]); await shoot('thinking-list');
  await page.getByRole('radiogroup', { name: 'نمای فکر' }).getByRole('radio', { name: 'بوم' }).click();
  await page.getByTestId('canvas-stage').waitFor();
  await shoot('canvas-free');
  await goTab(TABS[1]);
  await page.getByTestId('canvas-stage').focus(); await page.keyboard.press('KeyF'); await page.waitForTimeout(400); await shoot('canvas-fullscreen');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // the showcase's outputs (two are «به‌روز نیست») and a monitored truth (its number, chart and the field for the next one)
  await goTab(TABS[2]); await shoot('assets-demo');
  await page.keyboard.press('Control+k'); await page.keyboard.type('سفارش هفتگی'); await page.waitForTimeout(600); await page.keyboard.press('Enter');
  await page.getByTestId('monitor-panel').waitFor(); await shoot('truth-monitor');
  await page.locator('button[aria-controls=context-more]').click(); await page.getByTestId('monitor-fields').scrollIntoViewIfNeeded(); await shoot('truth-monitor-fields');
  await closeDialog();
  // the removal model: the node delete dialog (plan, tree after, what stops reaching whom) and the archive
  await goTab(TABS[1]);
  await page.locator('[role=radio]').filter({ hasText: /^ساختار$/ }).first().click();
  await page.getByRole('button', { name: 'کارهای بخش کارگاه برشته‌کاری' }).first().click();
  await page.getByRole('menuitem', { name: 'حذف' }).click();
  await page.getByTestId('node-delete').waitFor(); await page.waitForTimeout(300);
  await shoot('dialog-node-delete'); await closeDialog();
  await accountItem('بایگانی و حذف‌های اخیر'); await page.waitForTimeout(500); await shoot('dialog-archive'); await closeDialog();
  // «درخواست برای ابزار دیگر» on the showcase: «ممیزی» + one line, scoped to the whole tree (the preview is the exact text that is copied)
  await goTab(TABS[0]);
  await shoot('home-demo');
  if (await page.locator('button[aria-controls="home-all"]').count()) { await page.locator('button[aria-controls="home-all"]').click(); await page.waitForTimeout(250); await shoot('home-all'); await page.locator('button[aria-controls="home-all"]').click(); }
  { const b = page.getByRole('main').getByRole('button', { name: 'درخواست برای ابزار دیگر', exact: true }).first(); if (await b.isVisible().catch(() => false)) await b.click(); else { await page.getByRole('main').getByRole('button', { name: 'بیشتر', exact: true }).first().click(); await page.getByRole('menuitem', { name: 'درخواست برای ابزار دیگر' }).click(); } } // a page's own steps are in its «⋯» where the head is narrow (PageHead)
  await page.getByRole('dialog').getByRole('radio', { name: 'ممیزی' }).click();
  await page.locator('#ai-request-line').fill('طرح تخفیف پاییز با خط قرمزهای ما جور است؟');
  await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] textarea[readonly]')].some((t) => t.value.includes('تخفیف پاییز')));
  await shoot('dialog-request'); await closeDialog();
  // «بسته‌های دانش»: a pack being built, with the live preview (what comes, from where, what did not and why)
  await goTab(TABS[1]);
  await page.getByRole('button', { name: 'کارهای دیگر مبنا', exact: true }).first().click(); await page.getByRole('menuitem', { name: 'بسته‌های دانش' }).click();
  await page.getByRole('button', { name: 'بستهٔ تازه' }).click();
  await page.getByRole('dialog').getByLabel('نام بسته').fill('پاسخ به مشتری');
  await page.getByRole('dialog').getByRole('checkbox', { name: /^[\u2003– ]*پشتیبانی و پس از فروش$/ }).evaluate((n) => n.click());
  await page.getByTestId('explain-group-guardrail').waitFor(); await page.waitForTimeout(500);
  await shoot('dialog-pack-edit'); await closeDialog();
  // the global search: a few letters, grouped results (the keyboard shortcut on desktop, the header button on phones)
  if (mobile) await page.getByRole('button', { name: 'جستجو' }).first().click(); else await page.keyboard.press('Control+KeyK');
  await page.getByRole('combobox', { name: 'جستجو' }).fill('قیم');
  await page.locator('[role=dialog] [role=option]').first().waitFor();
  await shoot('dialog-search'); await closeDialog();
  // empty states (G4): a new space with nothing in it yet, every main page and its canvas; the space is deleted afterwards
  const emptyName = `خالی ${size.name}`;
  await spaceItem('فضای تازه…');
  await page.getByRole('radio', { name: 'کسب‌وکار' }).click(); await page.getByLabel('نام فضا', { exact: true }).fill(emptyName);
  // the kind picks which start templates are offered; the chosen one shows the sections it makes (decisions §۵۹)
  await page.getByRole('dialog').getByRole('radio', { name: /فروشگاه آنلاین/ }).click(); await shoot('dialog-new-space');
  await page.getByRole('dialog').getByRole('radio', { name: /کسب‌وکار محصولی/ }).click();
  await page.getByRole('button', { name: 'افزودن فضا' }).click();
  await page.getByText(`خانه: ${emptyName}`).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'بستن' }).first().click({ timeout: 800 }).catch(() => {});
  await shoot('empty-home');
  await goTab(TABS[3]); await shoot('empty-thinking');
  await page.getByRole('radiogroup', { name: 'نمای فکر' }).getByRole('radio', { name: 'بوم' }).click().catch(() => {}); await shoot('empty-thinking-canvas');
  await goTab(TABS[1]); await shoot('empty-truth');
  await page.getByRole('radiogroup', { name: 'نمای حقیقت' }).getByRole('radio', { name: 'نمای کلی' }).click().catch(() => {}); await shoot('empty-truth-canvas');
  await goTab(TABS[2]); await shoot('empty-assets');
  await page.evaluate(async (name) => {
    const list = await (await fetch('/api/workspaces')).json();
    const w = list.workspaces.find((x) => x.name === name);
    if (w) await fetch(`/api/workspaces/${encodeURIComponent(w.id)}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirmName: name }) });
  }, emptyName);
  if (errors.length) { problems++; console.log(`\n[${size.name}] console/page errors:`, [...new Set(errors)].slice(0, 6)); }
  await ctx.close();
}
await browser.close();
console.log(problems ? `\n${problems} view(s) with audit findings` : '\naudit clean');
