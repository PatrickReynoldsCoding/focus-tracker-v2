// Acceptance criteria are gone: migration 0037 turns each project's criteria into a to-do list
// "Acceptance criteria" on its page, a ticked one in Done, and drops the table.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { statements } from '../src/core/migrate';
import { call } from './helpers';
import migration from '../migrations/0037_criteria_to_todos.sql';

describe('migration 0037', () => {
  it('turns acceptance criteria into a to-do list on each project, keeping ticks, order and ids', async () => {
    const T = '2026-11-01T09:00:00.000Z';
    const M = 'personal';
    // The criteria table as it was before 0037 (0001_init.sql).
    await env.DB.prepare(
      'CREATE TABLE criteria (id TEXT PRIMARY KEY, mode TEXT NOT NULL, project_id TEXT NOT NULL, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, ord REAL NOT NULL DEFAULT 0, created TEXT NOT NULL, updated_at TEXT NOT NULL)',
    ).run();
    const criterion = (id: string, project: string, text: string, done: number, ord: number) =>
      env.DB.prepare('INSERT INTO criteria (id, mode, project_id, text, done, ord, created, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, M, project, text, done, ord, T, `2026-11-0${ord + 1}T10:00:00.000Z`);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO projects (id, mode, name, status, ord, created, updated_at) VALUES ('ac-p1', ?, 'Has criteria', 'active', 1, ?, ?), ('ac-p2', ?, 'None', 'active', 2, ?, ?)").bind(M, T, T, M, T, T),
      criterion('ac-c2', 'ac-p1', 'CI gating', 0, 2),
      criterion('ac-c1', 'ac-p1', 'Tests reviewed', 1, 1),
      criterion('ac-c3', 'ac-p1', 'No weird answers', 0, 3),
      criterion('ac-gone', 'ac-missing', 'Of a deleted project', 0, 1),
    ]);
    await env.DB.batch(statements(migration).map((s) => env.DB.prepare(s)));

    expect(await env.DB.prepare("SELECT name FROM sqlite_master WHERE name = 'criteria'").first()).toBeNull();
    const full = await call('GET', '/projects/ac-p1/full');
    expect(full.criteria).toBeUndefined();
    const lists = full.lists.filter((l: any) => l.name === 'Acceptance criteria');
    expect(lists.map((l: any) => [l.kind, l.project_id])).toEqual([['todo', 'ac-p1']]);
    const board = await call('GET', `/boards/list/${lists[0].id}`);
    expect(board.map((c: any) => [c.name, c.is_done])).toEqual([['General', false], ['Done', true]]);
    expect(board[0].cards.map((c: any) => [c.id, c.title, c.done])).toEqual([['ac-c2', 'CI gating', null], ['ac-c3', 'No weird answers', null]]);
    expect(board[1].cards.map((c: any) => [c.id, c.title, c.done, c.from_column_id])).toEqual([['ac-c1', 'Tests reviewed', '2026-11-02', board[0].id]]);
    // In the project's folder; a project without criteria gets nothing.
    expect(lists[0].folder_id).toBe((await env.DB.prepare("SELECT id FROM folders WHERE project_id = 'ac-p1'").first<{ id: string }>())!.id);
    expect((await call('GET', '/projects/ac-p2/full')).lists).toEqual([]);
    expect(await env.DB.prepare("SELECT id FROM tasks WHERE id = 'ac-gone'").first()).toBeNull();
  });
});
