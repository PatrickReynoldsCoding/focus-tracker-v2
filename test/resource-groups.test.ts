import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import migration from '../migrations/0038_resource_groups.sql';
import orderMigration from '../migrations/0039_resource_outline_order.sql';
import { statements } from '../src/core/migrate';
import { sortLevel, type Sibling } from '../src/core/resource-outline';
import { call, tool } from './helpers';

const project = (name = 'Groups', category_id?: string) => call('POST', '/projects', { name, category_id });
const group = (name: string, fields: Record<string, unknown>) => call('POST', '/resource_groups', { name, ...fields });
const link = (title: string, fields: Record<string, unknown>) => call('POST', '/resources', { title, value: `https://example.com/${title}`, ...fields });
const full = (id: string) => call('GET', `/projects/${id}/full`);
const byName = (rows: any[]) => Object.fromEntries(rows.map((r) => [r.name ?? r.title, r]));

describe('resource groups', () => {
  it('nests groups and gives them with the project', async () => {
    const p = await project();
    const design = await group('Design', { project_id: p.id });
    const icons = await group('Icons', { parent_id: design.id });
    expect(icons).toMatchObject({ project_id: p.id, parent_id: design.id });
    await link('Set', { project_id: p.id, group_id: icons.id });
    const got = await full(p.id);
    expect(got.resource_groups.map((g: any) => g.name).sort()).toEqual(['Design', 'Icons']);
    expect(got.resources[0].group_id).toBe(icons.id);
  });

  it('refuses a loop, a group with no owner and a group of another project', async () => {
    const [p, other] = [await project(), await project('Other')];
    const a = await group('A', { project_id: p.id });
    const b = await group('B', { parent_id: a.id });
    const foreign = await group('Foreign', { project_id: other.id });
    for (const parent_id of [a.id, b.id]) expect((await call('PATCH', `/resource_groups/${a.id}`, { parent_id }, { expect: 400 })).error).toMatch(/inside itself/);
    const refused = { expect: 400 };
    await call('POST', '/resource_groups', { name: 'Loose' }, refused);
    await call('PATCH', `/resource_groups/${a.id}`, { parent_id: foreign.id }, refused);
    await call('PATCH', `/resource_groups/${a.id}`, { project_id: other.id }, refused);
    await call('POST', '/resources', { title: 'x', value: 'https://x.example', project_id: p.id, group_id: foreign.id }, refused);
    const mine = await link('mine', { project_id: p.id });
    await call('POST', `/resources/${mine.id}/move`, { group_id: foreign.id }, refused);
  });

  it('moves a resource and a group into a group in one step, one undo each', async () => {
    const p = await project();
    const [a, b] = [await group('A', { project_id: p.id }), await group('B', { project_id: p.id })];
    const one = await link('one', { project_id: p.id, group_id: a.id });
    const two = await link('two', { project_id: p.id });
    await call('POST', `/resources/${two.id}/move`, { group_id: a.id, before_id: one.id });
    expect((await full(p.id)).resources.filter((r: any) => r.group_id === a.id).map((r: any) => r.title)).toEqual(['two', 'one']);
    await call('POST', `/resource_groups/${b.id}/move`, { parent_id: a.id });
    expect(byName((await full(p.id)).resource_groups).B.parent_id).toBe(a.id);
    await call('POST', '/undo');
    await call('POST', '/undo');
    const back = await full(p.id);
    expect(byName(back.resource_groups).B.parent_id).toBeNull();
    expect(byName(back.resources).two.group_id).toBeNull();
  });

  it('keeps what is in a deleted group, one level up, and undo brings it back', async () => {
    const p = await project();
    const outer = await group('Outer', { project_id: p.id });
    const mid = await group('Mid', { parent_id: outer.id });
    const inner = await group('Inner', { parent_id: mid.id });
    const r = await link('kept', { project_id: p.id, group_id: mid.id });
    await call('DELETE', `/resource_groups/${mid.id}`);
    const after = await full(p.id);
    expect(byName(after.resource_groups).Inner.parent_id).toBe(outer.id);
    expect(after.resources[0].group_id).toBe(outer.id);
    await call('POST', '/undo');
    const back = await full(p.id);
    expect(byName(back.resource_groups).Inner).toMatchObject({ id: inner.id, parent_id: mid.id });
    expect(back.resources[0]).toMatchObject({ id: r.id, group_id: mid.id });
  });

  it('a resource leaves its group when it goes to another project', async () => {
    const [p, other] = [await project(), await project('Other')];
    const a = await group('A', { project_id: p.id });
    const r = await link('moving', { project_id: p.id, group_id: a.id });
    const folder = await env.DB.prepare('SELECT id FROM folders WHERE project_id = ?').bind(other.id).first<string>('id');
    await call('PATCH', `/resources/${r.id}`, { folder_id: folder });
    expect((await full(other.id)).resources[0]).toMatchObject({ id: r.id, group_id: null });
  });

  it('goes with its project, and with its category', async () => {
    const cat = await call('POST', '/categories', { label: 'Grouped' });
    const p = await project('Short-lived');
    const mine = await group('Mine', { project_id: p.id });
    await group('Inside', { parent_id: mine.id });
    const shared = await group('Shared', { category_id: cat.id });
    const kept = await link('kept', { category_id: cat.id, group_id: shared.id });
    await call('DELETE', `/projects/${p.id}`);
    await call('POST', `/categories/${cat.id}/delete`);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM resource_groups WHERE project_id = ? OR category_id = ?').bind(p.id, cat.id).first('n');
    expect(left).toBe(0);
    expect((await call('GET', `/resources/${kept.id}`)).group_id).toBeNull();
  });

  it('Claude names a group, in any case, and a new name makes one', async () => {
    const p = await project();
    const a = await tool('add_resource', { project_id: p.id, value: 'https://a.example.com', group: 'Suppliers' });
    const b = await tool('add_resource', { project_id: p.id, value: 'https://b.example.com', group: 'suppliers' });
    expect(b.group_id).toBe(a.group_id);
    expect((await full(p.id)).resource_groups).toHaveLength(1);
  });
});

