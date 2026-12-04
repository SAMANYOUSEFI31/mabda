/**
 * HTML → the Markdown Mabda stores. One rule for every way a text with structure comes in: a page or a document copied and pasted
 * into a box (the browser hands over `text/html`), and a Word file read on the server (mammoth's HTML). The plain text a browser
 * gives instead drops every heading, list marker and table border (a table arrives as tab-separated lines), and the old paste kept
 * only the FIRST table of a copied page and lost everything around it. Here the whole selection keeps its shape:
 *   headings → `#` lines (two levels in a box, as its bar writes them; the real levels in a document), lists → `- ` / `1. `
 *   (nested by indentation), tables → GFM tables, links → `[words](https://…)`, bold → `**…**`, quotes → `> `, code → backticks.
 * Colours, fonts, sizes, images and layout are left behind: Mabda keeps what a text SAYS and how it is ordered, not how it looked.
 * Works on any DOM-like tree: the browser's own parser (`DOMParser`) in a text box, `parseHtml` below on the server.
 */

export interface HtmlNode {
  nodeType: number;
  nodeName: string;
  childNodes: ArrayLike<HtmlNode>;
  textContent: string | null;
  getAttribute?: (name: string) => string | null;
}

export interface HtmlMarkdownOptions {
  /** `box`: the shallowest heading becomes «تیتر» (`###`), every deeper one «زیرتیتر» (`####`), the two levels a text box writes
   *  (markdownEdit.ts). `keep`: the document's own levels (`#`…`######`), which the importer cuts sections by. */
  headings?: 'box' | 'keep';
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'IFRAME', 'OBJECT', 'CANVAS', 'IMG', 'PICTURE', 'VIDEO', 'AUDIO']);
const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'BODY', 'HTML', 'DL', 'DT', 'DD', 'ADDRESS', 'DETAILS', 'SUMMARY', 'CENTER', 'FORM', 'FIELDSET',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'BLOCKQUOTE', 'PRE', 'HR', 'TR', 'TD', 'TH', 'THEAD', 'TBODY', 'TFOOT', 'CAPTION']);

const tag = (n: HtmlNode) => n.nodeName.toUpperCase();
const kids = (n: HtmlNode) => Array.from(n.childNodes);
const attr = (n: HtmlNode, a: string) => n.getAttribute?.(a) ?? null;
const style = (n: HtmlNode) => (attr(n, 'style') ?? '').toLowerCase();

/** bold by its element or its style; Google Docs wraps a whole copy in `<b style="font-weight:normal">`, which is not bold */
function isBold(n: HtmlNode): boolean {
  const w = /font-weight\s*:\s*([a-z0-9]+)/.exec(style(n))?.[1];
  if (w) return w === 'bold' || w === 'bolder' || (/^\d+$/.test(w) && Number(w) >= 600);
  return tag(n) === 'B' || tag(n) === 'STRONG';
}

interface Ctx { bold: boolean; pre: boolean; opts: Required<HtmlMarkdownOptions>; minHeading: number }

