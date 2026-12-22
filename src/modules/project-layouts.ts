// Layouts for project pages to pick from (DECISIONS D93). Every project's page uses one of:
//   Standard       the page 'project' (always there)
//   a ready-made   the page 'projects-<its id>' (src/core/ready-layouts.ts, D94: always there, not renamed or deleted)
//   a named one    the page 'projects-<layout id>', listed in layout.project.layouts with who uses it
//   its own        the page 'project-<project id>' (D92)
// A layout is a page like any other (pills, grids, removed panels: src/modules/layout.ts), so changing
// one changes every project that uses it. Each call here is one undo step.
//   POST   /api/layout/project/use          { project, layout: 'standard' | 'own' | <layout id>, pills? }
//   POST   /api/layout/project/layouts      { id?, name, project?, pills? }   (project: starts from its page, and uses it; copy: false, from the app before v0.90.0: only `pills`)
//   PATCH  /api/layout/project/layouts/:id  { name }
//   DELETE /api/layout/project/layouts/:id  (its projects go back to Standard)
// `pills` is what the app shows while the page copied has none saved (the usual pills).

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import { bad } from '../core/errors';
import { requireFeature } from '../core/features';
import { newId } from '../core/ids';
import { readyLayout } from '../core/ready-layouts';
import type { Module } from '../core/registry';
import { setSettingWithUndo } from '../core/store';
import { cleanPills, isLayout, namedPage, ownPage, PROJECT_LAYOUTS, projectPage, readLayout, readProjectLayouts, type ProjectLayouts } from './layout';

const FLAG = 'project-pills';
export const STANDARD = 'standard';
export const OWN = 'own';
export const LAYOUTS_MAX = 12;
export const LAYOUT_NAME_MAX = 40;
const LAYOUT_ID = /^[a-z0-9]{4,20}$/;

const keysOf = (page: string) => ['', '.pills', '.grids'].map((part) => `layout.${page}${part}`);

async function clearPage(ctx: Ctx, page: string) {
  for (const key of keysOf(page)) await setSettingWithUndo(ctx, key, null);
}

/** Copy a page's pills and places. Without `places` only what was taken off the page comes along. */
async function copyPage(ctx: Ctx, from: string, to: string, shown: unknown, places = true) {
  const l = await readLayout(ctx, from);
  const pills = (places ? l.pills : null) ?? (shown != null ? cleanPills({ pills: shown }) : l.pills);
  if (!pills) throw bad('Give the pills it starts with');
  const [grid, pillsKey, grids] = keysOf(to);
  const kept = places ? l.grid : l.grid && { items: {}, removed: l.grid.removed };
  await setSettingWithUndo(ctx, grid, kept ? JSON.stringify(kept) : null);
  await setSettingWithUndo(ctx, pillsKey, JSON.stringify(pills));
  await setSettingWithUndo(ctx, grids, places && Object.keys(l.grids).length ? JSON.stringify(l.grids) : null);
}

const save = (ctx: Ctx, l: ProjectLayouts) => setSettingWithUndo(ctx, PROJECT_LAYOUTS, l.list.length || Object.keys(l.uses).length ? JSON.stringify(l) : null);

async function checkProject(ctx: Ctx, id: string) {
  if (!(await ctx.db.prepare('SELECT 1 FROM projects WHERE mode = ? AND id = ?').bind(ctx.mode, id).first())) throw bad('No such project');
}

function nameOf(raw: string): string {
  const name = raw.trim();
  if (!name || [...name].length > LAYOUT_NAME_MAX) throw bad(`A layout's name is 1 to ${LAYOUT_NAME_MAX} characters`);
  return name;
}

/** Choose the layout a project's page uses. Its own starts as a copy of the one it used; leaving its own drops it. */
export async function useLayout(ctx: Ctx, project: string, layout: string, pills?: unknown) {
  await checkProject(ctx, project);
  const all = await readProjectLayouts(ctx);
  if (layout !== STANDARD && layout !== OWN && !isLayout(all.list, layout)) throw bad(`No layout with id ${layout}`);
  const at = await projectPage(ctx, project);
  if (layout === OWN) {
    if (at !== ownPage(project)) await copyPage(ctx, at, ownPage(project), pills);
  } else if (at === ownPage(project)) await clearPage(ctx, at);
  const { [project]: _before, ...uses } = all.uses;
  await save(ctx, { ...all, uses: layout === STANDARD || layout === OWN ? uses : { ...uses, [project]: layout } });
  return readLayout(ctx, await projectPage(ctx, project));
}

/** Make a layout. With a project it starts from that project's page, and the project uses it. */
export async function createLayout(ctx: Ctx, b: { id?: string; name: string; project?: string; pills?: unknown; copy?: boolean }) {
  const all = await readProjectLayouts(ctx);
  if (all.list.length >= LAYOUTS_MAX) throw bad(`At most ${LAYOUTS_MAX} layouts`);
  const id = b.id ?? newId();
  if (!LAYOUT_ID.test(id) || readyLayout(id) || all.list.some((l) => l.id === id)) throw bad('Not a new layout id');
  const layout = { id, name: nameOf(b.name) };
  if (b.project) await checkProject(ctx, b.project);
  await copyPage(ctx, b.project ? await projectPage(ctx, b.project) : 'project', namedPage(id), b.pills, b.copy !== false);
  await save(ctx, { ...all, list: [...all.list, layout] });
  if (b.project) await useLayout(ctx, b.project, id);
  return layout;
}

