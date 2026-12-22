// Changes to an outline of resources (D90): shown first, then sent; each is one Undo step.
import { del, newId, optimistic, patch, post } from '../../core/api';
import type { Owner, Resource } from './model';
import { placed, type Group, type Place } from './tree';

export type Store = { items: Resource[]; groups: Group[] };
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
  const newGroup = (id: string, name: string, parentId: string | null): Group => ({ id, name, parent_id: parentId, project_id: null, category_id: null, ...owner });
  return {
    addGroup(name: string, parentId: string | null) {
      const id = newId();
      return optimistic(show(store, setStore, { items, groups: [...groups, newGroup(id, name, parentId)] }), () => post('/resource_groups', { id, name, parent_id: parentId, ...owner }));
    },
    renameGroup(id: string, name: string) {
      return optimistic(show(store, setStore, { items, groups: groups.map((g) => (g.id === id ? { ...g, name } : g)) }), () => patch(`/resource_groups/${id}`, { name }));
    },
    /** What is in the group goes one level up. */
    removeGroup(group: Group) {
      const up = group.parent_id;
      const next = {
        items: items.map((r) => (r.group_id === group.id ? { ...r, group_id: up } : r)),
        groups: groups.filter((g) => g.id !== group.id).map((g) => (g.parent_id === group.id ? { ...g, parent_id: up } : g)),
      };
      return optimistic(show(store, setStore, next), () => del(`/resource_groups/${group.id}`), `Removed the group “${group.name}”`);
    },
    moveItem(id: string, groupId: string | null, place: Place = {}) {
      const row = items.find((r) => r.id === id);
      if (!row) return;
      const next = placed(items, { ...row, group_id: groupId }, place);
      return optimistic(show(store, setStore, { items: next, groups }), () => post(`/resources/${id}/move`, { group_id: groupId, ...place }));
    },
    moveGroup(id: string, parentId: string | null, place: Place = {}) {
      const row = groups.find((g) => g.id === id);
      if (!row) return;
      const next = placed(groups, { ...row, parent_id: parentId }, place);
      return optimistic(show(store, setStore, { items, groups: next }), () => post(`/resource_groups/${id}/move`, { parent_id: parentId, ...place }));
    },
  };
}
