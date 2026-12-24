// Page layers (D79): drawing, sticky notes and photos on notebook pages.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { layerText, MAX_LAYER_BYTES } from '../src/modules/page-layers';
import { call, tool } from './helpers';

let n = 0;
async function fresh() {
  const m = await call('POST', '/modes', { label: `Layers ${++n} ${Math.random().toString(36).slice(2, 6)}` });
  return { mode: m.id as string };
}

const stroke = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: 'pen', c: 'ink', w: 3, pts: [[10, 20], [30.123, 40.987]], ...extra });
const sticky = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: 'sticky', x: 500, y: 300, w: 200, rot: -3, text: 'Buy seeds', color: 'yellow', ...extra });
const photo = (id: string, size = 2000, extra: Record<string, unknown> = {}) => ({ id, kind: 'img', x: 400, y: 900, w: 600, rot: 2, z: 3, tape: 1, src: 'data:image/webp;base64,' + 'A'.repeat(size), ...extra });
const layer = (strokes: unknown[] = [stroke('s1')], items: unknown[] = [sticky('i1')]) => ({ v: 1, strokes, items });

/** The status and message layerText gives for a layer it refuses. */
function refused(data: unknown): { status: number; message: string } {
  try {
    layerText(data);
  } catch (e: any) {
    return { status: e.status, message: e.message };
  }
  throw new Error('layerText should have refused this layer');
}

async function notebookWithNote(mode: string) {
  const nb = await call('POST', '/notebooks', { name: 'Sketches' }, { mode });
  const note = await call('POST', '/lists', { name: 'Ideas', kind: 'note', folder_id: nb.id }, { mode });
  return { nb, note };
}

