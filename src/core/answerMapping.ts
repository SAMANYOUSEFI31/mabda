/**
 * Where does each item of an outside AI's answer belong? Deterministic, in this order — and nothing is applied by itself:
 *   ۱) an EXPLICIT mark the AI was asked to write («Ref: id@vN» = this updates that knowledge; «Section: مسیر» = put it there).
 *      We sent those ids ourselves, so a match is exact; an older version number or an unknown id is said out loud.
 *   ۲) SIMILARITY by rules (title and text words, the same tokens the contradiction engine uses), only among the knowledge the answer's
 *      pack was built from (or everything, when there is no pack): «به‌روزرسانی X» / «تکراری X»; a section is only offered, when the
 *      text names it or names an item that lives there.
 *   ۳) otherwise «تازه», with no section guess.
 * An AI is never the basis of a mapping. Every mapping carries a short reason the person reads, and she can change it. Pure.
 */

import type { ContextObject, ContextType, Thought, TreeNode, UsedContextRef } from '../types';
import { labelOf } from './nodeTree';
import type { ParsedBlock } from './answerParser';
import { contextTypeOf, isContextKind, isThoughtKind } from './answerParser';
import { promotionTypesForThought } from './thoughts';
import { isAnswer, needsAnswer } from './answering';
import { clipWords } from './said';
import { stripAbout } from './thoughtAbout';
import { jaccard, normalizeFa, titleTokens } from './contextEngine';
import { sameStatement } from './quickCapture';
import { pathTo } from './nodeFocus';
import { isActiveContext } from './contextStatus';
import { nameLength, namedText } from './namedIn';

export type MapAction = 'new' | 'update' | 'duplicate' | 'ignore';
export interface BlockMapping {
  blockId: string;
  action: MapAction;
  /** the existing knowledge an update / duplicate is about */
  targetId?: string;
  /** the section a NEW item goes to ('' = none): set only from explicit evidence (the answer's «Section:», the thought it continues,
   *  a heading named like a section). A name in the text never fills it: it only offers `hintNodeId` (algorithm gates 3–5, 2026-12-02) */
  nodeId: string;
  /** a section the text NAMES (its own name, or an item of it by its whole title): offered as one tap, never picked */
  hintNodeId?: string;
  basis: 'explicit' | 'similar' | 'none';
  /** a short sentence for the person, in her language */
  reason: string;
  /** the AI named an older version than the current one */
  staleRef?: boolean;
  /** the look-alike (`targetId`) of a NEW item, by its evidence (gate 4): the title words the two share, or that nearly all the
   *  words are the same (no count: the matcher drops «از»، «به»، «است»، so a number would not be the one she counts). Said once, on its
   *  own line; never a bare «شبیه» */
  alike?: { words: string[] } | { text: true };
  /** the item's text without the «Ref:» / «Section:» lines */
  body: string;
  /** the answer named a section that is not in the tree: a NEW section to make for it (her choice), under the named parent if that one exists */
  newSection?: { label: string; parentId?: string };
  /**
   * an OPEN thought of hers this item is about. Knowledge: the suggestion it becomes can close that thought (the same promotion as
   * «تبدیل» in «فکر»: the thought is resolved by the suggestion, she still approves it). Thought: a duplicate of it (action
   * 'duplicate'), never written twice
   */
  thoughtId?: string;
  /** knowledge only: close `thoughtId` with this suggestion — on when the answer named the thought itself (Ref), off when only similar */
  closesThought?: boolean;
  /** thought only: the thoughts a NEW one continues (her request was made from them): kept as its sources, they stay as they are */
  parentIds?: string[];
  /** a second section the text names just as fully as `hintNodeId`: offered next to it, never picked for her */
  altNodeId?: string;
  /** decision only: the options the answer says were looked at and set aside («Rejected: گزینه — دلیل»), kept in the decision's record */
  rejected?: Array<{ title: string; reason: string }>;
}

