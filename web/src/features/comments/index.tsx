// Comments (D73, D74; flags `todo-comments`, `card-comments`): a thread of dated comments in a
// to-do's or a project card's dialog. Server: src/modules/comments.ts.
import { useFlag } from '../../core/features';
import { registerPanel } from '../../core/registry';
import { CommentsSection } from './Comments';
import './comments.css';

type CardKind = { list_id?: string | null; project_id?: string | null };

/** The flag that covers comments on this card, or null for a card that has none (a plain list's item). */
function commentsFlagOf(card: CardKind, columns: { is_done?: boolean }[]): string | null {
  const isTodo = !!card.list_id && columns.some((c) => c.is_done);
  if (isTodo) return 'todo-comments';
  return card.project_id ? 'card-comments' : null;
}

function CommentsIfOn({ flag, taskId }: { flag: string; taskId: string }) {
  return useFlag(flag) ? <CommentsSection taskId={taskId} /> : null;
}

registerPanel('card', {
  id: 'comments',
  order: 14,
  render: ({ card, columns }) => {
    const flag = commentsFlagOf(card, columns);
    return flag ? <CommentsIfOn flag={flag} taskId={card.id} /> : null;
  },
});
