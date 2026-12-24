// Page layers (DECISIONS D79, flag `notebooks`): what the owner draws and sticks on a notebook page
// (pen, pencil and highlighter strokes, sticky notes, photos), one layer per file, kept with the file even
// when it leaves the notebook. A layer is stored as checked JSON (migration 0035) under the kind of
// row the file is (lists, whiteboards, drawings, resources), so a list that becomes a to-do keeps its layer.
//
// Saving a layer is not undoable, as saving a whiteboard's drawing is not: the page saves after
// each stroke, which would flood Undo, and an undo row holds the row before and after, which for a
// big layer would pass D1's 2 MB a row. The drawing tools keep their own undo. Deleting a layer
// (Clear page) and deleting its file go through the store, so Undo brings the layer back.

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import type { Entity } from '../core/entity';
import { ApiError, bad, notFound } from '../core/errors';
import { requireFeature } from '../core/features';
import { rowKindOf, type FileSource } from '../core/files';
import { entity, type Module } from '../core/registry';
import { get, remove } from '../core/store';
import { newId } from '../core/ids';
import { fileSources, foldersEntity } from './files';
import { NOTEBOOK, NOTEBOOKS_FLAG, readNotebook, sectionAt } from './notebooks';

// ---------- limits ----------

/** Page width in layer units; y uses the same units from the top of the page's content. */
export const PAGE_WIDTH = 1000;
/** A sticky note's or photo's centre may pass its page's edges by a page width either way: on a
 *  two-page spread it can hang over the gutter onto the facing page (D79). Strokes stay on their page. */
export const ITEM_MIN_X = -PAGE_WIDTH;
export const ITEM_MAX_X = 2 * PAGE_WIDTH;
export const MAX_Y = 20_000;
export const MAX_STROKES = 3000;
export const MAX_POINTS = 2000;
export const MAX_ITEMS = 60;
export const MAX_IMAGES = 12;
export const MAX_IMAGE_CHARS = 400 * 1024;
export const MAX_TEXT = 1000;
/** The most a layer may take, as stored (UTF-8). D1 allows about 2 MB a row, and deleting a file
 *  copies its layer (escaped once more) into the undo history, so leave room for that. */
export const MAX_LAYER_BYTES = 1_800_000;
const MAX_ESCAPED_BYTES = 1_900_000;

export const STROKE_KINDS = ['pen', 'pencil', 'hl'] as const;
export const INK_COLORS = ['ink', 'black', 'red', 'green', 'yellow', 'pink', 'mint'] as const;
/** Besides the named inks, a stroke may be any colour, written like this. */
const HEX_RE = /^#[0-9a-f]{6}$/;
export const ITEM_KINDS = ['img', 'sticky'] as const;
export const STICKY_COLORS = ['yellow', 'pink', 'mint', 'blue'] as const;
const IMAGE_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;

/** x, y and, from a pen that feels pressure, how hard it pressed (0 to 1). */
export type Point = [x: number, y: number, pressure?: number];
export type InkColor = (typeof INK_COLORS)[number] | `#${string}`;
export type Stroke = { id: string; kind: (typeof STROKE_KINDS)[number]; c: InkColor; w: number; pts: Point[] };
export type Item = {
  id: string;
  kind: (typeof ITEM_KINDS)[number];
  x: number;
  y: number;
  w: number;
  rot: number;
  z?: number;
  src?: string;
  text?: string;
  color?: (typeof STICKY_COLORS)[number];
  tape?: 0 | 1 | 2;
};
export type Layer = { v: 1; strokes: Stroke[]; items: Item[] };

const bytes = (s: string) => new TextEncoder().encode(s).length;
const mb = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;
const tooBig = (what: string) => new ApiError(413, `This page has too much on it to save (${what}). Remove some drawings, stickers or photos and try again.`, 'too_big');

// ---------- checking a layer ----------

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const round2 = (n: number) => Math.round(n * 100) / 100;

function onlyKeys(o: Record<string, unknown>, keys: readonly string[], where: string) {
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad(`${where} has an unknown field “${k}” (fields: ${keys.join(', ')})`);
}

