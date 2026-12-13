// Today's habits as a strip of icons (D78, the owner's pick C of the Today panel mock-ups). A tap
// logs a session, with Undo in the toast, and picks the habit: the bar under the strip then has
// the same buttons as its tile on the Habits page (Not today, − n today +, Undo) and Open. A long
// press (a right click on a computer) picks it without logging and opens its menu (D81): log a
// session, Not today, and Settings (the Habits tab's side panel on a computer, the dialog on a phone).
// Done habits keep a full ring, put-off ones fade.
// The order is fixed while the panel is open, so an icon never moves from under a second tap.
import { useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { Menu, MenuItem } from '../../core/menu';
import { signal, useSignal } from '../../core/signal';
import type { TodayItem } from '../../../../src/core/today-list';
import type { SetHabits } from '../habits/actions';
import { HabitGroups } from '../habits/Groups';
import { NotesMark } from '../habits/HabitName';
import { HabitDrawer } from '../habits/HabitDrawer';
import { HabitRing, isMet, logOne, skip, status, TileFoot } from '../habits/HabitTiles';
import { openHabit } from '../habits/open';
import type { Progress } from '../habits/types';

const RANK = { open: 0, done: 1, skipped: 2 } as const;

/** The habit whose buttons show in the bar. Outside the panel, so a resize that draws Today afresh keeps it. */
const pickedId = signal<string | null>(null);

/** The ids in the order they first showed in; new ones go at the end. */
function useSteadyOrder(items: TodayItem[]): TodayItem[] {
  const first = useRef<string[] | null>(null);
  const sorted = [...items].sort((a, b) => RANK[a.state] - RANK[b.state]);
  if (!first.current) first.current = sorted.map((x) => x.id);
  for (const x of sorted) if (!first.current.includes(x.id)) first.current.push(x.id);
  const at = new Map(first.current.map((id, i) => [id, i]));
  return [...items].sort((a, b) => at.get(a.id)! - at.get(b.id)!);
}

function Chip({ h, picked, onTap, onMenu }: { h: Progress; picked: boolean; onTap: () => void; onMenu: (chip: HTMLElement) => void }) {
  const met = isMet(h);
  return (
    <button
      type="button"
      class={`hs-chip${h.skipped_today ? ' off' : met ? ' met' : ''}${picked ? ' sel' : ''}`}
      aria-current={picked || undefined}
      aria-label={`${h.name}: ${status(h)}. ${h.skipped_today ? 'Tap for its buttons' : met ? 'Done. Tap for its buttons' : 'Tap to log a session'}. Long press or right click for its menu`}
      title={h.name}
      onClick={onTap}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.currentTarget);
      }}
    >
      <HabitRing h={h} size={21} />
      {h.done_today > 0 ? <span class="hs-badge">{h.done_today}</span> : h.skipped_today && <span class="hs-badge">–</span>}
      <span class="hs-name">{h.name}</span>
    </button>
  );
}

function Bar({ h, planned, set }: { h: Progress | undefined; planned: boolean; set: SetHabits }) {
  if (!h) return <p class="hs-hint muted small">Tap an icon to log it. Its buttons show here. Long press (or right click) for its menu and settings.</p>;
  return (
    <div class="hs-bar" role="group" aria-label={h.name}>
      <span class="hs-what">
        <strong>
          {h.name} <NotesMark notes={h.notes} />
        </strong>
        <span class="muted small">
          {status(h)}
          {planned && ' · planned'}
        </span>
      </span>
      <TileFoot h={h} set={set} />
      <button type="button" class="hs-open" aria-label={`Open ${h.name}`} onClick={() => openHabit(h.id)}>
        Open
      </button>
    </div>
  );
}

/** A habit's menu (a long press or a right click on its icon), drawn over the page so no panel clips it. */
function HabitMenu({ h, anchor, set, onSettings, onClose }: { h: Progress; anchor: HTMLElement; set: SetHabits; onSettings: () => void; onClose: () => void }) {
  const met = isMet(h);
  return createPortal(
    <Menu anchor={anchor} onClose={onClose} label={h.name}>
      {!h.skipped_today && <MenuItem onClick={() => logOne(set, h)}>{met ? 'Log another session' : 'Log a session'}</MenuItem>}
      {h.skipped_today ? <MenuItem onClick={() => skip(set, h, false)}>Back on today</MenuItem> : !met && <MenuItem onClick={() => skip(set, h, true)}>Not today</MenuItem>}
      <MenuItem icon="⚙" onClick={onSettings}>
        Settings
      </MenuItem>
    </Menu>,
    document.body,
  );
}

export function HabitStrip({ items, habits, set }: { items: TodayItem[]; habits: Map<string, Progress>; set: SetHabits }) {
  const picked = useSignal(pickedId);
  const setPicked = (id: string) => (pickedId.value = id);
  const ordered = useSteadyOrder(items);
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const openMenu = (h: Progress, chip: HTMLElement) => {
    setPicked(h.id);
    setMenu({ id: h.id, anchor: chip });
  };
  const tap = (h: Progress) => {
    setPicked(h.id);
    if (!h.skipped_today && !isMet(h)) logOne(set, h);
  };
  const doneCount = items.filter((x) => x.state === 'done').length;
  const counted = items.filter((x) => x.state !== 'skipped').length;
  const strip = (rows: TodayItem[]) => (
    <div class="hs-strip">
      {rows.map((x) => {
        const h = habits.get(x.id);
        return h && <Chip key={x.id} h={h} picked={picked === x.id} onTap={() => tap(h)} onMenu={(chip) => openMenu(h, chip)} />;
      })}
    </div>
  );
  const pickedItem = picked ? items.find((x) => x.id === picked) : undefined;
  const menuHabit = menu && habits.get(menu.id);
  const settingsHabit = settingsId ? habits.get(settingsId) : undefined;
  return (
    <>
      {counted > 0 && (
        <div class="hs-sum">
          <span class="hs-track" aria-hidden="true">
            <span style={{ width: `${Math.round((doneCount / counted) * 100)}%` }} />
          </span>
          <span class="muted small">
            {doneCount} of {counted} done today
          </span>
        </div>
      )}
      <HabitGroups place="today-list" items={ordered} habitId={(x) => x.id} summary={(group) => `${group.filter((x) => x.state === 'open').length} left`}>
        {strip}
      </HabitGroups>
      <Bar h={pickedItem && habits.get(pickedItem.id)} planned={!!pickedItem?.planned} set={set} />
      {menu && menuHabit && <HabitMenu h={menuHabit} anchor={menu.anchor} set={set} onSettings={() => setSettingsId(menu.id)} onClose={() => setMenu(null)} />}
      {settingsHabit && <HabitDrawer h={settingsHabit} set={set} onClose={() => setSettingsId(null)} />}
    </>
  );
}
