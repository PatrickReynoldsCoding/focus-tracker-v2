// The Files tab's Notebooks view (D79): every notebook lying on a desk with its name and page
// count, stacks as piles that fan out. In a folder: the notebooks in that folder.
import { useState } from 'preact/hooks';
import { go, Loading, useData } from '../../core/ui';
import { Cover, StackPile } from './Cover';
import { openNotebook, pagesLabel, shelfItems, type Notebook, type Notebooks } from './model';
import { NotebookDialog } from './NotebookDialog';

export function NotebookDesk({ folderId }: { folderId: string | null }) {
  const { data, error, reload } = useData<Notebooks>('/notebooks');
  const [edit, setEdit] = useState<Notebook | 'new' | null>(null);
  if (!data) return <Loading error={error} />;
  const here = folderId ? data.notebooks.filter((n) => n.parent_id === folderId) : data.notebooks;
  const item = (nb: Notebook, open = true) => (
    <figure key={nb.id} class="nb-desk-item">
      <Cover nb={nb} onOpen={open ? () => go(openNotebook(nb.id)) : undefined} />
      <figcaption>
        <span>
          <b>{nb.name}</b>
          <span>{pagesLabel(nb.pages)}</span>
        </span>
        <button type="button" class="icon small nb-edit" aria-label={`Change ${nb.name}`} onClick={() => setEdit(nb)}>
          ✎
        </button>
      </figcaption>
    </figure>
  );
  return (
    <div class="nb-desk">
      {here.length === 0 && <p class="empty">No notebooks here yet.</p>}
      {shelfItems(here, data.stacks).map((x) =>
        x.kind === 'notebook' ? item(x.nb) : <StackPile key={x.stack.id} stack={x.stack} items={x.items} render={(nb, open) => item(nb, open)} />,
      )}
      <button type="button" class="nb-new" onClick={() => setEdit('new')}>
        ＋ Notebook
      </button>
      {edit && <NotebookDialog nb={edit === 'new' ? undefined : edit} stacks={data.stacks} folderId={folderId} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}