function num(v: unknown, where: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${where} must be a number`);
  if (v < min || v > max) throw bad(`${where} must be from ${min} to ${max} (it is ${v})`);
  return round2(v);
}

function oneOf<T extends string>(v: unknown, where: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw bad(`${where} must be one of: ${allowed.join(', ')}`);
  return v as T;
}

function inkOf(v: unknown, where: string): InkColor {
  if (typeof v === 'string' && ((INK_COLORS as readonly string[]).includes(v) || HEX_RE.test(v))) return v as InkColor;
  throw bad(`${where} must be one of: ${INK_COLORS.join(', ')}, or any colour as #rrggbb in lower case`);
}

function idOf(v: unknown, where: string, seen: Set<string>): string {
  if (typeof v !== 'string' || !v || v.length > 16) throw bad(`${where}.id must be text of 1 to 16 characters`);
  if (seen.has(v)) throw bad(`${where}.id “${v}” is used twice`);
  seen.add(v);
  return v;
}

const given = (v: unknown) => v !== undefined && v !== null;

function checkStroke(s: unknown, i: number, seen: Set<string>): Stroke {
  const where = `strokes[${i}]`;
  if (!isObject(s)) throw bad(`${where} must be an object`);
  onlyKeys(s, ['id', 'kind', 'c', 'w', 'pts'], where);
  const id = idOf(s.id, where, seen);
  const kind = oneOf(s.kind, `${where}.kind`, STROKE_KINDS);
  const c = inkOf(s.c, `${where}.c`);
  const w = num(s.w, `${where}.w`, 1, 60);
  if (!Array.isArray(s.pts) || !s.pts.length) throw bad(`${where}.pts must be a list of 1 to ${MAX_POINTS} [x, y] or [x, y, pressure] points`);
  if (s.pts.length > MAX_POINTS) throw bad(`${where} has ${s.pts.length} points; a stroke can have at most ${MAX_POINTS} (split it)`);
  const pts: Point[] = new Array(s.pts.length);
  for (let j = 0; j < s.pts.length; j++) {
    const p = s.pts[j];
    if (!Array.isArray(p) || (p.length !== 2 && p.length !== 3)) throw bad(`${where}.pts[${j}] must be [x, y] or [x, y, pressure]`);
    const [x, y, pressure] = p;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) throw bad(`${where}.pts[${j}] must be two numbers`);
    if (x < 0 || x > PAGE_WIDTH || y < 0 || y > MAX_Y) throw bad(`${where}.pts[${j}] is off the page: x must be from 0 to ${PAGE_WIDTH}, y from 0 to ${MAX_Y}`);
    pts[j] = p.length === 3 ? [round2(x), round2(y), num(pressure, `${where}.pts[${j}] pressure`, 0, 1)] : [round2(x), round2(y)];
  }
  return { id, kind, c, w, pts };
}

function checkItem(t: unknown, i: number, seen: Set<string>): Item {
  const where = `items[${i}]`;
  if (!isObject(t)) throw bad(`${where} must be an object`);
  onlyKeys(t, ['id', 'kind', 'x', 'y', 'w', 'rot', 'z', 'src', 'text', 'color', 'tape'], where);
  const id = idOf(t.id, where, seen);
  const kind = oneOf(t.kind, `${where}.kind`, ITEM_KINDS);
  const out: Item = {
    id,
    kind,
    x: num(t.x, `${where}.x`, ITEM_MIN_X, ITEM_MAX_X),
    y: num(t.y, `${where}.y`, 0, MAX_Y),
    w: num(t.w, `${where}.w`, 50, 1200),
    rot: num(t.rot, `${where}.rot`, -180, 180),
  };
  if (given(t.z)) out.z = num(t.z, `${where}.z`, -1_000_000, 1_000_000);
  if (kind === 'img') {
    if (given(t.text)) throw bad(`${where}: a photo has no text`);
    if (given(t.color)) throw bad(`${where}: a photo has no color (only a sticky note has one)`);
    if (typeof t.src !== 'string' || !t.src.startsWith('data:image/')) throw bad(`${where}.src must be a data:image/webp, jpeg or png base64 address`);
    if (t.src.length > MAX_IMAGE_CHARS) throw tooBig(`a photo is ${Math.round(t.src.length / 1024)} KB; each can be at most ${MAX_IMAGE_CHARS / 1024} KB`);
    if (!IMAGE_RE.test(t.src)) throw bad(`${where}.src must be a data:image/webp, jpeg or png base64 address`);
    out.src = t.src;
    if (given(t.tape)) {
      if (t.tape !== 0 && t.tape !== 1 && t.tape !== 2) throw bad(`${where}.tape must be 0, 1 or 2`);
      out.tape = t.tape;
    }
  } else {
    if (given(t.src)) throw bad(`${where}: a sticky note has no src (only a photo has one)`);
    if (given(t.tape)) throw bad(`${where}: a sticky note has no tape (only a photo has it)`);
    if (given(t.text)) {
      if (typeof t.text !== 'string') throw bad(`${where}.text must be text`);
      if (t.text.length > MAX_TEXT) throw bad(`${where}.text is ${t.text.length} characters; a sticky note holds at most ${MAX_TEXT}`);
      out.text = t.text;
    }
    if (given(t.color)) out.color = oneOf(t.color, `${where}.color`, STICKY_COLORS);
  }
  return out;
}

