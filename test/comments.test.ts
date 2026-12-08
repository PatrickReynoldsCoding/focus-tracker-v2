// Comments (D73): a thread of dated comments on a to-do, in a table of their own.
import { describe, expect, it } from 'vitest';
import { call, tool, toolError } from './helpers';

let n = 0;
async function fresh() {
  const m = await call('POST', '/modes', { label: `Comments ${++n} ${Math.random().toString(36).slice(2, 6)}` });
  return { mode: m.id as string };
}
const commentsOn = (mode: string, taskId: string) => call('GET', `/comments?task_id=${taskId}`, undefined, { mode });

describe('comments', () => {
  it('are kept on a to-do, oldest first, each with its time', async () => {
    const { mode } = await fresh();
    const todo = await call('POST', '/todos', { title: 'Call the bank' }, { mode });
    await call('POST', '/comments', { task_id: todo.id, body: 'Rang, on hold' }, { mode });
    await call('POST', '/comments', { task_id: todo.id, body: 'Call back **Monday**' }, { mode });
    const thread = await commentsOn(mode, todo.id);
    expect(thread.map((c: any) => c.body)).toEqual(['Rang, on hold', 'Call back **Monday**']);
    expect(thread[0].created).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d/);
    expect((await call('GET', `/todos/${todo.id}`, undefined, { mode })).note).toBeNull(); // the note is untouched
  });

  it('are refused on a project card', async () => {
    const { mode } = await fresh();
    const project = await call('POST', '/projects', { name: 'House' }, { mode });
    const card = await call('POST', '/tasks', { title: 'Paint', project_id: project.id }, { mode });
    const res = await call('POST', '/comments', { task_id: card.id, body: 'Blue?' }, { mode, expect: 400 });
    expect(res.error).toMatch(/only for to-dos/);
  });

  it('can be deleted; deleting the to-do deletes them and undo brings them back', async () => {
    const { mode } = await fresh();
    const todo = await call('POST', '/todos', { title: 'Plan the launch' }, { mode });
    const first = await call('POST', '/comments', { task_id: todo.id, body: 'One' }, { mode });
    await call('POST', '/comments', { task_id: todo.id, body: 'Two' }, { mode });
    await call('DELETE', `/comments/${first.id}`, undefined, { mode });
    expect((await commentsOn(mode, todo.id)).map((c: any) => c.body)).toEqual(['Two']);
    await call('DELETE', `/todos/${todo.id}`, undefined, { mode });
    expect(await call('GET', '/comments', undefined, { mode })).toEqual([]);
    await call('POST', '/undo', undefined, { mode });
    expect((await commentsOn(mode, todo.id)).map((c: any) => c.body)).toEqual(['Two']);
  });

  it('Claude adds them with add_comment, and not while the flag is off', async () => {
    const { mode } = await fresh();
    const todo = await call('POST', '/todos', { title: 'Renew passport' }, { mode });
    await tool('add_comment', { task_id: todo.id, body: 'Photo booked', mode });
    expect((await commentsOn(mode, todo.id)).map((c: any) => c.body)).toEqual(['Photo booked']);
    await call('PUT', '/features/comments', { enabled: false }, { mode });
    expect(await toolError('add_comment', { task_id: todo.id, body: 'More', mode })).toMatch(/comments|turned off|Unknown tool/i);
    await call('GET', `/comments?task_id=${todo.id}`, undefined, { mode, expect: 404 });
  });
});
