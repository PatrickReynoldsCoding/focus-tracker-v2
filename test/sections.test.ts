// Sections and project pills (DECISIONS D92): which panels are in which pill, a project's own pills,
// moving a panel between pills and deleting a pill without losing its panels.
import { describe, expect, it } from 'vitest';
import { call, tool } from './helpers';
import { LINKED, looseIds, memberIds, REST, startGrid, usualProjectPills } from '../web/src/features/layout/members';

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
    await tool('set_project_pills_scope', { project, own: true, mode: at.mode });
    await tool('set_today_pills', { page: 'project', project, pills: [pill('solo', ['notes'])], mode: at.mode });
    expect((await tool('get_today_pills', { page: 'project', mode: at.mode })).pills[0].id).toBe('work');
    const mine = await tool('get_today_pills', { page: 'project', project, mode: at.mode });
    expect(mine.pills[0].id).toBe('solo');
    expect(mine.own_projects).toEqual([project]);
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
