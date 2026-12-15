// An item's tags (D82) in its dialog: its chips and a button that opens the tag editor, and the same
// editor from a plain list item's ⋯ menu. Each change shows on the item at once (`update`), so the
// chips under it follow; the editor sends it (POST /api/tags/set, type card).
import { useState } from 'preact/hooks';
import type { CardSectionProps } from '../../core/registry';
import { TagChip } from './Chips';
import { TagEditor } from './TagEditor';
import type { TagOnFile } from './store';

type ItemTagEditorProps = { card: { id: string; title: string; tags?: TagOnFile[] }; update: (fields: Record<string, unknown>) => void; onClose: () => void };

export function ItemTagEditor({ card, update, onClose }: ItemTagEditorProps) {
  return <TagEditor file={{ type: 'card', id: card.id, name: card.title }} initial={card.tags} onChange={(tags) => update({ tags })} onClose={onClose} />;
}

export function ItemTagsSection({ card, update }: CardSectionProps) {
  const [editing, setEditing] = useState(false);
  const tags: TagOnFile[] = card.tags ?? [];
  return (
    <section class="tags-header item-tags-section" aria-label="Tags">
      {tags.map((t) => (
        <TagChip key={t.id} tag={t} />
      ))}
      <button type="button" class="ghost small tags-header-edit" aria-label={tags.length ? 'Edit tags' : 'Add a tag'} onClick={() => setEditing(true)}>
        {tags.length ? '✎ Tags' : '+ Tag'}
      </button>
      {editing && <ItemTagEditor card={card} update={update} onClose={() => setEditing(false)} />}
    </section>
  );
}
