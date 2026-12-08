// Comments (D73, flag `comments`): a thread of dated comments in a to-do's dialog. Server: src/modules/comments.ts.
import { registerPanel } from '../../core/registry';
import { CommentsSection } from './Comments';
import './comments.css';

/** A to-do's card: it is on a list, and its board has a Done column (a plain list's has none). */
const isTodo = (card: { list_id?: string | null }, columns: { is_done?: boolean }[]) => !!card.list_id && columns.some((c) => c.is_done);

registerPanel('card', { id: 'comments', order: 14, feature: 'comments', render: ({ card, columns }) => (isTodo(card, columns) ? <CommentsSection taskId={card.id} /> : null) });
