// A habit's settings opened away from the Habits tab (Today's habit menu, D81): on a computer the
// same side panel as ⋯ on a Habits tile (HabitPanel.tsx, D77), at the right of the window over the
// page; on a phone the habit dialog, as ⋯ opens there.
import { createPortal } from 'preact/compat';
import type { SetHabits } from './actions';
import { HabitDialog } from './HabitDialog';
import { HabitPanel, useWide } from './HabitPanel';
import type { Progress } from './types';

export function HabitDrawer({ h, set, onClose }: { h: Progress; set: SetHabits; onClose: () => void }) {
  const wide = useWide();
  if (!wide) return <HabitDialog id={h.id} onClose={onClose} />;
  return createPortal(
    <div class="habit-drawer">
      <HabitPanel habit={h} progress={h} set={set} onClose={onClose} />
    </div>,
    document.body,
  );
}
