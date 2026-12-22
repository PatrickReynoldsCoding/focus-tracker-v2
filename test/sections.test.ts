// Sections and project pills (DECISIONS D92): which panels are in which pill, a project's own pills,
// moving a panel between pills and deleting a pill without losing its panels.
import { describe, expect, it } from 'vitest';
import { call, tool } from './helpers';
import { LINKED, looseIds, memberIds, REST, startGrid, usualProjectPills } from '../web/src/features/layout/members';
import { READY_LAYOUTS } from '../src/core/ready-layouts';
import { cleanGrid, cleanPills } from '../src/modules/layout';

let n = 0;
async function fresh() {
  const m = await call('POST', '/modes', { label: `Sections ${++n} ${Math.random().toString(36).slice(2, 6)}` });
  const at = { mode: m.id as string };
  const project = await call('POST', '/projects', { name: 'Shed' }, at);
  return { at, project: project.id as string };
}
const pill = (id: string, panels: string[]) => ({ id, name: id, icon: null, panels });
const cell = (x: number, y: number, w = 6, h = 4) => ({ x, y, w, h });

describe('which panels a section has', () => {
  const page = ['session', 'board', 'notes', 'whiteboards', 'resources', 'habits', 'list-a', 'list-b'].map((id) => ({ id }));

  it('gives every project the same usual pills, its own lists inside', () => {
    const pills = usualProjectPills(page, ['session']);
    expect(pills.map((p) => [p.name, p.panels])).toEqual([
      ['Work', ['board', LINKED]],
      ['Notes', ['notes']],
      ['Files', ['whiteboards', 'resources']],
      ['More', ['habits']],
    ]);
    expect(memberIds(pills[0], pills, page, [])).toEqual(['board', 'list-a', 'list-b']);
    expect(looseIds(pills, page, ['session'])).toEqual([]);
  });

  it('leaves a list named by another pill, or removed, out of the linked lists', () => {
    const pills = [pill('one', ['board', LINKED]), pill('two', ['list-b', LINKED])];
    expect(memberIds(pills[0], pills, page, [])).toEqual(['board', 'list-a']);
    expect(memberIds(pills[1], pills, page, [])).toEqual(['list-b']);
    expect(memberIds(pills[0], pills, page, ['list-a'])).toEqual(['board']);
  });

  it('puts what no pill shows last, without fixed, removed or covered panels', () => {
    const today = [{ id: 'focus' }, { id: 'banners', fixed: 'top' as const }, { id: 'today-list', covers: ['habits'], replaces: ['todos'] }, { id: 'habits' }, { id: 'neglected' }, { id: 'list-x' }];
    expect(looseIds([pill('a', ['todos'])], today, ['neglected'])).toEqual(['list-x']);
  });

  it('starts a section from the places on the page, with the gaps closed', () => {
    const grid = { items: {}, removed: [], cells: { a: cell(0, 10), b: cell(6, 12), c: cell(0, 30, 12), other: cell(0, 0) }, phone: { a: cell(0, 9, 4) }, panels: { a: { title: 'Mine' }, other: { grow: false } } };
    expect(startGrid(['a', 'b', 'c'], null, grid, false)).toEqual({ items: {}, removed: [], cells: { a: cell(0, 0), b: cell(6, 0), c: cell(0, 4, 12) }, panels: { a: { title: 'Mine' } } });
    expect(startGrid(['a'], null, grid, true)?.phone).toEqual({ a: cell(0, 0, 4) });
    // Once arranged, its own places stay.
    expect(startGrid(['a'], { items: {}, removed: [], cells: { a: cell(3, 2) } }, grid, false)?.cells).toEqual({ a: cell(3, 2) });
  });
});

