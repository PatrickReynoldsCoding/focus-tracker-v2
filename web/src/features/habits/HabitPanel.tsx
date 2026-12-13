// The habit open beside the tiles on the Habits tab, on a computer (D77): a side panel, not a pop-up,
// so the tiles stay in reach. Today's buttons and the week's days at the top, then the habit's
// notes and settings (HabitBody, the same as the dialog's). A phone opens the dialog instead.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { withDays } from './DayPicker';
import { HabitBody } from './HabitDialog';
import { HabitIcon } from './HabitIcon';
import { DayStrip } from './HabitRow';
import { logOne, skip, status, takeOne } from './HabitTiles';
import type { SetHabits } from './actions';
import type { Habit, Progress } from './types';

/** True while the window is at least this wide. A change counts once it has lasted a moment: a
 *  passing one (a full-page screenshot narrows the window for an instant) would swap the side panel
 *  for the dialog and back, and lose what was typed in it. */
export function useWide(px = 900): boolean {
  const query = `(min-width: ${px}px)`;
  const [wide, setWide] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(query);
    let wait: number | undefined;
    const on = () => {
      clearTimeout(wait);
      wait = window.setTimeout(() => setWide(m.matches), 250);
    };
    m.addEventListener('change', on);
    return () => {
      clearTimeout(wait);
      m.removeEventListener('change', on);
    };
  }, [query]);
  return wide;
}

export function HabitPanel({
  habit,
  progress,
  set,
  onClose,
  onMove,
}: {
  habit: Pick<Habit, 'id' | 'name' | 'icon'>;
  progress?: Progress;
  set: SetHabits;
  onClose: () => void;
  onMove?: { up?: () => void; down?: () => void };
}) {
  // Escape closes the panel, unless a dialog or the icon picker is open (they take it first). Listening
  // from the moment the panel is drawn (a layout effect), so an Escape at once is not lost.
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) close.current();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const p = progress;
  return (
    <aside class="habit-panel" aria-label={habit.name}>
      <header class="hp-head">
        <span class="hp-icon" aria-hidden="true">
          {habit.icon ? <HabitIcon icon={habit.icon} size={24} /> : habit.name.trim().charAt(0).toUpperCase()}
        </span>
        <h2>{habit.name}</h2>
        <button type="button" class="icon" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </header>
      {p && (
        <section class="hp-today" aria-label="Today">
          <p class="muted small">
            {withDays(p.level, p.on_days)}
            {p.goal ? ` · goal ${p.goal}` : ''} · {status(p)}
          </p>
          <div class="row">
            <button type="button" class="primary" onClick={() => logOne(set, p)}>
              {p.done_today ? `Log another (${p.done_today + 1} today)` : 'Log today'}
            </button>
            {p.done_today > 0 && (
              <button type="button" onClick={() => takeOne(set, p)}>
                Undo last
              </button>
            )}
            <button type="button" onClick={() => skip(set, p, !p.skipped_today)}>
              {p.skipped_today ? 'Back on today' : 'Not today'}
            </button>
          </div>
          <DayStrip h={p} set={set} />
        </section>
      )}
      <HabitBody key={habit.id} id={habit.id} onClose={onClose} onMove={onMove} />
    </aside>
  );
}
