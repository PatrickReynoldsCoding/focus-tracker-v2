// The outline of an owner's resources (D90): groups inside groups, mixed with resources in one order.
import { sortLevel, type Sibling } from '../../../../src/core/resource-outline';
import type { Resource } from './model';

export type Group = { id: string; name: string; parent_id: string | null; project_id: string | null; category_id: string | null; ord?: number };
export type Store = { items: Resource[]; groups: Group[] };
export type GroupNode = { kind: 'group'; group: Group; children: Node[]; count: number };
export type Node = { kind: 'item'; item: Resource } | GroupNode;

type Row = { id: string; ord: number } & ({ kind: 'item'; item: Resource } | { kind: 'group'; group: Group });

/** What is directly in a group (null: the top level), in order. A row whose group is gone shows at the top rather than nowhere. */
function rowsIn({ items, groups }: Store, groupId: string | null): Row[] {
  const known = new Set(groups.map((g) => g.id));
  const isHere = (parent: string | null | undefined) => (parent && known.has(parent) ? parent : null) === groupId;
  return sortLevel<Row>([
    ...items.filter((r) => isHere(r.group_id)).map((item): Row => ({ kind: 'item', id: item.id, ord: item.ord ?? 0, item })),
    ...groups.filter((g) => isHere(g.parent_id)).map((group): Row => ({ kind: 'group', id: group.id, ord: group.ord ?? 0, group })),
  ]);
}

export const levelIn = (store: Store, groupId: string | null, except?: string): Sibling[] => rowsIn(store, groupId).filter((r) => r.id !== except);

export function outlineOf(store: Store, groupId: string | null = null): Node[] {
  return rowsIn(store, groupId).map((row): Node => {
    if (row.kind === 'item') return { kind: 'item', item: row.item };
    const children = outlineOf(store, row.id);
    return { kind: 'group', group: row.group, children, count: children.reduce((n, c) => n + (c.kind === 'item' ? 1 : c.count), 0) };
  });
}

/** Every group in outline order, with how deep it is, for pickers. */
export function listed(groups: Group[], parentId: string | null = null, depth = 0): { group: Group; depth: number }[] {
  return rowsIn({ items: [], groups }, parentId).flatMap((row) => (row.kind === 'group' ? [{ group: row.group, depth }, ...listed(groups, row.id, depth + 1)] : []));
}

/** A group and every group inside it. */
export function withInner(groups: Group[], id: string): Set<string> {
  return new Set([id, ...listed(groups, id).map((x) => x.group.id)]);
}
