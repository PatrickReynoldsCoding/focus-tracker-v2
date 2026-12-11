// The active habits as tiles on the Habits page (D75, D76). A tap on a tile logs a session for
// today, with Undo in the toast. Each tile's own buttons along its bottom change with the day:
// Not today before a session, − n today + after one (− takes one off, + adds another), Undo once
// skipped. ⋯, a long press or a right click opens the habit.
import { formatDays } from '../../../../src/core/habit-days';
import { groupByCategory, type GroupCategory } from '../../../../src/core/habit-groups';
import { localStorageGet, localStorageSet, mode, say } from '../../core/api';
import { signal, useSignal } from '../../core/signal';
import { useData } from '../../core/ui';
import { notToday, record, withRecorded, type SetHabits } from './actions';
import { withDays } from './DayPicker';
import { HabitIcon } from './HabitIcon';
import type { Habit, Progress } from './types';
import './tiles.css';

export type TileGrouping = 'freq' | 'category' | 'both';
const GROUPINGS: [TileGrouping, string][] = [
  ['freq', 'Daily and weekly'],
  ['category', 'Category'],
  ['both', 'Both'],
];
const groupingKey = () => `ft.habit-tiles.${mode.value}.group`;
const groupingChanged = signal(0);

export function useTileGrouping(): [TileGrouping, (g: TileGrouping) => void] {
  useSignal(groupingChanged);
  const saved = localStorageGet(groupingKey()) as TileGrouping | null;
  const value = GROUPINGS.some(([g]) => g === saved) ? saved! : 'freq';
  return [
    value,
    (g) => {
      localStorageSet(groupingKey(), g);
      groupingChanged.value++;
    },
  ];
}

export function TileGroupingPicker() {
  const [value, set] = useTileGrouping();
  return (
    <select class="ht-grouping" aria-label="Group habits by" value={value} onChange={(e) => set((e.target as HTMLSelectElement).value as TileGrouping)}>
      {GROUPINGS.map(([g, label]) => (
        <option key={g} value={g}>
          {label}
        </option>
      ))}
    </select>
  );
}

const RING = 2 * Math.PI * 16.5;
const isWeekly = (h: Progress) => h.per === 'week';
export const isMet = (h: Progress) => (h.target ? h.done_this_period >= h.target : h.done_today > 0);
const period = (h: Progress) => (isWeekly(h) ? 'this week' : 'today');

/** What the tile says under the name. */
export function status(h: Progress): string {
  if (h.off_day) return `${formatDays(h.on_days) ?? 'Other days'} only`;
  if (h.skipped_today) return 'Not today';
  if (isMet(h)) {
    const extra = h.target ? h.done_this_period - h.target : 0;
    const met = isWeekly(h) ? 'Met this week' : 'Done today';
    return extra > 0 ? `${met} · +${extra}` : met;
  }
  if (h.target && (isWeekly(h) || h.target > 1)) return `${h.done_this_period} of ${h.target} ${period(h)}`;
  return h.size ?? 'Today';
}

/** Log one session now, with Undo in the toast. */
export function logOne(set: SetHabits, h: Progress) {
  const after = withRecorded(h, h.day, 1);
  const count = h.target ? ` · ${Math.min(after.done_this_period, h.target)} of ${h.target} ${period(h)}` : '';
  say(`${h.name} logged${count}`, 'info', { label: 'Undo', run: () => record(set, after, h.day, -1) });
  return record(set, h, h.day, 1);
}

export function takeOne(set: SetHabits, h: Progress) {
  const after = withRecorded(h, h.day, -1);
  say(`${h.name}: one session taken off`, 'info', { label: 'Undo', run: () => record(set, after, h.day, 1) });
  return record(set, h, h.day, -1);
}

export function skip(set: SetHabits, h: Progress, on: boolean) {
  say(on ? `${h.name}: not today` : `${h.name} is back on today`, 'info', { label: 'Undo', run: () => notToday(set, { ...h, skipped_today: on }, !on) });
  return notToday(set, h, on);
}

/** The buttons along the bottom of a tile (and in the bar under Today's strip): they change with the day. */
export function TileFoot({ h, set }: { h: Progress; set: SetHabits }) {
  if (h.skipped_today)
    return (
      <div class="ht-foot">
        <span class="ht-skipped">Not today</span>
        <button type="button" class="ht-undo" aria-label={`${h.name}: back on today`} onClick={() => skip(set, h, false)}>
          Undo
        </button>
      </div>
    );
  if (h.done_today > 0 || isMet(h))
    return (
      <div class="ht-foot">
        <div class="ht-step" role="group" aria-label={`${h.name}: ${h.done_today} today`}>
          <button type="button" aria-label={`Take one session of ${h.name} off`} disabled={!h.done_today} onClick={() => takeOne(set, h)}>
            −
          </button>
          <span>{h.done_today} today</span>
          <button type="button" aria-label={`Log another session of ${h.name}`} onClick={() => logOne(set, h)}>
            +
          </button>
        </div>
      </div>
    );
  if (h.off_day) return null;
  return (
    <div class="ht-foot">
      <button type="button" class="ht-skip" aria-label={`${h.name}: not today`} onClick={() => skip(set, h, true)}>
        Not today
      </button>
    </div>
  );
}

