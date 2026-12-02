import { hasMarkdown } from '../core/answerStructure.ts';
import { cx } from './cx.ts';
import { Markdown } from './Markdown.tsx';

/**
 * The whole text of a truth, a thought or a proposal, wherever it is shown in full: as Markdown when it has any (a table, a list,
 * a heading, a link — written with the bar, pasted from a page, read from a file), else as its own lines. One rule for every such
 * place, so a text never reads as a table in one view and as raw `|` and `###` in the next (docs/ux/decisions.md §۶۵).
 * For a one- or two-line excerpt use `markdownPlain` (src/core/markdownPlain.ts) instead.
 */
export function TextBody({ text, className }: { text: string; className?: string }) {
  return hasMarkdown(text)
    ? <Markdown className={className}>{text}</Markdown>
    : <p className={cx('body whitespace-pre-line text-text-default', className)}>{text}</p>;
}
