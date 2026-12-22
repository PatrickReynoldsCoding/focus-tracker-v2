// The order of a level of the resources outline (D90, D91): its resources and its groups are mixed
// in one order, by `ord`. Used by the server and by the web app, which shows a move before it is saved.

export type Sibling = { id: string; ord: number; kind: 'item' | 'group' };
export type Place = { before_id?: string; after_id?: string };

/** In order; on a tie a resource comes before a group. */
export const sortLevel = <T extends Sibling>(level: T[]): T[] => [...level].sort((a, b) => a.ord - b.ord || Number(a.kind === 'group') - Number(b.kind === 'group'));

/** `count` numbers in order between two neighbours (either may be missing). */
function between(prev: number | undefined, next: number | undefined, count: number): number[] {
  const each = (at: (step: number) => number) => Array.from({ length: count }, (_, i) => at(i + 1));
  if (prev === undefined && next === undefined) return each((step) => step);
  if (prev === undefined) return each((step) => next! - count + step - 1);
  if (next === undefined) return each((step) => prev + step);
  return each((step) => prev + ((next - prev) * step) / (count + 1));
}

const ordsAt = (sorted: Sibling[], index: number, count: number) => between(sorted[index - 1]?.ord, sorted[index]?.ord, count);

/** Where new rows go: a group last, a resource after the last resource (so not below long groups). */
export function ordsForNew(level: Sibling[], kind: Sibling['kind'], count = 1): number[] {
  const sorted = sortLevel(level);
  const index = kind === 'group' ? sorted.length : sorted.map((s) => s.kind).lastIndexOf('item') + 1;
  return ordsAt(sorted, index, count);
}

/** Where a row goes: beside another one of the level, else where a new one would. Null when that row is not there. */
export function ordForPlace(level: Sibling[], kind: Sibling['kind'], { before_id, after_id }: Place): number | null {
  if (!before_id && !after_id) return ordsForNew(level, kind)[0];
  const sorted = sortLevel(level);
  const at = sorted.findIndex((s) => s.id === (before_id ?? after_id));
  if (at < 0) return null;
  return ordsAt(sorted, before_id ? at : at + 1, 1)[0];
}

/** What was in a removed group takes the group's own place, in its order. */
export function ordsInPlaceOf(level: Sibling[], groupId: string, count: number): number[] {
  const sorted = sortLevel(level);
  const at = sorted.findIndex((s) => s.id === groupId);
  return between(sorted[at - 1]?.ord, sorted[at + 1]?.ord, count);
}
