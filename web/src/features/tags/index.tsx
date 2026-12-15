// Tags (DECISIONS D43, flag tags): free labels on any file. Chips on Files' cards and rows and in
// Add file, a Tags filter row on Files, a tag editor in a file's ⋯ menu and on its own page,
// Manage tags (from the filter row and Settings). It plugs in through registerFileAddon
// (core/registry); the server side is src/modules/tags.ts. Items of lists, to-dos and projects take
// tags too (D82): chips under them, a section of their dialog, a line in their ⋯ menu.
import { useState } from 'preact/hooks';
import { registerCardMenuItem, registerFileAddon, registerPanel } from '../../core/registry';
import { FileTagChips, ItemTagChips } from './Chips';
import { TagFilter } from './Filter';
import { ItemTagEditor, ItemTagsSection } from './ItemTags';
import { TagsHeader } from './Header';
import { ManageTags } from './ManageTags';
import { TagEditor } from './TagEditor';
import { FLAG, useOwnTags } from './store';
import './tags.css';

registerFileAddon({
  id: 'tags',
  order: 10,
  feature: FLAG,
  chips: FileTagChips,
  menu: {
    label: 'Tags…',
    icon: '#',
    dialog: ({ file, onClose, onSaved }) => <TagEditor file={file} initial={file.tags ?? []} onChange={(tags) => onSaved({ tags })} onClose={onClose} />,
  },
  header: TagsHeader,
  filter: { param: 'tag', component: TagFilter },
});

// Items (D82): chips under an item, a section of its dialog, a line in a plain list item's ⋯ menu.
registerPanel('card-under', { id: 'tags', order: 10, feature: FLAG, render: ({ card }) => <ItemTagChips card={card} /> });
registerPanel('card', { id: 'tags', order: 15, feature: FLAG, render: (p) => <ItemTagsSection {...p} /> });
registerCardMenuItem({ id: 'tags', order: 10, feature: FLAG, label: 'Tags…', icon: '#', dialog: ItemTagEditor });

function TagsSettings() {
  const tags = useOwnTags();
  const [open, setOpen] = useState(false);
  return (
    <section class="card">
      <h2>Tags</h2>
      <p class="muted small">Free labels on notes, lists, whiteboards and links, to filter Files by, and on the items of lists, to-dos and projects. This profile has {tags ? tags.length : '…'} tag{tags?.length === 1 ? '' : 's'}. Every file of a project also has the project’s own tag (● name), made and kept for you.</p>
      <div class="row">
        <button onClick={() => setOpen(true)}>Manage tags…</button>
      </div>
      {open && <ManageTags onClose={() => setOpen(false)} />}
    </section>
  );
}

registerPanel('settings', { id: 'tags', order: 36, scope: 'profile', feature: FLAG, icon: '🔖', summary: () => 'Tags on your files', render: () => <TagsSettings /> });
