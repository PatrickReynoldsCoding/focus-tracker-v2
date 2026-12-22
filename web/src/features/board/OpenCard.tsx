// A card opened away from its board (the Today list, the focus queue, Plan my week): it loads itself and its
// columns, then shows the same card dialog.
import { useEffect } from 'preact/hooks';
import { useData } from '../../core/ui';
import { CardDialog } from './CardDialog';
import type { Card, Column } from './model';

/** The address of the columns of the board a card is on. */
export const columnsOf = (card: { project_id?: string | null; list_id?: string | null }) => `/columns?${card.project_id ? `project_id=${card.project_id}` : `list_id=${card.list_id}`}`;

export function OpenCard({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: card, error, setData } = useData<Card>(`/tasks/${id}`);
  const { data: columns } = useData<Column[]>(card ? columnsOf(card) : null);
  useEffect(() => {
    if (error) onClose();
  }, [error]);
  if (!card || !columns) return null;
  return <CardDialog card={card} columns={columns} onClose={onClose} onChange={(p) => (p === null ? onClose() : setData((c) => ({ ...c, ...p })))} />;
}
