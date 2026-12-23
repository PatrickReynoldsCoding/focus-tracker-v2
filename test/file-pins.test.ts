// Pinned files (D101).
import { describe, expect, it } from 'vitest';
import { call, tool } from './helpers';

async function freshMode(id: string) {
  await call('POST', '/modes', { label: id, id });
  return { mode: id };
}
const names = (xs: { name: string }[]) => xs.map((x) => x.name);

describe('pinned files', () => {
  it('shows every pinned file at the top level and each in its own folder', async () => {
    const m = await freshMode('pins-list');
    const folder = await call('POST', '/folders', { name: 'Reading' }, m);
    const inside = await call('POST', '/lists', { name: 'Papers', kind: 'note', folder_id: folder.id }, m);
    const loose = await call('POST', '/lists', { name: 'Loose', kind: 'list' }, m);
    await call('POST', '/lists', { name: 'Another', kind: 'note' }, m);
    expect((await call('GET', '/files', undefined, m)).pinned).toEqual([]);

    await call('POST', '/files/pin', { type: 'note', id: inside.id }, m);
    // Twice is the same as once.
    await call('POST', '/files/pin', { type: 'list', id: loose.id, pinned: true }, m);
    await call('POST', '/files/pin', { type: 'list', id: loose.id, pinned: true }, m);

    const root = await call('GET', '/files', undefined, m);
    expect(names(root.pinned)).toEqual(['Loose', 'Papers']);
    expect(root.pinned[0].location).toBeUndefined();
    expect(root.pinned[1].location).toBe('Reading');
    // The listing itself is as it was; a pinned file says so.
    expect(root.files.map((f: any) => [f.name, !!f.pinned])).toEqual([['Another', false], ['Loose', true]]);
    const sub = await call('GET', `/files?folder=${folder.id}`, undefined, m);
    expect(names(sub.pinned)).toEqual(['Papers']);
    expect(sub.pinned[0].location).toBeUndefined();

    // A search finds them, marked, with no list of their own.
    const found = await call('GET', '/files?q=pap', undefined, m);
    expect(found.pinned).toEqual([]);
    expect(found.files[0]).toMatchObject({ name: 'Papers', pinned: true });

    await call('POST', '/files/pin', { type: 'list', id: loose.id, pinned: false }, m);
    expect(names((await call('GET', '/files', undefined, m)).pinned)).toEqual(['Papers']);
    await call('POST', '/undo', {}, m);
    expect(names((await call('GET', '/files', undefined, m)).pinned)).toEqual(['Loose', 'Papers']);
  });

  it('pins every type of file, and a project’s empty notes', async () => {
    const m = await freshMode('pins-types');
    const p = await call('POST', '/projects', { name: 'Garden' }, m);
    const board = await call('POST', '/whiteboards', { name: 'Sketch' }, m);
    const link = await call('POST', '/resources', { title: 'Site', value: 'https://example.com', project_id: p.id }, m);
    await call('POST', '/files/pin', { type: 'whiteboard', id: board.id }, m);
    await call('POST', '/files/pin', { type: 'link', id: link.id }, m);
    await call('POST', '/files/pin', { type: 'project-note', id: p.id }, m);
    const pinned = (await call('GET', '/files', undefined, m)).pinned;
    expect(names(pinned)).toEqual(['Garden notes', 'Site', 'Sketch']);
    expect(pinned[0].location).toBe('Projects › No category › Garden');
  });

  it('refuses folders, unknown files and another profile’s files', async () => {
    const m = await freshMode('pins-refuse');
    const other = await freshMode('pins-other');
    const folder = await call('POST', '/folders', { name: 'Reading' }, m);
    const theirs = await call('POST', '/lists', { name: 'Theirs', kind: 'note' }, other);
    await call('POST', '/files/pin', { type: 'folder', id: folder.id }, { ...m, expect: 400 });
    await call('POST', '/files/pin', { type: 'note', id: 'nothere' }, { ...m, expect: 404 });
    await call('POST', '/files/pin', { type: 'note', id: theirs.id }, { ...m, expect: 404 });
  });

  it('loses its pin with the file, and Undo brings both back', async () => {
    const m = await freshMode('pins-delete');
    const p = await call('POST', '/projects', { name: 'Garden' }, m);
    const note = await call('POST', '/lists', { name: 'Seeds', kind: 'note' }, m);
    await call('POST', '/files/pin', { type: 'note', id: note.id }, m);
    await call('POST', '/files/pin', { type: 'project-note', id: p.id }, m);
    const pinned = async () => names((await call('GET', '/files', undefined, m)).pinned);
    await call('DELETE', `/lists/${note.id}`, undefined, m);
    expect(await pinned()).toEqual(['Garden notes']);
    await call('DELETE', `/projects/${p.id}`, undefined, m);
    expect(await pinned()).toEqual([]);
    await call('POST', '/undo', {}, m);
    await call('POST', '/undo', {}, m);
    expect(await pinned()).toEqual(['Garden notes', 'Seeds']);
  });

  it('Claude pins, unpins and sees them', async () => {
    const m = await freshMode('pins-claude');
    const note = await call('POST', '/lists', { name: 'Ideas', kind: 'note' }, m);
    expect(await tool('pin_file', { mode: m.mode, type: 'note', id: note.id })).toEqual({ type: 'note', id: note.id, pinned: true });
    expect(names((await tool('list_files', { mode: m.mode })).pinned)).toEqual(['Ideas']);
    await tool('pin_file', { mode: m.mode, type: 'note', id: note.id, pinned: false });
    expect((await tool('list_files', { mode: m.mode })).pinned).toEqual([]);
  });
});
