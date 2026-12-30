import type { SearchKind } from '../../core/globalSearch';
import type { IconName } from '../../ui';

/** the icon of each kind of thing, wherever one line may be any of them: the search and «ادامهٔ کار» */
export const HIT_ICON: Record<SearchKind, IconName> = { command: 'CornerDownLeft', node: 'FolderTree', object: 'BookOpen', asset: 'Package', note: 'StickyNote', thought: 'Thought', file: 'Paperclip' };
export const hitIcon = (h: { kind: SearchKind; session?: true }): IconName => (h.session ? 'NotebookPen' : HIT_ICON[h.kind]);
