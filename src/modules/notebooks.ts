// Notebooks (DECISIONS D79, flag `notebooks`). A notebook is a folder of kind 'notebook'
// (src/modules/files.ts): its pages are the files in it, so a file is in one notebook at most, and
// a notebook in a project's folder belongs to that project, as any folder does. folders.meta keeps
// the cover (colour, material), the stack and the page order. A notebook holds files, never folders.
// Stacks (notebook_stacks) are named groups of notebooks. A project's shelf shows its own notebooks
// and the others put on it (notebook_shelves). Every change goes through the store: one undo step.
// A notebook's pages are notes, lists, to-dos, whiteboards and drawings (D99); links cannot go in one, and a link
// put in before that rule is left alone but is not a page. What is drawn on a page is in
// page-layers.ts. Sections (optional groups of pages, each starting at a divider) are kept in the
// meta too: `sections` and a "section:<id>" marker in the order where each divider lies. So is how a
// page looks (`looks`: its paper; `spread` for a full spread made before drawings, D99).

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import type { Entity, Row } from '../core/entity';
import { bad, notFound } from '../core/errors';
import { requireFeature } from '../core/features';
import { entity, type Module } from '../core/registry';
import type { FileItem } from '../core/files';
import { newId } from '../core/ids';
import { create, get, getRaw, list, remove, update } from '../core/store';
import { fileCounts, foldersEntity, listFiles, moveFiles, projectFolder } from './files';
import { readTree, type TreeFolder } from './files-tree';

export const NOTEBOOKS_FLAG = 'notebooks';
export const NOTEBOOK = 'notebook';
export const COVER_COLORS = ['green', 'red', 'blue', 'teal', 'mustard', 'plum', 'orange', 'brown', 'charcoal'] as const;
export const MATERIALS = ['cloth', 'leather', 'kraft'] as const;
const MAX_ORDER = 2000;
/** The types of file a notebook's pages are (src/core/files.ts). */
export const PAGE_TYPES = ['note', 'list', 'todo', 'whiteboard', 'drawing'] as const;
export type PageType = (typeof PAGE_TYPES)[number];
/** How many files Add to a notebook lists at once; a search finds the others. */
const MAX_ADDABLE = 60;
const NO_LINKS = 'A notebook holds notes, lists, to-dos, whiteboards and drawings, not links';
/** The table of a page type that has one of its own; the others are kinds of `lists`. */
const OWN_TABLE: Partial<Record<string, string>> = { whiteboard: 'whiteboards', drawing: 'drawings' };
/** A drawing is plain when no paper is chosen. */
const DRAWING_PAPER = 'plain';

/** A section of a notebook: a named, coloured group of pages that starts at a divider. Kept in the
 *  notebook's meta; where its divider lies is a marker "section:<id>" in the page order. */
export type Section = { id: string; name: string; color: string };
/** The paper a page is written on. The first is the default and is not stored. */
export const PAPERS = ['lined', 'grid', 'dots', 'plain'] as const;
/** How a page looks, when not the usual: its paper, `spread` for one big page across both sides of
 *  the open book (kept only on pages made before drawings, which are one unless `half`), `half` for
 *  a drawing on one side of the book, and `spacing`: how far apart its lines, squares or dots are, as
 *  a multiple of the usual (D105). */
export type Look = { paper?: Exclude<(typeof PAPERS)[number], 'lined'>; spread?: true; half?: true; spacing?: number };
export const SPACING_MIN = 0.7;
export const SPACING_MAX = 2;
export type NotebookMeta = { color: string; material: string; stack_id?: string | null; order?: string[]; ribbon?: string | null; sections?: Section[]; looks?: Record<string, Look> };
const PAGE_KEY_RE = /^(note|list|todo|whiteboard|drawing):[A-Za-z0-9_-]{1,64}$/;

/** The bookmark ribbon: the page a notebook was last left open at ("<type>:<id>" of a page,
 *  "section:<id>" of a divider, or "contents"). Kept in the notebook's meta, set by the web app when
 *  the book is left. */
export const RIBBON_CONTENTS = 'contents';
const RIBBON_RE = /^(contents|(note|list|todo|whiteboard|drawing|section):[A-Za-z0-9_-]{1,64})$/;

export const MAX_SECTIONS = 40;
const SECTION_NAME_MAX = 60;
const SECTION_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
export const SECTION_MARK = 'section:';
const isMarker = (k: string) => k.startsWith(SECTION_MARK);
const marker = (id: string) => `${SECTION_MARK}${id}`;

function cleanSections(v: unknown): Section[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: Section[] = [];
  for (const s of v) {
    if (!s || typeof s !== 'object') continue;
    const { id, name, color } = s as Record<string, unknown>;
    const n = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, SECTION_NAME_MAX);
    if (typeof id !== 'string' || !SECTION_ID_RE.test(id) || seen.has(id) || !n) continue;
    seen.add(id);
    out.push({ id, name: n, color: (COVER_COLORS as readonly string[]).includes(String(color)) ? String(color) : 'mustard' });
    if (out.length >= MAX_SECTIONS) break;
  }
  return out;
}

/** The looks worth keeping: of page keys only, without the defaults and anything unknown. */
function cleanLooks(v: unknown): Record<string, Look> {
  if (!v || typeof v !== 'object') return {};
  const out: [string, Look][] = [];
  for (const [key, look] of Object.entries(v)) {
    if (!PAGE_KEY_RE.test(key) || !look || typeof look !== 'object') continue;
    const { paper, spread, half, spacing } = look as Record<string, unknown>;
    const clean: Look = {};
    if (paper !== PAPERS[0] && (PAPERS as readonly unknown[]).includes(paper)) clean.paper = paper as Look['paper'];
    if (spread === true) clean.spread = true;
    if (half === true && key.startsWith('drawing:')) clean.half = true;
    if (typeof spacing === 'number' && spacing >= SPACING_MIN && spacing <= SPACING_MAX && spacing !== 1) clean.spacing = Math.round(spacing * 100) / 100;
    if (Object.keys(clean).length) out.push([key, clean]);
    if (out.length >= MAX_ORDER) break;
  }
  return Object.fromEntries(out);
}

