/**
 * Where did each line of a note come from: kept, edited IN PLACE, or new? (Note lines ↔ Thoughts, server/db/repo/thoughts.ts → syncNoteThoughts.)
 *
 * Until 1405/09/13 an edited line was paired with its Thought by shared words (15/25/50% Jaccard): an open-domain likeness acting
 * on identity (docs/current/engineering/engines.md: kind 3 never acts). Now it is read from the edit itself, with no threshold:
 *   1. structure — the line diff of the note before and after the save (LCS on whole lines). A line counts as edited in place
 *      only inside a hunk that replaces exactly as many lines as it adds, between unchanged neighbours: the i-th old line ↔ the
 *      i-th new line. A line that moved, or a hunk of 2 → 1 lines, is not an edit of any one line.
 * A Thought IS its line (docs/current/engineering/data-model.md: «یادداشت ماده است، فکر هویت دارد»): the line she edited in place is that Thought revised,
 * whatever she typed — its history shows before and after, so the change is checkable at a glance. No word test is added: an
 * edge word («آیا …»، «… باشد») or a share of words proves nothing more than the position does (gate 10, one rule). A line that
 * moved and changed, or a hunk of 2 → 1, is a new Thought, and the old one stays open with «خط حذف شد»: never a silent re-point.
 */
/** notes past this many lines are not diffed (LCS is quadratic): every changed line is then new, never mis-paired */
const MAX_LINES = 1500;

/** new line index → old line index, for every line kept as it was or edited in place (rule 1); a line not in the map is new */
export function lineOrigins(before: string, after: string): Map<number, number> {
  const a = before.split(/\r?\n/), b = after.split(/\r?\n/);
  const out = new Map<number, number>();
  if (a.length > MAX_LINES || b.length > MAX_LINES) return out;
  const n = a.length, m = b.length;
  // LCS table from the end, so the walk below goes forward
  const L: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  let del: number[] = [], add: number[] = [];
  const flush = () => { if (del.length && del.length === add.length) del.forEach((o, k) => out.set(add[k], o)); del = []; add = []; };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { flush(); out.set(j, i); i++; j++; }
    else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) add.push(j++);
    else del.push(i++);
  }
  flush();
  return out;
}
