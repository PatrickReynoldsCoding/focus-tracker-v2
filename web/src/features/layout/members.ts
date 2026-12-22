// Which panels are in which pill (D92), worked out from what is saved and what the page has: the usual
// pills while none are saved, a pill's panels, the panels in no pill, and the layout a section starts
// with. Pure, so the tests (test/sections.test.ts) run it without a browser.

import type { Cell, Grid, Pill } from './types';

/** The parts of a panel (PanelDef, core/registry.tsx) that decide where it goes. */
type Panel = { id: string; fixed?: 'top' | 'bottom'; covers?: string[]; kind?: string; replaces?: string[] };

/** The Today panel above the pills, in none of them (store.ts PINNED). */
const PINNED = 'focus';
/** The computer's last section: the panels on the page that are in no pill (the server knows this id). */
export const REST = '_rest';
/** In a project page's pill: the project's linked lists that no pill names, whichever project is open. */
export const LINKED = 'linked-lists';
const LIST = 'list-';

/** A project's page: the Standard layout ('project'), a named one ('projects-<layout id>', D93) or one project's own ('project-<id>'). */
export const isProject = (place: string) => place === 'project' || place.startsWith('project-') || place.startsWith('projects-');

const NOTE_KINDS = new Set(['note', 'list', 'todo', 'whiteboard']);

/** Today with no pills saved: Today (to-dos, habits), Notes (notes, lists, whiteboards on Today) and
 *  More (the rest), leaving out panels removed from the page and empty pills. */
export function usualTodayPills(panels: Panel[], removed: string[]): Pill[] {
  const shown = panels.filter((p) => !p.fixed && p.id !== PINNED && !removed.includes(p.id));
  // A panel that shows another's content (PanelDef.covers) keeps that one out of the usual pills.
  const covered = new Set(shown.flatMap((p) => p.covers ?? []));
  const list = shown.filter((p) => !covered.has(p.id));
  const main = ['today-list', 'todos', 'habits'].filter((id) => list.some((p) => p.id === id));
  const notes = list.filter((p) => NOTE_KINDS.has(p.kind ?? '')).map((p) => p.id);
  const rest = list.map((p) => p.id).filter((id) => !main.includes(id) && !notes.includes(id));
  return [
    { id: 'today', name: 'Today', icon: '🎯', panels: main },
    { id: 'notes', name: 'Notes', icon: '📚', panels: notes },
    { id: 'more', name: 'More', icon: null, panels: rest },
  ].filter((p) => p.panels.length);
}

/** Project pages with no pills saved. The same for every project: a project's lists are one entry (LINKED). */
export function usualProjectPills(panels: Panel[], removed: string[]): Pill[] {
  const ids = panels.filter((p) => !p.fixed && !p.id.startsWith(LIST) && !removed.includes(p.id)).map((p) => p.id);
  const take = (...want: string[]) => want.filter((id) => id === LINKED || ids.includes(id));
  const work = take('session', 'board', LINKED);
  const notes = take('notes', 'notebooks');
  const files = take('whiteboards', 'resources');
  const named = new Set([...work, ...notes, ...files]);
  return [
    { id: 'work', name: 'Work', icon: '🎯', panels: work },
    { id: 'notes', name: 'Notes', icon: '📚', panels: notes },
    { id: 'files', name: 'Files', icon: '📎', panels: files },
    { id: 'more', name: 'More', icon: null, panels: ids.filter((id) => !named.has(id)) },
  ].filter((p) => p.panels.length);
}

/** What a new layout for project pages can start from (D93): the page on screen, or the usual pills in another order. */
export const LAYOUT_STARTS = [
  { id: 'copy', label: 'A copy of this page' },
  { id: 'notes', label: 'Notes first' },
  { id: 'files', label: 'Files first' },
] as const;
export type LayoutStart = (typeof LAYOUT_STARTS)[number]['id'];
export const startPills = (usual: Pill[], first: LayoutStart): Pill[] => [...usual.filter((p) => p.id === first), ...usual.filter((p) => p.id !== first)];

/** A pill's panel ids with LINKED replaced by the project's lists that no pill names. */
export function memberIds(pill: Pill, pills: Pill[], panels: Panel[], removed: string[]): string[] {
  const named = new Set(pills.flatMap((p) => p.panels));
  const lists = panels.filter((p) => p.id.startsWith(LIST) && !named.has(p.id) && !removed.includes(p.id)).map((p) => p.id);
  // Only the first pill that asks for them has them, so a list is not on the page twice.
  const first = pills.find((p) => p.panels.includes(LINKED))?.id;
  return pill.panels.flatMap((id) => (id !== LINKED ? [id] : pill.id === first ? lists : []));
}

/** The panels on the page that no pill shows. */
export function looseIds(pills: Pill[], panels: Panel[], removed: string[]): string[] {
  const held = new Set(pills.flatMap((p) => memberIds(p, pills, panels, removed)));
  const shown = (p: Panel) => held.has(p.id) || !!p.replaces?.some((id) => held.has(id));
  const covered = new Set(panels.filter(shown).flatMap((p) => p.covers ?? []));
  return panels.filter((p) => !p.fixed && p.id !== PINNED && !removed.includes(p.id) && !shown(p) && !covered.has(p.id)).map((p) => p.id);
}

/** These panels' places on the page's own grid, moved up to close the room the other panels took. */
function closeUp(cells: Record<string, Cell> | undefined, ids: string[]): Record<string, Cell> | undefined {
  const mine = ids.filter((id) => cells?.[id]).map((id) => [id, cells![id]] as const);
  if (!mine.length) return undefined;
  mine.sort(([, a], [, b]) => a.y - b.y || a.x - b.x);
  const out: Record<string, Cell> = {};
  const over = (a: Cell, b: Cell) => a.x < b.x + b.w && b.x < a.x + a.w;
  for (const [id, c] of mine) out[id] = { ...c, y: Math.max(0, ...Object.values(out).filter((o) => over(o, c)).map((o) => o.y + o.h)) };
  return out;
}

/** The layout of a pill that has not been arranged yet: its panels' places, sizes and names on the page
 *  as it was before it had sections. `phone`: also for a phone (project pages, which had no pills there). */
export function startGrid(ids: string[], own: Grid | null, page: Grid | null, phone: boolean): Grid | null {
  if (!page) return own;
  const cells = own?.cells ?? closeUp(page.cells, ids);
  const narrow = own?.phone ?? (phone ? closeUp(page.phone, ids) : undefined);
  const pick = <T,>(rec: Record<string, T> | undefined) => Object.fromEntries(Object.entries(rec ?? {}).filter(([id]) => ids.includes(id)));
  const items = own && Object.keys(own.items).length ? own.items : pick(page.items);
  const panels = own?.cells ? own.panels : { ...pick(page.panels), ...own?.panels };
  const out: Grid = { items, removed: [] };
  if (cells) out.cells = cells;
  if (narrow) out.phone = narrow;
  if (panels && Object.keys(panels).length) out.panels = panels;
  return out;
}
