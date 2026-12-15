// The notebook a file is a page of, on the file's own page (D87): a small cover and the notebook's
// name; a tap opens the notebook at that page (the ribbon moves to it). Two notebooks show both; more
// show one button with a menu of them all. Today a file is in one notebook at most (D79).
import { useState } from 'preact/hooks';
import { Menu, MenuItem } from '../../core/menu';
import type { FileRef } from '../../core/registry';
import { useData } from '../../core/ui';
import { MiniCover } from './Cover';
import { layerKey } from './layer-model';
import { keepRibbon, openNotebook } from './model';

type InBook = { id: string; name: string; color: string };
/** The kinds of file a notebook can hold (src/modules/notebooks.ts PAGE_TYPES). */
const PAGE_TYPES = ['note', 'list', 'todo', 'whiteboard'];
/** Up to this many notebooks show each its own chip; more go in a menu. */
const CHIPS_MAX = 2;

/** Open the notebook at this file's page, from the chip tapped. */
function openAt(book: InBook, file: FileRef, from: Element | null) {
  keepRibbon(book.id, layerKey(file.type, file.id));
  openNotebook(book.id, from);
}

export function InNotebook({ file }: { file: FileRef }) {
  if (!PAGE_TYPES.includes(file.type)) return null;
  return <InNotebookOf file={file} />;
}

function InNotebookOf({ file }: { file: FileRef }) {
  const { data } = useData<{ notebooks: InBook[] }>(`/notebooks/of/${file.type}/${file.id}`);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const books = data?.notebooks ?? [];
  if (!books.length) return null;
  if (books.length <= CHIPS_MAX)
    return (
      <>
        {books.map((b) => (
          <button key={b.id} type="button" class="nb-in" title={`In the notebook ${b.name}: open it at this page`} onClick={(e) => openAt(b, file, e.currentTarget as Element)}>
            <MiniCover color={b.color} material="cloth" size={14} />
            <span class="nb-in-name">{b.name}</span>
          </button>
        ))}
      </>
    );
  return (
    <>
      <button type="button" class="nb-in" aria-haspopup="menu" title="The notebooks this page is in" onClick={(e) => setMenu(e.currentTarget as HTMLElement)}>
        <MiniCover color={books[0].color} material="cloth" size={14} />
        <span class="nb-in-name">In {books.length} notebooks</span> ▾
      </button>
      {menu && (
        <Menu anchor={menu} label="Notebooks" onClose={() => setMenu(null)}>
          {books.map((b) => (
            <MenuItem key={b.id} icon={<MiniCover color={b.color} material="cloth" size={14} />} onClick={() => (setMenu(null), openAt(b, file, menu))}>
              {b.name}
            </MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
}
