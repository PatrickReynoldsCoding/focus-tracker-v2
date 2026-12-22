// Choosing a group (D90): the field in the Add and Edit dialogs, and the "Move to" dialog.
import { useState } from 'preact/hooks';
import { Dialog } from '../../core/ui';
import { listed, type Group } from './tree';

/** A group that exists, a new one by name, or none. */
export type GroupChoice = { id: string | null; newName: string | null };
export const NO_GROUP: GroupChoice = { id: null, newName: null };

const NEW = '+new';
const INDENT = '\u2003';

export function GroupField({ label, groups, value, onChange }: { label: string; groups: Group[]; value: GroupChoice; onChange: (choice: GroupChoice) => void }) {
  const naming = value.newName !== null;
  const pick = (chosen: string) => onChange(chosen === NEW ? { id: null, newName: '' } : { id: chosen || null, newName: null });
  return (
    <>
      <label>
        {label}
        <select class="res-group-pick" value={naming ? NEW : (value.id ?? '')} onChange={(e) => pick((e.target as HTMLSelectElement).value)}>
          <option value="">No group</option>
          {listed(groups).map(({ group, depth }) => (
            <option key={group.id} value={group.id}>
              {INDENT.repeat(depth) + group.name}
            </option>
          ))}
          <option value={NEW}>+ New group…</option>
        </select>
      </label>
      {naming && (
        <label>
          Name of the new group
          <input autoFocus placeholder="Such as Suppliers" value={value.newName ?? ''} onInput={(e) => onChange({ id: null, newName: (e.target as HTMLInputElement).value })} />
        </label>
      )}
    </>
  );
}

/** Pick where something goes; `without` are the groups it cannot go into. */
export function MoveToDialog({ title, groups, here, without, onPick, onClose }: { title: string; groups: Group[]; here: string | null; without?: Set<string>; onPick: (groupId: string | null) => void; onClose: () => void }) {
  const [sent, setSent] = useState(false);
  const places = [{ id: null as string | null, name: 'Top level', depth: 0 }, ...listed(groups).map(({ group, depth }) => ({ id: group.id as string | null, name: group.name, depth: depth + 1 }))];
  const pick = (id: string | null) => {
    if (sent) return;
    setSent(true);
    onClose();
    onPick(id);
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <div class="res-places">
        {places
          .filter((p) => !p.id || !without?.has(p.id))
          .map((p) => (
            <button key={p.id ?? ''} type="button" class="res-place" style={{ '--depth': p.depth }} disabled={p.id === here} onClick={() => pick(p.id)}>
              {p.name}
              {p.id === here && <span class="muted small"> (here)</span>}
            </button>
          ))}
      </div>
    </Dialog>
  );
}
