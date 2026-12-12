// Notebooks (D79): a notebook is a folder of kind 'notebook'; its files are its pages.
import { describe, expect, it } from 'vitest';
import { call, tool } from './helpers';

let n = 0;
async function fresh() {
  const m = await call('POST', '/modes', { label: `Notebooks ${++n} ${Math.random().toString(36).slice(2, 6)}` });
  return { mode: m.id as string };
}

describe('notebooks', () => {
  it('are folders: a note moved in is a page, in the order set, and the cover is kept', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Garden plans', color: 'teal', material: 'leather' }, { mode });
    expect(nb).toMatchObject({ name: 'Garden plans', color: 'teal', material: 'leather', pages: 0, project_id: null });
    const a = await call('POST', '/lists', { name: 'Spring plan', kind: 'note' }, { mode });
    const b = await call('POST', '/lists', { name: 'Seeds', kind: 'list' }, { mode });
    await call('POST', '/files/move', { items: [{ type: 'note', id: a.id }, { type: 'list', id: b.id }], folder_id: nb.id }, { mode });
    let book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.pages.map((p: any) => p.name)).toEqual(['Spring plan', 'Seeds']);
    await call('PATCH', `/notebooks/${nb.id}`, { order: [`list:${b.id}`, `note:${a.id}`] }, { mode });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.pages.map((p: any) => p.name)).toEqual(['Seeds', 'Spring plan']);
    expect(book.notebook).toMatchObject({ pages: 2, color: 'teal', material: 'leather' });
    // An unknown colour falls back to the default.
    const plain = await call('POST', '/folders', { name: 'Odd', kind: 'notebook', meta: { color: 'neon' } }, { mode });
    expect((await call('GET', '/notebooks', undefined, { mode })).notebooks.find((x: any) => x.id === plain.id).color).toBe('green');
  });

  it('hold files, never folders', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Ideas' }, { mode });
    const res = await call('POST', '/folders', { name: 'Inner', parent_id: nb.id }, { mode, expect: 400 });
    expect(res.error).toMatch(/is a notebook/);
    const f = await call('POST', '/folders', { name: 'Loose' }, { mode });
    const moved = await call('POST', '/files/move', { items: [{ type: 'folder', id: f.id }], folder_id: nb.id }, { mode, expect: 400 });
    expect(moved.error).toMatch(/is a notebook/);
  });

  it('made in a project belong to it and are on its shelf; others can be put on the shelf', async () => {
    const { mode } = await fresh();
    const p = await call('POST', '/projects', { name: 'House' }, { mode });
    const own = await call('POST', '/notebooks', { name: 'DIY jobs', project_id: p.id }, { mode });
    expect(own.project_id).toBe(p.id);
    const other = await call('POST', '/notebooks', { name: 'Recipes' }, { mode });
    // A page put in the project's notebook belongs to the project too.
    const note = await call('POST', '/lists', { name: 'Shed door', kind: 'note' }, { mode });
    await call('POST', '/files/move', { items: [{ type: 'note', id: note.id }], folder_id: own.id }, { mode });
    expect((await call('GET', `/lists/${note.id}`, undefined, { mode })).project_id).toBe(p.id);

    let shelf = await call('GET', `/projects/${p.id}/shelf`, undefined, { mode });
    expect(shelf.notebooks.map((x: any) => x.name)).toEqual(['DIY jobs']);
    await call('PUT', `/projects/${p.id}/shelf/${other.id}`, undefined, { mode });
    await call('PUT', `/projects/${p.id}/shelf/${other.id}`, undefined, { mode }); // twice is once
    shelf = await call('GET', `/projects/${p.id}/shelf`, undefined, { mode });
    expect(shelf.notebooks.map((x: any) => [x.name, !!x.extra])).toEqual([['DIY jobs', false], ['Recipes', true]]);
    await call('DELETE', `/projects/${p.id}/shelf/${other.id}`, undefined, { mode });
    expect((await call('GET', `/projects/${p.id}/shelf`, undefined, { mode })).notebooks.length).toBe(1);
    // Deleting a notebook takes it off every shelf.
    await call('PUT', `/projects/${p.id}/shelf/${other.id}`, undefined, { mode });
    await call('DELETE', `/folders/${other.id}`, undefined, { mode });
    expect((await call('GET', `/projects/${p.id}/shelf`, undefined, { mode })).notebooks.map((x: any) => x.name)).toEqual(['DIY jobs']);
  });

  it('can be stacked; deleting the stack keeps its notebooks', async () => {
    const { mode } = await fresh();
    const stack = await call('POST', '/notebook_stacks', { name: 'Kitchen' }, { mode });
    const a = await call('POST', '/notebooks', { name: 'Recipes', stack_id: stack.id }, { mode });
    await call('POST', '/notebooks', { name: 'Meal plans', stack_id: stack.id }, { mode });
    let all = await call('GET', '/notebooks', undefined, { mode });
    expect(all.stacks.map((s: any) => s.name)).toEqual(['Kitchen']);
    expect(all.notebooks.filter((x: any) => x.stack_id === stack.id).length).toBe(2);
    await call('PATCH', `/notebooks/${a.id}`, { stack_id: null }, { mode });
    await call('DELETE', `/notebook_stacks/${stack.id}`, undefined, { mode });
    all = await call('GET', '/notebooks', undefined, { mode });
    expect(all.notebooks.map((x: any) => [x.name, x.stack_id])).toEqual([['Meal plans', null], ['Recipes', null]]);
  });

  it('Claude can make one, list them and put one on a shelf', async () => {
    const { mode } = await fresh();
    const p = await call('POST', '/projects', { name: 'Garden' }, { mode });
    const made = await tool('create_notebook', { name: 'Seeds', color: 'mustard', mode });
    expect(made.color).toBe('mustard');
    const listed = await tool('list_notebooks', { mode });
    expect(listed.notebooks.map((x: any) => x.name)).toEqual(['Seeds']);
    const shelf = await tool('set_shelf_notebook', { project_id: p.id, notebook_id: made.id, mode });
    expect(shelf.notebooks.map((x: any) => x.name)).toEqual(['Seeds']);
    const changed = await tool('update_notebook', { id: made.id, material: 'kraft', mode });
    expect(changed.material).toBe('kraft');
  });
});
