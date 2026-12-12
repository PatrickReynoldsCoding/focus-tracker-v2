// Make a notebook or change one (D79): name, cover colour, material and stack, with the cover
// drawn as you choose. A new stack can be made here by name.
import { useState } from 'preact/hooks';
import { change, newId, patch, post } from '../../core/api';
import { afterDialog, Dialog, go, useData } from '../../core/ui';
import { Cover } from './Cover';
import { COLORS, MATERIALS, type Notebook, type Notebooks, type Stack } from './model';

const NEW_STACK = '+new';

export function NotebookDialog({
  nb,
  stacks,
  folderId = null,
  projectId,
  onClose,
  onSaved,
}: {
  nb?: Notebook;
  /** The stacks to choose from; none: they are loaded. */
  stacks?: Stack[];
  folderId?: string | null;
  projectId?: string;
  onClose: () => void;
  onSaved?: (nb: Notebook) => void;
}) {
  const loaded = useData<Notebooks>(stacks ? null : '/notebooks').data?.stacks;
  const choices = stacks ?? loaded ?? [];
  const [name, setName] = useState(nb?.name ?? '');
  const [color, setColor] = useState(nb?.color ?? 'green');
  const [material, setMaterial] = useState(nb?.material ?? 'cloth');
  const [stack, setStack] = useState(nb?.stack_id ?? '');
  const [stackName, setStackName] = useState('');
  const ok = !!name.trim() && (stack !== NEW_STACK || !!stackName.trim());

  const save = async () => {
    if (!ok) return;
    onClose();
    const saved = await change(async () => {
      let stackId: string | null = stack || null;
      if (stack === NEW_STACK) stackId = (await post<Stack>('/notebook_stacks', { id: newId(), name: stackName.trim() })).id;
      const body = { name: name.trim(), color, material, stack_id: stackId };
      return nb ? patch<Notebook>(`/notebooks/${nb.id}`, body) : post<Notebook>('/notebooks', { ...body, id: newId(), ...(projectId ? { project_id: projectId } : { folder_id: folderId }) });
    });
    if (!saved) return;
    if (onSaved) onSaved(saved);
    else afterDialog(() => go(`/files/${saved.id}`));
  };

  return (
    <Dialog title={nb ? `Change ${nb.name}` : 'New notebook'} onClose={onClose}>
      <form
        class="stack nb-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div class="nb-preview">
          <Cover nb={{ name: name.trim() || 'Notebook', color, material }} size="l" />
        </div>
        <label>
          Name
          <input value={name} autoFocus={!nb} maxLength={120} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <fieldset class="nb-swatches">
          <legend>Cover</legend>
          {COLORS.map((c) => (
            <button key={c} type="button" class={`nb-swatch ${color === c ? 'on' : ''}`} style={`--cover: var(--nb-${c})`} aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
        </fieldset>
        <fieldset class="nb-materials chips">
          <legend>Material</legend>
          {MATERIALS.map((m) => (
            <button key={m.id} type="button" class={`chip ${material === m.id ? 'on' : ''}`} aria-pressed={material === m.id} onClick={() => setMaterial(m.id)}>
              {m.label}
            </button>
          ))}
        </fieldset>
        <label>
          Stack
          <select value={stack} onChange={(e) => setStack((e.target as HTMLSelectElement).value)}>
            <option value="">No stack</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value={NEW_STACK}>New stack…</option>
          </select>
        </label>
        {stack === NEW_STACK && (
          <label>
            Name of the new stack
            <input value={stackName} maxLength={120} onInput={(e) => setStackName((e.target as HTMLInputElement).value)} />
          </label>
        )}
        <button class="primary" disabled={!ok}>
          {nb ? 'Save' : 'Make notebook'}
        </button>
      </form>
    </Dialog>
  );
}