const SEP = /\s*(?:\/|›|»|«|>|←|\\)\s*/;
/** «بخش: آفر / قیمت ویژه» where «قیمت ویژه» does not exist: suggest it, under «آفر» when that one is found */
export function missingSection(nodes: TreeNode[], place: string): { label: string; parentId?: string } | undefined {
  const segs = place.split(SEP).map((x) => x.trim()).filter(Boolean);
  if (!segs.length) return undefined;
  const label = segs[segs.length - 1].slice(0, 80);
  const parent = segs.length > 1 ? nodeByPath(nodes, segs.slice(0, -1).join(' / ')) : undefined;
  return { label, ...(parent ? { parentId: parent.id } : {}) };
}

export interface MapContext {
  objects: ContextObject[]; nodes: TreeNode[];
  /** what the answer's pack was built from (absent = the answer has no pack) */ pack?: UsedContextRef[] | null;
  /** her thoughts (only the open ones are looked at) */ thoughts?: Array<Pick<Thought, 'id' | 'kind' | 'text' | 'nodeId' | 'status'>>;
  /** the thoughts the request was made from (its «mabda-thoughts» marker) */ fromThoughts?: string[];
  /** how many items of the answer sit under each heading path (`a › b`): a heading that gathers two or more may become a section */
  pathCounts?: Map<string, number>;
}

const REJECTED = /^\s*(?:[-*•]\s*)?(?:\*\*)?(?:Rejected|ردشده|رد\s*شده|گزینهٔ?\s*ردشده)(?:\*\*)?\s*[:：]\s*(.+?)\s*$/i;
/** «Rejected: گزینه — دلیل» lines of a decision, out of its text (title and reason split on a dash or a colon; a reason may be empty) */
export function extractRejected(body: string): { body: string; rejected: Array<{ title: string; reason: string }> } {
  const rejected: Array<{ title: string; reason: string }> = [];
  const kept: string[] = [];
  for (const l of body.split('\n')) {
    const m = REJECTED.exec(l);
    if (!m) { kept.push(l); continue; }
    const [title, ...rest] = m[1].split(/\s+[—–-]\s+|\s*[:：]\s+/);
    const t = title.replace(/^[«"“*\s]+|[»"”*\s]+$/g, '').trim().slice(0, 120);
    if (t) rejected.push({ title: t, reason: rest.join(' — ').trim().slice(0, 300) });
  }
  return { body: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), rejected };
}

const SAME_THOUGHT = 0.6;
const clipT = (s: string) => clipWords(stripAbout(s), 60);

const REF_LINE = /^\s*(?:Ref|Updates?|Replaces|مرجع|به‌?روزرسانی|بروزرسانی)\s*[:：]\s*(.+?)\s*$/i;
const PLACE_LINE = /^\s*(?:Section|Node|Path|بخش|مسیر)\s*[:：]\s*(.+?)\s*$/i;
const REF_ID = /([A-Za-z0-9][A-Za-z0-9_-]*)@v(\d+)/;

/** the optional «Ref:» and «Section:» lines at the top of an item, split from the text itself */
export function extractMeta(markdown: string): { ref?: string; place?: string; body: string } {
  const lines = markdown.replace(/\r/g, '').split('\n');
  let ref: string | undefined, place: string | undefined;
  let i = 0;
  while (i < lines.length && i < 4) {
    const l = lines[i];
    const r = REF_LINE.exec(l), p = PLACE_LINE.exec(l);
    // only the markdown wrapping around the value goes (`id`, **id**) — never the underscores INSIDE an id
    if (r && !ref) ref = r[1].replace(/^[`*_\s]+|[`*_\s]+$/g, '');
    else if (p && !place) place = p[1].replace(/^[`*_\s]+|[`*_\s]+$/g, '');
    else if (l.trim()) break;
    i++;
  }
  return { ...(ref ? { ref } : {}), ...(place ? { place } : {}), body: lines.slice(i).join('\n').trim() };
}

/** «کسب‌وکار / آفر / قیمت» → the section with exactly that path (or, failing that, the one section with that last name) */
export function nodeByPath(nodes: TreeNode[], path: string): TreeNode | undefined {
  const segs = path.split(/\s*(?:\/|›|»|«|>|←|\\)\s*/).map(normalizeFa).filter(Boolean);
  if (!segs.length) return undefined;
  const full = nodes.filter((n) => { const p = pathTo(nodes, n.id).map((c) => normalizeFa(c.label)); return p.length >= segs.length && segs.every((s, i) => p[p.length - segs.length + i] === s); });
  if (full.length === 1) return full[0];
  if (full.length > 1) return undefined;
  const last = nodes.filter((n) => normalizeFa(n.label) === segs[segs.length - 1]);
  return last.length === 1 ? last[0] : undefined;
}

