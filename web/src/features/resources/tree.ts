// The outline of an owner's resources (D90): groups inside groups, each with its own resources.
import type { Resource } from './model';

export type Group = { id: string; name: string; parent_id: string | null; project_id: string | null; category_id: string | null };
export type Node = { group: Group; groups: Node[]; items: Resource[]; count: number };
export type Outline = { groups: Node[]; items: Resource[] };

const childrenOf = (groups: Group[], parentId: string | null) => {
  const known = new Set(groups.map((g) => g.id));
  // A group whose parent is gone shows at the top rather than nowhere.
  return groups.filter((g) => (g.parent_id && known.has(g.parent_id) ? g.parent_id : null) === parentId);
};

export function outlineOf(groups: Group[], items: Resource[]): Outline {
  const known = new Set(groups.map((g) => g.id));
  const itemsIn = (groupId: string | null) => items.filter((r) => (r.group_id && known.has(r.group_id) ? r.group_id : null) === groupId);
  const nodeOf = (group: Group): Node => {
    const inner = childrenOf(groups, group.id).map(nodeOf);
    const own = itemsIn(group.id);
    return { group, groups: inner, items: own, count: own.length + inner.reduce((n, g) => n + g.count, 0) };
  };
  return { groups: childrenOf(groups, null).map(nodeOf), items: itemsIn(null) };
}

/** Every group in outline order, with how deep it is, for pickers. */
export function listed(groups: Group[], parentId: string | null = null, depth = 0): { group: Group; depth: number }[] {
  return childrenOf(groups, parentId).flatMap((group) => [{ group, depth }, ...listed(groups, group.id, depth + 1)]);
}

/** A group and every group inside it. */
export function withInner(groups: Group[], id: string): Set<string> {
  return new Set([id, ...listed(groups, id).map((x) => x.group.id)]);
}

export type Place = { before_id?: string; after_id?: string };

/** `rows` with `row` put before or after another one, or last. */
export function placed<T extends { id: string }>(rows: T[], row: T, { before_id, after_id }: Place): T[] {
  const rest = rows.filter((x) => x.id !== row.id);
  const at = rest.findIndex((x) => x.id === (before_id ?? after_id));
  if (at < 0) return [...rest, row];
  const index = before_id ? at : at + 1;
  return [...rest.slice(0, index), row, ...rest.slice(index)];
}