describe('one order for resources and groups (D91)', () => {
  type Row = { id: string; ord: number; name?: string; title?: string; group_id?: string | null; parent_id?: string | null };
  const level = async (projectId: string, groupId: string | null = null) => {
    const { resources, resource_groups } = await full(projectId);
    const items = resources.filter((r: Row) => r.group_id === groupId).map((r: Row) => ({ kind: 'item', id: r.id, ord: r.ord, name: r.title }));
    const groups = resource_groups.filter((g: Row) => g.parent_id === groupId).map((g: Row) => ({ kind: 'group', id: g.id, ord: g.ord, name: g.name }));
    return sortLevel([...items, ...groups] as (Sibling & { name: string })[]).map((x) => x.name);
  };
  const move = (row: { id: string }, kind: 'item' | 'group', group_id: string | null, place = {}, expect = 200) => call('POST', '/resource-outline/move', { id: row.id, kind, group_id, ...place }, { expect });

  it('puts a group above the resources, and a resource between groups', async () => {
    const p = await project();
    const plan = await link('plan', { project_id: p.id });
    const a = await group('A', { project_id: p.id });
    const b = await group('B', { project_id: p.id });
    expect(await level(p.id)).toEqual(['plan', 'A', 'B']);
    await move(b, 'group', null, { before_id: plan.id });
    expect(await level(p.id)).toEqual(['B', 'plan', 'A']);
    await move(plan, 'item', null, { after_id: a.id });
    expect(await level(p.id)).toEqual(['B', 'A', 'plan']);
    await call('POST', '/undo');
    expect(await level(p.id)).toEqual(['B', 'plan', 'A']);
  });

  it('takes a row out of an inner group, and puts new rows where they are expected', async () => {
    const p = await project();
    const outer = await group('Outer', { project_id: p.id });
    const inner = await group('Inner', { parent_id: outer.id });
    const deep = await link('deep', { project_id: p.id, group_id: inner.id });
    await move(inner, 'group', null, { before_id: outer.id });
    await move(deep, 'item', null, { after_id: outer.id });
    expect(await level(p.id)).toEqual(['Inner', 'Outer', 'deep']);
    await link('new', { project_id: p.id });
    await group('Last', { project_id: p.id });
    expect(await level(p.id)).toEqual(['Inner', 'Outer', 'deep', 'new', 'Last']);
    await call('PATCH', `/resources/${deep.id}`, { group_id: outer.id });
    expect(await level(p.id, outer.id)).toEqual(['deep']);
  });

  it('what was in a removed group takes its place', async () => {
    const p = await project();
    const rows = [await link('top', { project_id: p.id }), await group('G', { project_id: p.id }), await group('End', { project_id: p.id })];
    await link('one', { project_id: p.id, group_id: rows[1].id });
    await group('two', { parent_id: rows[1].id });
    await call('DELETE', `/resource_groups/${rows[1].id}`);
    expect(await level(p.id)).toEqual(['top', 'one', 'two', 'End']);
  });

  it('refuses a neighbour of another group, and keeps order after many moves to one spot', async () => {
    const p = await project();
    const a = await link('a', { project_id: p.id });
    const g = await group('G', { project_id: p.id });
    const b = await link('b', { project_id: p.id, group_id: g.id });
    await move(a, 'item', null, { before_id: b.id }, 400);
    const c = await link('c', { project_id: p.id });
    for (let i = 0; i < 40; i++) await move(i % 2 ? a : c, 'item', null, { before_id: g.id });
    expect(await level(p.id)).toEqual(['c', 'a', 'G']);
  });

  it('migration 0039 keeps groups below the resources, in their order', async () => {
    const p = await project();
    await link('r1', { project_id: p.id });
    await link('r2', { project_id: p.id });
    const [a, b] = [await group('A', { project_id: p.id }), await group('B', { project_id: p.id })];
    await env.DB.batch([
      env.DB.prepare('UPDATE resource_groups SET ord = 0 WHERE id = ?').bind(b.id),
      env.DB.prepare('UPDATE resource_groups SET ord = 1 WHERE id = ?').bind(a.id),
    ]);
    expect(await level(p.id)).not.toEqual(['r1', 'r2', 'B', 'A']);
    await env.DB.batch(statements(orderMigration).map((x) => env.DB.prepare(x)));
    expect(await level(p.id)).toEqual(['r1', 'r2', 'B', 'A']);
  });
});

