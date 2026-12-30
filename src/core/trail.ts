/**
 * Where she was at work (decisions §۱۷۹): one short list behind «ادامهٔ کار» on «خانه» and «آخرین‌ها» in the search, so both say the same.
 * It holds only what leads back, a kind and an id, never a text: titles are read from what the space holds NOW, so a thing deleted or
 * archived since never comes back under its old name. A section is kept with the list and reach she had there. Pure.
 */
import type { SearchHit, SearchIndex, SearchKind } from './globalSearch';
import { SECTION_VIEWS, sectionTitle } from './place';
import type { SectionPlace } from './place';
import type { TreeNode } from '../types';

export type TrailKind = Exclude<SearchKind, 'command' | 'node'>;
export type TrailStep = { kind: 'section'; section: SectionPlace } | { kind: 'session'; id: string } | { kind: TrailKind; id: string };

/** more than any list shows, so what has been deleted since does not leave the lists short */
export const TRAIL_KEPT = 20;
const KINDS: readonly TrailKind[] = ['object', 'thought', 'note', 'asset', 'file'];

/** the work on a thought and the thought itself are one thing in the list: it comes back as she last had it */
const keyOf = (s: TrailStep): string => (s.kind === 'session' ? `thought:${s.id}` : s.kind === 'section' ? `section:${s.section.nodeId}` : `${s.kind}:${s.id}`);
/** newest first; the same thing once, and a section once, as she last had it */
export const pushStep = (trail: readonly TrailStep[], step: TrailStep): TrailStep[] => [step, ...trail.filter((s) => keyOf(s) !== keyOf(step))].slice(0, TRAIL_KEPT);

/** what the device kept, or nothing: a shape this build does not know is left out, never guessed */
export function readTrail(raw: string | null): TrailStep[] {
  let list: unknown;
  try { list = JSON.parse(raw ?? '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.flatMap((x: { kind?: unknown; id?: unknown; section?: Partial<SectionPlace> } | null): TrailStep[] => {
    if (x?.kind === 'section') {
      const s = x.section;
      return typeof s?.nodeId === 'string' && s.view && SECTION_VIEWS.includes(s.view) ? [{ kind: 'section', section: { nodeId: s.nodeId, view: s.view, own: s.own === true } }] : [];
    }
    return typeof x?.id === 'string' && (x.kind === 'session' || KINDS.includes(x.kind as TrailKind)) ? [{ kind: x.kind as TrailKind, id: x.id }] : [];
  }).slice(0, TRAIL_KEPT);
}

/** the way back, newest first, by today's names. `done` leaves out what is settled (a closed thought is no work to go on with) */
export function trailHits(index: SearchIndex, nodes: TreeNode[], trail: readonly TrailStep[], max: number, done: (kind: SearchKind, id: string) => boolean = () => false): SearchHit[] {
  const out: SearchHit[] = [];
  for (const s of trail) {
    if (out.length >= max) break;
    const kind = s.kind === 'section' ? 'node' : s.kind === 'session' ? 'thought' : s.kind, id = s.kind === 'section' ? s.section.nodeId : s.id;
    const found = index.docs.find((x) => x.kind === kind && x.id === id)
      ?? ((kind === 'note' || kind === 'thought') ? index.docs.find((x) => (x.kind === 'note' || x.kind === 'thought') && x.id === id) : undefined);
    if (!found || done(found.kind, id)) continue;
    const d = found;
    const hitKind = d.kind;
    out.push({
      kind: hitKind, id, score: 0,
      title: s.kind === 'section' ? sectionTitle(nodes, s.section) : d.title,
      ...(s.kind === 'section' ? { section: s.section } : {}),
      ...(s.kind === 'session' ? { session: true as const, subtitle: 'نشست' } : d.subtitle ? { subtitle: d.subtitle } : {}), ...(d.path?.length ? { path: d.path } : {}), ...(d.state && s.kind !== 'session' ? { state: d.state } : {}),
    });
  }
  return out;
}