const live = (o: ContextObject) => isActiveContext(o) && !o.sample;
const headOf = (o: ContextObject, byId: Map<string, ContextObject>): ContextObject | undefined => { let c: ContextObject | undefined = o; for (let i = 0; c && c.status === 'Superseded' && i < 20; i++) c = c.supersededById ? byId.get(c.supersededById) : undefined; return c && live(c) ? c : undefined; };

/**
 * The answer's own headings against her tree («Tree-to-tree»): the deepest heading of the item's path (its own title included) that
 * IS one of her sections (the same name, or the same words in the same order), and — only when that match is an ancestor heading — the heading right
 * under it that is not a section yet but gathers two or more items: «make it, under the matched one». At most ONE new level.
 */
export function sectionFromHeadings(block: Pick<ParsedBlock, 'path' | 'title' | 'method'>, nodes: TreeNode[], pathCounts?: Map<string, number>): { node?: TreeNode; heading?: string; fresh?: { label: string; parentId?: string; heading: string } } {
  if (block.method !== 'structure' || !block.path) return {};
  const chain = [...block.path, block.title].filter(Boolean);
  const byWords = (h: string) => {
    const exact = nodeByPath(nodes, h.replace(/[/›»«>←\\]/g, ' '));
    if (exact) return exact;
    // otherwise only the same words in the same order (sameStatement): «قیمت فروش عمده محصول» shares 3 of 4 words with
    // «قیمت فروش محصول» and is another section; this match fills the section field, so a likeness never decides it
    // — or the same parts joined by «و» in another order («بازاریابی و محتوا» = «محتوا و بازاریابی»: a list of names commutes)
    const parts = (t: string) => t.split(/\s+و\s+/).map((x) => x.trim()).filter(Boolean);
    const sameList = (a: string, b: string) => { const x = parts(a), y = parts(b); if (x.length < 2 || x.length !== y.length) return false; const left = [...y]; return x.every((p) => { const i = left.findIndex((q) => sameStatement(p, q)); if (i < 0) return false; left.splice(i, 1); return true; }); };
    const hits = nodes.filter((n) => sameStatement(h, n.label) || sameList(h, n.label));
    return hits.length === 1 ? hits[0] : undefined;
  };
  for (let i = chain.length - 1; i >= 0; i--) {
    const node = byWords(chain[i]);
    if (!node) continue;
    // the heading under the match (an ancestor of the item, not its own title) gathers 2+ items and is not one of her sections
    const next = i + 1 < chain.length - 1 ? chain[i + 1] : undefined;
    const key = next ? chain.slice(0, i + 2).join(' › ') : '';
    if (next && (pathCounts?.get(key) ?? 0) >= 2) return { node, heading: chain[i], fresh: { label: next.slice(0, 80), parentId: node.id, heading: next } };
    return { node, heading: chain[i] };
  }
  return {};
}

/**
 * The section a text points at, by NAME only (`namedIn.ts`), one rule for thoughts and knowledge. What a name proves depends on what
 * it is made of, never on a list of common words (§۱۱۲):
 *   - a name of two words or more, the section's own or the whole title of an item that lives there, is hardly ever said by chance;
 *   - ONE word («کار»، «زندگی») is an ordinary word of the language. It counts only when the text points at it («بخش کار»، «کار: …»),
 *     or when a second, different name of the same section stands in the text too («سلامت» and its item «باشگاه»; the two halves of
 *     «ارسال و پرداخت», in any order: a list of names commutes, as in `sectionFromHeadings`).
 * The strongest wins; a second section is offered only when it is just as strong; three or more point nowhere. It is a hint, never a
 * choice: the field stays empty and the section is offered (a chip) with the name that points at it.
 */
