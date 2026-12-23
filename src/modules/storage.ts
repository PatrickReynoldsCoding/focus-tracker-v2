// Storage (DECISIONS D103): how much room the tracker's database takes, and what takes it.
//
//   GET /storage             the size of the whole database. D1 gives it with the answer to any query, so
//                            this reads no rows: Settings asks for it each time it opens.
//   GET /storage/breakdown   the size of what is stored, by profile and kind, and each profile's biggest
//                            files and projects. It reads every row once, so only the pop-out asks for it.
//
// Both are about the whole tracker, not one profile, so these queries do not filter on ctx.mode.
// D1 has no size per table: the breakdown adds up the bytes of the values in each row, and `overhead` is
// the rest of the database (indexes, row headers, free space).

import type { Ctx } from '../core/ctx';
import type { Module } from '../core/registry';

/** What Cloudflare's free plan allows for one database. */
export const FREE_PLAN_BYTES = 500_000_000;
/** How many of the biggest files and projects each profile gets. */
export const BIGGEST = 8;

/** The kinds the breakdown shows, and the tables of each. A test checks that every table is in one. */
export const STORAGE_KINDS: { id: string; label: string; hint?: string; tables: string[] }[] = [
  { id: 'ink', label: 'Drawings and notebook ink', hint: 'Pen strokes, stickers and photos on pages', tables: ['page_layers', 'drawings'] },
  { id: 'whiteboards', label: 'Whiteboards', tables: ['whiteboard_scenes', 'whiteboards'] },
  { id: 'notes', label: 'Notes', tables: ['notes'] },
  { id: 'boards', label: 'Projects, to-dos and lists', tables: ['projects', 'categories', 'backlog', 'lists', 'columns', 'tasks', 'subtasks', 'comments', 'focus_queue'] },
  { id: 'resources', label: 'Resources and links', tables: ['resources', 'resource_groups', 'links'] },
  { id: 'habits', label: 'Habits and their history', tables: ['habits', 'habit_log'] },
  { id: 'sessions', label: 'Work sessions', tables: ['log', 'skips'] },
  { id: 'reminders', label: 'Reminders and notifications', tables: ['reminders', 'notifications'] },
  { id: 'stickies', label: 'Sticky notes', tables: ['stickies'] },
  { id: 'files', label: 'Folders, notebooks and tags', tables: ['folders', 'notebook_shelves', 'notebook_stacks', 'file_pins', 'tags', 'tag_links'] },
  { id: 'settings', label: 'Settings and layouts', tables: ['settings', 'modes', 'deleted_modes', 'api_tokens', 'd1_migrations'] },
  { id: 'undo', label: 'Undo history', hint: 'Clears itself after 14 days', tables: ['undo'] },
];
const OTHER = { id: 'other', label: 'Other', hint: undefined };

const kindOf = (table: string) => STORAGE_KINDS.find((k) => k.tables.includes(table)) ?? OTHER;
const quoted = (name: string) => `"${name.replace(/"/g, '""')}"`;
const bytesOf = (column: string) => `COALESCE(length(CAST(${column} AS BLOB)), 0)`;

/** The size of the whole database. */
export async function storageTotal(ctx: Ctx): Promise<{ used: number; limit: number }> {
  const { meta } = await ctx.db.prepare('SELECT 1').run();
  return { used: meta.size_after, limit: FREE_PLAN_BYTES };
}

/** Every table with its columns, from the database itself, so a new table is counted without a change here. */
async function tables(ctx: Ctx): Promise<{ name: string; columns: string[] }[]> {
  const { results } = await ctx.db
    .prepare(
      `SELECT m.name AS name, json_group_array(c.name) AS columns
       FROM sqlite_master m JOIN pragma_table_info(m.name) c
       WHERE m.type = 'table' AND m.name NOT LIKE '\\_cf%' ESCAPE '\\' AND m.name NOT LIKE 'sqlite%'
       GROUP BY m.name`,
    )
    .all<{ name: string; columns: string }>();
  return results.map((t) => ({ name: t.name, columns: JSON.parse(t.columns) as string[] }));
}

export interface BigItem {
  mode: string;
  /** note, list, todo, whiteboard, drawing, resource or project (a project's own notes and cards). */
  type: string;
  id: string;
  name: string;
  /** The folder or notebook it is in. */
  folder: string | null;
  bytes: number;
}

