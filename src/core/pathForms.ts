/**
 * A path of section names that does not fit its line (decisions §۱۳۰). The LAST name is where she is, so it is the one that
 * stays: the names in the middle give way first, then the start. A name is never cut to make room for another one; a name
 * that is alone and still too long for a line takes a second one, and only past that ends in «…» (whoever draws it does that).
 */
export const PATH_SEP = '›';

/** `null` stands for the names left out («…») */
export type PathForm = Array<string | null>;

/** every way to write the path, from all of it to its last name alone, in the order they are tried */
export function pathForms(path: string[]): PathForm[] {
  const n = path.length;
  if (n <= 1) return [path];
  const forms: PathForm[] = [path];
  // the middle: the first name stays, fewer and fewer of the ones before the last
  for (let tail = n - 2; tail >= 1; tail--) forms.push([path[0], null, ...path.slice(n - tail)]);
  // then the start: the nearest parent while it fits
  if (n > 2) forms.push([null, ...path.slice(-2)]);
  forms.push([null, path[n - 1]], [path[n - 1]]);
  return forms;
}

export const formText = (form: PathForm) => form.map((s) => s ?? '…').join(` ${PATH_SEP} `);

/** the first form that fits; none does: the last name alone */
export const fitPath = (forms: PathForm[], fits: (form: PathForm) => boolean): PathForm => forms.find(fits) ?? forms[forms.length - 1];

/** the whole path as one string, each name in its own direction (FSI … PDI): a Latin name does not pull its neighbours round.
 *  For a hover title or a tooltip, where there is no element to isolate a name with */
export const fullPathText = (path: string[]) => path.map((s) => `\u2068${s}\u2069`).join(` ${PATH_SEP} `);
