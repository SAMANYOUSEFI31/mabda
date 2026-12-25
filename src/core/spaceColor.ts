/**
 * A space's own colour (docs/current/design/system/color.md «رنگ فضا»): one of six quiet colours, numbered as the `swatch.<n>-*` tokens.
 * It answers only «which space am I in»: the space's tile and the navigation selection while in it, never content or status.
 * A new space gets the colour its other spaces use least (SPACE_COLOR_ORDER on a tie), so the first five always differ;
 * she can change it in the space menu.
 */
export const SPACE_COLORS = [1, 2, 3, 4, 5, 6] as const;
export type SpaceColor = (typeof SPACE_COLORS)[number];

/** names as the colour menu reads them (aria labels of the swatches); the order is the swatch number */
export const SPACE_COLOR_FA: Record<SpaceColor, string> = { 1: 'فیروزه‌ای', 2: 'گلی', 3: 'پسته‌ای', 4: 'بنفش', 5: 'حنایی', 6: 'خاکی' };

export const spaceColorOf = (x: unknown): SpaceColor | undefined => (typeof x === 'number' && (SPACE_COLORS as readonly number[]).includes(x) ? (x as SpaceColor) : undefined);

/**
 * The order new spaces take the colours in, and which ones are given unasked. All six share one lightness, so for the one man in
 * twelve who sees red and green alike they collapse onto a blue–yellow axis (deuteranopia, protanopia); the order is the one that
 * keeps the first spaces furthest apart for every kind of vision (OKLab distance, Machado 2009 simulation: the first two ≥ 0.095
 * apart in all four). «خاکی» is almost grey: it is there for whoever wants no colour, never handed out unasked.
 */
export const SPACE_COLOR_ORDER: readonly SpaceColor[] = [1, 5, 4, 2, 3];

/** the colour the given spaces use least; ties go to the earliest in SPACE_COLOR_ORDER */
export function nextSpaceColor(used: ReadonlyArray<unknown>): SpaceColor {
  const count = new Map<SpaceColor, number>(SPACE_COLORS.map((c) => [c, 0]));
  for (const u of used) { const c = spaceColorOf(u); if (c) count.set(c, (count.get(c) ?? 0) + 1); }
  let best = SPACE_COLOR_ORDER[0];
  for (const c of SPACE_COLOR_ORDER) if ((count.get(c) ?? 0) < (count.get(best) ?? 0)) best = c;
  return best;
}

/** spaces in the order they were made, each with a colour: a kept one stays, a missing one is given as if it had just been made */
export function withSpaceColors<T extends { color?: unknown }>(spaces: readonly T[]): Array<T & { color: SpaceColor }> {
  const used: SpaceColor[] = [];
  return spaces.map((s) => {
    const color = spaceColorOf(s.color) ?? nextSpaceColor(used);
    used.push(color);
    return { ...s, color };
  });
}
