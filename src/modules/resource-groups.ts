// Groups of resources (D90): a project's resources, or the ones a category shares, sit in groups,
// and a group may sit inside another. A group and everything in it have the same owner.

import type { Ctx } from '../core/ctx';
import type { Entity, Row } from '../core/entity';
import { bad } from '../core/errors';
import { entity, type Module } from '../core/registry';
import { create, get, list, update } from '../core/store';

type Fields = Record<string, unknown>;
export type GroupOwner = { project_id: string | null; category_id: string | null };

/** Who owns a resource or a group: its project, else the category that shares it, else nobody. */
export function ownerOf(row: Fields): GroupOwner {
  const project_id = (row.project_id as string | null) || null;
  return { project_id, category_id: project_id ? null : (row.category_id as string | null) || null };
}
const sameOwner = (a: GroupOwner, b: GroupOwner) => a.project_id === b.project_id && a.category_id === b.category_id;

/** Refuse a group that belongs to another project or category than `row`. */
export async function checkGroupOwner(ctx: Ctx, groupId: string, row: Fields): Promise<void> {
  const group = await get(ctx, resourceGroupsEntity, groupId);
  if (!sameOwner(ownerOf(group), ownerOf(row))) throw bad(`The group “${group.name}” belongs to another project or category`);
}

async function refuseLoop(ctx: Ctx, id: string, parentId: string): Promise<void> {
  const seen = new Set<string>();
  for (let at: string | null = parentId; at && !seen.has(at); ) {
    if (at === id) throw bad('A group cannot go inside itself');
    seen.add(at);
    at = ((await get(ctx, resourceGroupsEntity, at)).parent_id as string | null) ?? null;
  }
}

export const resourceGroupsEntity: Entity = {
  name: 'resource_groups',
  table: 'resource_groups',
  singular: 'resource group',
  desc: 'Groups of a project’s resources, or of the ones a category shares. A group can sit inside another (parent_id). Put a resource in one with its group_id. Deleting a group keeps what is in it, one level up.',
  modeScoped: true,
  orderGroup: ['project_id', 'category_id', 'parent_id'],
  filters: ['project_id', 'category_id', 'parent_id'],
  fields: {
    name: { type: 'text', required: true },
    parent_id: { type: 'text', ref: 'resource_groups', desc: 'The group it is inside (empty: top level)' },
    project_id: { type: 'text', ref: 'projects', cascade: true, desc: 'The project it belongs to; or give category_id' },
    category_id: { type: 'text', ref: 'categories', cascade: true, desc: 'The category that shares it with all its projects' },
  },
  async beforeCreate(ctx, row) {
    const parent = row.parent_id ? await get(ctx, resourceGroupsEntity, String(row.parent_id)) : null;
    const given = ownerOf(row);
    const owner = parent && !given.project_id && !given.category_id ? ownerOf(parent) : given;
    if (!owner.project_id && !owner.category_id) throw bad('A resource group needs project_id or category_id');
    Object.assign(row, owner);
    if (parent) await checkGroupOwner(ctx, parent.id, row);
  },
  async beforeUpdate(ctx, before, patch) {
    if (!sameOwner(ownerOf({ ...before, ...patch }), ownerOf(before))) throw bad('A resource group cannot move to another project or category');
    if (!patch.parent_id) return;
    await checkGroupOwner(ctx, String(patch.parent_id), before);
    await refuseLoop(ctx, before.id, String(patch.parent_id));
  },
  async onDelete(ctx, group) {
    const up = (group.parent_id as string | null) ?? null;
    for (const r of await list(ctx, entity('resources'), { where: { group_id: group.id }, limit: 2000 })) await update(ctx, entity('resources'), r.id, { group_id: up });
    for (const g of await list(ctx, resourceGroupsEntity, { where: { parent_id: group.id }, limit: 2000 })) await update(ctx, resourceGroupsEntity, g.id, { parent_id: up });
  },
};

/** The owner's group with this id or name (in any case), made at the top level when there is none. */
export async function groupNamed(ctx: Ctx, owner: GroupOwner, idOrName: string | null | undefined): Promise<string | null> {
  const wanted = idOrName?.trim();
  if (!wanted) return null;
  const groups = await list(ctx, resourceGroupsEntity, { where: owner, limit: 2000 });
  const named = groups.filter((g) => String(g.name).toLowerCase() === wanted.toLowerCase());
  const found = groups.find((g) => g.id === wanted) ?? named.find((g) => !g.parent_id) ?? named[0];
  return (found ?? (await create(ctx, resourceGroupsEntity, { ...owner, name: wanted }))).id;
}

/** A resource that went to another project or category (its folder moved, its category went) leaves its group. */
async function leaveOldGroup(ctx: Ctx, resource: Row, before: Row): Promise<void> {
  if (!resource.group_id || sameOwner(ownerOf(resource), ownerOf(before))) return;
  const group = await get(ctx, resourceGroupsEntity, String(resource.group_id));
  if (!sameOwner(ownerOf(group), ownerOf(resource))) await update(ctx, entity('resources'), resource.id, { group_id: null });
}

export const resourceGroupsModule: Module = {
  id: 'resource-groups',
  description: 'Groups of resources, and groups inside groups.',
  entities: [resourceGroupsEntity],
  async afterWrite(ctx, e, row, before) {
    if (e.name === 'resources' && before) await leaveOldGroup(ctx, row, before);
  },
};