/**
 * Check a layer and turn it into the stored text: 400 with what is wrong for a bad shape, 413 when
 * there is too much (strokes, items, photos, a photo's size or the whole layer). Numbers are kept
 * to two decimals.
 */
export function layerText(data: unknown): string {
  if (!isObject(data)) throw bad('data must be a page layer: { v: 1, strokes: [...], items: [...] }');
  onlyKeys(data, ['v', 'strokes', 'items'], 'data');
  if (data.v !== 1) throw bad('data.v must be 1');
  const strokesIn = data.strokes ?? [];
  const itemsIn = data.items ?? [];
  if (!Array.isArray(strokesIn)) throw bad('data.strokes must be a list');
  if (!Array.isArray(itemsIn)) throw bad('data.items must be a list');
  if (strokesIn.length > MAX_STROKES) throw tooBig(`${strokesIn.length} strokes; the most is ${MAX_STROKES}`);
  if (itemsIn.length > MAX_ITEMS) throw tooBig(`${itemsIn.length} stickers and photos; the most is ${MAX_ITEMS}`);
  const images = itemsIn.filter((t) => isObject(t) && t.kind === 'img').length;
  if (images > MAX_IMAGES) throw tooBig(`${images} photos; the most is ${MAX_IMAGES}`);
  const strokeIds = new Set<string>();
  const itemIds = new Set<string>();
  const layer: Layer = {
    v: 1,
    strokes: strokesIn.map((s, i) => checkStroke(s, i, strokeIds)),
    items: itemsIn.map((t, i) => checkItem(t, i, itemIds)),
  };
  const text = JSON.stringify(layer);
  const size = bytes(text);
  if (size > MAX_LAYER_BYTES || bytes(JSON.stringify(text)) > MAX_ESCAPED_BYTES) throw tooBig(`${mb(size)}; the limit is ${mb(MAX_LAYER_BYTES)}`);
  return text;
}

// ---------- storage ----------

export const pageLayersEntity: Entity = {
  name: 'page_layers',
  table: 'page_layers',
  singular: 'page layer',
  desc: 'What is drawn and stuck on a notebook page (strokes, sticky notes, photos): one per file. Read with get_notebook.',
  modeScoped: true,
  internal: true,
  feature: NOTEBOOKS_FLAG,
  fields: {
    file_type: { type: 'text', required: true, desc: 'The kind of row the file is: lists, whiteboards, drawings or resources' },
    file_id: { type: 'text', required: true },
    // Text, not json: the store never parses a layer (it can be large; 10 ms CPU per request).
    data: { type: 'text', required: true, desc: 'The layer JSON' },
  },
};

/** The file a page type and id name, in this mode (404 when there is none). */
async function fileOf(ctx: Ctx, type: string, id: string): Promise<{ source: FileSource; rowKind: string }> {
  const source = fileSources().find((s) => s.type === type && s.entity);
  if (!source) {
    const types = fileSources().flatMap((s) => (s.entity ? [s.type] : []));
    throw bad(`Unknown page type “${type}”. Types: ${types.join(', ')}`);
  }
  await get(ctx, entity(source.entity!), id);
  return { source, rowKind: rowKindOf(source) };
}

type Stored = { id: string; data: string; updated_at: string };

async function storedLayer(ctx: Ctx, rowKind: string, fileId: string): Promise<Stored | null> {
  return ctx.db.prepare('SELECT id, data, updated_at FROM page_layers WHERE mode = ? AND file_type = ? AND file_id = ?').bind(ctx.mode, rowKind, fileId).first<Stored>();
}

