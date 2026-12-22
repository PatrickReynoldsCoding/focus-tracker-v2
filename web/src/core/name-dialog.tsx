// A dialog that asks for a name: a new folder, Rename in a menu.
import { useState } from 'preact/hooks';
import { Dialog } from './ui';

export function NameDialog({ title, initial = '', action, note, onSave, onClose }: { title: string; initial?: string; action: string; note?: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(initial);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
          if (!n) return;
          onClose();
          if (n !== initial) onSave(n);
        }}
      >
        <label>
          Name
          <input value={name} autoFocus maxLength={120} onInput={(e) => setName((e.target as HTMLInputElement).value)} onFocus={(e) => (e.target as HTMLInputElement).select()} />
        </label>
        {note && <p class="muted small">{note}</p>}
        <button class="primary" disabled={!name.trim()}>
          {action}
        </button>
      </form>
    </Dialog>
  );
}
