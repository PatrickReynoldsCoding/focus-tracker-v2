// The notebook a file is a page of, on the file's own page (D87): a small cover and the notebook's
// name; a tap opens the notebook at that page (the ribbon moves to it). Two notebooks show both; more
// show one button with a menu of them all. Today a file is in one notebook at most (D79). A file in
// none has a button to add it to one (D112): here, or for a note in the Notebook field beside its linked project.
import { useState } from 'preact/hooks';
import { Menu, MenuItem } from '../../core/menu';
import type { FileRef } from '../../core/registry';
import { useData } from '../../core/ui';
import { AddToNotebookDialog } from './AddToNotebook';
import { MiniCover } from './Cover';
import { layerKey, PAGE_KINDS } from './layer-model';
import { keepRibbon, openNotebook } from './model';

type InBook = { id: string; name: string; color: string };
type BooksOf = { notebooks: InBook[]; project_id?: string | null };
/** Up to this many notebooks show each its own chip; more go in a menu. */
const CHIPS_MAX = 2;

/** Open the notebook at this file's page, from the chip tapped. */
function openAt(book: InBook, file: FileRef, from: Element | null) {
  keepRibbon(book.id, layerKey(file.type, file.id));
  openNotebook(book.id, from);
}

const isPage = (file: FileRef) => (PAGE_KINDS as readonly string[]).includes(file.type);
const useBooksOf = (file: FileRef) => useData<BooksOf>(isPage(file) ? `/notebooks/of/${file.type}/${file.id}` : null).data;

export function InNotebook({ file }: { file: FileRef }) {
  const of = useBooksOf(file);
  if (!of) return null;
  if (of.notebooks.length) return <Books books={of.notebooks} file={file} />;
  // A note's page always shows its Notebook field, just below: one button is enough.
  return file.type === 'note' ? null : <AddButton file={file} projectId={of.project_id ?? null} label="Notebook" />;
}

/** Beside Linked project in a note's or list's settings (D112): the notebook it is in, or the button to add it to one. */
export function NotebookField({ file }: { file: FileRef }) {
  const of = useBooksOf(file);
  if (!of) return null;
  const inOne = of.notebooks.length > 0;
  return (
    <div class="nb-field">
      <span>Notebook</span>
      <div>{inOne ? <Books books={of.notebooks} file={file} /> : <AddButton file={file} projectId={of.project_id ?? null} label="Add to a notebook" />}</div>
      {inOne && <span class="muted small">Changing the linked project takes it out of the notebook.</span>}
    </div>
  );
}

function AddButton({ file, projectId, label }: { file: FileRef; projectId: string | null; label: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <button type="button" class="nb-in nb-in-none" title="Add this to a notebook" onClick={() => setAdding(true)}>
        ＋ {label}
      </button>
      {adding && <AddToNotebookDialog file={file} projectId={projectId} onClose={() => setAdding(false)} />}
    </>
  );
}

function Books({ books, file }: { books: InBook[]; file: FileRef }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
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