const json = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/** Save a page's layer. With `base` (the updated_at the page last read, null for none), 409 when it changed since. */
async function saveLayer(ctx: Ctx, type: string, fileId: string, data: unknown, base: unknown): Promise<Response> {
  if (base !== undefined && base !== null && typeof base !== 'string') throw bad('base must be the layer’s updated_at as last read, or null');
  const { rowKind } = await fileOf(ctx, type, fileId);
  const text = layerText(data);
  const current = await storedLayer(ctx, rowKind, fileId);
  if (base !== undefined && (current?.updated_at ?? null) !== base && current?.data !== text) {
    const body = `{"error":"This page was drawn on somewhere else since you opened it.","code":"conflict","current":{"data":${current?.data ?? 'null'},"updated_at":${JSON.stringify(current?.updated_at ?? null)}}}`;
    return json(body, 409);
  }
  // Each save gets a newer updated_at than the last, even within one millisecond, so `base` always tells them apart.
  let now = ctx.now();
  if (current && now <= current.updated_at) now = new Date(Date.parse(current.updated_at) + 1).toISOString();
  await ctx.db
    .prepare(
      'INSERT INTO page_layers (id, mode, file_type, file_id, data, created, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (mode, file_type, file_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
    )
    .bind(current?.id ?? newId(), ctx.mode, rowKind, fileId, text, now, now)
    .run();
  return Response.json({ updated_at: now, size: bytes(text), limit: MAX_LAYER_BYTES });
}

/** Clear a page: its layer goes through the store, so Undo brings it back. */
async function clearLayer(ctx: Ctx, type: string, fileId: string) {
  const { rowKind } = await fileOf(ctx, type, fileId);
  const current = await storedLayer(ctx, rowKind, fileId);
  if (current) await remove(ctx, pageLayersEntity, current.id);
  return { deleted: !!current };
}

/** One layer, as stored (not parsed). */
async function readLayer(ctx: Ctx, type: string, fileId: string): Promise<Response> {
  const { rowKind } = await fileOf(ctx, type, fileId);
  const current = await storedLayer(ctx, rowKind, fileId);
  return json(`{"data":${current?.data ?? 'null'},"updated_at":${JSON.stringify(current?.updated_at ?? null)}}`);
}

async function notebookRow(ctx: Ctx, id: string) {
  const nb = await get(ctx, foldersEntity, id).catch(() => null);
  if (!nb || nb.kind !== NOTEBOOK) throw notFound('notebook', id);
  return nb;
}

/** The pages of a notebook that have a layer (notes, lists, to-dos, whiteboards and drawings in it; links are not pages), with `cols` of each. One query. */
async function notebookLayers<T>(ctx: Ctx, notebookId: string, cols: string): Promise<(T & { type: string; file_id: string; updated_at: string })[]> {
  const rows = await ctx.db
    .prepare(
      `SELECT f.t AS type, l.file_id, l.updated_at, ${cols} FROM page_layers l
       JOIN (SELECT 'lists' AS rk, id, kind AS t FROM lists WHERE mode = ?1 AND folder_id = ?2
             UNION ALL SELECT 'whiteboards', id, 'whiteboard' FROM whiteboards WHERE mode = ?1 AND folder_id = ?2
             UNION ALL SELECT 'drawings', id, 'drawing' FROM drawings WHERE mode = ?1 AND folder_id = ?2) f
         ON l.file_type = f.rk AND l.file_id = f.id
       WHERE l.mode = ?1`,
    )
    .bind(ctx.mode, notebookId)
    .all<T & { type: string; file_id: string; updated_at: string }>();
  return rows.results;
}

/** Every layer of a notebook's pages, by "<type>:<id>", as stored (not parsed), and their updated_at. */
async function readNotebookLayers(ctx: Ctx, notebookId: string): Promise<Response> {
  await notebookRow(ctx, notebookId);
  const rows = await notebookLayers<{ data: string }>(ctx, notebookId, 'l.data');
  const layers = rows.map((r) => `${JSON.stringify(`${r.type}:${r.file_id}`)}:${r.data}`);
  const versions = rows.map((r) => `${JSON.stringify(`${r.type}:${r.file_id}`)}:${JSON.stringify(r.updated_at)}`);
  return json(`{"layers":{${layers.join(',')}},"versions":{${versions.join(',')}}}`);
}