function hintByName(text: string, ctx: MapContext): (Pick<BlockMapping, 'nodeId' | 'hintNodeId' | 'altNodeId' | 'basis'> & { say: string }) | null {
  const said = namedText(text);
  const long = (name: string) => nameLength(name) > 1 && titleTokens(name).size > 1;
  const found = new Map<string, { size: number; say: string }>();
  const ones = new Map<string, string[]>();
  const see = (nodeId: string, name: string, say: string, enough: boolean) => {
    if (!enough) { const l = ones.get(nodeId) ?? []; if (!l.some((x) => sameStatement(x, name))) ones.set(nodeId, [...l, name]); return; }
    const size = nameLength(name);
    if (size > (found.get(nodeId)?.size ?? 0)) found.set(nodeId, { size, say });
  };
  for (const n of ctx.nodes) {
    if (said.has(n.label)) see(n.id, n.label, `نام بخش «${n.label}» در متن آمده`, long(n.label) || said.pointsAt(n.label));
    else for (const half of n.label.split(/\s+و\s+/)) if (half !== n.label && said.has(half)) see(n.id, half, '', false);
  }
  for (const o of ctx.objects) {
    if (!o.nodeId || !live(o) || !said.has(o.title)) continue;
    const label = labelOf(ctx.nodes, o.nodeId, '');
    if (label) see(o.nodeId, o.title, `«${o.title}» از بخش «${label}» در متن آمده`, long(o.title));
  }
  for (const [id, l] of ones) if (l.length > 1 && !found.has(id)) found.set(id, { size: 2, say: `«${l[0]}» و «${l[1]}» در متن آمده‌اند و هر دو نشانهٔ بخش «${labelOf(ctx.nodes, id, '')}»‌اند` });
  const top = Math.max(0, ...[...found.values()].map((f) => f.size));
  const best = [...found].filter(([, f]) => f.size === top);
  if (!best.length || best.length > 2) return null;
  const [[id, first], second] = best;
  return { nodeId: '', hintNodeId: id, ...(second ? { altNodeId: second[0] } : {}), basis: 'similar', say: `${first.say}${second ? `، و ${second[1].say}` : ''}.` };
}

const DUP_CONTENT = 0.85;
const SIMILAR_TITLE = 0.6;

