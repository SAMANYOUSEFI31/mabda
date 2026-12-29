/** The kinds of line the canvas draws, and their names. All are flow (what rests on what); the tree is never a line. */

export type EdgeKind = 'dependency' | 'lineage' | 'supersedes';
export const EDGE_LABEL: Record<EdgeKind, string> = { dependency: 'وابسته به', lineage: 'ساخته‌شده از', supersedes: 'جایگزین کرد' };