describe('page layers: checking', () => {
  it('keeps a good layer, with numbers to two decimals', () => {
    const text = layerText(layer([stroke('s1'), stroke('s2', { kind: 'hl', c: 'yellow', w: 24 })], [sticky('i1'), photo('i2')]));
    const back = JSON.parse(text);
    expect(back.strokes[0].pts).toEqual([[10, 20], [30.12, 40.99]]);
    expect(back.strokes[1]).toMatchObject({ kind: 'hl', c: 'yellow', w: 24 });
    expect(JSON.parse(layerText(layer([stroke('s1', { kind: 'pencil' })], []))).strokes[0].kind).toBe('pencil');
    expect(back.items.map((i: any) => i.kind)).toEqual(['sticky', 'img']);
    expect(JSON.parse(layerText({ v: 1 }))).toEqual({ v: 1, strokes: [], items: [] });
  });

  it('takes any ink colour as lower-case #rrggbb, and refuses other ways of writing one', () => {
    const back = JSON.parse(layerText(layer([stroke('s1', { c: '#1a2b3c' }), stroke('s2', { kind: 'hl', c: '#ffffff' })], [])));
    expect(back.strokes.map((s: any) => s.c)).toEqual(['#1a2b3c', '#ffffff']);
    for (const c of ['#1A2B3C', '#fff', '#12345g', '1a2b3c', '#1a2b3c4d', 'rgb(1,2,3)', ' #1a2b3c', 7]) {
      const r = refused(layer([stroke('s1', { c })], []));
      expect(r.status, String(c)).toBe(400);
      expect(r.message).toMatch(/strokes\[0\]\.c must be one of: ink, .*#rrggbb in lower case/);
    }
  });

  it('lets a sticky note or photo hang over the gutter (x -1000..2000), never a stroke', () => {
    const back = JSON.parse(layerText(layer([stroke('s1')], [sticky('i1', { x: -400 }), sticky('i2', { x: 1650.555 })])));
    expect(back.items.map((i: any) => i.x)).toEqual([-400, 1650.56]);
  });

  it('refuses bad shapes with a clear 400', () => {
    const cases: [unknown, RegExp][] = [
      [null, /data must be a page layer/],
      [{ v: 2, strokes: [], items: [] }, /v must be 1/],
      [{ v: 1, strokes: {}, items: [] }, /strokes must be a list/],
      [{ v: 1, strokes: [], items: [], extra: 1 }, /unknown field “extra”/],
      [layer([stroke('s1', { kind: 'brush' })]), /strokes\[0\]\.kind must be one of: pen, pencil, hl/],
      [layer([stroke('s1', { c: 'purple' })]), /strokes\[0\]\.c must be one of/],
      [layer([stroke('s1', { w: 0 })]), /strokes\[0\]\.w must be from 1 to 60/],
      [layer([stroke('s1', { pts: [] })]), /pts must be a list/],
      [layer([stroke('s1', { pts: [[1, 2, 0.5, 4]] })]), /pts\[0\] must be \[x, y\] or \[x, y, pressure\]/],
      [layer([stroke('s1', { pts: [[1, 2, 3]] })]), /pts\[0\] pressure must be from 0 to 1/],
      [layer([stroke('s1', { pts: [[1, 2, null]] })]), /pressure must be a number/],
      [layer([stroke('s1', { pts: [[1001, 2]] })]), /off the page/],
      [layer([stroke('s1', { pts: [[1, 20001]] })]), /off the page/],
      [layer([stroke('s1', { pts: [[1, -1]] })]), /off the page/],
      [layer([stroke('s1', { pts: [['1', 2]] })]), /two numbers/],
      [layer([stroke('s1', { pts: Array.from({ length: 2001 }, () => [1, 1]) })]), /at most 2000/],
      [layer([stroke('s1'), stroke('s1')]), /used twice/],
      [layer([stroke('a-very-long-stroke-id')]), /1 to 16 characters/],
      [layer([stroke('s1', { colour: 'red' })]), /unknown field “colour”/],
      [layer([], [sticky('i1', { w: 20 })]), /items\[0\]\.w must be from 50 to 1200/],
      [layer([], [sticky('i1', { x: -1001 })]), /items\[0\]\.x must be from -1000 to 2000/],
      [layer([], [sticky('i1', { x: 2001 })]), /items\[0\]\.x must be from -1000 to 2000/],
      [layer([], [sticky('i1', { rot: 190 })]), /rot must be from -180 to 180/],
      [layer([], [sticky('i1', { color: 'green' })]), /color must be one of: yellow, pink, mint, blue/],
      [layer([], [sticky('i1', { text: 'x'.repeat(1001) })]), /at most 1000/],
      [layer([], [sticky('i1', { src: 'data:image/png;base64,AAAA' })]), /sticky note has no src/],
      [layer([], [photo('i1', 10, { text: 'hi' })]), /photo has no text/],
      [layer([], [photo('i1', 10, { tape: 3 })]), /tape must be 0, 1 or 2/],
      [layer([], [photo('i1', 10, { src: 'https://example.com/a.png' })]), /data:image\/webp, jpeg or png/],
      [layer([], [photo('i1', 10, { src: 'data:image/svg+xml;base64,AAAA' })]), /data:image\/webp, jpeg or png/],
      [layer([], [photo('i1', 10, { src: 'data:image/png;base64,<script>' })]), /data:image\/webp, jpeg or png/],
      [layer([], [{ id: 'i1', kind: 'frame', x: 1, y: 1, w: 100, rot: 0 }]), /kind must be one of: img, sticky/],
    ];
    for (const [data, message] of cases) {
      const r = refused(data);
      expect(r.status, String(message)).toBe(400);
      expect(r.message).toMatch(message);
    }
  });

  it('refuses too much with a friendly 413', () => {
    const many = (k: number, f: (i: number) => unknown) => Array.from({ length: k }, (_, i) => f(i));
    const cases: [unknown, RegExp][] = [
      [layer(many(3001, (i) => stroke(`s${i}`))), /3001 strokes; the most is 3000/],
      [layer([], many(61, (i) => sticky(`i${i}`))), /61 stickers and photos; the most is 60/],
      [layer([], many(13, (i) => photo(`i${i}`, 10))), /13 photos; the most is 12/],
      [layer([], [photo('i1', 410 * 1024)]), /each can be at most 400 KB/],
      [layer([], many(5, (i) => photo(`i${i}`, 390 * 1024))), /the limit is 1\.8 MB/],
    ];
    for (const [data, message] of cases) {
      const r = refused(data);
      expect(r.status, String(message)).toBe(413);
      expect(r.message).toMatch(/too much on it to save/);
      expect(r.message).toMatch(message);
    }
  });
});

describe('page layers: saving and reading', () => {
  it('round-trips through PUT and the notebook’s GET, and is not in Undo', async () => {
    const { mode } = await fresh();
    const { nb, note } = await notebookWithNote(mode);
    const wb = await call('POST', '/whiteboards', { name: 'Plan', folder_id: nb.id }, { mode });
    let all = await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode });
    expect(all).toEqual({ layers: {}, versions: {} });

    const saved = await call('PUT', `/layers/note/${note.id}`, { data: layer(), base: null }, { mode });
    expect(saved.updated_at).toMatch(/^\d{4}-/);
    await call('PUT', `/layers/whiteboard/${wb.id}`, { data: layer([], [photo('p1')]) }, { mode });
    all = await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode });
    expect(Object.keys(all.layers).sort()).toEqual([`note:${note.id}`, `whiteboard:${wb.id}`].sort());
    expect(all.layers[`note:${note.id}`].strokes[0].pts[1]).toEqual([30.12, 40.99]);
    expect(all.versions[`note:${note.id}`]).toBe(saved.updated_at);
    expect(all.layers[`whiteboard:${wb.id}`].items[0].kind).toBe('img');
    const one = await call('GET', `/layers/note/${note.id}`, undefined, { mode });
    expect(one).toMatchObject({ updated_at: saved.updated_at, data: { v: 1 } });

    // Saving again is an update of the same row, with a newer updated_at.
    const again = await call('PUT', `/layers/note/${note.id}`, { data: layer([stroke('s1'), stroke('s2')]), base: saved.updated_at }, { mode });
    expect(again.updated_at > saved.updated_at).toBe(true);
    const rows = await env.DB.prepare('SELECT file_type, COUNT(*) AS n FROM page_layers WHERE mode = ? GROUP BY file_type ORDER BY file_type').bind(mode).all();
    expect(rows.results).toEqual([{ file_type: 'lists', n: 1 }, { file_type: 'whiteboards', n: 1 }]);
    // Drawing saves are not undo steps.
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM undo WHERE mode = ? AND entity = 'page_layers'").bind(mode).first<{ n: number }>())!.n).toBe(0);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM undo WHERE mode = ? AND label = 'draw on page'").bind(mode).first<{ n: number }>())!.n).toBe(0);

    // A page moved out of the notebook keeps its layer (but the notebook no longer lists it).
    await call('POST', '/files/move', { items: [{ type: 'note', id: note.id }], folder_id: null }, { mode });
    expect(Object.keys((await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode })).layers)).toEqual([`whiteboard:${wb.id}`]);
    expect((await call('GET', `/layers/note/${note.id}`, undefined, { mode })).data.strokes.length).toBe(2);
  });

  it('refuses a stale base with 409 and the current layer', async () => {
    const { mode } = await fresh();
    const { note } = await notebookWithNote(mode);
    const first = await call('PUT', `/layers/note/${note.id}`, { data: layer(), base: null }, { mode });
    // Another device that thinks the page is blank.
    const clash = await call('PUT', `/layers/note/${note.id}`, { data: layer([stroke('x1')]), base: null }, { mode, expect: 409 });
    expect(clash).toMatchObject({ code: 'conflict', current: { updated_at: first.updated_at, data: { v: 1 } } });
    expect(clash.error).toMatch(/drawn on somewhere else/);
    expect(clash.current.data.strokes[0].id).toBe('s1');
    const second = await call('PUT', `/layers/note/${note.id}`, { data: layer([stroke('s1'), stroke('s2')]), base: first.updated_at }, { mode });
    // An old base is refused, unless it sends what is there already.
    await call('PUT', `/layers/note/${note.id}`, { data: layer(), base: first.updated_at }, { mode, expect: 409 });
    await call('PUT', `/layers/note/${note.id}`, { data: layer([stroke('s1'), stroke('s2')]), base: first.updated_at }, { mode });
    // No base: last write wins.
    await call('PUT', `/layers/note/${note.id}`, { data: layer() }, { mode });
    expect(second.updated_at > first.updated_at).toBe(true);
  });

  it('needs the file, in this profile, and a page type', async () => {
    const a = await fresh();
    const b = await fresh();
    const { nb, note } = await notebookWithNote(a.mode);
    await call('PUT', `/layers/note/nosuchfile`, { data: layer() }, { mode: a.mode, expect: 404 });
    await call('PUT', `/layers/note/${note.id}`, { data: layer() }, { mode: b.mode, expect: 404 });
    await call('PUT', `/layers/page/${note.id}`, { data: layer() }, { mode: a.mode, expect: 400 });
    await call('PUT', `/layers/note/${note.id}`, { layer: layer() }, { mode: a.mode, expect: 400 });
    await call('PUT', `/layers/note/${note.id}`, { data: layer() }, { mode: a.mode });
    await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode: b.mode, expect: 404 });
    await call('GET', `/layers/note/${note.id}`, undefined, { mode: b.mode, expect: 404 });
    await call('DELETE', `/layers/note/${note.id}`, undefined, { mode: b.mode, expect: 404 });
    expect(Object.keys((await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode: a.mode })).layers)).toEqual([`note:${note.id}`]);
    // A plain folder is not a notebook.
    const folder = await call('POST', '/folders', { name: 'Plain' }, { mode: a.mode });
    await call('GET', `/notebooks/${folder.id}/layers`, undefined, { mode: a.mode, expect: 404 });
  });

  it('refuses a body far too big with 413 before reading it', async () => {
    const { mode } = await fresh();
    const { note } = await notebookWithNote(mode);
    const big = layer([], Array.from({ length: 8 }, (_, i) => photo(`p${i}`, 399 * 1024)));
    const r = await call('PUT', `/layers/note/${note.id}`, { data: big }, { mode, expect: 413 });
    expect(r).toMatchObject({ code: 'too_big' });
    expect(r.error).toMatch(/too much on it to save/);
    const justOver = layer([], Array.from({ length: 5 }, (_, i) => photo(`p${i}`, 380 * 1024)));
    expect(JSON.stringify(justOver).length).toBeGreaterThan(MAX_LAYER_BYTES);
    expect((await call('PUT', `/layers/note/${note.id}`, { data: justOver }, { mode, expect: 413 })).error).toMatch(/limit is 1\.8 MB/);
  });
});

