// Drawings (DECISIONS D99, flag `notebooks`): a notebook page to draw on, one big page across both
// sides of the open book. The row is only its name and place; the ink, sticky notes and photos are
// its page layer (page-layers.ts), as for every other page.

import type { Ctx } from '../core/ctx';
import type { Entity } from '../core/entity';
import type { FileItem } from '../core/files';
import type { Module } from '../core/registry';
import { NOTEBOOKS_FLAG } from './notebooks';

export const drawingsEntity: Entity = {
  name: 'drawings',
  table: 'drawings',
  singular: 'drawing',
  desc: 'Drawings: full-spread pages of notebooks, to draw on. Only the name and place are here; get_notebook says how much is drawn on each.',
  modeScoped: true,
  orderGroup: [],
  filters: ['project_id', 'folder_id'],
  feature: NOTEBOOKS_FLAG,
  fields: {
    name: { type: 'text', required: true },
    project_id: { type: 'text', ref: 'projects', desc: 'The project whose folder it is in' },
    folder_id: { type: 'text', ref: 'folders', desc: 'The notebook it is a page of (or the Files folder it was moved to)' },
  },
};

/** Drawings as files (the Files tab); last changed counts what is drawn. */
async function drawingFiles(ctx: Ctx, like: string | null): Promise<FileItem[]> {
  const rows = await ctx.db
    .prepare(
      `SELECT d.id, d.name, d.folder_id, d.project_id, d.created, MAX(d.updated_at, COALESCE(l.updated_at, '')) AS updated_at
       FROM drawings d LEFT JOIN page_layers l ON l.mode = d.mode AND l.file_type = 'drawings' AND l.file_id = d.id
       WHERE d.mode = ?1${like ? ` AND d.name LIKE ?2 ESCAPE '\\'` : ''} LIMIT 2000`,
    )
    .bind(...(like ? [ctx.mode, like] : [ctx.mode]))
    .all<{ id: string; name: string; folder_id: string | null; project_id: string | null; created: string; updated_at: string }>();
  return rows.results.map((r) => ({ type: 'drawing', ...r, show_today: false }));
}

export const drawingsModule: Module = {
  id: 'drawings',
  description: 'Drawings: full-spread notebook pages to draw on.',
  entities: [drawingsEntity],
  files: [{ type: 'drawing', group: 'drawings', label: 'Drawing', entity: 'drawings', feature: NOTEBOOKS_FLAG, list: drawingFiles }],
};