/** What is on each page, counted by the database (the layers are not parsed here). */
const SUMMARY = `json_array_length(l.data, '$.strokes') AS strokes,
  (SELECT COUNT(*) FROM json_each(l.data, '$.items') WHERE json_extract(value, '$.kind') = 'sticky') AS stickies,
  (SELECT COUNT(*) FROM json_each(l.data, '$.items') WHERE json_extract(value, '$.kind') = 'img') AS photos,
  (SELECT json_group_array(json_extract(value, '$.text')) FROM json_each(l.data, '$.items') WHERE json_extract(value, '$.kind') = 'sticky' AND json_extract(value, '$.text') != '') AS sticky_text`;

/** A notebook with its pages in order, each with what is drawn and stuck on it (for Claude). */
export async function notebookWithDrawings(ctx: Ctx, id: string) {
  const book = await readNotebook(ctx, id);
  const rows = await notebookLayers<{ strokes: number; stickies: number; photos: number; sticky_text: string | null }>(ctx, id, SUMMARY);
  const byKey = new Map(rows.map((r) => [`${r.type}:${r.file_id}`, r]));
  return {
    ...book,
    pages: book.pages.map((p, i) => {
      const r = byKey.get(`${p.type}:${p.id}`);
      const section_id = sectionAt(book.sections, i);
      const drawing = r && (r.strokes || r.stickies || r.photos) ? { strokes: r.strokes, sticky_notes: r.stickies, photos: r.photos, sticky_text: JSON.parse(r.sticky_text ?? '[]') as string[], updated_at: r.updated_at } : null;
      return { ...p, ...(book.sections.length ? { section_id } : {}), drawing };
    }),
  };
}

// ---------- the module ----------

const putBody = z.object({ data: z.unknown(), base: z.string().nullable().optional() });

export const pageLayersModule: Module = {
  id: 'page-layers',
  description: 'Drawing, sticky notes and photos on notebook pages: one layer per file.',
  entities: [pageLayersEntity],
  async beforeDelete(ctx, e, row) {
    // A file's layer goes with it, in the same undo step.
    if (!fileSources().some((s) => s.entity === e.name)) return;
    const r = await ctx.db.prepare('SELECT id FROM page_layers WHERE mode = ? AND file_type = ? AND file_id = ?').bind(ctx.mode, e.name, row.id).first<{ id: string }>();
    if (r) await remove(ctx, pageLayersEntity, r.id);
  },
  routes(api) {
    api.get('/notebooks/:id/layers', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      return readNotebookLayers(ctx, c.req.param('id'));
    });
    api.get('/layers/:type/:fileId', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      return readLayer(ctx, c.req.param('type'), c.req.param('fileId'));
    });
    api.put('/layers/:type/:fileId', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'draw on page';
      // Refuse a body far too big before reading it (photos and unrounded numbers make the body bigger than what is stored).
      const length = Number(c.req.header('Content-Length') ?? 0);
      if (length > MAX_LAYER_BYTES * 1.5) throw tooBig(`${mb(length)}; the limit is ${mb(MAX_LAYER_BYTES)}`);
      const raw = await c.req.json<unknown>();
      if (!isObject(raw) || !('data' in raw)) throw bad('Send { data: <page layer>, base?: <updated_at last read, or null> }');
      const b = putBody.parse(raw);
      return saveLayer(ctx, c.req.param('type'), c.req.param('fileId'), b.data, 'base' in raw ? b.base : undefined);
    });
    api.delete('/layers/:type/:fileId', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'clear page';
      return c.json(await clearLayer(ctx, c.req.param('type'), c.req.param('fileId')));
    });
  },
  tools: [
    {
      name: 'get_notebook',
      description:
        'A notebook and its pages in order (notes, lists, to-dos, whiteboards and drawings, which are full spreads to draw on; links are never pages); the notebook’s `ribbon` is the page it was last left open at ("<type>:<id>", "section:<id>" or "contents"; read-only, the app moves it). `sections` (optional groups of pages, each starting at a divider) in book order, each with `first` (the index of its first page) and `count`; each page then has `section_id` (null: before the first section). notebook_section adds, renames, deletes sections and moves pages into them. Each page has `drawing`: null, or how many pen strokes, sticky notes and photos the owner put on it, with the sticky notes’ text. Read-only: Claude cannot draw on pages.',
      readOnly: true,
      feature: NOTEBOOKS_FLAG,
      input: z.object({ id: z.string().min(1).describe('The notebook’s id (list_notebooks)') }),
      run: (ctx, a) => notebookWithDrawings(ctx, a.id),
    },
  ],
};