describe('a project’s own pills', () => {
  it('starts as a copy of the shared ones and goes back, each one undo step', async () => {
    const { at, project } = await fresh();
    await call('PUT', '/layout/project/pills', { pills: [pill('work', ['board', LINKED])] }, at);
    await call('PUT', '/layout/project/grids/work', { items: {}, cells: { board: cell(0, 0, 12) } }, at);
    expect((await call('GET', '/layout/project', undefined, at)).own).toEqual([]);

    await call('POST', '/layout/project/own', { project, own: true }, at);
    expect((await call('GET', '/layout/project', undefined, at)).own).toEqual([project]);
    const own = `/layout/project-${project}`;
    expect((await call('GET', own, undefined, at)).grids.work.cells.board).toEqual(cell(0, 0, 12));

    await call('PUT', `${own}/pills`, { pills: [pill('mine', ['board'])] }, at);
    expect((await call('GET', '/layout/project', undefined, at)).pills[0].id).toBe('work');

    await call('POST', '/layout/project/own', { project, own: false }, at);
    expect((await call('GET', own, undefined, at)).pills).toBeNull();
    await call('POST', '/undo', {}, at);
    expect((await call('GET', own, undefined, at)).pills[0].id).toBe('mine');
  });

  it('goes with a deleted project and comes back with Undo', async () => {
    const { at, project } = await fresh();
    await call('POST', '/layout/project/own', { project, own: true, pills: [pill('work', ['board'])] }, at);
    await call('DELETE', `/projects/${project}`, undefined, at);
    expect((await call('GET', '/layout/project', undefined, at)).own).toEqual([]);
    await call('POST', '/undo', {}, at);
    expect((await call('GET', '/layout/project', undefined, at)).own).toEqual([project]);
  });

  it('is there for Claude', async () => {
    const { at, project } = await fresh();
    await tool('set_today_pills', { page: 'project', pills: [pill('work', ['board'])], mode: at.mode });
    await tool('project_layouts', { action: 'use', project, layout: 'own', mode: at.mode });
    await tool('set_today_pills', { page: 'project', project, pills: [pill('solo', ['notes'])], mode: at.mode });
    expect((await tool('get_today_pills', { page: 'project', mode: at.mode })).pills[0].id).toBe('work');
    const mine = await tool('get_today_pills', { page: 'project', project, mode: at.mode });
    expect(mine.pills[0].id).toBe('solo');
    expect(mine.own).toEqual([project]);
  });
});

describe('moving, removing and deleting', () => {
  it('moves a panel to another pill with its place, in one undo step', async () => {
    const { at } = await fresh();
    await call('PUT', '/layout/project/grid', { items: {}, removed: ['habits'] }, at);
    const pills = [pill('a', ['board', 'notes']), pill('b', ['links'])];
    const moved = await call('POST', '/layout/project/move', { panel: 'notes', from: 'a', to: 'b', pills, grids: { b: { items: {}, cells: { notes: cell(0, 0) } }, zz: { items: {} } } }, at);
    expect(moved.pills.map((p: any) => p.panels)).toEqual([['board'], ['links', 'notes']]);
    expect(moved.grids).toEqual({ b: { items: {}, removed: [], cells: { notes: cell(0, 0) } } });
    // Out of the last section, a panel is only added.
    const back = await call('POST', '/layout/project/move', { panel: 'habits', from: REST, to: 'a' }, at);
    expect(back.pills[0].panels).toEqual(['board', 'habits']);
    expect(back.grid.removed).toEqual([]);
    await call('POST', '/undo', {}, at);
    await call('POST', '/undo', {}, at);
    const l = await call('GET', '/layout/project', undefined, at);
    expect([l.pills, l.grids, l.grid.removed]).toEqual([null, {}, ['habits']]);
  });

  it('keeps the last section’s layout when a pill’s is saved', async () => {
    const { at } = await fresh();
    await call('PUT', '/layout/today/pills', { pills: [pill('a', [])] }, at);
    await call('PUT', `/layout/today/grids/${REST}`, { items: {}, cells: { neglected: cell(0, 0) } }, at);
    await call('PUT', '/layout/today/grids/a', { items: {} }, at);
    expect(Object.keys((await call('GET', '/layout/today', undefined, at)).grids).sort()).toEqual([REST, 'a']);
  });

  it('takes a removed panel off the page unless another pill has it', async () => {
    const { at } = await fresh();
    await call('PUT', '/layout/project/pills', { pills: [pill('a', ['notes', 'links']), pill('b', ['links'])] }, at);
    await call('POST', '/layout/project/remove', { panel: 'links', pill: 'a', off: true }, at);
    await call('POST', '/layout/project/remove', { panel: 'notes', pill: 'a', off: true }, at);
    const l = await call('GET', '/layout/project', undefined, at);
    expect(l.pills.map((p: any) => p.panels)).toEqual([[], ['links']]);
    expect(l.grid.removed).toEqual(['notes']);
    await call('POST', '/layout/project/add', { panel: 'notes', pill: 'b' }, at);
    const again = await call('GET', '/layout/project', undefined, at);
    expect([again.pills[1].panels, again.grid.removed]).toEqual([['links', 'notes'], []]);
  });

  it('puts a note shown only in a deleted pill on Today', async () => {
    const { at } = await fresh();
    const list = async (name: string) => (await call('POST', '/lists', { name, kind: 'note' }, at)).id as string;
    const [only, both] = [await list('Only here'), await list('In two')];
    await call('PUT', '/layout/today/pills', { pills: [pill('a', [`list-${only}`, `list-${both}`]), pill('b', [`list-${both}`])] }, at);
    await call('POST', '/layout/today/pills/a/delete', {}, at);
    expect((await call('GET', '/layout/today', undefined, at)).pills.map((p: any) => p.id)).toEqual(['b']);
    const shown = async (id: string) => !!(await call('GET', `/lists/${id}`, undefined, at)).show_today;
    expect([await shown(only), await shown(both)]).toEqual([true, false]);
  });
});