/** the inline content of a node: one paragraph's words, line breaks kept as `\n` */
function inline(n: HtmlNode, ctx: Ctx): string {
  if (n.nodeType === 3) return ctx.pre ? n.textContent ?? '' : (n.textContent ?? '').replace(/[ \t\r\n\f]+/g, ' ');
  if (n.nodeType !== 1) return '';
  const t = tag(n);
  if (SKIP.has(t)) return '';
  if (t === 'BR') return '\n';
  if (t === 'CODE' && !ctx.pre) { const c = (n.textContent ?? '').replace(/\s+/g, ' ').trim(); return c ? `\`${c.replace(/`/g, '')}\`` : ''; }
  const bold = !ctx.bold && isBold(n);
  const inner = kids(n).map((k) => inline(k, bold ? { ...ctx, bold: true } : ctx)).join('');
  if (t === 'A') {
    const href = (attr(n, 'href') ?? '').trim();
    const words = inner.replace(/\s+/g, ' ').trim();
    if (/^(https?:|mailto:)/i.test(href)) return !words || words === href ? href : `[${words.replace(/[[\]]/g, '')}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
    return inner;
  }
  if (bold) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
    return m[2] ? `${m[1]}**${m[2].replace(/\*\*/g, '')}**${m[3]}` : inner;
  }
  return inner;
}

const tidy = (s: string) => s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{2,}/g, '\n').trim();
const cellText = (s: string) => s.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim();

/** a table's rows → a GFM table (the first row is the header, as in a spreadsheet); one row or one column is not a table */
export function rowsToTable(rows: string[][]): string | null {
  const clean = rows.map((r) => r.map(cellText)).filter((r) => r.some(Boolean));
  const width = Math.max(0, ...clean.map((r) => r.length));
  if (clean.length < 2 || width < 2) return null;
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(clean[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...clean.slice(1).map(line)].join('\n');
}

/** the rows of a table, not of a table nested in one of its cells */
function tableRows(t: HtmlNode): HtmlNode[] {
  const out: HtmlNode[] = [];
  const walk = (n: HtmlNode) => { for (const k of kids(n)) { if (k.nodeType !== 1) continue; const g = tag(k); if (g === 'TR') out.push(k); else if (g === 'THEAD' || g === 'TBODY' || g === 'TFOOT') walk(k); } };
  walk(t);
  return out;
}

/** a node's content as blocks (paragraphs, headings, lists, tables…), in order */
function blocks(n: HtmlNode, ctx: Ctx): string[] {
  const out: string[] = [];
  let para = '';
  const flush = () => { const p = tidy(para); if (p) out.push(p); para = ''; };
  for (const k of kids(n)) {
    // an inline element that holds blocks (Google Docs wraps a whole copy in one `<b>`) is read as a container of blocks
    if (k.nodeType === 3 || (k.nodeType === 1 && !BLOCK.has(tag(k)) && !holdsBlock(k))) { para += inline(k, ctx); continue; }
    if (k.nodeType !== 1) continue;
    flush();
    out.push(...block(k, ctx));
  }
  flush();
  return out;
}

const holdsBlock = (n: HtmlNode): boolean => kids(n).some((k) => k.nodeType === 1 && !SKIP.has(tag(k)) && (BLOCK.has(tag(k)) || holdsBlock(k)));

function block(n: HtmlNode, ctx: Ctx): string[] {
  const t = tag(n);
  const h = /^H([1-6])$/.exec(t);
  if (h) {
    const text = tidy(kids(n).map((k) => inline(k, { ...ctx, bold: true })).join('')).replace(/\n/g, ' ').replace(/\*\*/g, '');
    if (!text) return [];
    const level = Number(h[1]);
    const mark = ctx.opts.headings === 'keep' ? '#'.repeat(level) : level <= ctx.minHeading ? '###' : '####';
    return [`${mark} ${text}`];
  }
  if (t === 'UL' || t === 'OL') {
    const start = Number(attr(n, 'start')) || 1;
    const items = kids(n).filter((k) => k.nodeType === 1 && tag(k) === 'LI');
    const lines = items.map((li, i) => {
      const marker = t === 'OL' ? `${start + i}. ` : '- ';
      const pad = ' '.repeat(marker.length);
      const body = blocks(li, ctx).join('\n').split('\n');
      return body.map((l, j) => (j === 0 ? marker + l : l ? pad + l : l)).join('\n');
    }).filter((l) => l.trim() !== '-' && l.trim());
    return lines.length ? [lines.join('\n')] : [];
  }
  if (t === 'TABLE') {
    const rows = tableRows(n).map((tr) => kids(tr).filter((c) => c.nodeType === 1 && (tag(c) === 'TD' || tag(c) === 'TH')).map((c) => blocks(c, ctx).join(' ')));
    const table = rowsToTable(rows);
    // a one-row or one-column «table» (a layout box) is its cells, one after another
    return table ? [table] : rows.flat().map(tidy).filter(Boolean);
  }
  if (t === 'BLOCKQUOTE') {
    const inner = blocks(n, ctx).join('\n\n');
    return inner ? [inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')] : [];
  }
  if (t === 'PRE') {
    const code = (n.textContent ?? '').replace(/\n+$/, '');
    return code.trim() ? [`\`\`\`\n${code}\n\`\`\``] : [];
  }
  if (t === 'HR') return [];
  // a bold container (its `<b>` holding blocks) makes its words bold unless it says it is not (Google Docs' wrapper)
  return blocks(n, !ctx.bold && isBold(n) ? { ...ctx, bold: true } : ctx);
}

