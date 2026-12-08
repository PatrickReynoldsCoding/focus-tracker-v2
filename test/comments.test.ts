// Comments (D73, D74): a thread of dated comments on a to-do or a project card, in a table of their own.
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

  it('are kept on a project card too, and refused on a plain list item', async () => {
    const { mode } = await fresh();
    const project = await call('POST', '/projects', { name: 'House' }, { mode });
    const card = await call('POST', '/tasks', { title: 'Paint', project_id: project.id }, { mode });
    await call('POST', '/comments', { task_id: card.id, body: 'Blue?' }, { mode });
    expect((await commentsOn(mode, card.id)).map((c: any) => c.body)).toEqual(['Blue?']);
    const groceries = await call('POST', '/lists', { name: 'Groceries', kind: 'list' }, { mode });
    const item = await call('POST', '/tasks', { title: 'Milk', list_id: groceries.id }, { mode });
    const res = await call('POST', '/comments', { task_id: item.id, body: 'Oat' }, { mode, expect: 400 });
    expect(res.error).toMatch(/only for to-dos and project cards/);
  });

  it('each kind has its own flag', async () => {
    const { mode } = await fresh();
    const todo = await call('POST', '/todos', { title: 'Renew passport' }, { mode });
    const project = await call('POST', '/projects', { name: 'House' }, { mode });
    const card = await call('POST', '/tasks', { title: 'Paint', project_id: project.id }, { mode });
    await call('PUT', '/features/card-comments', { enabled: false }, { mode });
    expect((await call('POST', '/comments', { task_id: card.id, body: 'No' }, { mode, expect: 400 })).error).toMatch(/card-comments.*turned off/);
    await call('POST', '/comments', { task_id: todo.id, body: 'Yes' }, { mode });
    await call('PUT', '/features/card-comments', { enabled: true }, { mode });
    await call('PUT', '/features/todo-comments', { enabled: false }, { mode });
    expect(await toolError('add_comment', { task_id: todo.id, body: 'No', mode })).toMatch(/todo-comments.*turned off/);
    await tool('add_comment', { task_id: card.id, body: 'Yes', mode });
    expect((await commentsOn(mode, todo.id)).map((c: any) => c.body)).toEqual(['Yes']); // kept while off
    expect((await commentsOn(mode, card.id)).map((c: any) => c.body)).toEqual(['Yes']);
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

  it('Claude adds them with add_comment', async () => {
    const { mode } = await fresh();
    const todo = await call('POST', '/todos', { title: 'Renew passport' }, { mode });
    await tool('add_comment', { task_id: todo.id, body: 'Photo booked', mode });
    expect((await commentsOn(mode, todo.id)).map((c: any) => c.body)).toEqual(['Photo booked']);
  });
});
