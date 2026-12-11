// The habit dialog (D56): the habit's notes at the top (the app's note editor, saved as you go
// with the same conflict check and offline queue as a card's note), its settings below. A sheet
// on a phone, a dialog on a computer (core/ui Dialog: Back and Escape close it). Opened by a
// habit's name anywhere (open.ts), or by ⋯ on the Habits tab on a phone (a side panel on a computer: HabitPanel.tsx).
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { version } from '../../core/api';
import { registerOverlay } from '../../core/registry';
import { useSignal } from '../../core/signal';
import { Dialog, Loading, MarkdownEditor, useData } from '../../core/ui';
import { habitTarget } from '../editor/targets';
import { EditHabitForm } from './EditHabit';
import { openHabitId } from './open';
import type { Habit } from './types';
import './habits.css';

/** The habit's notes and settings: the habit dialog's body, and the lower part of the Habits tab's
 *  side panel (HabitPanel.tsx, D77). Rows elsewhere show 📝 from their own data, so once the notes
 *  changed they reload when this goes away. */
export function HabitBody({ id, onClose, onMove, onName }: { id: string; onClose: () => void; onMove?: { up?: () => void; down?: () => void }; onName?: (name: string) => void }) {
  const { data: habit, error, setData } = useData<Habit>(`/habits/${id}`);
  const saved = useRef(false);
  const target = useMemo(
    () =>
      habitTarget(id, (notes) => {
        saved.current = true;
        setData((h) => ({ ...h, notes }));
      }),
    [id],
  );
  useEffect(() => () => void (saved.current && version.value++), []);
  useEffect(() => {
    if (error) onClose();
  }, [error]);
  useEffect(() => {
    if (habit) onName?.(habit.name);
  }, [habit?.name]);
  if (!habit) return <Loading />;
  return (
    <div class="stack habit-dialog">
      <section class="habit-notes" aria-label="Notes">
        <h3 class="habit-sub">Notes</h3>
        <MarkdownEditor
          value={habit.notes ?? ''}
          placeholder="Notes and useful information…"
          rows={5}
          draftKey={`habit:${id}`}
          onSave={(notes) => target.write(notes, undefined)}
          target={target}
        />
      </section>
      <section aria-label="Habit settings">
        <h3 class="habit-sub">Settings</h3>
        <EditHabitForm key={habit.id} habit={habit} onClose={onClose} onMove={onMove} />
      </section>
    </div>
  );
}

export function HabitDialog({ id, onClose, onMove }: { id: string; onClose: () => void; onMove?: { up?: () => void; down?: () => void } }) {
  const [name, setName] = useState('Habit');
  return (
    <Dialog title={name} onClose={onClose}>
      <HabitBody id={id} onClose={onClose} onMove={onMove} onName={setName} />
    </Dialog>
  );
}

function OpenHabit() {
  const id = useSignal(openHabitId);
  if (!id) return null;
  return <HabitDialog key={id} id={id} onClose={() => (openHabitId.value = null)} />;
}

registerOverlay({ id: 'habit-dialog', order: 60, feature: 'habits', render: () => <OpenHabit /> });
