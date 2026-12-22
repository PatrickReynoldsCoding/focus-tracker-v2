// Groups of resources (D90): a project's resources, or the ones a category shares, sit in groups,
// and a group may sit inside another. A group and everything in it have the same owner.

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import type { Entity, Row } from '../core/entity';
import { bad } from '../core/errors';
import { entity, type Module } from '../core/registry';
import { ordForPlace, ordsForNew, ordsInPlaceOf, sortLevel, type Place, type Sibling } from '../core/resource-outline';
import { create, get, list, update } from '../core/store';

type Fields = Record<string, unknown>;
export type GroupOwner = { project_id: string | null; category_id: string | null };

/** Who owns a resource or a group: its project, else the category that shares it, else nobody. */
export function ownerOf(row: Fields): GroupOwner {
  const project_id = (row.project_id as string | null) || null;
  return { project_id, category_id: project_id ? null : (row.category_id as string | null) || null };
}

/** The resources and groups directly in a group (null: the owner's top level), without `except`. */
export async function levelOf(ctx: Ctx, owner: GroupOwner, groupId: string | null, except?: string): Promise<Sibling[]> {
  const rows = await ctx.db
    .prepare(
      `SELECT id, ord, 'item' AS kind FROM resources WHERE mode = ?1 AND project_id IS ?2 AND (?2 IS NOT NULL OR category_id IS ?3) AND group_id IS ?4
       UNION ALL SELECT id, ord, 'group' FROM resource_groups WHERE mode = ?1 AND project_id IS ?2 AND category_id IS ?3 AND parent_id IS ?4`,
    )
    .bind(ctx.mode, owner.project_id, owner.category_id, groupId)
    .all<Sibling>();
  return sortLevel(rows.results.filter((s) => s.id !== except));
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

const putIn = (ctx: Ctx, { id, kind }: Pick<Sibling, 'id' | 'kind'>, groupId: string | null, ord: number): Promise<Row> =>
  kind === 'item' ? update(ctx, entity('resources'), id, { group_id: groupId, ord }) : update(ctx, resourceGroupsEntity, id, { parent_id: groupId, ord });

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
    row.ord ??= ordsForNew(await levelOf(ctx, owner, (row.parent_id as string | null) ?? null), 'group')[0];
  },
  async beforeUpdate(ctx, before, patch) {
    if (!sameOwner(ownerOf({ ...before, ...patch }), ownerOf(before))) throw bad('A resource group cannot move to another project or category');
    if (!patch.parent_id) return;
    await checkGroupOwner(ctx, String(patch.parent_id), before);
    await refuseLoop(ctx, before.id, String(patch.parent_id));
  },
  async onDelete(ctx, group) {
    const up = (group.parent_id as string | null) ?? null;
    const inside = await levelOf(ctx, ownerOf(group), group.id);
    const ords = ordsInPlaceOf(await levelOf(ctx, ownerOf(group), up), group.id, inside.length);
    for (const [i, s] of inside.entries()) await putIn(ctx, s, up, ords[i]);
  },
};

const SMALLEST_GAP = 1e-9;

/** Put a resource or a group in a group (null: the top level), beside another row of it or at its usual place. */
export async function moveInOutline(ctx: Ctx, moved: Pick<Sibling, 'id' | 'kind'>, groupId: string | null, place: Place): Promise<Row> {
  const row = await get(ctx, moved.kind === 'item' ? entity('resources') : resourceGroupsEntity, moved.id);
  const level = await levelOf(ctx, ownerOf(row), groupId, moved.id);
  const ord = ordForPlace(level, moved.kind, place);
  if (ord === null) throw bad(`${place.before_id ?? place.after_id} is not in that group`);
  const out = await putIn(ctx, moved, groupId, ord);
  if (level.some((s) => Math.abs(s.ord - ord) < SMALLEST_GAP)) await renumber(ctx, ownerOf(row), groupId);
  return out;
}

/** The numbers between two rows are used up: number the level again. */
async function renumber(ctx: Ctx, owner: GroupOwner, groupId: string | null): Promise<void> {
  for (const [i, s] of (await levelOf(ctx, owner, groupId)).entries()) await putIn(ctx, s, groupId, i + 1);
}

const moveBody = z.object({
  id: z.string(),
  kind: z.enum(['item', 'group']),
  group_id: z.string().nullable(),
  before_id: z.string().optional(),
  after_id: z.string().optional(),
});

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
  routes(api) {
    api.post('/resource-outline/move', async (c) => {
      const { id, kind, group_id, ...place } = moveBody.parse(await c.req.json());
      const ctx = c.get('ctx');
      ctx.label = kind === 'item' ? 'move resource' : 'move resource group';
      return c.json(await moveInOutline(ctx, { id, kind }, group_id, place));
    });
  },
  async afterWrite(ctx, e, row, before) {
    if (e.name === 'resources' && before) await leaveOldGroup(ctx, row, before);
  },
};
