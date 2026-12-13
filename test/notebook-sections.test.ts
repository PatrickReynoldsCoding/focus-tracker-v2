// Notebook sections (D79): optional named, coloured groups of pages, each starting at a divider.
import { describe, expect, it } from 'vitest';
import { call, tool, toolError } from './helpers';

let n = 0;
async function fresh() {
  const m = await call('POST', '/modes', { label: `Sections ${++n} ${Math.random().toString(36).slice(2, 6)}` });
  const mode = m.id as string;
  const nb = await call('POST', '/notebooks', { name: 'Garden' }, { mode });
  const pages: string[] = [];
  for (const type of ['note', 'list', 'todo', 'note']) {
    const r = await call('POST', `/notebooks/${nb.id}/pages`, { type }, { mode, expect: 201 });
    pages.push(`${r.file.type}:${r.file.id}`);
  }
  return { mode, nb, pages };
}
const keys = (book: any) => book.pages.map((p: any) => `${p.type}:${p.id}`);
/** Each section as [name, its pages]. */
const groups = (book: any) => book.sections.map((s: any) => [s.name, keys(book).slice(s.first, s.first + s.count)]);

describe('notebook sections', () => {
  it('are none at first; one made before a page takes it and the pages after it', async () => {
    const { mode, nb, pages } = await fresh();
    let book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.sections).toEqual([]);
    const made = await call('POST', `/notebooks/${nb.id}/sections`, { name: '  Veg   beds ', before: pages[2] }, { mode, expect: 201 });
    expect(made.section).toMatchObject({ name: 'Veg beds', first: 2, count: 2 });
    expect(made.section.color).toBeTruthy();
    const end = await call('POST', `/notebooks/${nb.id}/sections`, { name: 'Ideas', color: 'plum', id: 'sec_ideas' }, { mode, expect: 201 });
    expect(end.section).toMatchObject({ id: 'sec_ideas', color: 'plum', first: 4, count: 0 });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(keys(book)).toEqual(pages); // the pages do not move
    expect(groups(book)).toEqual([['Veg beds', [pages[2], pages[3]]], ['Ideas', []]]);
    // A second section gets another colour.
    expect(book.sections[0].color).not.toBe(book.sections[1].color);
    // The order keeps the dividers as markers.
    expect(book.notebook.order).toEqual([pages[0], pages[1], `section:${made.section.id}`, pages[2], pages[3], 'section:sec_ideas']);
    // Undo takes a section away in one step.
    await call('POST', '/undo', undefined, { mode });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(groups(book)).toEqual([['Veg beds', [pages[2], pages[3]]]]);
  });

  it('a page can be moved into a section, out of every section, and a new page made in one', async () => {
    const { mode, nb, pages } = await fresh();
    const a = (await call('POST', `/notebooks/${nb.id}/sections`, { name: 'A', before: pages[1] }, { mode, expect: 201 })).section;
    const b = (await call('POST', `/notebooks/${nb.id}/sections`, { name: 'B', before: pages[3] }, { mode, expect: 201 })).section;
    let book = await call('POST', `/notebooks/${nb.id}/move-pages`, { pages: [pages[0]], section: a.id }, { mode });
    expect(groups(book)).toEqual([['A', [pages[1], pages[2], pages[0]]], ['B', [pages[3]]]]);
    book = await call('POST', `/notebooks/${nb.id}/move-pages`, { pages: [pages[3], pages[2]], section: null }, { mode });
    expect(keys(book).slice(0, book.sections[0].first)).toEqual([pages[3], pages[2]]);
    expect(groups(book)).toEqual([['A', [pages[1], pages[0]]], ['B', []]]);
    await call('POST', '/undo', undefined, { mode });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(groups(book)).toEqual([['A', [pages[1], pages[2], pages[0]]], ['B', [pages[3]]]]);
    // A new page in a section goes last in it; with no section, before the first divider.
    const inA = await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note', section: a.id }, { mode, expect: 201 });
    const loose = await call('POST', `/notebooks/${nb.id}/pages`, { type: 'list', section: null }, { mode, expect: 201 });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(groups(book)[0]).toEqual(['A', [pages[1], pages[2], pages[0], `note:${inA.file.id}`]]);
    expect(keys(book)[0]).toBe(`list:${loose.file.id}`);
    // A new page with no section given still goes last (in the last section).
    const last = await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note' }, { mode, expect: 201 });
    expect(groups(await call('GET', `/notebooks/${nb.id}`, undefined, { mode }))[1]).toEqual(['B', [pages[3], `note:${last.file.id}`]]);
    // Refused: a page of another notebook, an unknown section.
    const loosePage = await call('POST', '/lists', { name: 'Elsewhere', kind: 'note' }, { mode });
    expect((await call('POST', `/notebooks/${nb.id}/move-pages`, { pages: [`note:${loosePage.id}`], section: a.id }, { mode, expect: 400 })).error).toMatch(/not a page/);
    expect((await call('POST', `/notebooks/${nb.id}/move-pages`, { pages: [pages[0]], section: 'nope' }, { mode, expect: 400 })).error).toMatch(/not a section/);
    expect((await call('POST', `/notebooks/${nb.id}/pages`, { type: 'note', section: 'nope' }, { mode, expect: 400 })).error).toMatch(/not a section/);
  });

  it('rename, recolour and delete; a deleted section’s pages join the one before it', async () => {
    const { mode, nb, pages } = await fresh();
    const a = (await call('POST', `/notebooks/${nb.id}/sections`, { name: 'A', before: pages[1] }, { mode, expect: 201 })).section;
    const b = (await call('POST', `/notebooks/${nb.id}/sections`, { name: 'B', before: pages[3] }, { mode, expect: 201 })).section;
    let book = await call('PATCH', `/notebooks/${nb.id}/sections/${a.id}`, { name: 'Seeds', color: 'teal' }, { mode });
    expect(book.sections[0]).toMatchObject({ name: 'Seeds', color: 'teal' });
    // The ribbon may lie on a divider; deleting the section moves it to the section's first page.
    await call('PATCH', `/notebooks/${nb.id}`, { ribbon: `section:${b.id}` }, { mode });
    book = await call('DELETE', `/notebooks/${nb.id}/sections/${b.id}`, undefined, { mode });
    expect(groups(book)).toEqual([['Seeds', [pages[1], pages[2], pages[3]]]]);
    expect(book.notebook.ribbon).toBe(pages[3]);
    book = await call('DELETE', `/notebooks/${nb.id}/sections/${a.id}`, undefined, { mode });
    expect(book.sections).toEqual([]);
    expect(keys(book)).toEqual(pages);
    await call('POST', '/undo', undefined, { mode });
    expect(groups(await call('GET', `/notebooks/${nb.id}`, undefined, { mode }))).toEqual([['Seeds', [pages[1], pages[2], pages[3]]]]);
    // Checked: a name, its length, an unknown section, a colour, a page to go before, a ribbon on no section.
    await call('POST', `/notebooks/${nb.id}/sections`, { name: '   ' }, { mode, expect: 400 });
    await call('POST', `/notebooks/${nb.id}/sections`, { name: 'x'.repeat(61) }, { mode, expect: 400 });
    await call('POST', `/notebooks/${nb.id}/sections`, { name: 'Odd', color: 'neon' }, { mode, expect: 400 });
    expect((await call('POST', `/notebooks/${nb.id}/sections`, { name: 'Odd', before: 'note:nope' }, { mode, expect: 400 })).error).toMatch(/not a page/);
    await call('PATCH', `/notebooks/${nb.id}/sections/nope`, { name: 'X' }, { mode, expect: 404 });
    await call('DELETE', `/notebooks/${nb.id}/sections/nope`, undefined, { mode, expect: 404 });
    expect((await call('PATCH', `/notebooks/${nb.id}`, { ribbon: 'section:nope' }, { mode, expect: 400 })).error).toMatch(/not a section/);
    // Another profile does not see them.
    const other = await call('POST', '/modes', { label: `Other ${Math.random().toString(36).slice(2, 6)}` });
    await call('GET', `/notebooks/${nb.id}`, undefined, { mode: other.id, expect: 404 });
    await call('POST', `/notebooks/${nb.id}/sections`, { name: 'Sneaky' }, { mode: other.id, expect: 404 });
  });

  it('a reorder without dividers keeps each page in its section; a stored meta is cleaned', async () => {
    const { mode, nb, pages } = await fresh();
    const a = (await call('POST', `/notebooks/${nb.id}/sections`, { name: 'A', before: pages[2] }, { mode, expect: 201 })).section;
    await call('PATCH', `/notebooks/${nb.id}`, { order: [pages[3], pages[1], pages[2], pages[0]] }, { mode });
    let book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(keys(book)).toEqual([pages[1], pages[0], pages[3], pages[2]]);
    expect(groups(book)).toEqual([['A', [pages[3], pages[2]]]]);
    // With dividers, they go where given.
    await call('PATCH', `/notebooks/${nb.id}`, { order: [`section:${a.id}`, ...pages] }, { mode });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(groups(book)).toEqual([['A', pages]]);
    // Through the generic folder route: markers of no section dropped, a missing one put last, bad sections dropped.
    await call('PATCH', `/folders/${nb.id}`, { meta: { order: ['section:ghost', ...pages], sections: [{ id: 'k1', name: 'Kept', color: 'red' }, { id: 'k1', name: 'Twice' }, { id: 'bad id!', name: 'X' }, { id: 'k2', name: '' }] } }, { mode });
    book = await call('GET', `/notebooks/${nb.id}`, undefined, { mode });
    expect(book.notebook.order).toEqual([...pages, 'section:k1']);
    expect(book.sections).toEqual([{ id: 'k1', name: 'Kept', color: 'red', first: 4, count: 0 }]);
  });

  it('Claude sees sections in get_notebook and adds, renames, moves pages and deletes them', async () => {
    const { mode, nb, pages } = await fresh();
    let got = await tool('get_notebook', { id: nb.id, mode });
    expect(got.sections).toEqual([]);
    expect(got.pages[0].section_id).toBeUndefined();
    const added = await tool('notebook_section', { notebook_id: nb.id, action: 'add', name: 'Plans', before: pages[1], mode });
    expect(added.section).toMatchObject({ name: 'Plans', first: 1, count: 3 });
    const sid = added.section.id;
    got = await tool('get_notebook', { id: nb.id, mode });
    expect(got.sections.map((s: any) => s.name)).toEqual(['Plans']);
    expect(got.pages.map((p: any) => p.section_id)).toEqual([null, sid, sid, sid]);
    const moved = await tool('notebook_section', { notebook_id: nb.id, action: 'move_pages', section_id: null, pages: [pages[3]], mode });
    expect(moved).toEqual({ no_section: [pages[0], pages[3]], sections: [{ id: sid, name: 'Plans', color: added.section.color, pages: [pages[1], pages[2]] }] });
    const renamed = await tool('notebook_section', { notebook_id: nb.id, action: 'update', section_id: sid, name: 'Big plans', color: 'blue', mode });
    expect(renamed.sections[0]).toMatchObject({ name: 'Big plans', color: 'blue' });
    expect((await tool('list_notebooks', { mode })).notebooks[0].sections).toEqual([{ id: sid, name: 'Big plans', color: 'blue' }]);
    expect(await toolError('notebook_section', { notebook_id: nb.id, action: 'delete', mode })).toMatch(/section_id/);
    const deleted = await tool('notebook_section', { notebook_id: nb.id, action: 'delete', section_id: sid, mode });
    expect(deleted.sections).toEqual([]);
    expect(deleted.no_section).toEqual([pages[0], pages[3], pages[1], pages[2]]);
  });
});
