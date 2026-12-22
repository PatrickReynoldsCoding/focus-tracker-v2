// Changes to an outline of resources (D90): shown first, then sent; each is one Undo step.
import { del, newId, optimistic, patch, post } from '../../core/api';
import { ordForPlace, ordsForNew, ordsInPlaceOf, type Place } from '../../../../src/core/resource-outline';
import type { Held } from './drag';
import type { Owner } from './model';
import { levelIn, type Group, type Store } from './tree';

export type { Store };
export type SetStore = (fn: (store: Store) => Store) => void;

/** Show a change at once, and put the old rows back when it is refused. */
function show(store: Store, setStore: SetStore, next: Store) {
  return () => {
    setStore(() => next);
    return () => setStore(() => store);
  };
}

export function outlineActions(store: Store, setStore: SetStore, owner: Owner) {
  const { items, groups } = store;
  const newGroup = (id: string, name: string, parentId: string | null): Group => ({
    id,
    name,
    parent_id: parentId,
    project_id: null,
    category_id: null,
    ord: ordsForNew(levelIn(store, parentId), 'group')[0],
    ...owner,
  });
  const put = (s: Store, { kind, id }: Held, groupId: string | null, ord: number): Store =>
    kind === 'item'
      ? { ...s, items: s.items.map((r) => (r.id === id ? { ...r, group_id: groupId, ord } : r)) }
      : { ...s, groups: s.groups.map((g) => (g.id === id ? { ...g, parent_id: groupId, ord } : g)) };
  return {
    addGroup(name: string, parentId: string | null) {
      const id = newId();
      return optimistic(show(store, setStore, { items, groups: [...groups, newGroup(id, name, parentId)] }), () => post('/resource_groups', { id, name, parent_id: parentId, ...owner }));
    },
    renameGroup(id: string, name: string) {
      return optimistic(show(store, setStore, { items, groups: groups.map((g) => (g.id === id ? { ...g, name } : g)) }), () => patch(`/resource_groups/${id}`, { name }));
    },
    /** What is in the group takes its place, one level up. */
    removeGroup(group: Group) {
      const inside = levelIn(store, group.id);
      const ords = ordsInPlaceOf(levelIn(store, group.parent_id), group.id, inside.length);
      const emptied = inside.reduce((s, row, i) => put(s, row, group.parent_id, ords[i]), store);
      const next = { ...emptied, groups: emptied.groups.filter((g) => g.id !== group.id) };
      return optimistic(show(store, setStore, next), () => del(`/resource_groups/${group.id}`), `Removed the group “${group.name}”`);
    },
    move(held: Held, groupId: string | null, place: Place = {}) {
      const ord = ordForPlace(levelIn(store, groupId, held.id), held.kind, place);
      if (ord === null) return;
      return optimistic(show(store, setStore, put(store, held, groupId, ord)), () => post('/resource-outline/move', { ...held, group_id: groupId, ...place }));
    },
  };
}
