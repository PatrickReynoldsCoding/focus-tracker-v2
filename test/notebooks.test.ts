// Notebooks (D79): a notebook is a folder of kind 'notebook'; its files are its pages.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { call, tool, toolError } from './helpers';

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

  it('say which notebook a file is a page of (D87)', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Rust notes', color: 'teal' }, { mode });
    const note = await call('POST', '/lists', { name: 'Structs', kind: 'note' }, { mode });
    const board = await call('POST', '/whiteboards', { name: 'Sketch' }, { mode });
    const loose = await call('POST', '/lists', { name: 'Loose', kind: 'todo' }, { mode });
    await call('POST', '/files/move', { items: [{ type: 'note', id: note.id }, { type: 'whiteboard', id: board.id }], folder_id: nb.id }, { mode });
    expect((await call('GET', `/notebooks/of/note/${note.id}`, undefined, { mode })).notebooks).toEqual([{ id: nb.id, name: 'Rust notes', color: 'teal' }]);
    expect((await call('GET', `/notebooks/of/whiteboard/${board.id}`, undefined, { mode })).notebooks).toEqual([{ id: nb.id, name: 'Rust notes', color: 'teal' }]);
    expect((await call('GET', `/notebooks/of/todo/${loose.id}`, undefined, { mode })).notebooks).toEqual([]);
    expect((await call('GET', `/notebooks/of/link/x`, undefined, { mode })).notebooks).toEqual([]);
    // Another profile does not see it.
    const other = await fresh();
    expect((await call('GET', `/notebooks/of/note/${note.id}`, undefined, other)).notebooks).toEqual([]);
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

  it('pages of a project’s notebook show only inside it, not loose on the project page or in get_project', async () => {
    const { mode } = await fresh();
    const p = await call('POST', '/projects', { name: 'Shed' }, { mode });
    const nb = await call('POST', '/notebooks', { name: 'Field notes', project_id: p.id }, { mode });
    for (const type of ['note', 'list', 'todo', 'whiteboard']) await call('POST', `/notebooks/${nb.id}/pages`, { type }, { mode, expect: 201 });
    const own = await call('POST', '/lists', { name: 'Project shopping', kind: 'list', project_id: p.id }, { mode });
    const board = await call('POST', '/whiteboards', { name: 'Plan', project_id: p.id }, { mode });
    // The pages are the project's (in its notebook) …
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).pages.every((x: any) => x.project_id === p.id)).toBe(true);
    // … but the project page and Claude list only its own loose lists and whiteboards.
    const full = await call('GET', `/projects/${p.id}/full`, undefined, { mode });
    expect(full.lists.map((l: any) => l.id)).toEqual([own.id]);
    expect(full.whiteboards.map((w: any) => w.id)).toEqual([board.id]);
    const got = await tool('get_project', { id: p.id, mode });
    expect(got.lists.map((l: any) => l.name)).toEqual(['Project shopping']);
    expect(got.whiteboards.map((w: any) => w.name)).toEqual(['Plan']);
    // With notebooks off a notebook is a plain folder, and its files show on the project page again.
    await call('PUT', `/features/notebooks`, { enabled: false }, { mode });
    const off = await call('GET', `/projects/${p.id}/full`, undefined, { mode });
    expect(off.lists.length).toBe(4);
    expect(off.whiteboards.length).toBe(2);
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

  it('never take links: moving, making or Claude putting one in is refused; one there already is not a page', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Reading' }, { mode });
    const rule = /“Reading” is a notebook\. A notebook holds notes, lists, to-dos, whiteboards and drawings, not links/;
    const link = await call('POST', '/resources', { title: 'Docs', value: 'https://example.com/docs', folder_id: null }, { mode });
    const note = await call('POST', '/lists', { name: 'Notes', kind: 'note' }, { mode });
    // Move… (and drag): one link in the batch refuses it.
    expect((await call('POST', '/files/move', { items: [{ type: 'link', id: link.id }], folder_id: nb.id }, { mode, expect: 400 })).error).toMatch(rule);
    expect((await call('PATCH', `/resources/${link.id}`, { folder_id: nb.id }, { mode, expect: 400 })).error).toMatch(rule);
    // Made straight in it.
    expect((await call('POST', '/resources', { title: 'Wiki', value: 'https://example.com/wiki', folder_id: nb.id }, { mode, expect: 400 })).error).toMatch(rule);
    // Claude.
    expect(await toolError('add_resource', { value: 'https://example.com/x', folder_id: nb.id, mode })).toMatch(rule);
    expect(await toolError('move_files', { items: [{ type: 'link', id: link.id }], folder_id: nb.id, mode })).toMatch(rule);
    // Notes still go in.
    await call('POST', '/files/move', { items: [{ type: 'note', id: note.id }], folder_id: nb.id }, { mode });
    // A link put in before the rule stays where it is but is not a page.
    await env.DB.prepare('UPDATE resources SET folder_id = ? WHERE id = ?').bind(nb.id, link.id).run();
    const book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.pages.map((p: any) => p.type)).toEqual(['note']);
    expect(book.notebook.pages).toBe(1);
    expect((await call('GET', '/notebooks', undefined, { mode })).notebooks[0].pages).toBe(1);
    expect((await call('GET', `/files?folder=${nb.id}`, undefined, { mode })).files.map((f: any) => f.type).sort()).toEqual(['link', 'note']);
    // It can still be edited where it is, and moved out.
    await call('PATCH', `/resources/${link.id}`, { title: 'Old docs' }, { mode });
    await call('POST', '/files/move', { items: [{ type: 'link', id: link.id }], folder_id: null }, { mode });
  });

  it('make a new page without a name, last or after a page, as one undo step', async () => {
    const { mode } = await fresh();
    const p = await call('POST', '/projects', { name: 'Allotment' }, { mode });
    const nb = await call('POST', '/notebooks', { name: 'Diary', project_id: p.id }, { mode });
    const first = await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note' }, { mode, expect: 201 });
    expect(first.file).toMatchObject({ type: 'note', name: 'Page 1', folder_id: nb.id, project_id: p.id });
    expect(first.order).toEqual([`note:${first.file.id}`]);
    const second = await call('POST', `/notebooks/${nb.id}/pages`, { type: 'whiteboard' }, { mode, expect: 201 });
    expect(second.file).toMatchObject({ type: 'whiteboard', name: 'Page 2' });
    const third = await call('POST', `/notebooks/${nb.id}/pages`, { type: 'todo', after: `note:${first.file.id}`, id: 'pg_client_1' }, { mode, expect: 201 });
    expect(third.file).toMatchObject({ type: 'todo', id: 'pg_client_1', name: 'Page 3' });
    expect(third.order).toEqual([`note:${first.file.id}`, 'todo:pg_client_1', `whiteboard:${second.file.id}`]);
    let book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.pages.map((x: any) => x.name)).toEqual(['Page 1', 'Page 3', 'Page 2']);
    expect(book.notebook.order).toEqual(third.order);
    // The new to-do is a real to-do (it has its Done column).
    expect((await call('GET', `/lists/pg_client_1/full`, undefined, { mode })).columns.some((c: any) => c.is_done)).toBe(true);
    // Undo takes the page away and puts the order back.
    await call('POST', '/undo', undefined, { mode });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.pages.map((x: any) => x.name)).toEqual(['Page 1', 'Page 2']);
    expect(book.notebook.order).toEqual(second.order);
    // A name that is taken is skipped.
    await call('PATCH', `/lists/${first.file.id}`, { name: 'Page 3' }, { mode });
    expect((await call('POST', `/notebooks/${nb.id}/pages`, { type: 'list' }, { mode, expect: 201 })).file.name).toBe('Page 4');
    // Refused: a link, an unknown page to follow, a folder that is not a notebook.
    await call('POST', `/notebooks/${nb.id}/pages`, { type: 'link' }, { mode, expect: 400 });
    expect((await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note', after: 'note:nope' }, { mode, expect: 400 })).error).toMatch(/not a page of this notebook/);
    const plain = await call('POST', '/folders', { name: 'Plain' }, { mode });
    await call('POST', `/notebooks/${plain.id}/pages`, { type: 'note' }, { mode, expect: 400 });
  });

  it('take a file made elsewhere, after a page or last, as one undo step (D112)', async () => {
    const { mode } = await fresh();
    const p = await call('POST', '/projects', { name: 'Cabin' }, { mode });
    const nb = await call('POST', '/notebooks', { name: 'Logbook' }, { mode });
    const first = (await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note' }, { mode, expect: 201 })).file;
    const second = (await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note' }, { mode, expect: 201 })).file;
    const note = await call('POST', '/lists', { name: 'Roof beams', kind: 'note', project_id: p.id }, { mode });
    const todo = await call('POST', '/lists', { name: 'Buy nails', kind: 'todo' }, { mode });
    const board = await call('POST', '/whiteboards', { name: 'Floor plan' }, { mode });
    const addable = async (q = '') => (await call('GET', `/notebooks/addable?q=${q}`, undefined, { mode })).files.map((f: any) => f.name).sort();
    // Only what is in no notebook is offered (not its two pages, nor a project's own notes).
    expect(await addable()).toEqual(['Buy nails', 'Floor plan', 'Roof beams']);
    expect(await addable('nails')).toEqual(['Buy nails']);
    expect((await call('GET', `/notebooks/of/note/${note.id}`, undefined, { mode })).project_id).toBe(p.id);

    const added = await call('POST', `/notebooks/${nb.id}/pages/add`, { type: 'note', id: note.id, after: `note:${first.id}` }, { mode });
    expect(added).toEqual({ key: `note:${note.id}`, order: [`note:${first.id}`, `note:${note.id}`, `note:${second.id}`] });
    await call('POST', `/notebooks/${nb.id}/pages/add`, { type: 'whiteboard', id: board.id, after: 'contents' }, { mode });
    await call('POST', `/notebooks/${nb.id}/pages/add`, { type: 'todo', id: todo.id }, { mode });
    const names = async () => (await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).pages.map((x: any) => x.name);
    expect(await names()).toEqual(['Floor plan', 'Page 1', 'Roof beams', 'Page 2', 'Buy nails']);
    // Its project is the notebook's: none.
    expect((await call('GET', `/lists/${note.id}`, undefined, { mode })).project_id).toBeNull();
    expect(await addable()).toEqual([]);

    // One Undo each: out of the notebook, back in its project.
    for (let i = 0; i < 3; i++) await call('POST', '/undo', undefined, { mode });
    expect(await names()).toEqual(['Page 1', 'Page 2']);
    expect((await call('GET', `/lists/${note.id}`, undefined, { mode })).project_id).toBe(p.id);

    // Refused: a page of a notebook already, the wrong type, a link, an unknown page to follow, a plain folder, another profile's file.
    const add = (body: unknown, expectStatus: number, to = nb.id) => call('POST', `/notebooks/${to}/pages/add`, body, { mode, expect: expectStatus });
    expect((await add({ type: 'note', id: first.id }, 400)).error).toMatch(/already in the notebook “Logbook”/);
    await add({ type: 'list', id: note.id }, 404);
    await add({ type: 'link', id: note.id }, 400);
    expect((await add({ type: 'note', id: note.id, after: 'note:nope' }, 400)).error).toMatch(/not a page of this notebook/);
    await add({ type: 'note', id: note.id }, 400, (await call('POST', '/folders', { name: 'Plain' }, { mode })).id);
    const other = await fresh();
    const theirs = await call('POST', '/lists', { name: 'Theirs', kind: 'note' }, other);
    await add({ type: 'note', id: theirs.id }, 404);
  });

  it('keep a ribbon: the page last left open at, checked, not an undo step, read-only for Claude', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Journal' }, { mode });
    expect(nb.ribbon).toBeNull();
    const a = (await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note' }, { mode, expect: 201 })).file;
    const b = (await call('POST', `/notebooks/${nb.id}/pages`, { type: 'whiteboard' }, { mode, expect: 201 })).file;
    await call('PATCH', `/notebooks/${nb.id}`, { name: 'My journal' }, { mode });

    // Round trip through the notebook's meta.
    const set = await call('PATCH', `/notebooks/${nb.id}`, { ribbon: `whiteboard:${b.id}` }, { mode });
    expect(set.ribbon).toBe(`whiteboard:${b.id}`);
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).notebook.ribbon).toBe(`whiteboard:${b.id}`);
    expect((await call('GET', '/notebooks', undefined, { mode })).notebooks[0].ribbon).toBe(`whiteboard:${b.id}`);
    // Claude reads it.
    expect((await tool('list_notebooks', { mode })).notebooks[0].ribbon).toBe(`whiteboard:${b.id}`);
    expect((await tool('get_notebook', { id: nb.id, mode })).notebook.ribbon).toBe(`whiteboard:${b.id}`);
    // Other changes to the notebook keep it.
    await call('PATCH', `/notebooks/${nb.id}`, { color: 'plum' }, { mode });
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).notebook.ribbon).toBe(`whiteboard:${b.id}`);
    await call('POST', '/undo', undefined, { mode }); // the colour
    // Moving it is not an undo step: Undo takes back the rename, the change made before it.
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: `note:${a.id}` }, { mode });
    const before = await env.DB.prepare('SELECT updated_at, meta FROM folders WHERE id = ?').bind(nb.id).first<{ updated_at: string; meta: string }>();
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: `note:${a.id}` }, { mode }); // where it is: nothing written
    expect(await env.DB.prepare('SELECT updated_at, meta FROM folders WHERE id = ?').bind(nb.id).first()).toEqual(before);
    const undone = await call('POST', '/undo', undefined, { mode });
    expect(undone.label).not.toMatch(/ribbon/);
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).notebook.name).toBe('Journal');
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: 'contents' }, { mode });
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).notebook.ribbon).toBe('contents');
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: null }, { mode });
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).notebook.ribbon).toBeNull();

    // Checked: the shape, and a page of this notebook.
    const other = await call('POST', '/lists', { name: 'Loose', kind: 'note' }, { mode });
    for (const [ribbon, why] of [
      ['page 4', /"contents" or a page/],
      ['link:abc', /"contents" or a page/],
      [`note:${other.id}`, /not a page of this notebook/],
      [`list:${a.id}`, /not a page of this notebook/],
      [42, /./],
    ] as const)
      expect((await call('PATCH', `/notebooks/${nb.id}`, { ribbon }, { mode, expect: 400 })).error).toMatch(why);
    // Claude cannot move it: update_notebook has no ribbon.
    await tool('update_notebook', { id: nb.id, ribbon: `note:${a.id}`, mode }).catch(() => null);
    expect((await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).notebook.ribbon).toBeNull();

    // A ribbon left on a page that is then deleted is still read back: the app opens at Contents.
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: `note:${a.id}` }, { mode });
    await call('DELETE', `/lists/${a.id}`, undefined, { mode });
    const book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.notebook.ribbon).toBe(`note:${a.id}`);
    expect(book.pages.map((p: any) => p.id)).toEqual([b.id]);
  });

  it('keep how a page looks: paper and full spread, stored with the new page in one undo step', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Looks' }, { mode });
    const add = (body: Record<string, unknown>, expect_ = 201) => call('POST', `/notebooks/${nb.id}/pages`, body, { mode, expect: expect_ });
    const a = (await add({ type: 'drawing', paper: 'grid' })).file;
    expect(a).toMatchObject({ paper: 'grid', spread: true });
    const b = (await add({ type: 'list', paper: 'lined', spread: false })).file;
    expect(b).not.toHaveProperty('paper');
    expect(b).not.toHaveProperty('spread');
    await add({ type: 'note', paper: 'squared' }, 400);
    await add({ type: 'note', spread: 'yes' }, 400);
    const looks = async () => (await call('GET', `/notebooks/${nb.id}`, undefined, { mode })).pages.map((p: any) => [p.paper, p.spread]);
    expect(await looks()).toEqual([['grid', true], [undefined, undefined]]);
    // Every other change to the notebook keeps them.
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: `drawing:${a.id}` }, { mode });
    await call('PATCH', `/notebooks/${nb.id}`, { color: 'plum', order: [`list:${b.id}`, `drawing:${a.id}`] }, { mode });
    await call('POST', `/notebooks/${nb.id}/sections`, { name: 'One' }, { mode, expect: 201 });
    expect(await looks()).toEqual([[undefined, undefined], ['grid', true]]);
    // Undo takes a new page and its look away together.
    await add({ type: 'whiteboard', paper: 'dots' });
    await call('POST', '/undo', undefined, { mode });
    expect(await looks()).toEqual([[undefined, undefined], ['grid', true]]);
    // Only page keys and known values are stored; nothing left means no `looks` at all.
    const odd = { 'note:ok': { paper: 'plain', colour: 'red' }, 'link:x': { paper: 'grid' }, 'note:bad id': { spread: true }, 'list:y': { paper: 'lined' }, 'todo:z': { paper: 'wavy', spread: 1 } };
    const stored = async (meta: unknown) => {
      const f = await call('POST', '/folders', { name: `Meta ${++n}`, kind: 'notebook', meta }, { mode });
      return JSON.parse((await env.DB.prepare('SELECT meta FROM folders WHERE id = ?').bind(f.id).first<{ meta: string }>())!.meta);
    };
    expect((await stored({ looks: odd })).looks).toEqual({ 'note:ok': { paper: 'plain' } });
    expect(await stored({ looks: { 'list:y': {} } })).not.toHaveProperty('looks');
  });

  it('move pages to another notebook, with their looks and drawings, as one undo step', async () => {
    const { mode } = await fresh();
    const from = await call('POST', '/notebooks', { name: 'From' }, { mode });
    const to = await call('POST', '/notebooks', { name: 'To' }, { mode });
    const add = async (nb: string, body: Record<string, unknown>) => (await call('POST', `/notebooks/${nb}/pages`, body, { mode, expect: 201 })).file;
    const a = await add(from.id, { type: 'note', paper: 'dots' });
    const b = await add(from.id, { type: 'drawing', paper: 'grid' });
    const c = await add(from.id, { type: 'todo' });
    await add(to.id, { type: 'list' });
    await call('POST', `/notebooks/${to.id}/sections`, { name: 'Last', id: 'last' }, { mode, expect: 201 });
    await call('PATCH', `/notebooks/${from.id}`, { ribbon: `note:${a.id}` }, { mode });
    const layer = { v: 1, strokes: [{ id: 's1', kind: 'pen', c: '#123456', w: 3, pts: [[1, 2]] }], items: [] };
    await call('PUT', `/layers/note/${a.id}`, { data: layer }, { mode });
    const read = (id: string) => call('GET', `/notebooks/${id}`, undefined, { mode });
    const before = [await read(from.id), await read(to.id)];

    const move = (body: unknown, expect_ = 200, id = from.id) => call('POST', `/notebooks/${id}/pages/move`, body, { mode, expect: expect_ });
    const res = await move({ pages: [`drawing:${b.id}`, `note:${a.id}`], to: to.id });
    expect(res.moved).toBe(2);
    expect(res.book.pages.map((p: any) => p.id)).toEqual([c.id]);
    expect(res.book.notebook.order).toEqual([`todo:${c.id}`]);
    expect(res.book.notebook.ribbon).toBeNull();
    const there = await read(to.id);
    expect(there.pages.map((p: any) => [p.type, p.paper, p.spread])).toEqual([['list', undefined, undefined], ['drawing', 'grid', true], ['note', 'dots', undefined]]);
    expect(there.sections[0]).toMatchObject({ id: 'last', first: 1, count: 2 });
    expect((await call('GET', `/layers/note/${a.id}`, undefined, { mode })).data).toEqual(layer);

    await call('POST', '/undo', undefined, { mode });
    const after = [await read(from.id), await read(to.id)];
    for (const [i, book] of after.entries()) {
      expect(book.pages.map((p: any) => [p.id, p.paper, p.spread])).toEqual(before[i].pages.map((p: any) => [p.id, p.paper, p.spread]));
      expect(book.notebook.order).toEqual(before[i].notebook.order);
      expect(book.notebook.ribbon).toBe(before[i].notebook.ribbon);
    }

    // Refused, moving nothing.
    const plain = await call('POST', '/folders', { name: 'Plain' }, { mode });
    const other = await fresh();
    const elsewhere = await call('POST', '/notebooks', { name: 'Elsewhere' }, other);
    for (const target of [from.id, plain.id, elsewhere.id, 'nope']) await move({ pages: [`note:${a.id}`], to: target }, 400);
    expect((await move({ pages: [`note:${a.id}`, 'list:nope'], to: to.id }, 400)).error).toMatch(/not a page of this notebook/);
    await move({ pages: [], to: to.id }, 400);
    await move({ pages: Array.from({ length: 501 }, () => `note:${a.id}`), to: to.id }, 400);
    expect((await read(from.id)).pages.length).toBe(3);
  });
});
