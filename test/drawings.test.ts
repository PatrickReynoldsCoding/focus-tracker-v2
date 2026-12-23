// Drawings (D99): a notebook's full spread is a file type of its own; migration 0041 turns the full
// spreads that were empty notes into drawings.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { statements } from '../src/core/migrate';
import { call, tool } from './helpers';
import migration from '../migrations/0041_drawings.sql';

const INK = { v: 1, strokes: [{ id: 's1', kind: 'pen', c: 'ink', w: 3, pts: [[1, 2], [30, 40]] }], items: [] };

async function freshNotebook() {
  const { id: mode } = await call('POST', '/modes', { label: `Drawings ${Math.random().toString(36).slice(2, 8)}` });
  const notebook = await call('POST', '/notebooks', { name: 'Sketchbook' }, { mode });
  const addPage = async (body: Record<string, unknown>) => (await call('POST', `/notebooks/${notebook.id}/pages`, body, { mode, expect: 201 })).file;
  const pages = async () => (await call('GET', `/notebooks/${notebook.id}`, undefined, { mode })).pages;
  return { mode, notebook, addPage, pages };
}

describe('drawings', () => {
  it('are always a full spread, plain unless a paper is chosen, and never a note', async () => {
    const { mode, addPage, pages } = await freshNotebook();
    expect(await addPage({ type: 'drawing' })).toMatchObject({ type: 'drawing', name: 'Drawing 1', paper: 'plain', spread: true });
    await addPage({ type: 'drawing', paper: 'grid' });
    await addPage({ type: 'drawing', paper: 'lined' });
    expect((await pages()).map((p: any) => [p.type, p.paper, p.spread])).toEqual([['drawing', 'plain', true], ['drawing', 'grid', true], ['drawing', undefined, true]]);
    expect(await call('GET', '/lists', undefined, { mode })).toEqual([]);
  });

  it('are what an app from before them gets when it asks for a full spread', async () => {
    const { addPage } = await freshNotebook();
    expect(await addPage({ type: 'note', paper: 'dots', spread: true })).toMatchObject({ type: 'drawing', paper: 'dots', spread: true });
  });

  it('are files: listed, found, renamed, and tied to their notebook', async () => {
    const { mode, notebook, addPage, pages } = await freshNotebook();
    const drawing = await addPage({ type: 'drawing' });
    await call('PATCH', `/drawings/${drawing.id}`, { name: 'Garden map' }, { mode });
    const found = await call('GET', '/files?q=garden&type=drawings', undefined, { mode });
    expect(found.files.map((f: any) => [f.type, f.id, f.folder_id])).toEqual([['drawing', drawing.id, notebook.id]]);
    expect((await call('GET', `/notebooks/of/drawing/${drawing.id}`, undefined, { mode })).notebooks.map((n: any) => n.id)).toEqual([notebook.id]);
    expect((await call('GET', '/notebooks', undefined, { mode })).notebooks[0].pages).toBe(1);
    await call('PATCH', `/notebooks/${notebook.id}`, { ribbon: `drawing:${drawing.id}` }, { mode });
    expect((await pages())[0].name).toBe('Garden map');
  });

  it('keep their ink with them: saved, read with the notebook, deleted and brought back by Undo', async () => {
    const { mode, notebook, addPage, pages } = await freshNotebook();
    const drawing = await addPage({ type: 'drawing' });
    const path = `/layers/drawing/${drawing.id}`;
    await call('PUT', path, { data: INK }, { mode });
    expect((await call('GET', `/notebooks/${notebook.id}/layers`, undefined, { mode })).layers).toEqual({ [`drawing:${drawing.id}`]: INK });
    expect((await tool('get_notebook', { id: notebook.id, mode })).pages[0].drawing).toMatchObject({ strokes: 1 });
    await call('DELETE', `/drawings/${drawing.id}`, undefined, { mode });
    expect(await pages()).toEqual([]);
    await call('POST', '/undo', undefined, { mode });
    expect((await pages()).map((p: any) => p.id)).toEqual([drawing.id]);
    expect((await call('GET', path, undefined, { mode })).data).toEqual(INK);
  });
});

describe('migration 0041', () => {
  it('turns full spreads that are empty notes into drawings, and leaves every other page alone', async () => {
    const { mode, notebook, addPage, pages } = await freshNotebook();
    const [first, plain, written, second, list] = [await addPage({ type: 'note', paper: 'grid' }), await addPage({ type: 'note' }), await addPage({ type: 'note' }), await addPage({ type: 'note' }), await addPage({ type: 'list' })];
    await call('PUT', `/notes/of/list/${written.id}`, { body: 'Words' }, { mode });
    await call('PUT', `/layers/note/${first.id}`, { data: INK }, { mode });
    const tag = await call('POST', '/tags', { name: 'maps' }, { mode });
    await call('POST', '/tags/set', { type: 'note', id: first.id, add: [tag.id] }, { mode });
    // As the pages were before 0041: any type of page could have the full-spread look.
    const meta = JSON.parse((await env.DB.prepare('SELECT meta FROM folders WHERE id = ?').bind(notebook.id).first<{ meta: string }>())!.meta);
    const spread = (id: string, type = 'note') => ({ [`${type}:${id}`]: { ...meta.looks?.[`${type}:${id}`], spread: true } });
    meta.looks = { ...meta.looks, ...spread(first.id), ...spread(written.id), ...spread(second.id), ...spread(list.id, 'list') };
    meta.ribbon = `note:${second.id}`;
    await env.DB.prepare('UPDATE folders SET meta = ? WHERE id = ?').bind(JSON.stringify(meta), notebook.id).run();

    await env.DB.prepare('DROP TABLE drawings').run();
    await env.DB.batch(statements(migration).map((sql) => env.DB.prepare(sql)));

    expect((await pages()).map((p: any) => [p.type, p.id, p.paper, p.spread])).toEqual([
      ['drawing', first.id, 'grid', true],
      ['note', plain.id, undefined, undefined],
      ['note', written.id, undefined, true],
      ['drawing', second.id, undefined, true],
      ['list', list.id, undefined, true],
    ]);
    expect((await pages()).map((p: any) => p.name)).toEqual(['Drawing 1', 'Page 2', 'Page 3', 'Drawing 4', 'Page 5']);
    expect((await pages())[0].tags.map((t: any) => t.name)).toEqual(['maps']);
    expect((await call('GET', `/layers/drawing/${first.id}`, undefined, { mode })).data).toEqual(INK);
    expect((await call('GET', '/notebooks', undefined, { mode })).notebooks[0].ribbon).toBe(`drawing:${second.id}`);
    expect((await call('GET', '/lists', undefined, { mode })).map((l: any) => l.id).sort()).toEqual([plain.id, written.id, list.id].sort());
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM notes WHERE list_id IN (?, ?)').bind(first.id, second.id).first('n')).toBe(0);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM undo WHERE row_id IN (?, ?)').bind(first.id, second.id).first('n')).toBe(0);
  });
});