function shallowestHeading(n: HtmlNode): number {
  let min = 7;
  const walk = (x: HtmlNode) => { for (const k of kids(x)) { if (k.nodeType !== 1) continue; const h = /^H([1-6])$/.exec(tag(k)); if (h) min = Math.min(min, Number(h[1])); else walk(k); } };
  walk(n);
  return min;
}

export function htmlToMarkdown(root: HtmlNode, opts: HtmlMarkdownOptions = {}): string {
  const ctx: Ctx = { bold: false, pre: false, opts: { headings: opts.headings ?? 'box' }, minHeading: shallowestHeading(root) };
  return blocks(root, ctx).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Is the Markdown worth more than the plain text the browser would paste? Only when it carries a shape the plain text loses: a
 * heading, a list, a table, a quote, a code block or a link. A paragraph with a bold word, or a copy from a code editor (lines of
 * styled spans), pastes as the browser pastes it.
 */
export const carriesStructure = (md: string): boolean =>
  /(^|\n)#{1,6} \S|(^|\n) *(?:- |\d+\. )\S|(^|\n)\| .* \|\n\| ---|(^|\n)> \S|(^|\n)```|\]\((?:https?:|mailto:)/.test(md);

// ── a small HTML parser for the server (mammoth's output; tolerant of what a browser would tolerate) ─────────────────────────────

const VOID = new Set(['AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK', 'META', 'SOURCE', 'TRACK', 'WBR']);
/** an open element closed by the start of another (`<p>a<p>b`, `<li>a<li>b`, `<td>a<td>b`) */
const CLOSES: Record<string, string[]> = { P: ['P'], LI: ['LI', 'P'], TD: ['TD', 'TH', 'P'], TH: ['TD', 'TH', 'P'], TR: ['TR', 'TD', 'TH', 'P'], DT: ['DT', 'DD', 'P'], DD: ['DT', 'DD', 'P'] };
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', zwnj: '‌', zwj: '‍', lrm: '‎', rlm: '‏', laquo: '«', raquo: '»', hellip: '…', mdash: '—', ndash: '–' };
export const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});

class El implements HtmlNode {
  nodeType = 1;
  childNodes: HtmlNode[] = [];
  constructor(public nodeName: string, private attrs: Record<string, string>) {}
  get textContent(): string { return this.childNodes.map((c) => c.textContent ?? '').join(''); }
  getAttribute(n: string) { return this.attrs[n.toLowerCase()] ?? null; }
}
const text = (s: string): HtmlNode => ({ nodeType: 3, nodeName: '#text', childNodes: [], textContent: decodeEntities(s) });