describe('page layers: deleting', () => {
  it('go with their file, and Undo brings them back', async () => {
    const { mode } = await fresh();
    const { nb, note } = await notebookWithNote(mode);
    const wb = await call('POST', '/whiteboards', { name: 'Plan', folder_id: nb.id }, { mode });
    await call('PUT', `/layers/note/${note.id}`, { data: layer() }, { mode });
    await call('PUT', `/layers/whiteboard/${wb.id}`, { data: layer() }, { mode });
    const count = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM page_layers WHERE mode = ?').bind(mode).first<{ n: number }>())!.n;
    expect(await count()).toBe(2);
    await call('DELETE', `/lists/${note.id}`, undefined, { mode });
    expect(await count()).toBe(1);
    await call('POST', '/undo', undefined, { mode });
    expect(await count()).toBe(2);
    expect((await call('GET', `/layers/note/${note.id}`, undefined, { mode })).data.strokes[0].id).toBe('s1');
    await call('DELETE', `/whiteboards/${wb.id}`, undefined, { mode });
    expect(Object.keys((await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode })).layers)).toEqual([`note:${note.id}`]);
    // Deleting the notebook with its pages takes the layers too.
    await call('DELETE', `/folders/${nb.id}?contents=delete`, undefined, { mode });
    expect(await count()).toBe(0);
  });

  it('Clear page deletes the layer as an undo step', async () => {
    const { mode } = await fresh();
    const { note } = await notebookWithNote(mode);
    await call('PUT', `/layers/note/${note.id}`, { data: layer() }, { mode });
    expect(await call('DELETE', `/layers/note/${note.id}`, undefined, { mode })).toEqual({ deleted: true });
    expect(await call('GET', `/layers/note/${note.id}`, undefined, { mode })).toEqual({ data: null, updated_at: null });
    expect(await call('DELETE', `/layers/note/${note.id}`, undefined, { mode })).toEqual({ deleted: false });
    const undone = await call('POST', '/undo', undefined, { mode });
    expect(undone.label).toBe('clear page');
    expect((await call('GET', `/layers/note/${note.id}`, undefined, { mode })).data.items[0].text).toBe('Buy seeds');
  });

  it('follow a list that becomes a to-do', async () => {
    const { mode } = await fresh();
    const nb = await call('POST', '/notebooks', { name: 'Jobs' }, { mode });
    const l = await call('POST', '/lists', { name: 'Chores', kind: 'list', folder_id: nb.id }, { mode });
    await call('PUT', `/layers/list/${l.id}`, { data: layer() }, { mode });
    await call('POST', `/lists/${l.id}/convert`, undefined, { mode });
    const all = await call('GET', `/notebooks/${nb.id}/layers`, undefined, { mode });
    expect(Object.keys(all.layers)).toEqual([`todo:${l.id}`]);
  });
});

describe('page layers: Claude', () => {
  it('get_notebook shows what is drawn on each page', async () => {
    const { mode } = await fresh();
    const { nb, note } = await notebookWithNote(mode);
    const plain = await call('POST', '/lists', { name: 'Blank', kind: 'list', folder_id: nb.id }, { mode });
    await call('PUT', `/layers/note/${note.id}`, { data: layer([stroke('s1'), stroke('s2')], [sticky('i1'), sticky('i2', { text: '' }), photo('i3')]) }, { mode });
    const book = await tool('get_notebook', { id: nb.id, mode });
    const byName = Object.fromEntries(book.pages.map((p: any) => [p.name, p.drawing]));
    expect(byName.Ideas).toMatchObject({ strokes: 2, sticky_notes: 2, photos: 1, sticky_text: ['Buy seeds'] });
    expect(byName.Blank).toBeNull();
    expect(book.pages.map((p: any) => p.id).sort()).toEqual([note.id, plain.id].sort());
  });
});
