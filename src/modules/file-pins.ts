// Pinned files (DECISIONS D101): any file of a profile can be pinned, so it shows first in Files.
// One row per pinned file, by the kind of row the file is and its id, so a new kind of file can be
// pinned without changes here. The Files listing gets each file's `pinned` through `fileAddons`,
// and lists the pinned ones on their own (src/modules/files.ts). Everything goes through the
// store, so Undo covers it; deleting a file removes its pin in the same step.

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import type { Entity } from '../core/entity';
import { bad, notFound } from '../core/errors';
import { requireFeature } from '../core/features';
import { rowKindOf, type FileAddon } from '../core/files';
import { entity, type Module } from '../core/registry';
import { create, getRaw, list, remove } from '../core/store';
import { fileSources, FLAG as FILES_FLAG } from './files';
import { PROJECT_NOTES } from './tags';

export const filePinsEntity: Entity = {
  name: 'file_pins',
  table: 'file_pins',
  singular: 'pin on a file',
  desc: 'A pinned file (managed by the file-pins module: use pin_file).',
  modeScoped: true,
  internal: true,
  filters: ['kind', 'target_id'],
  fields: {
    kind: { type: 'text', required: true, desc: 'The kind of row the file is: lists, whiteboards, drawings, resources or project-notes' },
    target_id: { type: 'text', required: true },
  },
};

const pinsOf = (ctx: Ctx, kind: string, id: string) => list(ctx, filePinsEntity, { where: { kind, target_id: id }, limit: 100 });

/** Pin a file or unpin it. Pinning a pinned file changes nothing. One undo step. */
export async function pinFile(ctx: Ctx, type: string, id: string, pinned: boolean) {
  const source = fileSources().find((s) => s.type === type);
  if (!source) throw bad(`Cannot pin "${type}". Types: ${fileSources().map((s) => s.type).join(', ')}`);
  const kind = rowKindOf(source);
  // A project's notes are the project's (their id is the project's).
  const e = entity(kind === PROJECT_NOTES ? 'projects' : kind);
  const row = await getRaw(ctx, e, id);
  if (!row || row.mode !== ctx.mode) throw notFound(source.label.toLowerCase(), id);
  const pins = await pinsOf(ctx, kind, id);
  if (pinned && !pins.length) await create(ctx, filePinsEntity, { kind, target_id: id });
  if (!pinned) for (const p of pins) await remove(ctx, filePinsEntity, p.id);
  return { type, id, pinned };
}

const pinsAddon: FileAddon = {
  id: 'pins',
  async decorate(ctx, files, keyOf) {
    const r = await ctx.db.prepare('SELECT kind, target_id FROM file_pins WHERE mode = ?').bind(ctx.mode).all<{ kind: string; target_id: string }>();
    const pinned = new Set(r.results.map((p) => `${p.kind}:${p.target_id}`));
    if (pinned.size) for (const f of files) if (pinned.has(keyOf(f))) f.pinned = true;
  },
};

const pinBody = z.object({
  type: z.string().min(1).describe('The file’s type as list_files gives it (note, todo, list, whiteboard, drawing, link, project-note)'),
  id: z.string().min(1),
  pinned: z.boolean().default(true).describe('false takes the pin off'),
});

export const filePinsModule: Module = {
  id: 'file-pins',
  description: 'Pinned files: any file can be pinned, to show first in Files.',
  entities: [filePinsEntity],
  fileAddons: [pinsAddon],
  async beforeDelete(ctx, e, row) {
    const kind = e.name === 'projects' ? PROJECT_NOTES : e.name;
    if (!fileSources().some((s) => rowKindOf(s) === kind)) return;
    for (const p of await pinsOf(ctx, kind, row.id)) await remove(ctx, filePinsEntity, p.id);
  },
  routes(api) {
    api.post('/files/pin', async (c) => {
      const ctx = c.get('ctx');
      await requireFeature(ctx, FILES_FLAG);
      const b = pinBody.parse(await c.req.json());
      ctx.label = b.pinned ? 'pin' : 'unpin';
      return c.json(await pinFile(ctx, b.type, b.id, b.pinned));
    });
  },
  tools: [
    {
      name: 'pin_file',
      description: 'Pin a file, or unpin it (pinned false). Pinned files show first in Files: all of them at the top level, and each in its own folder. Folders and notebooks cannot be pinned.',
      feature: FILES_FLAG,
      input: pinBody,
      run: (ctx, a) => pinFile(ctx, a.type, a.id, a.pinned),
    },
  ],
};