export function mapBlock(block: ParsedBlock, ctx: MapContext): BlockMapping {
  const meta = extractMeta(block.markdown);
  const body = meta.body || block.markdown;
  const base = { blockId: block.id, body };
  const open = (ctx.thoughts ?? []).filter((t) => t.status === 'open');
  const thoughtById = new Map(open.map((t) => [t.id, t]));
  const refId = meta.ref ? (REF_ID.exec(meta.ref)?.[1] ?? meta.ref.trim()) : undefined;
  const refThought = refId ? thoughtById.get(refId) : undefined;
  if (!isContextKind(block.kind)) {
    // a thought of the answer (or a paragraph she wants to keep) is not knowledge: it is a THOUGHT, which is hers and never truth,
    // so it needs no approval to be written down (the user, 2026-11-28). It still needs a home: the section the answer named, else
    // the thought it continues, else where similar knowledge lives, else none (the same rules as new knowledge, below)
    if (!isThoughtKind(block.kind) && block.kind !== 'paragraph' && block.kind !== 'note') return { ...base, action: 'ignore', nodeId: '', basis: 'none', reason: 'این دانش نیست؛ با دکمه‌های خودش ذخیره می‌شود.' };
    const action: MapAction = block.kind === 'paragraph' ? 'ignore' : 'new';
    // the same thought is already open: never written twice (she can still pick «فکر تازه»)
    const same = block.kind === 'paragraph' || block.kind === 'note' ? undefined : open
      // the SAME thought only: the same text, or the same words in another order. A likeness («۲۰۰ هزار / ۳۰۰ هزار», «پایه / ویژه»)
      // was marked «تکراری» by default and silently not written (heuristicFixtures.ts; precision rule, 2026-11-30)
      .map((t) => ({ t, sc: normalizeFa(t.text) === normalizeFa(body) || normalizeFa(t.text) === normalizeFa(block.title) || sameStatement(body, t.text) ? 1 : 0 }))
      .filter((x) => x.sc >= SAME_THOUGHT && x.t.id !== refThought?.id).sort((a, b2) => b2.sc - a.sc || a.t.id.localeCompare(b2.t.id))[0];
    if (same) return { ...base, action: 'duplicate', thoughtId: same.t.id, nodeId: same.t.nodeId, basis: 'similar', reason: `همین را در «فکر» داری: «${clipT(same.t.text)}»${same.t.nodeId ? ` در بخش «${labelOf(ctx.nodes, same.t.nodeId, '')}»` : ''}.` };
    // what it continues: the thought the answer named, else the thoughts the request was made from
    // (a note continues nothing: it is only kept, so it needs a section and no more)
    const parents = block.kind === 'note' ? [] : refThought ? [refThought.id] : (ctx.fromThoughts ?? []).filter((id) => thoughtById.has(id));
    const from = parents.length ? { parentIds: parents } : {};
    const fromNote = refThought && block.kind !== 'note' ? ` ادامهٔ فکر «${clipT(refThought.text)}» است؛ آن فکر دست نمی‌خورد.` : parents.length ? ` از ${parents.length === 1 ? 'فکری' : 'فکرهایی'} که درخواست از ${parents.length === 1 ? 'آن' : 'آن‌ها'} ساخته شد می‌آید و ${parents.length === 1 ? 'منبعش' : 'منبع‌هایش'} می‌ماند.` : '';
    const place = meta.place ? nodeByPath(ctx.nodes, meta.place) : undefined;
    if (place) return { ...base, ...from, action, nodeId: place.id, basis: 'explicit', reason: `بخش را خود متن گفته: «${meta.place}».${fromNote}` };
    const fresh = meta.place ? missingSection(ctx.nodes, meta.place) : undefined;
    if (fresh) return { ...base, ...from, action, nodeId: '', basis: 'explicit', newSection: fresh, reason: `بخش «${meta.place}» که در متن آمده هنوز نیست؛ می‌شود ساختش.${fromNote}` };
    const parentNodes = [...new Set(parents.map((id) => thoughtById.get(id)!.nodeId).filter(Boolean))];
    if (parentNodes.length === 1) return { ...base, ...from, action, nodeId: parentNodes[0], basis: 'explicit', reason: `بخش «${labelOf(ctx.nodes, parentNodes[0], '')}» همان جای ${parents.length === 1 ? 'فکری' : 'فکرهایی'} است که ادامه می‌دهد.${fromNote}` };
    const heads = sectionFromHeadings(block, ctx.nodes, ctx.pathCounts);
    if (heads.fresh) return { ...base, ...from, action, nodeId: '', basis: 'explicit', newSection: { label: heads.fresh.label, parentId: heads.fresh.parentId }, reason: `تیتر «${heads.heading}» در متن، همان بخش «${heads.node!.label}» است و «${heads.fresh.heading}» زیرش هنوز بخش نیست؛ می‌شود آن را ساخت.${fromNote}` };
    if (heads.node) return { ...base, ...from, action, nodeId: heads.node.id, basis: 'explicit', reason: `تیتر «${heads.heading}» در متن، همان بخش «${heads.node.label}» است.${fromNote}` };
    const hint = hintByName(`${block.title}\n${body}`, ctx);
    if (hint) { const { say, ...at } = hint; return { ...base, ...from, action, ...at, reason: `${say}${fromNote}` }; }
    return { ...base, ...from, action, nodeId: '', basis: 'none', reason: `بخشی برایش پیدا نشد؛ خودت انتخاب کن.${fromNote}` };
  }
  const known = withThought(mapKnowledge(block, ctx, meta, body, base, refThought), block, ctx, open, refThought);
  if (block.kind !== 'decision') return known;
  const r = extractRejected(known.body);
  return r.rejected.length ? { ...known, body: r.body, rejected: r.rejected } : known;
}

/**
 * Knowledge that answers one of her open thoughts: the answer named it (Ref: the thought's id) → the suggestion closes it, on by
 * default; else the closest of the request's own thoughts it shares words with → offered, off by default (never another thought of the space).
 * Only thoughts that may become this kind of knowledge (promotionTypesForThought). An assumption never: it reaches truth only by
 * her own «درست بود» (decisions §۵۸), so an answer that names one is set aside with that sentence.
 */
