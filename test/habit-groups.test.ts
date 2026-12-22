import { describe, expect, it } from 'vitest';
import { call } from './helpers';
import { groupByCategory, inHabitOrder, isFlat, moveGroup, NO_CATEGORY, type GroupCategory } from '../src/core/habit-groups';

const categories: GroupCategory[] = [
  { id: 'health', label: 'Health', color: 'green' },
  { id: 'home', label: 'Home', color: 'red' },
];
const habit = (id: string, category_id: string | null) => ({ id, category_id });
const group = (items: ReturnType<typeof habit>[]) => groupByCategory(items, (h) => h.category_id, categories);

describe('habit category groups', () => {
  it('follows the categories’ order, keeps each group’s order and puts No category last', () => {
    const groups = group([habit('a', null), habit('b', 'home'), habit('c', 'health'), habit('d', 'home')]);
    expect(groups.map((g) => [g.label, g.items.map((h) => h.id)])).toEqual([
      ['Health', ['c']],
      ['Home', ['b', 'd']],
      ['No category', ['a']],
    ]);
  });

  it('treats a category that is gone as No category', () => {
    expect(group([habit('a', 'deleted')]).map((g) => g.id)).toEqual([NO_CATEGORY]);
  });

  it('is flat only when no habit has a category', () => {
    expect(isFlat(group([habit('a', null)]))).toBe(true);
    expect(isFlat(group([habit('a', null), habit('b', 'home')]))).toBe(false);
  });
});

describe('the habit groups’ own order (D98)', () => {
  const cats: GroupCategory[] = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id, color: null }));
  const placed = (places: Record<string, number>) => cats.map((c) => ({ ...c, habit_ord: places[c.id] ?? null }));

  it('puts placed categories first, then the others in the categories’ order', () => {
    expect(inHabitOrder(placed({ d: 1 })).map((c) => c.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(inHabitOrder(placed({})).map((c) => c.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('moves a group past the next one shown, not past one that is off screen', () => {
    expect(moveGroup(cats, ['a', 'd', NO_CATEGORY], 'd', 'up')).toEqual(['d', 'a', 'b', 'c']);
    expect(moveGroup(cats, ['a', 'c'], 'a', 'down')).toEqual(['b', 'c', 'a', 'd']);
    expect(moveGroup(cats, ['a', 'b', 'd'], 'd', 'up')).toEqual(['a', 'd', 'b', 'c']);
    expect(moveGroup(cats, ['b', 'c', 'd'], 'd', 'top')).toEqual(['d', 'a', 'b', 'c']);
  });

  it('has nowhere to go at an end, nor for No category', () => {
    expect(moveGroup(cats, ['a', 'b'], 'a', 'up')).toBeNull();
    expect(moveGroup(cats, ['a', 'b'], 'a', 'top')).toBeNull();
    expect(moveGroup(cats, ['a', 'b', NO_CATEGORY], 'b', 'down')).toBeNull();
    expect(moveGroup(cats, ['a', NO_CATEGORY], NO_CATEGORY, 'up')).toBeNull();
  });
});

describe('habit groups in /api/status (widget and menu bar)', () => {
  it('is empty until a habit has a category, then lists today’s habits by category', async () => {
    const m = { mode: (await call('POST', '/modes', { label: `Habit groups ${Math.random().toString(36).slice(2, 8)}` })).id as string };
    const run = await call('POST', '/habits', { name: 'Run', sessions: 1, per: 'day' }, m);
    const stretch = await call('POST', '/habits', { name: 'Stretch', sessions: 1, per: 'day' }, m);
    expect((await call('GET', '/status', undefined, m)).habit_groups).toEqual([]);
    const health = await call('POST', '/categories', { label: 'Health', color: 'green' }, m);
    await call('PATCH', `/habits/${stretch.id}`, { category_id: health.id }, m);
    expect((await call('GET', '/status', undefined, m)).habit_groups).toEqual([
      { id: health.id, label: 'Health', habit_ids: [stretch.id] },
      { id: 'none', label: 'No category', habit_ids: [run.id] },
    ]);
  });

  it('follows the order set for habits, leaves the categories’ order alone, and one undo puts it back', async () => {
    const m = { mode: (await call('POST', '/modes', { label: `Habit order ${Math.random().toString(36).slice(2, 8)}` })).id as string };
    const ids: string[] = [];
    for (const label of ['Coding', 'Music', 'Daily']) {
      const c = await call('POST', '/categories', { label }, m);
      ids.push(c.id);
      await call('POST', '/habits', { name: `${label} habit`, sessions: 1, per: 'day', category_id: c.id }, m);
    }
    const labels = async () => (await call('GET', '/status', undefined, m)).habit_groups.map((g: { label: string }) => g.label);
    expect(await labels()).toEqual(['Coding', 'Music', 'Daily']);
    await call('PUT', '/categories/habit-order', { ids: [ids[2], 'gone', ids[0], ids[1]] }, m);
    expect(await labels()).toEqual(['Daily', 'Coding', 'Music']);
    expect((await call('GET', '/categories', undefined, m)).map((c: { label: string }) => c.label)).toEqual(['Coding', 'Music', 'Daily']);
    await call('POST', '/undo', {}, m);
    expect(await labels()).toEqual(['Coding', 'Music', 'Daily']);
  });
});