async function found(ctx: Ctx, id: string) {
  const all = await readProjectLayouts(ctx);
  if (readyLayout(id)) throw bad('A ready-made layout cannot be renamed or deleted');
  if (!all.list.some((l) => l.id === id)) throw bad(`No layout with id ${id}`);
  return all;
}

export async function renameLayout(ctx: Ctx, id: string, raw: string) {
  const all = await found(ctx, id);
  const name = nameOf(raw);
  await save(ctx, { ...all, list: all.list.map((l) => (l.id === id ? { ...l, name } : l)) });
  return { id, name };
}

export async function deleteLayout(ctx: Ctx, id: string) {
  const all = await found(ctx, id);
  await clearPage(ctx, namedPage(id));
  await save(ctx, { list: all.list.filter((l) => l.id !== id), uses: Object.fromEntries(Object.entries(all.uses).filter(([, used]) => used !== id)) });
  return { id, deleted: true };
}

const pillsIn = z.array(z.unknown()).nullable().optional();

export const projectLayoutsModule: Module = {
  id: 'project-layouts',
  description: 'Layouts for project pages: Standard, the ones the owner makes, or a project’s own.',
  routes(api) {
    api.post('/layout/project/use', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, FLAG);
      const b = z.object({ project: z.string(), layout: z.string(), pills: pillsIn }).parse(await c.req.json());
      ctx.label = 'change the project’s layout';
      return c.json(await useLayout(ctx, b.project, b.layout, b.pills));
    });
    // The app before v0.89.0, which may still be open: its own pills, or Standard.
    api.post('/layout/project/own', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, FLAG);
      const b = z.object({ project: z.string(), own: z.boolean(), pills: pillsIn }).parse(await c.req.json());
      ctx.label = 'change the project’s layout';
      return c.json(await useLayout(ctx, b.project, b.own ? OWN : STANDARD, b.pills));
    });
    api.post('/layout/project/layouts', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, FLAG);
      const b = z.object({ id: z.string().optional(), name: z.string(), project: z.string().optional(), pills: pillsIn, copy: z.boolean().optional() }).parse(await c.req.json());
      ctx.label = 'make a layout';
      return c.json(await createLayout(ctx, b));
    });
    api.patch('/layout/project/layouts/:id', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, FLAG);
      const b = z.object({ name: z.string() }).parse(await c.req.json());
      ctx.label = 'rename a layout';
      return c.json(await renameLayout(ctx, c.req.param('id'), b.name));
    });
    api.delete('/layout/project/layouts/:id', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, FLAG);
      ctx.label = 'delete a layout';
      return c.json(await deleteLayout(ctx, c.req.param('id')));
    });
  },
  tools: [
    {
      name: 'project_layouts',
      description:
        'The layouts project pages pick from: "standard" (always there, used by every project that has not picked), ready-made ones, ones the owner made, or a project’s "own". ' +
        'action use: project uses layout (an id from ready_made or layouts of get_today_pills page "project", "standard", or "own", which starts as a copy of the one it used; leaving "own" drops it). ' +
        'create: a new one called name, a copy of project’s page (which then uses it) or of Standard. rename: layout gets name. delete: layout goes and its projects use Standard. ' +
        'Ready-made ones cannot be renamed or deleted. Change what is in a layout with set_today_pills (page "project", layout). Can be undone.',
      feature: FLAG,
      input: z.object({
        action: z.enum(['use', 'create', 'rename', 'delete']),
        layout: z.string().optional(),
        project: z.string().optional(),
        name: z.string().optional(),
        pills: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string().nullable().optional(), panels: z.array(z.string()) })).optional().describe('The first pills, needed only when the page copied has none saved.'),
      }),
      run: async (ctx, a) => {
        const need = (v: string | undefined, what: string) => {
          if (!v) throw bad(`Give ${what}`);
          return v;
        };
        ctx.label = `${a.action === 'use' ? 'choose' : a.action} a project layout`;
        if (a.action === 'use') {
          const { pills } = await useLayout(ctx, need(a.project, 'project'), need(a.layout, 'layout'), a.pills);
          return { project: a.project, layout: a.layout, pills };
        }
        if (a.action === 'create') return createLayout(ctx, { name: need(a.name, 'name'), project: a.project, pills: a.pills });
        if (a.action === 'rename') return renameLayout(ctx, need(a.layout, 'layout'), need(a.name, 'name'));
        return deleteLayout(ctx, need(a.layout, 'layout'));
      },
    },
  ],
  // A project deleted takes its own pills and its choice with it, in the same undo step.
  async beforeDelete(ctx, e, row) {
    if (e.table !== 'projects') return;
    const id = String(row.id);
    await clearPage(ctx, ownPage(id));
    const all = await readProjectLayouts(ctx);
    if (!all.uses[id]) return;
    const { [id]: _gone, ...uses } = all.uses;
    await save(ctx, { ...all, uses });
  },
};
