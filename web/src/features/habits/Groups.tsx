// Habits grouped by category with headings that fold, wherever habits are listed. A folded group
// keeps its count. Each device remembers what is folded, per profile and per place. A hold or a
// right click on a heading moves its group (D98): one order for every list and the Android widget.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { localStorageSet, mode, optimistic, put } from '../../core/api';
import { useFlag } from '../../core/features';
import { useMenuPress, type MenuSpot } from '../../core/item-menu';
import { Menu, MenuItem } from '../../core/menu';
import { signal, useSignal } from '../../core/signal';
import { useData } from '../../core/ui';
import { HEX, PALETTE } from '../category-buttons/CategoryButtons';
import { groupByCategory, isFlat, moveGroup, NO_CATEGORY, type Group, type GroupCategory, type GroupMove } from '../../../../src/core/habit-groups';
import './groups.css';

const foldChanges = signal(0);
const foldKey = (place: string, categoryId: string) => `ft.habit-fold.${mode.value}.${place}.${categoryId}`;

function isFolded(key: string) {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function setFolded(key: string, folded: boolean) {
  localStorageSet(key, folded ? '1' : '0');
  foldChanges.value++;
}

type HabitCategory = { id: string; category_id: string | null };

/** The ways a group can move from where it is, and how to do it. */
type Moves = { to: GroupMove[]; move: (to: GroupMove) => void };

/** The groups for a list of habits (or rows about habits), and how each can move; `habitId` says which habit an item is. */
function useHabitGroups<T>(items: T[], habitId: (item: T) => string): { groups: Group<T>[]; movesOf: (g: Group<T>) => Moves } {
  // Nothing to group asks for nothing: with the Habits feature off the server refuses /habits.
  // A saved copy of a page can still list habits after the feature is switched off.
  const wanted = useFlag('habits') && items.length > 0;
  const { data: categories, setData: setCategories } = useData<GroupCategory[]>(wanted ? '/categories' : null);
  const { data: habits } = useData<HabitCategory[]>(wanted ? '/habits' : null);
  const categoryByHabit = new Map(habits?.map((h) => [h.id, h.category_id]));
  const groups = groupByCategory(items, (x) => categoryByHabit.get(habitId(x)), categories ?? []);
  const shown = groups.map((g) => g.id);
  const orderAfter = (id: string, to: GroupMove) => moveGroup(categories ?? [], shown, id, to);
  const placed = (ids: string[]) => (list: GroupCategory[]) => list.map((c) => ({ ...c, habit_ord: ids.includes(c.id) ? ids.indexOf(c.id) + 1 : null }));
  const movesOf = (g: Group<T>): Moves => ({
    to: (['top', 'up', 'down'] as const).filter((to) => orderAfter(g.id, to)),
    move: (to) => {
      const ids = orderAfter(g.id, to);
      const before = categories;
      if (!ids || !before) return;
      void optimistic(
        () => (setCategories(placed(ids)), () => setCategories(() => before)),
        () => put('/categories/habit-order', { ids }),
        `Moved ${g.label} ${to === 'top' ? 'to the top' : to}`,
      );
    },
  });
  return { groups, movesOf };
}

function Swatch({ color }: { color: string | null }) {
  if (color && HEX.test(color)) return <span class="hg-swatch" style={{ background: color }} aria-hidden="true" />;
  const name = color && PALETTE.includes(color) ? color : 'grey';
  return <span class={`hg-swatch c-${name}`} data-color={name} aria-hidden="true" />;
}

const MOVE_LINES: Record<GroupMove, [icon: string, text: string]> = { top: ['⤒', 'Move to the top'], up: ['▲', 'Move up'], down: ['▼', 'Move down'] };

function Heading<T>({ group, folded, onToggle, summary, moves }: { group: Group<T>; folded: boolean; onToggle: () => void; summary: string; moves: Moves }) {
  const press = useMenuPress();
  const [spot, setSpot] = useState<MenuSpot | null>(null);
  const canMove = group.id !== NO_CATEGORY && moves.to.length > 0;
  return (
    <>
      <button type="button" class="hg-head" aria-expanded={!folded} onClick={onToggle} {...(canMove ? press(setSpot) : {})}>
        <span class="hg-chevron" aria-hidden="true">
          {folded ? '▸' : '▾'}
        </span>
        <Swatch color={group.color} />
        <span class="hg-label">{group.label}</span>
        <span class="hg-summary">{summary}</span>
      </button>
      {spot && (
        <Menu anchor={spot.el} at={spot} label={group.label} onClose={() => setSpot(null)}>
          {moves.to.map((to) => (
            <MenuItem key={to} icon={MOVE_LINES[to][0]} onClick={() => moves.move(to)}>
              {MOVE_LINES[to][1]}
            </MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
}

type GroupsProps<T> = {
  /** Which screen this is: folding here does not fold the same category elsewhere. */
  place: string;
  items: T[];
  habitId: (item: T) => string;
  /** What the heading shows on the right, e.g. "1/2". */
  summary?: (items: T[]) => string;
  children: (items: T[]) => ComponentChildren;
};

const howMany = <T,>(items: T[]) => String(items.length);

export function HabitGroups<T>({ place, items, habitId, summary = howMany, children }: GroupsProps<T>) {
  useSignal(foldChanges);
  const { groups, movesOf } = useHabitGroups(items, habitId);
  if (isFlat(groups)) return <>{children(items)}</>;
  return (
    <div class="hg">
      {groups.map((g) => {
        const key = foldKey(place, g.id);
        const folded = isFolded(key);
        return (
          <div class="hg-group" key={g.id} role="group" aria-label={g.label}>
            <Heading group={g} folded={folded} onToggle={() => setFolded(key, !folded)} summary={summary(g.items)} moves={movesOf(g)} />
            {!folded && children(g.items)}
          </div>
        );
      })}
    </div>
  );
}

/** The same groups as table bodies: a heading row, then the group's rows. */
export function HabitTableBodies<T>({ place, items, habitId, columns, row }: { place: string; items: T[]; habitId: (item: T) => string; columns: number; row: (item: T) => ComponentChildren }) {
  useSignal(foldChanges);
  const { groups, movesOf } = useHabitGroups(items, habitId);
  if (isFlat(groups)) return <tbody>{items.map(row)}</tbody>;
  return (
    <>
      {groups.map((g) => {
        const key = foldKey(place, g.id);
        const folded = isFolded(key);
        return (
          <tbody key={g.id}>
            <tr class="hg-row">
              <th colSpan={columns} scope="colgroup">
                <Heading group={g} folded={folded} onToggle={() => setFolded(key, !folded)} summary={howMany(g.items)} moves={movesOf(g)} />
              </th>
            </tr>
            {!folded && g.items.map(row)}
          </tbody>
        );
      })}
    </>
  );
}