/** The habit's icon (or first letter) in a ring that fills as the day's or week's sessions are done. */
export function HabitRing({ h, size = 17 }: { h: Progress; size?: number }) {
  const fill = h.target ? Math.min(1, h.done_this_period / h.target) : isMet(h) ? 1 : 0;
  return (
    <span class="ht-ring" aria-hidden="true">
      <svg viewBox="0 0 38 38">
        <circle class="ht-track" cx="19" cy="19" r="16.5" />
        {fill > 0 && <circle class="ht-fill" cx="19" cy="19" r="16.5" stroke-dasharray={`${(fill * RING).toFixed(1)} ${RING.toFixed(1)}`} transform="rotate(-90 19 19)" />}
      </svg>
      <span class="ht-icon">{h.icon ? <HabitIcon icon={h.icon} size={size} /> : <span class="ht-letter">{h.name.trim().charAt(0).toUpperCase()}</span>}</span>
    </span>
  );
}

function Tile({ h, set, onOpen, selected }: { h: Progress; set: SetHabits; onOpen: () => void; selected?: boolean }) {
  const met = isMet(h);
  const tap = () => {
    if (h.skipped_today) return skip(set, h, false);
    if (!met) return logOne(set, h);
    say(`${h.name} is done ${period(h)}. Use + on the tile for another.`);
  };
  const state = met ? 'met' : h.off_day || h.skipped_today ? 'off' : 'open';
  return (
    <li class={`ht-tile ${state}${selected ? ' sel' : ''}`}>
      <button
        type="button"
        class="ht-log"
        title={`Level ${withDays(h.level, h.on_days)}${h.goal ? ` · goal ${h.goal}` : ''}`}
        aria-label={`${h.name}: ${status(h)}. ${h.skipped_today ? 'Tap to put it back on today' : met ? 'Done' : 'Tap to log a session'}`}
        onClick={tap}
        onContextMenu={(e) => {
          e.preventDefault();
          onOpen();
        }}
      />
      <HabitRing h={h} />
      <span class="ht-text" aria-hidden="true">
        <span class="ht-name">{h.name}</span>
        <span class="ht-status">{status(h)}</span>
      </span>
      <button type="button" class="ht-more" aria-label={`Open ${h.name}`} title={`Open ${h.name}`} onClick={onOpen}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      <TileFoot h={h} set={set} />
    </li>
  );
}

type Section = { id: string; label: string; items: Progress[] };

function sections(list: Progress[], habits: Habit[], categories: GroupCategory[], grouping: TileGrouping): Section[] {
  const categoryOf = (p: Progress) => habits.find((h) => h.id === p.id)?.category_id;
  const byFreq: Section[] = [
    { id: 'day', label: 'Daily', items: list.filter((h) => !isWeekly(h)) },
    { id: 'week', label: 'Weekly', items: list.filter(isWeekly) },
  ];
  if (grouping === 'freq') return byFreq.filter((s) => s.items.length);
  if (grouping === 'category') return groupByCategory(list, categoryOf, categories).map((g) => ({ id: g.id, label: g.label, items: g.items }));
  return byFreq.flatMap((f) => groupByCategory(f.items, categoryOf, categories).map((g) => ({ id: `${f.id}:${g.id}`, label: `${f.label} · ${g.label}`, items: g.items })));
}

const left = (items: Progress[]) => items.filter((h) => !isMet(h) && !h.off_day && !h.skipped_today).length;

export function HabitTiles({ progress, habits, set, onOpen, openId }: { progress: Progress[]; habits: Habit[]; set: SetHabits; onOpen: (id: string) => void; openId?: string }) {
  const [grouping] = useTileGrouping();
  const { data: categories } = useData<GroupCategory[]>(grouping === 'freq' ? null : '/categories');
  const active = progress.filter((p) => habits.some((h) => h.id === p.id && h.status === 'active'));
  if (!active.length) return <p class="empty">No active habits. Start one with New habit.</p>;
  const daily = active.filter((h) => !isWeekly(h) && !h.off_day && !h.skipped_today);
  const done = daily.filter(isMet).length;
  return (
    <div class="ht">
      {daily.length > 0 && (
        <div class="ht-today">
          <div class="ht-bar" aria-hidden="true">
            <span style={{ width: `${Math.round((done / daily.length) * 100)}%` }} />
          </div>
          <span>
            {done} of {daily.length} daily done{daily.length > done ? ` · ${daily.length - done} left` : ''}
          </span>
        </div>
      )}
      {sections(active, habits, categories ?? [], grouping).map((s) => (
        <section key={s.id} class="ht-section" aria-label={s.label}>
          <h2 class="ht-head">
            {s.label} {left(s.items) > 0 && <span>{left(s.items)} left</span>}
          </h2>
          <ul class="ht-grid">
            {s.items.map((h) => (
              <Tile key={h.id} h={h} set={set} selected={h.id === openId} onOpen={() => onOpen(h.id)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