describe('migration 0038', () => {
  it('makes a group of each old group name, by project or category', async () => {
    const at = '2026-10-01T00:00:00.000Z';
    const old = (id: string, project: string | null, category: string | null, grp: string | null, ord: number) =>
      env.DB.prepare("INSERT INTO resources (id, mode, project_id, category_id, title, type, value, grp, ord, created, updated_at) VALUES (?, 'personal', ?, ?, ?, 'link', 'https://example.com', ?, ?, ?, ?)").bind(id, project, category, id, grp, ord, at, at);
    await env.DB.batch([
      old('mig-a1', 'mig-p1', null, 'Code', 3),
      old('mig-a2', 'mig-p1', 'mig-c1', ' Code ', 4),
      old('mig-a3', 'mig-p1', null, 'Docs', 1),
      old('mig-a4', 'mig-p1', null, null, 2),
      old('mig-b1', 'mig-p2', null, 'Code', 1),
      old('mig-c1', null, 'mig-c1', 'Code', 1),
    ]);
    const data = statements(migration).filter((s) => /^(INSERT|UPDATE)/.test(s));
    await env.DB.batch(data.map((s) => env.DB.prepare(s)));
    const groups = (await env.DB.prepare("SELECT id, name, project_id, category_id FROM resource_groups WHERE id LIKE 'rg-mig-%' ORDER BY project_id, ord").all<any>()).results;
    expect(groups.map((g) => [g.id, g.name, g.project_id, g.category_id])).toEqual([
      ['rg-mig-c1', 'Code', null, 'mig-c1'],
      ['rg-mig-a3', 'Docs', 'mig-p1', null],
      ['rg-mig-a1', 'Code', 'mig-p1', null],
      ['rg-mig-b1', 'Code', 'mig-p2', null],
    ]);
    const rows = (await env.DB.prepare("SELECT id, group_id FROM resources WHERE id LIKE 'mig-%' ORDER BY id").all<any>()).results;
    expect(rows.map((r) => r.group_id)).toEqual(['rg-mig-a1', 'rg-mig-a1', 'rg-mig-a3', null, 'rg-mig-b1', 'rg-mig-c1']);
    await env.DB.prepare("DELETE FROM resources WHERE id LIKE 'mig-%'").run();
    await env.DB.prepare("DELETE FROM resource_groups WHERE id LIKE 'rg-mig-%'").run();
  });
});
