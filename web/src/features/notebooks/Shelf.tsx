// A project's notebook shelf (D79): its own notebooks standing face out on a wooden shelf, stacks
// that fan out, and other notebooks put on it. "Shelf" makes a notebook or chooses others. All by touch.
import { useState } from 'preact/hooks';
import { change, del, put } from '../../core/api';
import { Dialog, go, Loading, useData } from '../../core/ui';
import { Cover, MiniCover, StackPile } from './Cover';
import { openNotebook, pagesLabel, shelfItems, type Notebook, type Notebooks } from './model';
import { NotebookDialog } from './NotebookDialog';

export function ShelfPanel({ projectId, small }: { projectId: string; small?: boolean }) {
  const { data, error, setData, reload } = useData<Notebooks>(`/projects/${projectId}/shelf`);
  const [dlg, setDlg] = useState<'new' | 'choose' | null>(null);
  if (!data) return <Loading error={error} />;
  const size = small ? 's' : 'm';
  const cover = (nb: Notebook, open = true) => (
    <div key={nb.id} class={`nb-on-shelf ${nb.extra ? 'nb-extra' : ''}`}>
      <Cover nb={nb} size={size} onOpen={open ? () => go(openNotebook(nb.id)) : undefined} label={`Open ${nb.name}, ${pagesLabel(nb.pages)}`} />
    </div>
  );
  return (
    <section class="card nb-shelf-panel">
      <div class="card-head">
        <h2>
          Notebooks <span class="muted small">{data.notebooks.length || ''}</span>
        </h2>
        <button type="button" class="small" onClick={() => setDlg('choose')}>
          Shelf…
        </button>
      </div>
      <div class={`nb-shelf nb-shelf-${size}`}>
        {shelfItems(data.notebooks, data.stacks).map((x) => (x.kind === 'notebook' ? cover(x.nb) : <StackPile key={x.stack.id} stack={x.stack} items={x.items} render={cover} />))}
        <button type="button" class="nb-new" onClick={() => setDlg('new')}>
          ＋ Notebook
        </button>
      </div>
      <div class="nb-plank" aria-hidden="true" />
      {dlg === 'new' && <NotebookDialog projectId={projectId} onClose={() => setDlg(null)} onSaved={reload} />}
      {dlg === 'choose' && <ChooseDialog projectId={projectId} shelf={data} onShelf={(d) => setData(() => d)} onNew={() => setDlg('new')} onClose={() => setDlg(null)} />}
    </section>
  );
}

/** Put other notebooks on the shelf or take them off; the project's own are always there. */
function ChooseDialog({ projectId, shelf, onShelf, onNew, onClose }: { projectId: string; shelf: Notebooks; onShelf: (d: Notebooks) => void; onNew: () => void; onClose: () => void }) {
  const all = useData<Notebooks>('/notebooks');
  const [busy, setBusy] = useState<string | null>(null);
  const on = new Set(shelf.notebooks.map((n) => n.id));
  const others = all.data?.notebooks.filter((n) => n.project_id !== projectId) ?? [];
  const toggle = async (nb: Notebook) => {
    setBusy(nb.id);
    const path = `/projects/${projectId}/shelf/${nb.id}`;
    const d = await change(() => (on.has(nb.id) ? del<Notebooks>(path) : put<Notebooks>(path, {})));
    setBusy(null);
    if (d) onShelf(d);
  };
  return (
    <Dialog title="Notebooks on this shelf" onClose={onClose}>
      <div class="stack">
        <button type="button" class="primary" onClick={onNew}>
          ＋ New notebook for this project
        </button>
        <p class="muted small">This project’s own notebooks are always on its shelf. Put others here too:</p>
        {!all.data ? (
          <Loading error={all.error} />
        ) : others.length === 0 ? (
          <p class="muted">There are no notebooks outside this project yet.</p>
        ) : (
          <ul class="nb-choose">
            {others.map((nb) => (
              <li key={nb.id}>
                <label class="inline">
                  <input type="checkbox" checked={on.has(nb.id)} disabled={busy === nb.id} onChange={() => toggle(nb)} />
                  <MiniCover color={nb.color} material={nb.material} size={32} />
                  <span>
                    <b>{nb.name}</b>
                    <span class="muted small"> · {pagesLabel(nb.pages)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
