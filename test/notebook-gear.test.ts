// Deleting pages, drawings on one side of the book and the spacing of the paper (D105).
import { describe, expect, it } from 'vitest';
import { MAX_DELETE } from '../src/modules/notebooks';
import { call } from './helpers';

let n = 0;
async function notebook() {
  const mode = (await call('POST', '/modes', { label: `Gear ${++n} ${Math.random().toString(36).slice(2, 6)}` })).id as string;
  const nb = await call('POST', '/notebooks', { name: 'Gear' }, { mode });
  const read = () => call('GET', `/notebooks/${nb.id}`, undefined, { mode });
  const add = async (body: Record<string, unknown>) => (await call('POST', `/notebooks/${nb.id}/pages`, body, { mode, expect: 201 })).file;
  const del = (body: unknown, expect_ = 200) => call('POST', `/notebooks/${nb.id}/pages/delete`, body, { mode, expect: expect_ });
  const undo = () => call('POST', '/undo', undefined, { mode });
  return { mode, id: nb.id as string, read, add, del, undo };
}
const keysOf = (book: any) => book.pages.map((p: any) => `${p.type}:${p.id}`);

describe('pages of a notebook deleted', () => {
  it('go with their files, looks and ink, and one undo brings them back in place', async () => {
    const { mode, id, read, add, del, undo } = await notebook();
    const pages = [];
    for (const type of ['note', 'list', 'todo', 'drawing', 'whiteboard']) pages.push(await add({ type, paper: 'dots' }));
    const [note, list, todo, drawing, board] = pages.map((p) => `${p.type}:${p.id}`);
    const layer = { v: 1, strokes: [{ id: 's1', kind: 'pen', c: '#123456', w: 3, pts: [[1, 2]] }], items: [] };
    await call('PUT', `/layers/drawing/${pages[3].id}`, { data: layer }, { mode });
    await call('PATCH', `/notebooks/${id}`, { ribbon: drawing }, { mode });
    const before = await read();

    expect(await del({ pages: [note, todo, drawing, board] })).toEqual({ deleted: 4 });
    const left = await read();
    expect(keysOf(left)).toEqual([list]);
    expect(left.notebook).toMatchObject({ order: [list], ribbon: null, pages: 1 });
    await call('GET', `/lists/${pages[0].id}`, undefined, { mode, expect: 404 });

    await undo();
    const after = await read();
    expect(keysOf(after)).toEqual(keysOf(before));
    expect(after.pages.map((p: any) => p.paper)).toEqual(before.pages.map((p: any) => p.paper));
    expect(after.notebook.ribbon).toBe(drawing);
    expect((await call('GET', `/layers/drawing/${pages[3].id}`, undefined, { mode })).data).toEqual(layer);
  });

  it('in several requests with one batch are one undo step', async () => {
    const { read, add, del, undo } = await notebook();
    const keys: string[] = [];
    for (let i = 0; i < 3; i++) keys.push(`note:${(await add({ type: 'note' })).id}`);
    await del({ pages: keys.slice(0, 2), batch: 'abcdefgh12' });
    await del({ pages: keys.slice(2), batch: 'abcdefgh12' });
    expect(keysOf(await read())).toEqual([]);
    await undo();
    expect(keysOf(await read())).toEqual(keys);
  });

  it('are refused, deleting nothing, when one is not in the notebook or there are too many', async () => {
    const { read, add, del } = await notebook();
    const key = `note:${(await add({ type: 'note' })).id}`;
    expect((await del({ pages: [key, 'note:nope'] }, 400)).error).toMatch(/not a page of this notebook/);
    await del({ pages: [] }, 400);
    await del({ pages: Array.from({ length: MAX_DELETE + 1 }, () => key) }, 400);
    expect(keysOf(await read())).toEqual([key]);
  });
});

describe('a drawing', () => {
  it('is across both sides, or on one when asked for', async () => {
    const { read, add } = await notebook();
    expect(await add({ type: 'drawing' })).toMatchObject({ spread: true });
    const half = await add({ type: 'drawing', half: true, paper: 'grid' });
    expect(half).toMatchObject({ half: true, paper: 'grid' });
    expect(half).not.toHaveProperty('spread');
    // Only a drawing has a size; an app from before drawings that asks for a spread gets a whole one.
    expect(await add({ type: 'note', half: true })).not.toHaveProperty('half');
    expect(await add({ type: 'note', spread: true })).toMatchObject({ type: 'drawing', spread: true });
    expect((await read()).pages.map((p: any) => !!p.spread)).toEqual([true, false, false, true]);
  });
});

describe('the spacing of the paper', () => {
  it('is each page’s own, kept through other changes and in another notebook', async () => {
    const { mode, id, read, add } = await notebook();
    const a = `note:${(await add({ type: 'note' })).id}`;
    const b = `drawing:${(await add({ type: 'drawing', paper: 'grid', half: true })).id}`;
    const set = (spacing: unknown, expect_ = 200) => call('PATCH', `/notebooks/${id}`, { spacing }, { mode, expect: expect_ });
    const spacings = async () => (await read()).pages.map((p: any) => p.spacing);
    expect(await spacings()).toEqual([undefined, undefined]);
    await set({ [b]: 1.3 });
    expect(await spacings()).toEqual([undefined, 1.3]);
    await set({ [a]: 0.7 });
    await call('PATCH', `/notebooks/${id}`, { color: 'plum' }, { mode });
    expect(await spacings()).toEqual([0.7, 1.3]);
    expect((await read()).pages[1]).toMatchObject({ paper: 'grid', half: true });
    for (const wrong of [{ [a]: 0.1 }, { [a]: 3 }, { [a]: '1' }, { 'note:nope': 1.2 }, { lined: 1.2 }]) await set(wrong, 400);
    await set({ [a]: 1 });
    expect(await spacings()).toEqual([undefined, 1.3]);
    const other = await call('POST', '/notebooks', { name: 'Other' }, { mode });
    await call('POST', `/notebooks/${id}/pages/move`, { pages: [b], to: other.id }, { mode });
    expect((await call('GET', `/notebooks/${other.id}`, undefined, { mode })).pages[0]).toMatchObject({ spacing: 1.3, half: true });
  });
});
