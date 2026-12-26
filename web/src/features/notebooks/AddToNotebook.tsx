// Adding a file that was made outside a notebook to one (D112). From the file's own page: choose the
// notebook, or make one. From the notebook: choose the file. The file moves into the notebook, as with
// Move… on Files, so its project is then the notebook's; both lists say so before anything is tapped.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { change, post } from '../../core/api';
import { ProjectLabel, useFileTypes, type FileItem, type FileRef } from '../../core/registry';
import { Dialog, Loading, useData } from '../../core/ui';
import { MiniCover } from './Cover';
import { layerKey } from './layer-model';
import { pagesLabel, type Notebook, type Notebooks } from './model';
import { NotebookDialog } from './NotebookDialog';

/** Put a file in a notebook, after a page or last. Gives its page key, or undefined when it was refused. */
async function addToNotebook(notebook: { id: string; name: string }, file: FileRef, after?: string): Promise<string | undefined> {
  const { type, id } = file;
  const added = await change(() => post<{ key: string }>(`/notebooks/${notebook.id}/pages/add`, { type, id, after }), `${file.name} added to ${notebook.name}`);
  return added && layerKey(type, id);
}

/** On the file's own page: choose the notebook it goes in. */
export function AddToNotebookDialog({ file, projectId, onClose }: { file: FileRef; projectId: string | null; onClose: () => void }) {
  const { data, error } = useData<Notebooks>('/notebooks');
  const [making, setMaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const add = async (nb: Notebook) => {
    if (busy) return;
    setBusy(true);
    const added = await addToNotebook(nb, file);
    setBusy(false);
    if (added) onClose();
  };
  const own = projectId ? (data?.notebooks.filter((n) => n.project_id === projectId) ?? []) : [];
  const others = data?.notebooks.filter((n) => !own.includes(n)) ?? [];
  const row = (nb: Notebook) => (
    <PickRow key={nb.id} disabled={busy} onPick={() => void add(nb)} icon={<MiniCover color={nb.color} material={nb.material} size={32} />} name={nb.name} sub={pagesLabel(nb.pages)}>
      {nb.project_id !== projectId && <ProjectLabel projectId={nb.project_id} link={false} />}
    </PickRow>
  );
  return (
    <Dialog title="Add to a notebook" onClose={onClose}>
      {!data ? (
        <Loading error={error} />
      ) : (
        <div class="stack nb-pick">
          {own.length > 0 && (
            <section>
              <h3>This project’s notebooks</h3>
              <ul>{own.map(row)}</ul>
            </section>
          )}
          {others.length > 0 && (
            <section>
              {projectId && <h3>Other notebooks</h3>}
              {projectId && <p class="muted small">In one of these, {file.name} leaves its project.</p>}
              <ul>{others.map(row)}</ul>
            </section>
          )}
          {data.notebooks.length === 0 && <p class="muted">There are no notebooks yet.</p>}
          <button type="button" disabled={busy} onClick={() => setMaking(true)}>
            ＋ New notebook…
          </button>
        </div>
      )}
      {making && <NotebookDialog stacks={data?.stacks} projectId={projectId ?? undefined} onClose={() => setMaking(false)} onSaved={(nb) => void add(nb)} />}
    </Dialog>
  );
}

/** In the notebook: choose a file that is in no notebook. `onAdded` is given its page key. */
export function ExistingFiles({ notebook, after, onAdded }: { notebook: Notebook; after?: string; onAdded: (key: string) => void }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const types = useFileTypes();
  // A search waits for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error } = useData<{ files: FileItem[]; more: boolean }>(`/notebooks/addable?q=${encodeURIComponent(query)}`);
  const add = async (file: FileItem) => {
    if (busy) return;
    setBusy(true);
    const key = await addToNotebook(notebook, file, after);
    setBusy(false);
    if (key) onAdded(key);
  };
  return (
    <div class="stack nb-pick">
      <p class="muted small">It moves into this notebook{notebook.project_id ? ' and joins its project' : ', out of any project it is in'}.</p>
      <input type="search" placeholder="Search notes, lists, to-dos and whiteboards" aria-label="Search your files" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      {!data ? (
        <Loading error={error} />
      ) : data.files.length === 0 ? (
        <p class="muted">{query ? 'Nothing found.' : 'Everything you have is in a notebook already.'}</p>
      ) : (
        <ul>
          {data.files.map((f) => {
            const type = types.find((t) => t.type === f.type);
            return (
              <PickRow key={layerKey(f.type, f.id)} disabled={busy} onPick={() => void add(f)} icon={type?.icon(f, 28)} name={f.name} sub={type?.label ?? f.type}>
                <ProjectLabel projectId={f.project_id} link={false} />
              </PickRow>
            );
          })}
        </ul>
      )}
      {data?.more && <p class="muted small">These are the latest ones. Search to find the others.</p>}
    </div>
  );
}

function PickRow({ icon, name, sub, disabled, onPick, children }: { icon: ComponentChildren; name: string; sub: string; disabled: boolean; onPick: () => void; children?: ComponentChildren }) {
  return (
    <li>
      <button type="button" class="nb-pick-row" disabled={disabled} onClick={onPick}>
        {icon}
        <span class="nb-pick-text">
          <b>{name}</b>
          <small>{sub}</small>
        </span>
        {children}
      </button>
    </li>
  );
}
