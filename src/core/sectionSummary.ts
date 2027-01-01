/**
 * What a section's page says first (decisions §۱۷۷): what is registered here, what applies here from somewhere else, the open thoughts,
 * the notes and the outputs of it, newest first. The HOME of an item and where it APPLIES are two lists, never one: an item is
 * registered in one place and can hold in many. Each list is made by the rule of the list it leads to, so a number here is what that list
 * shows. Pure.
 */
import type { ContextObject, ContextRelationship, GeneratedDeliverable, Note, StoredFile, TreeNode } from '../types';
import { fromElsewhere } from './nodeFocus';
import type { FromElsewhere } from './nodeFocus';
import { inBranch, outputPlace } from './outputPlace';
import { newestWritten } from './newestWritten';
import { byTextAge } from './outputText';
import { filesInScope, notesInScope, thinkingSpace, THOUGHT_SPACE_KINDS } from './thinkingSpace';
import type { NoteThinkingItem } from './thinkingMarkers';
import { inSection } from './truthFilter';

export interface SectionSummary {
  /** «ثبت‌شده همین‌جا»: the settled items of the section (and its sub-sections unless `own`) */
  here: ContextObject[];
  /** «از جای دیگر هم این‌جا به کار می‌رود»: settled elsewhere, in force here */
  elsewhere: FromElsewhere[];
  thoughts: NoteThinkingItem[];
  notes: Array<{ id: string; note?: Note; file?: StoredFile }>;
  outputs: GeneratedDeliverable[];
}

export function sectionSummary(
  d: { nodes: TreeNode[]; objects: ContextObject[]; relationships: ContextRelationship[]; thoughts: NoteThinkingItem[]; notes: Note[]; files: StoredFile[]; outputs: GeneratedDeliverable[] },
  at: { nodeId: string; own: boolean }, now: Date | string | number,
): SectionSummary {
  const { nodeId, own } = at;
  const inside = inSection(d.nodes, nodeId, own);
  const here = d.objects.filter((o) => o.status === 'Confirmed' && inside(o)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const ids = new Set(here.map((o) => o.id));
  const open = thinkingSpace({ objects: d.objects, notes: [], thoughts: d.thoughts, nodes: d.nodes, now }, { kinds: THOUGHT_SPACE_KINDS, nodeId, own });
  return {
    here,
    elsewhere: fromElsewhere(d.nodes, d.objects, d.relationships, nodeId, now).filter((x) => !ids.has(x.item.object.id)),
    thoughts: newestWritten(open.thoughts),
    notes: newestWritten([
      ...notesInScope(d.notes, d.nodes, nodeId, own).map((note) => ({ id: note.id, createdAt: note.createdAt, note })),
      ...filesInScope(d.files, d.nodes, nodeId, own).map((file) => ({ id: file.id, createdAt: file.createdAt, file })),
    ]),
    outputs: byTextAge(d.outputs.filter((x) => !x.archivedAt && inBranch(outputPlace(x, d.objects, d.nodes), d.nodes, nodeId, own))),
  };
}
