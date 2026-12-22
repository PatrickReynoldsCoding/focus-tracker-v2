// Habits in category groups: which habit belongs where. The groups have an order of their own
// (habit_ord, D98); a category without a place there comes after, in the categories' own order.
// "No category" is last, and each group keeps the order the list came in. Pure: the web app
// (features/habits/Groups.tsx) and the server (/api/status, for the widget and menu bar) both use it.
export const NO_CATEGORY = 'none';

export type GroupCategory = { id: string; label: string; color: string | null; habit_ord?: number | null };
export type Group<T> = { id: string; label: string; color: string | null; items: T[] };

const placeOf = (c: GroupCategory) => c.habit_ord ?? Number.MAX_VALUE;

/** The categories as the habit groups are ordered. */
export const inHabitOrder = <C extends GroupCategory>(categories: C[]): C[] => [...categories].sort((a, b) => placeOf(a) - placeOf(b));

export type GroupMove = 'top' | 'up' | 'down';

/**
 * Every category id in habit order after moving one group. `shown`: the groups on screen, in order; up and down
 * go past the next one shown, so a move is always seen. Null when there is nowhere to go.
 */
export function moveGroup(categories: GroupCategory[], shown: string[], id: string, to: GroupMove): string[] | null {
  const groups = shown.filter((x) => x !== NO_CATEGORY);
  const at = groups.indexOf(id);
  const next = groups[to === 'down' ? at + 1 : at - 1];
  if (at < 0 || !next) return null;
  const order = inHabitOrder(categories).map((c) => c.id).filter((x) => x !== id);
  order.splice(to === 'top' ? 0 : order.indexOf(next) + (to === 'down' ? 1 : 0), 0, id);
  return order;
}

/** With no category on any item there is one group, `NO_CATEGORY`, which is drawn with no heading. */
export function groupByCategory<T>(items: T[], categoryOf: (item: T) => string | null | undefined, categories: GroupCategory[]): Group<T>[] {
  const known = new Set(categories.map((c) => c.id));
  const idOf = (item: T) => {
    const id = categoryOf(item);
    return id && known.has(id) ? id : NO_CATEGORY;
  };
  const all = [...inHabitOrder(categories), { id: NO_CATEGORY, label: 'No category', color: null }];
  return all.map((c) => ({ id: c.id, label: c.label, color: c.color, items: items.filter((x) => idOf(x) === c.id) })).filter((g) => g.items.length);
}

export const isFlat = (groups: { id: string }[]) => groups.every((g) => g.id === NO_CATEGORY);