describe('layouts for project pages (D93)', () => {
  const layouts = async (at: { mode: string }) => {
    const { layouts: list, uses, own } = await call('GET', '/layout/project', undefined, at);
    return { list, uses, own };
  };

  it('is made from a project’s page, used by it, and shared with another project', async () => {
    const { at, project } = await fresh();
    const second = (await call('POST', '/projects', { name: 'Garden' }, at)).id as string;
    await call('PUT', '/layout/project/pills', { pills: [pill('work', ['board'])] }, at);
    await call('PUT', '/layout/project/grids/work', { items: {}, cells: { board: cell(0, 0, 12) } }, at);
    const made = await call('POST', '/layout/project/layouts', { id: 'writing123', name: ' Writing ', project }, at);
    expect(made).toEqual({ id: 'writing123', name: 'Writing' });
    expect(await layouts(at)).toEqual({ list: [made], uses: { [project]: made.id }, own: [] });
    const page = `/layout/projects-${made.id}`;
    expect((await call('GET', page, undefined, at)).grids.work.cells.board).toEqual(cell(0, 0, 12));

    await call('POST', '/layout/project/use', { project: second, layout: made.id }, at);
    await call('PUT', `${page}/pills`, { pills: [pill('text', ['notes'])] }, at);
    expect((await call('GET', '/layout/project', undefined, at)).pills[0].id).toBe('work');

    // Its own starts from the layout it used, and leaves the others alone.
    await call('POST', '/layout/project/use', { project: second, layout: 'own' }, at);
    expect((await call('GET', `/layout/project-${second}`, undefined, at)).pills[0].id).toBe('text');
    expect(await layouts(at)).toEqual({ list: [made], uses: { [project]: made.id }, own: [second] });
  });

  it('puts its projects on Standard when deleted, and Undo brings all of it back', async () => {
    const { at, project } = await fresh();
    await call('POST', '/layout/project/layouts', { id: 'building12', name: 'Building', project, pills: [pill('work', ['board'])] }, at);
    await call('PATCH', '/layout/project/layouts/building12', { name: 'Making' }, at);
    const before = await layouts(at);
    expect(before.list[0].name).toBe('Making');
    await call('DELETE', '/layout/project/layouts/building12', undefined, at);
    expect(await layouts(at)).toEqual({ list: [], uses: {}, own: [] });
    expect((await call('GET', '/layout/projects-building12', undefined, at)).pills).toBeNull();
    await call('POST', '/undo', {}, at);
    expect(await layouts(at)).toEqual(before);
    expect((await call('GET', '/layout/projects-building12', undefined, at)).pills[0].id).toBe('work');
    // Making it was one step too.
    await call('POST', '/undo', {}, at);
    await call('POST', '/undo', {}, at);
    expect(await layouts(at)).toEqual({ list: [], uses: {}, own: [] });
  });

  it('can start from other pills, keeping only what was taken off the page', async () => {
    const { at, project } = await fresh();
    await call('PUT', '/layout/project/grid', { items: {}, removed: ['links'], cells: { board: cell(0, 3) } }, at);
    await call('PUT', '/layout/project/pills', { pills: [pill('work', ['board'])] }, at);
    await call('POST', '/layout/project/layouts', { id: 'files12345', name: 'Files', project, copy: false, pills: [pill('files', ['resources'])] }, at);
    const l = await call('GET', '/layout/projects-files12345', undefined, at);
    expect([l.pills[0].id, l.grid]).toEqual(['files', { items: {}, removed: ['links'] }]);
  });

  it('refuses what is not there', async () => {
    const { at, project } = await fresh();
    await call('POST', '/layout/project/use', { project, layout: 'nope12345' }, { ...at, expect: 400 });
    await call('POST', '/layout/project/use', { project: 'nope', layout: 'standard' }, { ...at, expect: 400 });
    await call('POST', '/layout/project/layouts', { name: '  ', project, pills: [] }, { ...at, expect: 400 });
    await call('DELETE', '/layout/project/layouts/nope12345', undefined, { ...at, expect: 400 });
  });

  it('goes to a new profile without the projects that use it', async () => {
    const { at, project } = await fresh();
    await call('POST', '/layout/project/layouts', { id: 'copied1234', name: 'Copied', project, pills: [pill('work', ['board'])] }, at);
    const copy = await call('POST', '/profiles', { label: `Copy ${Math.random().toString(36).slice(2, 6)}`, copy_from: at.mode });
    expect(await layouts({ mode: copy.profile.id })).toEqual({ list: [{ id: 'copied1234', name: 'Copied' }], uses: {}, own: [] });
    expect((await call('GET', '/layout/projects-copied1234', undefined, { mode: copy.profile.id })).pills[0].id).toBe('work');
  });

  it('is there for Claude, and a deleted project’s choice goes with it', async () => {
    const { at, project } = await fresh();
    const made = await tool('project_layouts', { action: 'create', name: 'Reading', project, pills: [pill('work', ['board'])], mode: at.mode });
    await tool('set_today_pills', { page: 'project', layout: made.id, pills: [pill('read', ['notes'])], mode: at.mode });
    const got = await tool('get_today_pills', { page: 'project', layout: made.id, mode: at.mode });
    expect([got.pills[0].id, got.uses]).toEqual(['read', { [project]: made.id }]);
    await call('DELETE', `/projects/${project}`, undefined, at);
    expect((await layouts(at)).uses).toEqual({});
  });
});