// A file's own row is tiny; its size is its text, cards, ink, drawing and picture, added up by file.
// D1 allows five parts in a UNION.
const BIGGEST_SQL = `
WITH parts (mode, kind, id, bytes) AS (
  SELECT mode, file_type, file_id, ${bytesOf('data')} FROM page_layers
  UNION ALL SELECT mode, 'whiteboards', id, ${bytesOf('scene')} FROM whiteboard_scenes
  UNION ALL SELECT mode, 'whiteboards', id, ${bytesOf('thumbnail')} FROM whiteboards
  UNION ALL SELECT mode, CASE WHEN list_id IS NULL THEN 'projects' ELSE 'lists' END, COALESCE(list_id, project_id), ${bytesOf('body')} FROM notes
  UNION ALL SELECT mode, CASE WHEN list_id IS NULL THEN 'projects' ELSE 'lists' END, COALESCE(list_id, project_id), ${bytesOf('title')} + ${bytesOf('note')} FROM tasks
),
sums AS (SELECT mode, kind, id, SUM(bytes) AS bytes FROM parts WHERE id IS NOT NULL GROUP BY mode, kind, id),
ranked AS (SELECT *, row_number() OVER (PARTITION BY mode ORDER BY bytes DESC, id) AS place FROM sums WHERE bytes > 0)
SELECT r.mode, r.id, r.bytes, f.name AS folder,
       CASE r.kind WHEN 'lists' THEN l.kind WHEN 'whiteboards' THEN 'whiteboard' WHEN 'drawings' THEN 'drawing' WHEN 'resources' THEN 'resource' ELSE 'project' END AS type,
       COALESCE(l.name, w.name, d.name, s.title, p.name) AS name
FROM ranked r
LEFT JOIN lists l ON r.kind = 'lists' AND l.id = r.id
LEFT JOIN whiteboards w ON r.kind = 'whiteboards' AND w.id = r.id
LEFT JOIN drawings d ON r.kind = 'drawings' AND d.id = r.id
LEFT JOIN resources s ON r.kind = 'resources' AND s.id = r.id
LEFT JOIN projects p ON r.kind = 'projects' AND p.id = r.id
LEFT JOIN folders f ON f.id = COALESCE(l.folder_id, w.folder_id, d.folder_id, s.folder_id)
WHERE r.place <= ${BIGGEST} AND COALESCE(l.name, w.name, d.name, s.title, p.name) IS NOT NULL
ORDER BY r.bytes DESC, r.id`;

export interface StorageProfile {
  /** The profile's id; '' for what belongs to every profile. */
  id: string;
  label: string;
  color: string | null;
  /** Deleted, but can still be restored (so its rows are still there). */
  deleted: boolean;
  bytes: number;
  kinds: { id: string; label: string; hint?: string; bytes: number }[];
}

export async function storageBreakdown(ctx: Ctx) {
  const all = await tables(ctx);
  const answers = await ctx.db.batch<Record<string, unknown>>([
    ctx.db.prepare('SELECT id, label, color FROM modes ORDER BY ord, id'),
    ctx.db.prepare('SELECT id, row FROM deleted_modes ORDER BY deleted_at'),
    ctx.db.prepare(BIGGEST_SQL),
    ...all.map((t) => {
      const mode = t.columns.includes('mode') ? 'mode' : "''";
      return ctx.db.prepare(`SELECT ${mode} AS mode, SUM(${t.columns.map((c) => bytesOf(quoted(c))).join(' + ')}) AS bytes FROM ${quoted(t.name)} GROUP BY 1`);
    }),
  ]);
  const [modes, deleted, biggest, ...sizes] = answers;

  const profile = (id: string, label: unknown, color: unknown, gone = false): StorageProfile => ({ id, label: String(label), color: (color as string | null) ?? null, deleted: gone, bytes: 0, kinds: [] });
  const shared = profile('', 'Every profile', null);
  const profiles = [
    ...modes.results.map((m) => profile(String(m.id), m.label, m.color)),
    ...deleted.results.map((d) => {
      const row = JSON.parse(String(d.row)) as Record<string, unknown>;
      return profile(String(d.id), row.label, row.color, true);
    }),
    shared,
  ];
  let content = 0;
  sizes.forEach((answer, i) => {
    const { id, label, hint } = kindOf(all[i].name);
    for (const r of answer.results) {
      const bytes = Number(r.bytes);
      if (!bytes) continue;
      const p = profiles.find((x) => x.id === r.mode) ?? shared;
      let kind = p.kinds.find((k) => k.id === id);
      if (!kind) p.kinds.push((kind = { id, label, hint, bytes: 0 }));
      kind.bytes += bytes;
      p.bytes += bytes;
      content += bytes;
    }
  });
  for (const p of profiles) p.kinds.sort((a, b) => b.bytes - a.bytes);

  const used = modes.meta.size_after;
  return { used, limit: FREE_PLAN_BYTES, overhead: Math.max(0, used - content), profiles, biggest: biggest.results as unknown as BigItem[] };
}

export const storageModule: Module = {
  id: 'storage',
  description: 'How much room the database takes, by profile, kind and biggest files (read-only).',
  routes(api) {
    api.get('/storage', async (c) => c.json(await storageTotal(c.get('ctx'))));
    api.get('/storage/breakdown', async (c) => c.json(await storageBreakdown(c.get('ctx'))));
  },
};
