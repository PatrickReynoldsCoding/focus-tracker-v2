// Storage (D103): the size of the database and what takes it.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { STORAGE_KINDS } from '../src/modules/storage';
import { addKinds, fmtShare, fmtSize } from '../web/src/features/storage/size';
import { call } from './helpers';

const breakdown = () => call('GET', '/storage/breakdown');
const profileIn = (b: any, id: string) => b.profiles.find((p: any) => p.id === id);
const kindIn = (p: any, id: string) => p.kinds.find((k: any) => k.id === id)?.bytes ?? 0;

describe('storage', () => {
  it('puts every table in exactly one kind', async () => {
    const tables = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").all<{ name: string }>()).results.map((t) => t.name);
    const listed = STORAGE_KINDS.flatMap((k) => k.tables);
    expect(tables.filter((t) => !listed.includes(t) && t !== 'd1_migrations')).toEqual([]);
    expect(listed.filter((t) => !tables.includes(t) && t !== 'd1_migrations')).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('gives the size of the database', async () => {
    const t = await call('GET', '/storage');
    expect(t.used).toBeGreaterThan(0);
    expect(t.limit).toBe(500_000_000);
  });

  it('counts bytes by profile and kind, and adds up to the whole', async () => {
    await call('POST', '/modes', { label: 'Store A', id: 'store-a' });
    await call('POST', '/modes', { label: 'Store B', id: 'store-b' });
    const before = await breakdown();
    const note = await call('POST', '/lists', { name: 'Long read', kind: 'note' }, { mode: 'store-a' });
    // é is two bytes.
    await call('PUT', `/notes/of/list/${note.id}`, { body: 'é'.repeat(5000) }, { mode: 'store-a' });
    const after = await breakdown();

    const grew = (id: string, kind: string) => kindIn(profileIn(after, id), kind) - kindIn(profileIn(before, id), kind);
    expect(grew('store-a', 'notes')).toBeGreaterThanOrEqual(10_000);
    expect(grew('store-a', 'notes')).toBeLessThan(10_400);
    expect(grew('store-b', 'notes')).toBe(0);
    for (const p of after.profiles) expect(p.kinds.reduce((n: number, k: any) => n + k.bytes, 0)).toBe(p.bytes);
    expect(after.profiles.reduce((n: number, p: any) => n + p.bytes, 0) + after.overhead).toBe(after.used);
    expect(after.biggest.find((b: any) => b.id === note.id)).toMatchObject({ mode: 'store-a', type: 'note', name: 'Long read', folder: null, bytes: 10_000 });
  });

  it('adds a file’s writing and ink together, and a project’s notes and cards', async () => {
    const m = { mode: 'store-a' };
    const note = await call('POST', '/lists', { name: 'Inked', kind: 'note' }, m);
    await call('PUT', `/notes/of/list/${note.id}`, { body: 'x'.repeat(300) }, m);
    await env.DB.prepare("INSERT INTO page_layers (id, mode, file_type, file_id, data, created, updated_at) VALUES ('st-ink', 'store-a', 'lists', ?, ?, '', '')").bind(note.id, 'y'.repeat(700)).run();
    const project = await call('POST', '/projects', { name: 'Shed' }, m);
    await call('PUT', `/notes/of/project/${project.id}`, { body: 'z'.repeat(2000) }, m);
    const { biggest } = await breakdown();
    expect(biggest.find((b: any) => b.id === note.id)).toMatchObject({ type: 'note', bytes: 1000 });
    expect(biggest.find((b: any) => b.id === project.id)).toMatchObject({ type: 'project', name: 'Shed' });
  });

  it('still counts a deleted profile that can be restored', async () => {
    await call('POST', '/profiles/store-a/delete', { confirm: 'Store A' }, { expect: 200 });
    const p = profileIn(await breakdown(), 'store-a');
    expect(p).toMatchObject({ label: 'Store A', deleted: true });
    expect(p.bytes).toBeGreaterThan(10_000);
  });

  it('writes sizes and shares in words', () => {
    expect([0, 400, 1000, 84_300, 999_600, 3_444_736, 500_000_000, 1_200_000_000].map(fmtSize)).toEqual(['0 kB', 'under 1 kB', '1 kB', '84 kB', '1 MB', '3.4 MB', '500 MB', '1.2 GB']);
    expect([[0, 5], [1, 100_000], [7, 1000], [37, 100]].map(([a, b]) => fmtShare(a, b))).toEqual(['0%', 'under 0.1%', '0.7%', '37%']);
    const k = (id: string, bytes: number) => ({ id, label: id, bytes });
    expect(addKinds([[k('a', 1), k('b', 5)], [k('a', 9)]]).map((x) => [x.id, x.bytes])).toEqual([['a', 10], ['b', 5]]);
  });
});