describe('ready-made layouts (D94)', () => {
  const PANELS = ['session', 'board', 'notes', 'notebooks', 'whiteboards', 'resources', 'habits', 'links', 'sessions', LINKED];

  it.each(READY_LAYOUTS.map((l) => [l.id, l] as const))('%s is sound: every panel once, or off the page, and none overlapping', (id, l) => {
    expect(id).toMatch(/^[a-z0-9]{4,20}$/);
    expect(cleanPills({ pills: l.pills })).toEqual(l.pills);
    expect([...l.pills.flatMap((p) => p.panels), ...(l.grid?.removed ?? [])].sort()).toEqual([...PANELS].sort());
    for (const p of l.pills) {
      const grid = l.grids[p.id];
      expect(cleanGrid(grid)).toEqual(grid);
      const cells = Object.entries(grid.cells!);
      expect(cells.every(([panel]) => p.panels.includes(panel))).toBe(true);
      const hit = cells.some(([, a], i) => cells.some(([, b], j) => i < j && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
      expect(hit).toBe(false);
    }
  });

  it('is used without being made, keeps changes for all its projects, and resets to itself', async () => {
    const { at, project } = await fresh();
    const second = (await call('POST', '/projects', { name: 'Garden' }, at)).id as string;
    const writing = READY_LAYOUTS.find((l) => l.id === 'writing')!;
    const read = () => call('GET', '/layout/projects-writing', undefined, at);
    expect(await read()).toMatchObject({ pills: writing.pills, grids: writing.grids });
    for (const p of [project, second]) await call('POST', '/layout/project/use', { project: p, layout: 'writing' }, at);
    expect((await call('GET', '/layout/project', undefined, at)).uses).toEqual({ [project]: 'writing', [second]: 'writing' });

    // One section arranged: the others keep their places.
    const mine = { items: {}, removed: [], cells: { notes: cell(0, 0, 12, 9) } };
    await call('PUT', '/layout/projects-writing/grids/write', mine, at);
    expect((await read()).grids).toEqual({ ...writing.grids, write: mine });
    await call('DELETE', '/layout/projects-writing/grids/write', undefined, at);
    expect((await read()).grids).toEqual(writing.grids);
    await call('PUT', '/layout/projects-writing/pills', { pills: [pill('write', ['notes'])] }, at);
    expect((await read()).pills).toEqual([pill('write', ['notes'])]);
    await call('DELETE', '/layout/projects-writing/pills', undefined, at);
    expect((await read()).pills).toEqual(writing.pills);

    // A project's own copy starts with its places too.
    await call('POST', '/layout/project/use', { project, layout: 'own' }, at);
    expect(await call('GET', `/layout/project-${project}`, undefined, at)).toMatchObject({ pills: writing.pills, grids: writing.grids });
  });

  it('keeps what it takes off the page off, until it is added back', async () => {
    const { at } = await fresh();
    await call('POST', '/layout/projects-simple/add', { panel: 'resources', pill: 'work' }, at);
    const l = await call('GET', '/layout/projects-simple', undefined, at);
    expect(l.pills[0].panels).toContain('resources');
    expect(l.grid.removed).toContain('links');
    expect(l.grid.removed).not.toContain('resources');
  });

  it('cannot be renamed, deleted or made again, and Claude sees it', async () => {
    const { at, project } = await fresh();
    await call('PATCH', '/layout/project/layouts/writing', { name: 'Mine' }, { ...at, expect: 400 });
    await call('DELETE', '/layout/project/layouts/writing', undefined, { ...at, expect: 400 });
    await call('POST', '/layout/project/layouts', { id: 'writing', name: 'Mine', project }, { ...at, expect: 400 });
    await tool('project_layouts', { action: 'use', project, layout: 'research', mode: at.mode });
    const got = await tool('get_today_pills', { page: 'project', layout: 'research', mode: at.mode });
    expect(got.ready_made.map((l: { id: string }) => l.id)).toEqual(READY_LAYOUTS.map((l) => l.id));
    expect([got.pills[0].id, got.uses]).toEqual(['sources', { [project]: 'research' }]);
  });
});
