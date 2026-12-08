// Comments (docs/DECISIONS.md D73, D74): a to-do or a project card can have a thread of dated
// comments, beside its one note. Each kind has its own flag (`todo-comments`, `card-comments`).
// They live in a table of their own (comments.task_id), so nothing that reads cards ever sees
// them. They belong to the card: deleting it deletes them (one undo step). Oldest first; each
// comment's time is its `created`.

import { z } from 'zod';
import type { Ctx } from '../core/ctx';
import type { Entity } from '../core/entity';
import { bad } from '../core/errors';
import { requireFeature } from '../core/features';
import type { Module } from '../core/registry';
import { create } from '../core/store';

export const TODO_COMMENTS_FLAG = 'todo-comments';
export const CARD_COMMENTS_FLAG = 'card-comments';

/** The flag that covers comments on this card: a to-do's or a project card's. Refused for anything else. */
async function commentsFlagOf(ctx: Ctx, taskId: unknown): Promise<string> {
  const card = await ctx.db
    .prepare('SELECT t.project_id, l.kind AS list_kind FROM tasks t LEFT JOIN lists l ON l.id = t.list_id WHERE t.id = ? AND t.mode = ?')
    .bind(String(taskId), ctx.mode)
    .first<{ project_id: string | null; list_kind: string | null }>();
  if (card?.list_kind === 'todo') return TODO_COMMENTS_FLAG;
  if (card?.project_id) return CARD_COMMENTS_FLAG;
  throw bad('task_id: comments are only for to-dos and project cards');
}

export const commentsEntity: Entity = {
  name: 'comments',
  table: 'comments',
  singular: 'comment',
  desc: 'A comment on a to-do or a project card: one dated entry of its thread, oldest first. created is when it was written.',
  modeScoped: true,
  filters: ['task_id'],
  sort: 'created',
  fields: {
    task_id: { type: 'text', ref: 'tasks', cascade: true, required: true, desc: 'The to-do or project card it is on' },
    body: { type: 'markdown', required: true },
  },
  beforeCreate: async (ctx, row) => requireFeature(ctx, await commentsFlagOf(ctx, row.task_id)),
};

export const commentsModule: Module = {
  id: 'comments',
  description: 'Comments: a thread of dated comments on a to-do or a project card.',
  entities: [commentsEntity],
  features: [
    {
      id: TODO_COMMENTS_FLAG,
      label: 'Comments on to-dos',
      description: 'A to-do’s dialog has a Comments section: dated comments, oldest first, that you can add and delete. Off: the section is hidden and no comments can be added to to-dos (they are kept).',
      default: true,
    },
    {
      id: CARD_COMMENTS_FLAG,
      label: 'Comments on project cards',
      description: 'A project card’s dialog has a Comments section, like a to-do’s. Off: the section is hidden and no comments can be added to project cards (they are kept).',
      default: true,
    },
  ],
  tools: [
    {
      name: 'add_comment',
      description: 'Add a dated comment (Markdown) to a to-do or a project card, by its id. Comments are a thread beside its note; list them with list_items kind comments and task_id. Refused while that kind’s comments are turned off.',
      input: z.object({ task_id: z.string().describe('The to-do or project card id'), body: z.string().min(1) }),
      run: (ctx, a) => create(ctx, commentsEntity, { task_id: a.task_id, body: a.body }),
    },
  ],
};
