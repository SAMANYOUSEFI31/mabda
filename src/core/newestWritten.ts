/** the newest written first; what has no day yet is still on its way, so it was written last. Pure. */
export const newestWritten = <T extends { createdAt?: string }>(items: T[]): T[] => {
  const day = (x: T) => x.createdAt ?? '\uffff';
  return [...items].sort((a, b) => (day(a) < day(b) ? 1 : day(a) > day(b) ? -1 : 0));
};
