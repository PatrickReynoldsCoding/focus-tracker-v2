// Comments (docs/DECISIONS.md D73, flag `comments`): a to-do can have a thread of dated comments,
// beside its one note. They live in a table of their own (comments.task_id), so nothing that reads
// cards ever sees them. They belong to the to-do: deleting it deletes them (one undo step). Oldest
// first; each comment's time is its `created`.

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import type { Entity, Row } from '../core/entity';
import { bad } from '../core/errors';
import type { Module } from '../core/registry';
import { create, list } from '../core/store';

export const COMMENTS_FLAG = 'comments';

async function refuseUnlessTodo(ctx: Ctx, taskId: unknown): Promise<void> {
  const todoList = await ctx.db
    .prepare("SELECT l.kind FROM tasks t JOIN lists l ON l.id = t.list_id WHERE t.id = ? AND t.mode = ? AND l.kind = 'todo'")
    .bind(String(taskId), ctx.mode)
    .first();
  if (!todoList) throw bad('task_id: comments are only for to-dos');
}

export const commentsEntity: Entity = {
  name: 'comments',
  table: 'comments',
  singular: 'comment',
  desc: 'A comment on a to-do: one dated entry of its thread, oldest first. created is when it was written.',
  modeScoped: true,
  filters: ['task_id'],
  sort: 'created',
  feature: COMMENTS_FLAG,
  fields: {
    task_id: { type: 'text', ref: 'tasks', cascade: true, required: true, desc: 'The to-do it is on' },
    body: { type: 'markdown', required: true },
  },
  beforeCreate: (ctx, row) => refuseUnlessTodo(ctx, row.task_id),
};

/** A to-do's comments, oldest first. */
export function commentsOf(ctx: Ctx, taskId: string): Promise<Row[]> {
  return list(ctx, commentsEntity, { where: { task_id: taskId }, limit: 500 });
}

export const commentsModule: Module = {
  id: 'comments',
  description: 'Comments: a thread of dated comments on a to-do.',
  entities: [commentsEntity],
  features: [
    {
      id: COMMENTS_FLAG,
      label: 'Comments on to-dos',
      description: 'A to-do’s dialog has a Comments section: dated comments, oldest first, that you can add and delete. Off: the section is hidden and Claude cannot add them (they are kept).',
      default: true,
    },
  ],
  tools: [
    {
      name: 'add_comment',
      description: 'Add a dated comment (Markdown) to a to-do, by its id. Comments are a thread beside the to-do’s note; list them with list_items kind comments and task_id.',
      feature: COMMENTS_FLAG,
      input: z.object({ task_id: z.string().describe('The to-do id'), body: z.string().min(1) }),
      run: (ctx, a) => create(ctx, commentsEntity, { task_id: a.task_id, body: a.body }),
    },
  ],
};