function readAttrMap(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}; let i = 0; const n = raw.length;
  while (i < n) {
    while (i < n && /\s/.test(raw[i])) i++;
    if (i >= n || raw[i] === '/') break;
    const ns = i; while (i < n && !/[\s=/>'"`]/.test(raw[i])) i++;
    if (i === ns) { i++; continue; }
    const key = raw.slice(ns, i).toLowerCase();
    while (i < n && /\s/.test(raw[i])) i++;
    let val = '';
    if (i < n && raw[i] === '=') {
      i++; while (i < n && /\s/.test(raw[i])) i++;
      if (i < n && (raw[i] === '"' || raw[i] === "'")) {
        const q = raw[i++]; const end = raw.indexOf(q, i);
        if (end >= 0) { val = raw.slice(i, end); i = end + 1; } else { val = raw.slice(i); i = n; }
      } else { const vs = i; while (i < n && !/[\s"'>]/.test(raw[i])) i++; val = raw.slice(vs, i); }
    }
    attrs[key] = decodeEntities(val);
  }
  return attrs;
}
const HTML_TAGS = new Set([
  'A','ABBR','ADDRESS','AREA','ARTICLE','ASIDE','AUDIO','B','BASE','BDI','BDO','BLOCKQUOTE','BODY','BR','BUTTON',
  'CANVAS','CAPTION','CENTER','CITE','CODE','COL','COLGROUP','DATA','DATALIST','DD','DEL','DETAILS','DFN','DIALOG',
  'DIV','DL','DT','EM','EMBED','FIELDSET','FIGCAPTION','FIGURE','FONT','FOOTER','FORM','H1','H2','H3','H4','H5','H6',
  'HEAD','HEADER','HGROUP','HR','HTML','I','IFRAME','IMG','INPUT','INS','KBD','LABEL','LEGEND','LI','LINK','MAIN',
  'MAP','MARK','MENU','META','METER','NAV','NOSCRIPT','OBJECT','OL','OPTGROUP','OPTION','OUTPUT','P','PICTURE','PRE',
  'PROGRESS','Q','RP','RT','RUBY','S','SAMP','SCRIPT','SEARCH','SECTION','SELECT','SMALL','SOURCE','SPAN','STRIKE',
  'STRONG','STYLE','SUB','SUMMARY','SUP','SVG','TABLE','TBODY','TD','TEMPLATE','TEXTAREA','TFOOT','TH','THEAD',
  'TIME','TITLE','TR','TRACK','TT','U','UL','VAR','VIDEO','WBR',
]);

function isRealTag(rawName: string, inner: string): boolean {
  const u = rawName.toUpperCase();
  if (!HTML_TAGS.has(u) && !rawName.includes('-') && !rawName.includes(':')) return false;
  const body = inner.replace(/\/\s*$/, '').trim();
  if (!body) return true;
  if (u.length === 1 && !/^[a-zA-Z_:@][\w:.-]*(?:\s*=\s*(?:"[\s\S]*"|'[\s\S]*'|[^\s"'=<>]+))?(?:\s|$)/.test(body)) return false;
  return true;
}

function findTagEnd(html: string, from: number): number {
  let quote = '';
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '<') return -1;
    else if (c === '>') return i;
  }
  return -1;
}

export function parseHtml(html: string): HtmlNode {
  const root = new El('BODY', {}); const stack: El[] = [root]; const top = () => stack[stack.length - 1];
  const n = html.length; let i = 0; let raw: string | null = null;
  while (i < n) {
    if (raw) { const r = new RegExp(`<\\/\\s*${raw}\\s*>`, 'ig'); r.lastIndex = i; const m = r.exec(html); if (!m) break; i = m.index + m[0].length; raw = null; continue; }
    const lt = html.indexOf('<', i);
    if (lt < 0) { top().childNodes.push(text(html.slice(i))); break; }
    if (lt > i) top().childNodes.push(text(html.slice(i, lt)));
    if (html.startsWith('<!--', lt)) { const end = html.indexOf('-->', lt + 4); i = end < 0 ? n : end + 3; continue; }
    if (html.startsWith('<![CDATA[', lt)) { const end = html.indexOf(']]>', lt + 9); i = end < 0 ? n : end + 3; continue; }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') { const end = html.indexOf('>', lt + 2); i = end < 0 ? n : end + 1; continue; }
    const cm = /^<\/\s*([a-zA-Z][\w:-]*)\s*>/.exec(html.slice(lt, lt + 80));
    if (cm && isRealTag(cm[1], '')) { const at = stack.map((e) => e.nodeName).lastIndexOf(cm[1].toUpperCase()); if (at > 0) stack.length = at; i = lt + cm[0].length; continue; }
    const om = /^<([a-zA-Z][\w:-]*)(?=[\s/>])/.exec(html.slice(lt, lt + 80));
    if (om) {
      const end = findTagEnd(html, lt + 1 + om[1].length);
      if (end >= 0) {
        const inner = html.slice(lt + 1 + om[1].length, end);
        if (isRealTag(om[1], inner)) {
          const name = om[1].toUpperCase(); const sc = /\/\s*$/.test(inner);
          const attrs = inner.trim() ? readAttrMap(sc ? inner.replace(/\/\s*$/, '') : inner) : {};
          const closes = CLOSES[name];
          if (closes) { for (let k = stack.length - 1; k > 0; k--) { const sn = stack[k].nodeName; if (closes.includes(sn)) { stack.length = k; break; } if (['UL','OL','TABLE','TBODY','THEAD','TFOOT','TR','TD','TH','LI','DIV','BLOCKQUOTE'].includes(sn)) break; } }
          const el = new El(name, attrs); top().childNodes.push(el); i = end + 1;
          if (name === 'SCRIPT' || name === 'STYLE') { raw = name; continue; }
          if (!VOID.has(name) && !sc) stack.push(el); continue;
        }
      }
    }
    top().childNodes.push(text('<')); i = lt + 1;
  }
  return root;
}