function withThought(m: BlockMapping, block: ParsedBlock, ctx: MapContext, open: NonNullable<MapContext['thoughts']>, refThought: NonNullable<MapContext['thoughts']>[number] | undefined): BlockMapping {
  if (!isContextKind(block.kind)) return m;
  const type: ContextType = contextTypeOf(block.kind);
  // a text that only says the question again closes nothing (§۱۷۲)
  const fits = (t: { kind: Thought['kind']; text: string }) => promotionTypesForThought(t.kind ?? 'idea').includes(type) && (!needsAnswer(t.kind) || isAnswer(t.text, m.body));
  if (refThought) {
    if (refThought.kind === 'assumption') return { ...m, action: 'ignore', targetId: undefined, thoughtId: refThought.id, basis: 'explicit', reason: `در متن آمده که این دربارهٔ فرض «${clipT(refThought.text)}» است. فرض فقط وقتی به مبنا می‌رود که خودت در «فکر» بگویی «درست بود».` };
    if (fits(refThought)) return { ...m, action: m.action === 'duplicate' ? m.action : 'new', ...(m.action === 'duplicate' ? {} : { targetId: undefined }), nodeId: m.basis === 'explicit' && m.nodeId ? m.nodeId : refThought.nodeId, basis: 'explicit', thoughtId: refThought.id, closesThought: m.action !== 'duplicate', reason: `در متن آمده که این جواب فکر «${clipT(refThought.text)}» است.` };
    return m;
  }
  if (m.action !== 'new') return m;
  const words = titleTokens(`${block.title} ${m.body}`);
  const fromIds = new Set(ctx.fromThoughts ?? []);
  const pick = (list: typeof open, min: number) => list.filter(fits).map((t) => ({ t, sc: jaccard(words, titleTokens(t.text)) }))
    .filter((x) => x.sc >= min).sort((a, b) => b.sc - a.sc || a.t.id.localeCompare(b.t.id))[0]?.t;
  const fromList = open.filter((t) => fromIds.has(t.id));
  // only the request's own thoughts (she sent THOSE to the other tool): the closest one. «The only thought that fits» is no evidence: it
  // offered to close «شاید بسته‌بندی کوچک بزنیم» with every fact of the answer («برداشت از نیمهٔ آبان شروع می‌شود»; §۱۱۲). Any other open
  // thought of the space is never offered on shared words (a 30% overlap brought up unrelated thoughts; she has «Ref:» and «فکر»)
  const near = pick(fromList, 0.15);
  return near ? { ...m, thoughtId: near.id, closesThought: false } : m;
}