export function parseMeta(m: unknown): Partial<NotebookMeta> {
  if (!m) return {};
  if (typeof m === 'object') return m as Partial<NotebookMeta>;
  try {
    const v = JSON.parse(String(m));
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function cleanMeta(m: Partial<NotebookMeta>): NotebookMeta {
  const out: NotebookMeta = {
    color: (COVER_COLORS as readonly string[]).includes(String(m.color)) ? String(m.color) : 'green',
    material: (MATERIALS as readonly string[]).includes(String(m.material)) ? String(m.material) : 'cloth',
  };
  if (m.stack_id) out.stack_id = String(m.stack_id);
  if (Array.isArray(m.order)) out.order = [...new Set(m.order.map(String))].slice(0, MAX_ORDER);
  // Sections: each has one divider marker in the order (one missing is put last; a marker of no
  // section is dropped).
  const sections = cleanSections(m.sections);
  if (sections.length || out.order?.some(isMarker)) {
    const ids = new Set(sections.map((s) => s.id));
    const order = (out.order ?? []).filter((k) => !isMarker(k) || ids.has(k.slice(SECTION_MARK.length)));
    for (const s of sections) if (!order.includes(marker(s.id))) order.push(marker(s.id));
    out.order = order;
  }
  if (sections.length) out.sections = sections;
  if (typeof m.ribbon === 'string' && RIBBON_RE.test(m.ribbon) && (!isMarker(m.ribbon) || sections.some((s) => marker(s.id) === m.ribbon))) out.ribbon = m.ribbon;
  const looks = cleanLooks(m.looks);
  if (Object.keys(looks).length) out.looks = looks;
  return out;
}

// ---------- entities ----------

export const stacksEntity: Entity = {
  name: 'notebook_stacks',
  table: 'notebook_stacks',
  singular: 'notebook stack',
  desc: 'A stack: a named group of notebooks (a notebook names its stack in its stack_id).',
  modeScoped: true,
  orderGroup: [],
  feature: NOTEBOOKS_FLAG,
  fields: { name: { type: 'text', required: true } },
  beforeCreate(_ctx, row) {
    row.name = cleanName(row.name, 'A stack');
  },
  beforeUpdate(_ctx, _before, patch) {
    if ('name' in patch) patch.name = cleanName(patch.name, 'A stack');
  },
  async onDelete(ctx, row) {
    // Its notebooks stay, out of any stack.
    for (const n of await notebookRows(ctx)) {
      const meta = parseMeta(n.meta);
      if (meta.stack_id === row.id) await update(ctx, foldersEntity, n.id, { meta: cleanMeta({ ...meta, stack_id: null }) });
    }
  },
};

export const shelvesEntity: Entity = {
  name: 'notebook_shelves',
  table: 'notebook_shelves',
  singular: 'shelf notebook',
  desc: 'Another notebook put on a project’s shelf (the shelf shows the project’s own notebooks anyway).',
  modeScoped: true,
  internal: true,
  orderGroup: ['project_id'],
  filters: ['project_id', 'notebook_id'],
  feature: NOTEBOOKS_FLAG,
  fields: {
    project_id: { type: 'text', ref: 'projects', cascade: true, required: true },
    notebook_id: { type: 'text', ref: 'folders', cascade: true, required: true },
  },
};

function cleanName(v: unknown, what: string): string {
  const n = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (!n) throw bad(`${what} needs a name`);
  if (n.length > 120) throw bad(`${what}’s name can be at most 120 characters`);
  return n;
}

async function notebookRows(ctx: Ctx): Promise<Row[]> {
  return list(ctx, foldersEntity, { sql: 'kind = ?', params: [NOTEBOOK], limit: 2000 });
}

// ---------- reading ----------

/** A store `list` condition that leaves out a notebook's pages (files whose folder is a notebook):
 *  a project's page and get_project show them only inside their notebook. Nothing while the flag is
 *  off, when a notebook is a plain folder. */
export async function notInNotebook(ctx: Ctx): Promise<{ sql?: string; params?: unknown[] }> {
  if (!(await ctx.feature(NOTEBOOKS_FLAG))) return {};
  return { sql: 'folder_id IS NULL OR folder_id NOT IN (SELECT id FROM folders WHERE mode = ? AND kind = ?)', params: [ctx.mode, NOTEBOOK] };
}

export interface Notebook {
  id: string;
  name: string;
  parent_id: string | null;
  project_id: string | null;
  color: string;
  material: string;
  stack_id: string | null;
  order: string[];
  /** The bookmark ribbon: the page it was last left open at ("<type>:<id>", "section:<id>" or "contents"); null: never left open. */
  ribbon: string | null;
  /** Its sections, in no particular order (readNotebook gives them in book order, with their pages). */
  sections: Section[];
  pages: number;
  created: string;
  updated_at: string;
}

/** The project a folder of the tree is in: its own, or the nearest project folder above it. */
function projectOf(tree: Map<string, TreeFolder>, id: string | null): string | null {
  for (let at = id, guard = 0; at && guard < 500; guard++) {
    const f = tree.get(at);
    if (!f) return null;
    if (f.project_id) return f.project_id;
    at = f.parent_id;
  }
  return null;
}

/** Every notebook of the profile, with its project and page count, and the stacks. */
export async function readNotebooks(ctx: Ctx) {
  const { tree, real } = await readTree(ctx);
  const rows = [...real.values()].filter((f) => f.kind === NOTEBOOK);
  const counts = await fileCounts(ctx, rows.map((r) => r.id), PAGE_TYPES);
  const notebooks: Notebook[] = rows.map((r) => {
    const meta = cleanMeta(parseMeta(r.meta));
    return {
      id: r.id,
      name: r.name,
      parent_id: r.parent_id,
      project_id: projectOf(tree, r.id),
      color: meta.color,
      material: meta.material,
      stack_id: meta.stack_id ?? null,
      order: meta.order ?? [],
      ribbon: meta.ribbon ?? null,
      sections: meta.sections ?? [],
      pages: counts.get(r.id) ?? 0,
      created: r.created,
      updated_at: r.updated_at,
    };
  });
  notebooks.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  const stacks = (await list(ctx, stacksEntity, { limit: 500 })).map((s) => ({ id: s.id, name: String(s.name), ord: s.ord }));
  const known = new Set(stacks.map((s) => s.id));
  for (const n of notebooks) if (n.stack_id && !known.has(n.stack_id)) n.stack_id = null;
  return { notebooks, stacks };
}

/** The notebooks a file is a page of (D87): a list, so the page's chip works unchanged if a file can
 *  one day be in more than one; today it is none or one (a notebook is the file's folder). One query. */
export async function notebooksOf(ctx: Ctx, type: string, id: string): Promise<{ id: string; name: string; color: string }[]> {
  if (!isPageType(type)) return [];
  const sql = `SELECT f.id, f.name, f.meta FROM ${OWN_TABLE[type] ?? 'lists'} x JOIN folders f ON f.id = x.folder_id AND f.mode = x.mode WHERE x.mode = ? AND x.id = ? AND f.kind = ?`;
  const rows = (await ctx.db.prepare(sql).bind(ctx.mode, id, NOTEBOOK).all<{ id: string; name: string; meta: string | null }>()).results;
  return rows.map((r) => ({ id: r.id, name: r.name, color: cleanMeta(parseMeta(r.meta)).color }));
}

/** The project a page type's file belongs to, or null. */
async function projectOfFile(ctx: Ctx, type: string, id: string): Promise<string | null> {
  if (!isPageType(type)) return null;
  const row = await ctx.db.prepare(`SELECT project_id FROM ${OWN_TABLE[type] ?? 'lists'} WHERE mode = ? AND id = ?`).bind(ctx.mode, id).first<{ project_id: string | null }>();
  return row?.project_id ?? null;
}

/** The files that can be added to a notebook (D112): those of a page's types that are in none, last changed first. */
export async function addableFiles(ctx: Ctx, q: string | undefined) {
  const [{ files }, books] = await Promise.all([listFiles(ctx, { types: [...PAGE_TYPES], q, sort: 'changed', limit: 2000 }), notebookRows(ctx)]);
  const inBook = new Set(books.map((b) => b.id));
  const loose = files.filter((f) => !f.folder_id || !inBook.has(f.folder_id));
  return { files: loose.slice(0, MAX_ADDABLE), more: loose.length > MAX_ADDABLE };
}

/** A section as read: in book order, `first` the index in `pages` of its first page (where its
 *  divider lies: the number of pages before it) and `count` how many pages it has. */
export type BookSection = Section & { first: number; count: number };

/** A page's look as it is read: a drawing is a full spread unless it was made for one side. */
const lookOf = (type: string, look: Look | undefined): Look => (type === 'drawing' && !look?.half ? { ...look, spread: true } : { ...look });

/** A notebook and its pages (its files) in the notebook's order; files not in the order come last,
 *  oldest first (so in the last section). Its sections in book order: a page belongs to the section
 *  whose divider comes last before it; pages before the first divider belong to none. */
export async function readNotebook(ctx: Ctx, id: string) {
  const { notebooks, stacks } = await readNotebooks(ctx);
  const notebook = notebooks.find((n) => n.id === id);
  if (!notebook) throw notFound('notebook', id);
  const { files } = await listFiles(ctx, { folder: id, limit: 2000 });
  const looks = cleanLooks(parseMeta((await getRaw(ctx, foldersEntity, id))?.meta).looks);
  const at = new Map(notebook.order.map((k, i) => [k, i]));
  const pos = (f: { type: string; id: string }) => at.get(`${f.type}:${f.id}`) ?? Infinity;
  const pages = files
    .filter((f) => isPageType(f.type))
    .sort((a, b) => pos(a) - pos(b) || a.created.localeCompare(b.created))
    .map((f) => ({ ...f, ...lookOf(f.type, looks[`${f.type}:${f.id}`]) }));
  const marks = notebook.sections.map((s) => ({ s, at: at.get(marker(s.id)) ?? Infinity })).sort((a, b) => a.at - b.at);
  let p = 0;
  const sections: BookSection[] = marks.map(({ s, at: m }) => {
    while (p < pages.length && pos(pages[p]) < m) p++;
    return { ...s, first: p, count: 0 };
  });
  sections.forEach((s, i) => (s.count = (sections[i + 1]?.first ?? pages.length) - s.first));
  return { notebook, stack: stacks.find((s) => s.id === notebook.stack_id) ?? null, pages, sections };
}

/** The section the page at this index is in (the last divider before it), or null. */
export function sectionAt(sections: BookSection[], index: number): string | null {
  for (let i = sections.length - 1; i >= 0; i--) if (sections[i].first <= index) return sections[i].id;
  return null;
}

/** The whole order as it reads: every page and divider marker, in book order. */
function fullOrder(pages: { type: string; id: string }[], sections: BookSection[]): string[] {
  const out: string[] = [];
  let si = 0;
  for (let i = 0; i <= pages.length; i++) {
    while (si < sections.length && sections[si].first === i) out.push(marker(sections[si++].id));
    if (i < pages.length) out.push(`${pages[i].type}:${pages[i].id}`);
  }
  return out;
}

const isPageType = (t: string): t is PageType => (PAGE_TYPES as readonly string[]).includes(t);

/** A project's shelf: its own notebooks, then the others put on it (extra: true), and the stacks. */
export async function readShelf(ctx: Ctx, projectId: string) {
  await get(ctx, entity('projects'), projectId);
  const { notebooks, stacks } = await readNotebooks(ctx);
  const own = notebooks.filter((n) => n.project_id === projectId);
  const shelf = await list(ctx, shelvesEntity, { where: { project_id: projectId }, limit: 500 });
  const byId = new Map(notebooks.map((n) => [n.id, n]));
  const extra = shelf.flatMap((s) => {
    const n = byId.get(String(s.notebook_id));
    return n && n.project_id !== projectId ? [{ ...n, extra: true as const }] : [];
  });
  return { notebooks: [...own, ...extra], stacks };
}

// ---------- changing ----------

const coverInput = {
  color: z.enum(COVER_COLORS).optional().describe('Cover colour'),
  material: z.enum(MATERIALS).optional().describe('Cover material'),
  stack_id: z.string().nullable().optional().describe('The stack it is in (a notebook_stacks id); empty or null = none'),
};
const createInput = z.object({
  name: z.string().min(1),
  folder_id: z.string().nullable().optional().describe('The folder to make it in (none = top level)'),
  project_id: z.string().nullable().optional().describe('Make it in this project’s folder (it then belongs to the project)'),
  ...coverInput,
});
const spacingInput = z.number().min(SPACING_MIN).max(SPACING_MAX);
const patchInput = z.object({
  name: z.string().min(1).optional(),
  folder_id: z.string().nullable().optional().describe('Move it to this folder (null = top level)'),
  order: z.array(z.string()).max(MAX_ORDER).optional().describe('The page order: "<type>:<id>" of its files, first page first'),
  spacing: z.record(z.string(), spacingInput).optional().describe('How far apart the lines, squares or dots of pages are: "<type>:<id>" of each page to change, with a multiple of the usual (1)'),
  ...coverInput,
});

/** The web app's PATCH may also move the ribbon (Claude's update_notebook may not: it only reads it). */
const restPatchInput = patchInput.extend({
  ribbon: z.string().max(80).nullable().optional().describe('The bookmark ribbon: "<type>:<id>" of a page of this notebook, "contents", or null'),
});
type PatchInput = z.infer<typeof restPatchInput>;

async function checkStack(ctx: Ctx, id: string | null | undefined) {
  if (id) await get(ctx, stacksEntity, id);
}

export async function createNotebook(ctx: Ctx, input: z.infer<typeof createInput> & { id?: string }) {
  await checkStack(ctx, input.stack_id);
  const parent = input.project_id ? (await projectFolder(ctx, input.project_id)).id : (input.folder_id ?? null);
  const row: Record<string, unknown> = { name: input.name, parent_id: parent, kind: NOTEBOOK, meta: cleanMeta(input) };
  if (input.id) row.id = input.id;
  const made = await create(ctx, foldersEntity, row);
  return (await readNotebooks(ctx)).notebooks.find((n) => n.id === made.id) ?? null;
}

/** A ribbon must be "contents", a page of this notebook (a note, list, to-do, whiteboard or drawing in it) or one of its dividers. One query. */
async function checkRibbon(ctx: Ctx, notebookId: string, sections: Section[], ribbon: string | null) {
  if (ribbon === null || ribbon === RIBBON_CONTENTS) return;
  if (!RIBBON_RE.test(ribbon)) throw bad(`ribbon must be "contents" or a page as "<type>:<id>" (type: ${PAGE_TYPES.join(", ")}), or a divider as "section:<id>"`);
  const i = ribbon.indexOf(':');
  const type = ribbon.slice(0, i);
  const fileId = ribbon.slice(i + 1);
  if (type === 'section') {
    if (!sections.some((s) => s.id === fileId)) throw bad(`ribbon: “${ribbon}” is not a section of this notebook`);
    return;
  }
  const own = OWN_TABLE[type];
  const there =
    own
      ? await ctx.db.prepare(`SELECT 1 AS x FROM ${own} WHERE mode = ? AND id = ? AND folder_id = ?`).bind(ctx.mode, fileId, notebookId).first()
      : await ctx.db.prepare('SELECT 1 AS x FROM lists WHERE mode = ? AND id = ? AND folder_id = ? AND kind = ?').bind(ctx.mode, fileId, notebookId, type).first();
  if (!there) throw bad(`ribbon: “${ribbon}” is not a page of this notebook`);
}

/**
 * Move the ribbon. Not an edit the owner makes, so not an undo step (as saving a page layer is
 * not): written straight, without touching updated_at, and not at all when it is already there.
 */
async function setRibbon(ctx: Ctx, row: Row, ribbon: string | null): Promise<boolean> {
  const meta = parseMeta(row.meta);
  if ((meta.ribbon ?? null) === ribbon) return false;
  const next = cleanMeta({ ...meta, ribbon });
  await ctx.db.prepare('UPDATE folders SET meta = ? WHERE mode = ? AND id = ?').bind(JSON.stringify(next), ctx.mode, row.id).run();
  return true;
}

export async function patchNotebook(ctx: Ctx, id: string, input: PatchInput) {
  const row = await get(ctx, foldersEntity, id);
  if (row.kind !== NOTEBOOK) throw bad(`“${row.name}” is a folder, not a notebook`);
  if (input.ribbon !== undefined) await checkRibbon(ctx, id, cleanSections(parseMeta(row.meta).sections), input.ribbon);
  const { ribbon, ...rest } = input;
  const edits = Object.values(rest).some((v) => v !== undefined);
  // The ribbon alone: no undo step, and nothing written when it is where it was.
  if (!edits) {
    if (ribbon !== undefined) await setRibbon(ctx, row, ribbon);
    return (await readNotebooks(ctx)).notebooks.find((n) => n.id === id);
  }
  const meta = parseMeta(row.meta);
  const next = { ...meta };
  if (ribbon !== undefined) next.ribbon = ribbon;
  if (input.color !== undefined) next.color = input.color;
  if (input.material !== undefined) next.material = input.material;
  if (input.stack_id !== undefined) {
    await checkStack(ctx, input.stack_id);
    next.stack_id = input.stack_id || null;
  }
  if (input.spacing !== undefined) next.looks = await withSpacing(ctx, id, meta.looks, input.spacing);
  if (input.order !== undefined) next.order = next.sections?.length && !input.order.some(isMarker) ? await keepSections(ctx, id, input.order) : input.order;
  const patch: Record<string, unknown> = { meta: cleanMeta(next) };
  if (input.name !== undefined) patch.name = input.name;
  if (input.folder_id !== undefined) patch.parent_id = input.folder_id;
  await update(ctx, foldersEntity, id, patch);
  return (await readNotebooks(ctx)).notebooks.find((n) => n.id === id);
}

/** The looks of a notebook's pages with a new spacing for some of them. */
async function withSpacing(ctx: Ctx, id: string, looks: NotebookMeta['looks'], spacing: Record<string, number>): Promise<Record<string, Look>> {
  const known = new Set((await readNotebook(ctx, id)).pages.map((p) => `${p.type}:${p.id}`));
  const next = { ...looks };
  for (const [key, value] of Object.entries(spacing)) {
    if (!known.has(key)) throw bad(`spacing: “${key}” is not a page of this notebook`);
    next[key] = { ...next[key], spacing: value };
  }
  return next;
}

/** A new page order given without dividers, in a notebook that has sections: each page stays in
 *  its section, in the order given (pages left out keep their place after the ones given). */
async function keepSections(ctx: Ctx, id: string, order: string[]): Promise<string[]> {
  const { pages, sections } = await readNotebook(ctx, id);
  const sectionOf = new Map<string, string | null>();
  pages.forEach((p, i) => sectionOf.set(`${p.type}:${p.id}`, sectionAt(sections, i)));
  const groups = new Map<string | null, string[]>([[null, []], ...sections.map((s): [string, string[]] => [s.id, []])]);
  const given = new Set(order);
  for (const k of [...order, ...[...sectionOf.keys()].filter((k) => !given.has(k))]) groups.get(sectionOf.get(k) ?? null)!.push(k);
  return [...groups.get(null)!, ...sections.flatMap((s) => [marker(s.id), ...groups.get(s.id)!])];
}

/** The name a new page gets: "Page <n>", n one more than the pages there are (or the first free number
 *  after); a drawing, which shows no page number, "Drawing <n>", counting the drawings. */
function pageName(type: PageType, pages: { type: string; name: string }[]): string {
  const word = type === 'drawing' ? 'Drawing' : 'Page';
  const names = new Set(pages.map((p) => p.name));
  let n = (type === 'drawing' ? pages.filter((p) => p.type === type) : pages).length + 1;
  while (names.has(`${word} ${n}`)) n++;
  return `${word} ${n}`;
}

/** What the Files listing says of a new, empty page of each type. */
const NEW_PAGE_EXTRAS: Record<PageType, Partial<FileItem>> = { note: { preview: '' }, list: { count: 0 }, todo: { count: 0 }, whiteboard: { thumbnail: false }, drawing: {} };

const newPageInput = z.object({
  type: z.enum(PAGE_TYPES).describe('note, list, todo, whiteboard or drawing (a page to draw on)'),
  after: z.string().nullable().optional().describe('Put it after this page ("<type>:<id>") or divider ("section:<id>"), or "contents" = first; none = last'),
  section: z.string().nullable().optional().describe('Put it last in this section (its id; null = last of the pages before the first section). Ignored with `after`.'),
  id: z.string().optional().describe('An id for the new file (made by the client, for offline)'),
  paper: z.enum(PAPERS).optional().describe('Its paper (none = lined; a drawing: plain)'),
  half: z.boolean().optional().describe('A drawing on one side of the book (true) or across both (the usual). Other pages are always one side.'),
  spread: z.boolean().optional().describe('An app still open from before drawings asks for a full spread this way: it gets a drawing'),
});

/**
 * A new page in a notebook: a note, list, to-do, whiteboard or drawing named by pageName (a file needs a name;
 * the owner can rename it), put after `after` or last in the page order. One undo step.
 */
export async function addPage(ctx: Ctx, notebookId: string, input: z.infer<typeof newPageInput>) {
  const nb = await get(ctx, foldersEntity, notebookId);
  if (nb.kind !== NOTEBOOK) throw bad(`“${nb.name}” is a folder, not a notebook`);
  const { pages, sections } = await readNotebook(ctx, notebookId);
  const order = fullOrder(pages, sections);
  const at = input.after || input.section === undefined ? placeAfter(order, input.after) : sectionEnd(order, sections, input.section);
  const type = input.spread ? 'drawing' : input.type;
  const name = pageName(type, pages);
  const row: Record<string, unknown> = { name, folder_id: notebookId };
  if (input.id) row.id = input.id;
  const own = OWN_TABLE[type];
  const made = own ? await create(ctx, entity(own), row) : await create(ctx, entity('lists'), { ...row, kind: type });
  const key = `${type}:${made.id}`;
  order.splice(at, 0, key);
  const before = parseMeta(nb.meta);
  const meta = cleanMeta({ ...before, order, looks: { ...before.looks, [key]: { paper: input.paper ?? (type === 'drawing' ? DRAWING_PAPER : undefined), half: !input.spread && input.half } as Look } });
  await update(ctx, foldersEntity, notebookId, { meta });
  const file = {
    type,
    id: made.id,
    name: String(made.name),
    folder_id: notebookId,
    project_id: (made.project_id as string | null) ?? null,
    show_today: false,
    created: String(made.created),
    updated_at: String(made.updated_at),
    ...lookOf(type, meta.looks?.[key]),
    ...NEW_PAGE_EXTRAS[type],
  };
  return { file, order };
}

/** Where in the full order a page put after `after` goes; none is last. After Contents is first; after a divider is first in its section. */
function placeAfter(order: string[], after: string | null | undefined): number {
  if (!after) return order.length;
  const i = order.indexOf(after);
  if (i < 0 && after !== RIBBON_CONTENTS) throw bad(`after: “${after}” is not a page of this notebook`);
  return i + 1;
}

// ---------- adding a file made elsewhere (D112) ----------

const addFileInput = z.object({
  type: z.enum(PAGE_TYPES),
  id: z.string().min(1),
  after: z.string().nullable().optional().describe('Put it after this page ("<type>:<id>") or divider ("section:<id>"), or "contents" = first; none = last'),
});

/** Make a file that is in no notebook a page of this one. It moves here from its folder, so its
 *  project is then the notebook's, as for any move (D31). One undo step. */
export async function addFile(ctx: Ctx, notebookId: string, input: z.infer<typeof addFileInput>) {
  const nb = await notebookRow(ctx, notebookId);
  const file = await get(ctx, entity(OWN_TABLE[input.type] ?? 'lists'), input.id);
  if (!OWN_TABLE[input.type] && file.kind !== input.type) throw notFound(input.type, input.id);
  const [current] = await notebooksOf(ctx, input.type, input.id);
  if (current) throw bad(`“${file.name}” is already in the notebook “${current.name}”`);
  const { pages, sections } = await readNotebook(ctx, notebookId);
  const order = fullOrder(pages, sections);
  const key = `${input.type}:${input.id}`;
  order.splice(placeAfter(order, input.after), 0, key);
  await moveFiles(ctx, [{ type: input.type, id: input.id }], notebookId);
  const meta = parseMeta(nb.meta);
  const looks = { ...meta.looks };
  if (input.type === 'drawing' && !looks[key]?.paper) looks[key] = { ...looks[key], paper: DRAWING_PAPER };
  await update(ctx, foldersEntity, notebookId, { meta: cleanMeta({ ...meta, order, looks }) });
  return { key, order };
}

// ---------- moving to another notebook ----------

const moveToInput = z.object({
  pages: z.array(z.string()).min(1).max(500).describe('The pages to move, as "<type>:<id>", in the order they should go'),
  to: z.string().min(1).describe('The notebook to move them to (its id)'),
});

/** Move pages to the end of another notebook, in the order given, with their looks. What is drawn on
 *  them is kept by file, so it goes too. One undo step. */
export async function movePagesToNotebook(ctx: Ctx, notebookId: string, input: z.infer<typeof moveToInput>) {
  const row = await notebookRow(ctx, notebookId);
  if (input.to === notebookId) throw bad('to: the pages are in that notebook already');
  const target = await getRaw(ctx, foldersEntity, input.to);
  if (!target || target.mode !== ctx.mode || target.kind !== NOTEBOOK) throw bad(`to: “${input.to}” is not a notebook`);
  const from = await readNotebook(ctx, notebookId);
  const known = new Set(from.pages.map((p) => `${p.type}:${p.id}`));
  const moving = [...new Set(input.pages)];
  for (const k of moving) if (!known.has(k)) throw bad(`“${k}” is not a page of this notebook`);
  const into = await readNotebook(ctx, input.to);
  const items = moving.map((k) => ({ type: k.slice(0, k.indexOf(':')), id: k.slice(k.indexOf(':') + 1) }));
  await moveFiles(ctx, items, input.to);

  const leaving = new Set(moving);
  const meta = parseMeta(row.meta);
  const targetMeta = parseMeta(target.meta);
  const looks = { ...meta.looks };
  const targetLooks = { ...targetMeta.looks };
  for (const k of moving) {
    delete targetLooks[k];
    if (looks[k]) targetLooks[k] = looks[k];
    delete looks[k];
  }
  const order = [...fullOrder(into.pages, into.sections).filter((k) => !leaving.has(k)), ...moving];
  await update(ctx, foldersEntity, input.to, { meta: cleanMeta({ ...targetMeta, order, looks: targetLooks }) });
  const ribbon = meta.ribbon && leaving.has(meta.ribbon) ? null : meta.ribbon;
  await update(ctx, foldersEntity, notebookId, { meta: cleanMeta({ ...meta, order: meta.order?.filter((k) => !leaving.has(k)), looks, ribbon }) });
  return { moved: moving.length, book: await readNotebook(ctx, notebookId) };
}

// ---------- deleting ----------

/** Deleting a page takes about 40 queries (more with items on it) and D1 limits them per request, so the web app sends many
 *  pages in turns, with one `batch` so that they are one undo step. */
export const MAX_DELETE = 5;
const deletePagesInput = z.object({
  pages: z.array(z.string()).min(1).max(MAX_DELETE).describe('The pages to delete, as "<type>:<id>"'),
  batch: z.string().regex(/^[A-Za-z0-9_-]{8,40}$/).optional().describe('Requests with the same one are undone together'),
});

/** Delete pages of a notebook: their files, with what is drawn on them. One undo step. */
export async function deletePages(ctx: Ctx, notebookId: string, input: z.infer<typeof deletePagesInput>) {
  await notebookRow(ctx, notebookId);
  const book = await readNotebook(ctx, notebookId);
  const known = new Set(book.pages.map((p) => `${p.type}:${p.id}`));
  const leaving = new Set(input.pages);
  for (const k of leaving) if (!known.has(k)) throw bad(`“${k}” is not a page of this notebook`);
  for (const k of leaving) {
    const type = k.slice(0, k.indexOf(':'));
    await remove(ctx, entity(OWN_TABLE[type] ?? 'lists'), k.slice(k.indexOf(':') + 1));
  }
  const meta = parseMeta((await notebookRow(ctx, notebookId)).meta);
  const looks = Object.fromEntries(Object.entries(meta.looks ?? {}).filter(([k]) => !leaving.has(k)));
  const ribbon = meta.ribbon && leaving.has(meta.ribbon) ? null : meta.ribbon;
  await update(ctx, foldersEntity, notebookId, { meta: cleanMeta({ ...meta, order: meta.order?.filter((k) => !leaving.has(k)), looks, ribbon }) });
  return { deleted: leaving.size };
}

// ---------- sections ----------

/** Where a page put last in a section goes in the full order: before the next divider. */
function sectionEnd(order: string[], sections: Section[], section: string | null): number {
  if (section !== null && !sections.some((s) => s.id === section)) throw bad(`section: “${section}” is not a section of this notebook`);
  const from = section === null ? 0 : order.indexOf(marker(section)) + 1;
  const next = order.findIndex((k, i) => i >= from && isMarker(k));
  return next < 0 ? order.length : next;
}

async function notebookRow(ctx: Ctx, id: string): Promise<Row> {
  const row = await get(ctx, foldersEntity, id);
  if (row.kind !== NOTEBOOK) throw bad(`“${row.name}” is a folder, not a notebook`);
  return row;
}

function sectionName(v: unknown): string {
  const n = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (!n) throw bad('A section needs a name');
  if (n.length > SECTION_NAME_MAX) throw bad(`A section’s name can be at most ${SECTION_NAME_MAX} characters`);
  return n;
}

async function writeBook(ctx: Ctx, row: Row, sections: Section[], order: string[], extra: Partial<NotebookMeta> = {}) {
  await update(ctx, foldersEntity, row.id, { meta: cleanMeta({ ...parseMeta(row.meta), ...extra, sections, order }) });
  return readNotebook(ctx, row.id);
}

const sectionColor = z.enum(COVER_COLORS).describe('Its colour: one of the cover colours');
const newSectionInput = z.object({
  name: z.string().min(1).max(SECTION_NAME_MAX),
  color: sectionColor.optional(),
  before: z.string().nullable().optional().describe('Its divider goes before this page ("<type>:<id>"): that page and the ones after it, up to the next section, are in it. None = an empty section at the end.'),
  id: z.string().regex(SECTION_ID_RE).optional().describe('An id for it (made by the client)'),
});
const sectionPatchInput = z.object({ name: z.string().min(1).max(SECTION_NAME_MAX).optional(), color: sectionColor.optional() });
const movePagesInput = z.object({
  pages: z.array(z.string()).min(1).max(MAX_ORDER).describe('The pages to move, as "<type>:<id>", in the order they should go'),
  section: z.string().nullable().describe('The section to put them in, last (its id); null = no section (the pages before the first divider)'),
});

/** A new section. Its colour, if not given, is the first cover colour no other section has. One undo step. */
export async function addSection(ctx: Ctx, notebookId: string, input: z.infer<typeof newSectionInput>) {
  const row = await notebookRow(ctx, notebookId);
  const { pages, sections } = await readNotebook(ctx, notebookId);
  if (sections.length >= MAX_SECTIONS) throw bad(`A notebook can have at most ${MAX_SECTIONS} sections`);
  const id = input.id ?? newId(8);
  if (sections.some((s) => s.id === id)) throw bad(`There is already a section with the id “${id}”`);
  const used = new Set(sections.map((s) => s.color));
  const color = input.color ?? COVER_COLORS.find((c) => !used.has(c) && c !== 'charcoal') ?? COVER_COLORS[sections.length % COVER_COLORS.length];
  const order = fullOrder(pages, sections);
  let at = order.length;
  if (input.before) {
    at = isMarker(input.before) ? -1 : order.indexOf(input.before);
    if (at < 0) throw bad(`before: “${input.before}” is not a page of this notebook`);
  }
  order.splice(at, 0, marker(id));
  const section: Section = { id, name: sectionName(input.name), color };
  const book = await writeBook(ctx, row, [...sections.map(plainSection), section], order);
  return { ...book, section: book.sections.find((s) => s.id === id)! };
}

const plainSection = ({ id, name, color }: Section): Section => ({ id, name, color });

async function bookWithSection(ctx: Ctx, notebookId: string, sectionId: string) {
  const row = await notebookRow(ctx, notebookId);
  const book = await readNotebook(ctx, notebookId);
  if (!book.sections.some((s) => s.id === sectionId)) throw notFound('section', sectionId);
  return { row, ...book };
}

/** Rename a section or change its colour. One undo step. */
export async function patchSection(ctx: Ctx, notebookId: string, sectionId: string, input: z.infer<typeof sectionPatchInput>) {
  const { row, pages, sections } = await bookWithSection(ctx, notebookId, sectionId);
  const next = sections.map((s) => (s.id === sectionId ? { id: s.id, name: input.name !== undefined ? sectionName(input.name) : s.name, color: input.color ?? s.color } : plainSection(s)));
  return writeBook(ctx, row, next, fullOrder(pages, sections));
}

/** Delete a section: its divider goes, its pages stay where they are and so join the section
 *  before it (or none). A ribbon on its divider moves to its first page. One undo step. */
export async function deleteSection(ctx: Ctx, notebookId: string, sectionId: string) {
  const { row, pages, sections } = await bookWithSection(ctx, notebookId, sectionId);
  const gone = sections.find((s) => s.id === sectionId)!;
  const meta = parseMeta(row.meta);
  const extra: Partial<NotebookMeta> = {};
  if (meta.ribbon === marker(sectionId)) extra.ribbon = gone.count ? `${pages[gone.first].type}:${pages[gone.first].id}` : null;
  const order = fullOrder(pages, sections).filter((k) => k !== marker(sectionId));
  return writeBook(ctx, row, sections.filter((s) => s.id !== sectionId).map(plainSection), order, extra);
}

/** Move pages into a section (last in it, in the order given), or out of every section. One undo step. */
export async function movePagesToSection(ctx: Ctx, notebookId: string, input: z.infer<typeof movePagesInput>) {
  const row = await notebookRow(ctx, notebookId);
  const { pages, sections } = await readNotebook(ctx, notebookId);
  const known = new Set(pages.map((p) => `${p.type}:${p.id}`));
  const moving = [...new Set(input.pages)];
  for (const k of moving) if (!known.has(k)) throw bad(`“${k}” is not a page of this notebook`);
  const leaving = new Set(moving);
  const order = fullOrder(pages, sections).filter((k) => !leaving.has(k));
  order.splice(sectionEnd(order, sections, input.section), 0, ...moving);
  return writeBook(ctx, row, sections.map(plainSection), order);
}

/** A short answer for Claude: the sections in order, each with its pages. */
function sectionSummary(book: Awaited<ReturnType<typeof readNotebook>>) {
  const key = (p: { type: string; id: string }) => `${p.type}:${p.id}`;
  const first = book.sections[0]?.first ?? book.pages.length;
  return {
    no_section: book.pages.slice(0, first).map(key),
    sections: book.sections.map((s) => ({ id: s.id, name: s.name, color: s.color, pages: book.pages.slice(s.first, s.first + s.count).map(key) })),
  };
}

async function putOnShelf(ctx: Ctx, projectId: string, notebookId: string, on: boolean) {
  await get(ctx, entity('projects'), projectId);
  const nb = await get(ctx, foldersEntity, notebookId);
  if (nb.kind !== NOTEBOOK) throw bad(`“${nb.name}” is not a notebook`);
  const there = await list(ctx, shelvesEntity, { where: { project_id: projectId, notebook_id: notebookId }, limit: 5 });
  if (on && !there.length) await create(ctx, shelvesEntity, { project_id: projectId, notebook_id: notebookId });
  if (!on) for (const r of there) await remove(ctx, shelvesEntity, r.id);
  return readShelf(ctx, projectId);
}

// ---------- rules every write follows ----------

async function beforeWrite(ctx: Ctx, e: Entity, data: Record<string, unknown>, before: Row | null) {
  if (e.name === 'resources') return refuseLinks(ctx, data, before);
  if (e.name !== 'folders') return;
  const kind = 'kind' in data ? data.kind || null : (before?.kind ?? null);
  if ('kind' in data && data.kind !== null && data.kind !== undefined && data.kind !== '' && data.kind !== NOTEBOOK) throw bad(`Unknown kind of folder “${data.kind}”: the only kind is notebook`);
  // Values here are as stored: meta is JSON text.
  if (kind === NOTEBOOK && ('meta' in data || !before)) data.meta = JSON.stringify(cleanMeta(parseMeta(data.meta)));
  // A notebook holds pages (files), never folders.
  const parent = 'parent_id' in data ? (data.parent_id as string | null) : null;
  if (parent && (!before || parent !== before.parent_id)) {
    const p = await getRaw(ctx, foldersEntity, parent);
    if (p?.kind === NOTEBOOK) throw bad(`“${p.name}” is a notebook: it holds notes, lists, whiteboards and drawings, not folders`);
  }
  if (before && 'kind' in data && kind === NOTEBOOK && before.kind !== NOTEBOOK) {
    const inside = await list(ctx, foldersEntity, { where: { parent_id: before.id }, limit: 1 });
    if (inside.length) throw bad(`“${before.name}” has folders in it: a notebook holds only files`);
  }
}

/** A link (any resource: links are the only resources that are files) cannot be put in a notebook. */
async function refuseLinks(ctx: Ctx, data: Record<string, unknown>, before: Row | null) {
  const folder = 'folder_id' in data ? (data.folder_id as string | null) : null;
  if (!folder || (before && folder === (before.folder_id ?? null))) return;
  const f = await getRaw(ctx, foldersEntity, folder);
  if (f?.kind === NOTEBOOK && f.mode === ctx.mode) throw bad(`“${f.name}” is a notebook. ${NO_LINKS}.`);
}

// ---------- the module ----------

export const notebooksModule: Module = {
  id: 'notebooks',
  description: 'Notebooks: folders of notes, lists, whiteboards and drawings shown as skeuomorphic notebooks, in stacks and on project shelves.',
  entities: [stacksEntity, shelvesEntity],
  features: [
    {
      id: NOTEBOOKS_FLAG,
      label: 'Notebooks',
      description: 'Notebooks hold notes, lists, whiteboards and drawings as pages you turn. A Notebooks view on Files, a shelf on project pages, and stacks. Off: a notebook is shown as a plain folder.',
      default: true,
    },
  ],
  beforeWrite,
  routes(api) {
    api.get('/notebooks', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      return c.json(await readNotebooks(ctx));
    });
    api.get('/notebooks/of/:type/:id', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      const { type, id } = c.req.param();
      return c.json({ notebooks: await notebooksOf(ctx, type, id), project_id: await projectOfFile(ctx, type, id) });
    });
    api.get('/notebooks/addable', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      return c.json(await addableFiles(ctx, c.req.query('q')));
    });
    api.get('/notebooks/:id', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      return c.json(await readNotebook(ctx, c.req.param('id')));
    });
    api.post('/notebooks', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'new notebook';
      const body = await c.req.json<Record<string, unknown>>();
      const input = createInput.parse(body);
      return c.json(await createNotebook(ctx, { ...input, id: typeof body.id === 'string' ? body.id : undefined }), 201);
    });
    api.patch('/notebooks/:id', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      const input = restPatchInput.parse(await c.req.json());
      ctx.label = input.order ? 'reorder pages' : 'change notebook';
      return c.json(await patchNotebook(ctx, c.req.param('id'), input));
    });
    api.post('/notebooks/:id/pages', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'new page';
      const input = newPageInput.parse(await c.req.json());
      return c.json(await addPage(ctx, c.req.param('id'), input), 201);
    });
    api.post('/notebooks/:id/pages/add', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'add to notebook';
      return c.json(await addFile(ctx, c.req.param('id'), addFileInput.parse(await c.req.json())));
    });
    api.post('/notebooks/:id/pages/move', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'move pages to another notebook';
      return c.json(await movePagesToNotebook(ctx, c.req.param('id'), moveToInput.parse(await c.req.json())));
    });
    api.post('/notebooks/:id/pages/delete', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      const input = deletePagesInput.parse(await c.req.json());
      ctx.label = 'delete pages';
      if (input.batch) ctx.batch = `pages-${input.batch}`;
      return c.json(await deletePages(ctx, c.req.param('id'), input));
    });
    api.post('/notebooks/:id/sections', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'new section';
      return c.json(await addSection(ctx, c.req.param('id'), newSectionInput.parse(await c.req.json())), 201);
    });
    api.patch('/notebooks/:id/sections/:section', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      const input = sectionPatchInput.parse(await c.req.json());
      ctx.label = input.name !== undefined ? 'rename section' : 'change section';
      return c.json(await patchSection(ctx, c.req.param('id'), c.req.param('section'), input));
    });
    api.delete('/notebooks/:id/sections/:section', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'delete section';
      return c.json(await deleteSection(ctx, c.req.param('id'), c.req.param('section')));
    });
    api.post('/notebooks/:id/move-pages', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'move to section';
      return c.json(await movePagesToSection(ctx, c.req.param('id'), movePagesInput.parse(await c.req.json())));
    });
    api.get('/projects/:id/shelf', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      return c.json(await readShelf(ctx, c.req.param('id')));
    });
    api.put('/projects/:id/shelf/:notebook', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'put on shelf';
      return c.json(await putOnShelf(ctx, c.req.param('id'), c.req.param('notebook'), true));
    });
    api.delete('/projects/:id/shelf/:notebook', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, NOTEBOOKS_FLAG);
      ctx.label = 'take off shelf';
      return c.json(await putOnShelf(ctx, c.req.param('id'), c.req.param('notebook'), false));
    });
  },
  tools: [
    {
      name: 'list_notebooks',
      description:
        'List the notebooks (id, name, project_id, cover, stack_id, page count, ribbon: the page it was last left open at, "<type>:<id>" or "contents", read-only) and the stacks. A notebook is a folder: get_notebook gives its pages in order (and what is drawn on them); move_files with its id as folder_id puts notes, lists, to-dos, whiteboards and drawings in it (never links).',
      readOnly: true,
      feature: NOTEBOOKS_FLAG,
      input: z.object({}),
      run: (ctx) => readNotebooks(ctx),
    },
    {
      name: 'create_notebook',
      description: 'Make a notebook in a folder or a project’s folder, with a cover colour and material and optionally a stack (make a stack with create_item kind notebook_stacks).',
      feature: NOTEBOOKS_FLAG,
      input: createInput,
      run(ctx, a) {
        ctx.label = 'new notebook';
        return createNotebook(ctx, a);
      },
    },
    {
      name: 'update_notebook',
      description:
        'Change a notebook: rename, move to another folder, cover colour or material, stack (null = none), `spacing` of the lines, squares or dots of some pages, or page order (every "<type>:<id>" of its files, first page first; without "section:<id>" dividers in it each page stays in its section, with them the dividers go where given). notebook_section changes sections.',
      feature: NOTEBOOKS_FLAG,
      input: patchInput.extend({ id: z.string().min(1) }),
      run(ctx, { id, ...a }) {
        ctx.label = 'change notebook';
        return patchNotebook(ctx, id, a);
      },
    },
    {
      name: 'notebook_section',
      description:
        'Sections of a notebook (optional groups of its pages, each starting at a coloured divider; get_notebook lists them and each page’s section_id). action add: a new section named `name` (colour optional), its divider before page `before` (that page and those after it up to the next section join it) or, without, empty at the end. update: rename it or change its colour. delete: remove the section; its pages stay, joining the section before it (or none). move_pages: put `pages` ("<type>:<id>") last in section `section_id` (null: before the first section). One undo step each.',
      feature: NOTEBOOKS_FLAG,
      input: z.object({
        notebook_id: z.string().min(1),
        action: z.enum(['add', 'update', 'delete', 'move_pages']),
        section_id: z.string().nullable().optional().describe('The section (update, delete, move_pages; null with move_pages = no section)'),
        name: z.string().max(SECTION_NAME_MAX).optional().describe('Its name (add, update)'),
        color: sectionColor.optional(),
        before: z.string().optional().describe('add: the page ("<type>:<id>") its divider goes before'),
        pages: z.array(z.string()).max(MAX_ORDER).optional().describe('move_pages: the pages to move'),
      }),
      async run(ctx, a) {
        if (a.action === 'add') {
          ctx.label = 'new section';
          if (!a.name) throw bad('add needs a name');
          const { section, sections } = await addSection(ctx, a.notebook_id, { name: a.name, color: a.color, before: a.before });
          return { section, sections };
        }
        if (a.action === 'move_pages') {
          ctx.label = 'move to section';
          if (!a.pages?.length) throw bad('move_pages needs pages');
          return sectionSummary(await movePagesToSection(ctx, a.notebook_id, { pages: a.pages, section: a.section_id ?? null }));
        }
        if (!a.section_id) throw bad(`${a.action} needs section_id`);
        if (a.action === 'delete') {
          ctx.label = 'delete section';
          return sectionSummary(await deleteSection(ctx, a.notebook_id, a.section_id));
        }
        ctx.label = a.name !== undefined ? 'rename section' : 'change section';
        return sectionSummary(await patchSection(ctx, a.notebook_id, a.section_id, { name: a.name, color: a.color }));
      },
    },
    {
      name: 'set_shelf_notebook',
      description: 'Put another notebook on a project’s shelf, or take it off (on: false). A project’s own notebooks are always on its shelf.',
      feature: NOTEBOOKS_FLAG,
      input: z.object({ project_id: z.string().min(1), notebook_id: z.string().min(1), on: z.boolean().default(true) }),
      run(ctx, a) {
        ctx.label = a.on ? 'put on shelf' : 'take off shelf';
        return putOnShelf(ctx, a.project_id, a.notebook_id, a.on);
      },
    },
  ],
};