function mapKnowledge(block: ParsedBlock, ctx: MapContext, meta: ReturnType<typeof extractMeta>, body: string, base: { blockId: string; body: string }, refThought: unknown): BlockMapping {
  const byId = new Map(ctx.objects.map((o) => [o.id, o]));
  const placed = meta.place ? nodeByPath(ctx.nodes, meta.place) : undefined;
  const placeNote = meta.place && !placed ? ` بخش «${meta.place}» که در متن آمده پیدا نشد.` : '';
  const sameText = (o: ContextObject) => normalizeFa(`${o.title}\n${o.content}`) === normalizeFa(`${block.title}\n${body}`) || normalizeFa(o.content) === normalizeFa(body);
  let unknownRef = '';

  // ۱) the explicit reference
  if (meta.ref && !refThought) {
    const m = REF_ID.exec(meta.ref);
    const id = m ? m[1] : meta.ref.trim();
    const hit = byId.get(id);
    if (hit) {
      const head = headOf(hit, byId);
      const target = head ?? hit;
      const stale = m ? Number(m[2]) < hit.version : false;
      const note = stale ? ` در متن نسخهٔ ${m![2]} آمده؛ الان نسخهٔ ${hit.version} است.` : '';
      if (head && head.status === 'Confirmed') {
        if (sameText(head)) return { ...base, action: 'duplicate', targetId: head.id, nodeId: head.nodeId, basis: 'explicit', staleRef: stale, reason: `در متن آمده که این «${head.title}» است و نوشته‌اش همان است که الان داری.` };
        return { ...base, action: 'update', targetId: head.id, nodeId: head.nodeId, basis: 'explicit', staleRef: stale, reason: `در متن آمده که این به‌روزرسانی «${head.title}» است${head.id !== hit.id ? ' (که جایگزین شده)' : ''}.${note}` };
      }
      if (head) return { ...base, action: 'duplicate', targetId: head.id, nodeId: head.nodeId, basis: 'explicit', staleRef: stale, reason: `در متن آمده که این دربارهٔ «${head.title}» است که هنوز منتظر تأیید توست؛ اول آن را تأیید کن.` };
      unknownRef = `«${target.title}» بایگانی یا جایگزین‌شده و بدون نسخهٔ فعلی است.`;
    } else if (!refThought) unknownRef = `شناسهٔ «${meta.ref}» که در متن آمده در این فضا نیست.`;
  }

  // ۲) similarity, only among what the pack was built from (or everything when there is no pack)
  const packIds = ctx.pack && ctx.pack.length ? new Set(ctx.pack.map((u) => u.id)) : null;
  const pool = ctx.objects.filter((o) => live(o) && o.content.trim() && (!packIds || packIds.has(o.id)));
  const tt = titleTokens(block.title), ct = titleTokens(body);
  const scored = pool.map((o) => ({ o, t: jaccard(tt, titleTokens(o.title)), c: jaccard(ct, titleTokens(o.content)) }))
    .map((x) => ({ ...x, score: x.t + x.c * 0.5 })).filter((x) => x.t >= 0.3 || x.c >= 0.25).sort((a, b) => b.score - a.score || a.o.title.localeCompare(b.o.title));
  const best = scored[0];
  const scope = packIds ? 'در مبنایی که این درخواست از آن ساخته شد' : 'در مبنای موجود';
  // a default that ACTS (skips the item, or makes a draft over a truth) needs certainty: the same text or the same words for
  // «تکراری», the same title for «به‌روزرسانی». A likeness only names the look-alike and leaves the item «تازه»; «به‌روزرسانی» and
  // «تکراری» of it stay one choice away. Before, 85% shared words skipped «۳۰ میلیون» as a copy of «۲۰ میلیون», and a 60%-similar
  // title («ساعت کاری دفتر تهران / شیراز») proposed replacing the other office's text (heuristicFixtures.ts; precision rule, 2026-11-30)
  const pre0 = unknownRef ? `${unknownRef} ` : '';
  // the same TEXT under another title is another item («ساعت کاری دفتر تهران / شیراز: از ۹ تا ۵»): the title counts too, unless
  // the item's title is only the start of its own text (an item without a heading of its own)
  const titleFromBody = !block.title.trim() || normalizeFa(body).startsWith(normalizeFa(block.title.replace(/…$/, '')));
  const sameItem = (o: ContextObject) => normalizeFa(`${o.title}\n${o.content}`) === normalizeFa(`${block.title}\n${body}`)
    || ((normalizeFa(o.content) === normalizeFa(body) || sameStatement(body, o.content)) && (titleFromBody || sameStatement(block.title, o.title)));
  // the same item is a fact about the text, so it is looked for in everything she has, not only in the pack; and when nothing is
  // found the reason says only where the item goes, never «تازه است»: another wording of it may well be there (decisions §۹۲)
  const same = best && sameItem(best.o) ? best.o : ctx.objects.find((o) => live(o) && o.content.trim() && sameItem(o));
  if (same) {
    return { ...base, action: 'duplicate', targetId: same.id, nodeId: same.nodeId, basis: 'similar', reason: `${pre0}${!packIds || packIds.has(same.id) ? scope : 'در مبنای موجود'} «${same.title}» همین متن را دارد.` };
  }
  // the same title is not yet the same thing («تخفیف»، «قیمت»، «جلسه»، «نکته» name a kind of thing, and two of them are two things:
  // bench B4, 4 of 6 wrong). «به‌روزرسانی» is the default only where it is provable: the target is a single-valued slot of the space
  // (`slotKey`: a template's «قیمت اشتراک»). Until 1405/09/13 also «the same claim with another number» (valueClaim): not provable
  // («۲ میلیون شد / ۳ میلیون شد» are two events), so not a default (decisions §۷۳). Otherwise the same title only names the
  // look-alike, below, and «به‌روزرسانی» stays one choice away
  if (best && sameStatement(block.title, best.o.title) && best.o.slotKey) {
    if (best.o.status === 'Confirmed') return { ...base, action: 'update', targetId: best.o.id, nodeId: best.o.nodeId, basis: 'similar', reason: `${pre0}عنوانش همان «${best.o.title}» است و متنش فرق دارد؛ برای همین به‌روزرسانی آن پیشنهاد شد.` };
    return { ...base, action: 'duplicate', targetId: best.o.id, nodeId: best.o.nodeId, basis: 'similar', reason: `«${best.o.title}» با همین عنوان از قبل در انتظار تأیید است.` };
  }
  const lookAlike = best && (best.c >= DUP_CONTENT || best.t >= SIMILAR_TITLE) ? best.o : undefined;
  // a likeness is said by its evidence, never as «شبیه» alone (gate 4: checkable at a glance): the shared title words (drawn inside
  // the other title), or that the two texts have nearly the same words; once, on its own line, not in `reason` (1405/09/13)
  const like = lookAlike ? { targetId: lookAlike.id, alike: likeEvidence(best!, tt) } : {};

  // ۳) new — the section: the one she named, else where the most similar knowledge lives, else none
  const pre = unknownRef ? `${unknownRef} ` : '';
  if (placed) return { ...base, ...like, action: 'new', nodeId: placed.id, basis: 'explicit', reason: `${pre}بخش را خود متن گفته: «${meta.place}».` };
  const fresh = meta.place ? missingSection(ctx.nodes, meta.place) : undefined;
  if (fresh) return { ...base, ...like, action: 'new', nodeId: '', basis: 'explicit', newSection: fresh, reason: `${pre}بخش «${meta.place}» که در متن آمده هنوز نیست، پس ساختنش پیشنهاد شد.` };
  const heads = sectionFromHeadings(block, ctx.nodes, ctx.pathCounts);
  if (heads.fresh) return { ...base, ...like, action: 'new', nodeId: '', basis: 'explicit', newSection: { label: heads.fresh.label, parentId: heads.fresh.parentId }, reason: `${pre}تیتر «${heads.heading}» در متن، همان بخش «${heads.node!.label}» است و «${heads.fresh.heading}» زیرش هنوز بخش نیست؛ می‌شود آن را ساخت.` };
  if (heads.node) return { ...base, ...like, action: 'new', nodeId: heads.node.id, basis: 'explicit', reason: `${pre}تیتر «${heads.heading}» در متن، همان بخش «${heads.node.label}» است.` };
  const hint = hintByName(`${block.title}\n${body}`, ctx);
  if (hint) { const { say, ...at } = hint; return { ...base, ...like, action: 'new', ...at, reason: `${pre}${say}${placeNote}` }; }
  return { ...base, ...like, action: 'new', nodeId: '', basis: 'none', reason: `${pre}بخشی برایش پیدا نشد؛ خودت انتخاب کن.${placeNote}` };
}

/** what the look-alike shares, so she can check it: the same title words, or nearly the whole text */
function likeEvidence(best: { o: ContextObject; t: number }, tt: Set<string>): NonNullable<BlockMapping['alike']> {
  if (best.t >= SIMILAR_TITLE) { const other = titleTokens(best.o.title); return { words: [...tt].filter((w) => other.has(w)) }; }
  return { text: true };
}

/** a title cut into its words, each marked when it is one of `words` (the look-alike's shared title words, drawn in place) */
export function markWords(title: string, words: readonly string[]): Array<{ text: string; shared: boolean }> {
  const set = new Set(words);
  return title.split(/(\s+)/).filter(Boolean).map((text) => ({ text, shared: /\S/.test(text) && [...titleTokens(text)].some((w) => set.has(w)) }));
}

/** how many items sit under each heading path of the answer (`a`, `a › b`, …) */
export function headingCounts(blocks: ParsedBlock[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const b of blocks) {
    const chain = [...(b.path ?? []), b.title].filter(Boolean);
    for (let i = 1; i < chain.length; i++) { const k = chain.slice(0, i).join(' › '); counts.set(k, (counts.get(k) ?? 0) + 1); }
  }
  return counts;
}

export function mapAnswer(blocks: ParsedBlock[], ctx: MapContext): Map<string, BlockMapping> {
  const c = { ...ctx, pathCounts: ctx.pathCounts ?? headingCounts(blocks) };
  return new Map(blocks.map((b) => [b.id, mapBlock(b, c)]));
}

export const ACTION_FA: Record<MapAction, string> = { new: 'تازه', update: 'به‌روزرسانی', duplicate: 'تکراری', ignore: 'نادیده بگیر' };
