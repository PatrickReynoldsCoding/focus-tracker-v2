// The saved layout of a page (GET /api/layout/<place>): the desktop grid, Today's pills, each
// pill's own grid and the switches. One copy per mode and place, shared by every component that
// needs it (the grid, the phone's stack, the pills, Today settings). A change shows at once and is saved behind;
// a refused save puts the old one back with a message.

import { useEffect, useReducer } from 'preact/hooks';
import { del, get, HttpError, mode, newId, post, put, say, undo, version } from '../../core/api';
import * as offline from '../../core/offline';
import { signal, useSignal } from '../../core/signal';
import type { Grid, Pill } from './types';

export type { Cell, Grid, PanelPrefs, Pill, Pos } from './types';
export type View = { focusCard?: 'compact' | 'full' | 'hidden'; pillCounts?: boolean; pillSwipe?: boolean; pillLast?: boolean; pillAll?: boolean };
/** grid: the page's grid (on Today, the All pill's); grids: each pill's own grid, by pill id.
 *  own (project pages): the projects with pills of their own, kept as the place 'project-<id>' (D92).
 *  panels: the Desktop page's own panel ids (null = the usual ones, `usual`); other pages have none. */
export type LayoutData = { grid: Grid | null; pills: Pill[] | null; grids: Record<string, Grid>; view: View; panels?: string[] | null; usual?: string[]; own?: string[] };
const EMPTY: LayoutData = { grid: null, pills: null, grids: {}, view: {} };

export const COLS = 12;
export const MAX_PILLS = 12;
export const PILL_NAME_MAX = 24;
/** A new, empty pill (its id is made on this device). */
export const newPill = (): Pill => ({ id: `p${newId()}`, name: '', icon: null, panels: [] });
/** The icons a pill may have (the server checks the same list). */
export const PILL_ICONS = ['🏠', '💼', '🛒', '🧠', '💪', '📚', '🎯', '📅', '✨', '🌙', '📎'];

const cache = signal<Record<string, LayoutData>>({});
const loadedAt = new Map<string, number>();
/** Bumped by every change made here, so an answer that left before it does not undo it on screen. */
let localRev = 0;
let inFlight = 0;

const path = (place: string) => `/layout/${place}`;
const keyOf = (m: string, place: string) => `${m}|${place}`;

function set(m: string, place: string, d: LayoutData) {
  cache.value = { ...cache.value, [keyOf(m, place)]: d };
}

async function load(m: string, place: string, v: number) {
  const k = keyOf(m, place);
  if (loadedAt.get(k) === v) return;
  loadedAt.set(k, v);
  if (!cache.value[k] && offline.enabled()) {
    // The saved copy first, so the page opens in its own layout, not the default one.
    const c = await offline.readCopy(m, path(place));
    if (c && !cache.value[k]) set(m, place, { ...EMPTY, ...(c.data as LayoutData) });
  }
  const rev = localRev;
  try {
    const d = await get<LayoutData>(path(place));
    if (rev === localRev && inFlight === 0 && mode.value === m) set(m, place, { grid: d.grid, pills: d.pills, grids: d.grids ?? {}, view: d.view ?? {}, panels: d.panels, usual: d.usual, own: d.own });
  } catch {
    // Offline with no saved copy, or the server is unhappy: draw the default layout.
    if (!cache.value[k]) set(m, place, EMPTY);
  }
}

/** The layout of a place in the current mode (undefined while the first copy loads). */
export function useLayout(place: string): LayoutData | undefined {
  const m = useSignal(mode);
  const v = useSignal(version);
  const c = useSignal(cache);
  useEffect(() => {
    load(m, place, v);
  }, [m, place, v]);
  return c[keyOf(m, place)];
}

export const layoutNow = (place: string): LayoutData => cache.value[keyOf(mode.value, place)] ?? EMPTY;

/** Change part of a place's layout on screen, then send it. A refusal puts the old one back. */
export async function saveLayout(place: string, patchData: Partial<LayoutData>, send: () => Promise<unknown>): Promise<boolean> {
  const m = mode.value;
  const before = layoutNow(place);
  const next = { ...before, ...patchData };
  localRev++;
  set(m, place, next);
  if (offline.enabled()) offline.saveCopy(m, path(place), next);
  inFlight++;
  try {
    await send();
    return true;
  } catch (err) {
    if (mode.value === m) set(m, place, before);
    if (offline.enabled()) offline.saveCopy(m, path(place), before);
    if (!(err instanceof HttpError && err.status === 401)) say(`Not saved: ${(err as Error).message}`, 'error');
    return false;
  } finally {
    inFlight--;
  }
}

export const saveGrid = (place: string, grid: Grid) => saveLayout(place, { grid }, () => put(`${path(place)}/grid`, grid));
export const savePills = (place: string, pills: Pill[]) => saveLayout(place, { pills }, () => put(`${path(place)}/pills`, { pills }));
/** One pill's own grid (the desktop's layout inside that pill). */
export const savePillGrid = (place: string, pill: string, grid: Grid) =>
  saveLayout(place, { grids: { ...layoutNow(place).grids, [pill]: { ...grid, removed: [] } } }, () => put(`${path(place)}/grids/${pill}`, grid));
/** Delete a pill and keep its panels: a note or list shown only there (not on the page: `onPage`) goes on Today. */
export async function deletePill(place: string, pills: Pill[], pill: Pill, onPage: (id: string) => boolean): Promise<boolean> {
  const next = pills.filter((p) => p.id !== pill.id);
  const lost = place === 'today' && pill.panels.some((id) => !onPage(id) && !next.some((p) => p.panels.includes(id)));
  if (!lost) return savePills(place, next);
  const body = { pills: layoutNow(place).pills ? undefined : pills };
  const ok = await saveLayout(place, { pills: next }, () => post(`/layout/${place}/pills/${pill.id}/delete`, body));
  if (ok) version.value++;
  return ok;
}

/** The place that keeps one project's own pills. */
export const ownPlace = (projectId: string) => `project-${projectId}`;
/** Give a project its own pills, starting as a copy of the shared ones, or put it back on those (D92). */
export async function setOwnPills(projectId: string, own: boolean, pills: Pill[]): Promise<boolean> {
  const shared = layoutNow('project');
  const list = (shared.own ?? []).filter((id) => id !== projectId);
  if (own) {
    // What the server is about to copy, so it is not asked for while it does.
    set(mode.value, ownPlace(projectId), { ...shared, pills });
    loadedAt.set(keyOf(mode.value, ownPlace(projectId)), version.value);
  }
  return saveLayout('project', { own: own ? [...list, projectId] : list }, () => post('/layout/project/own', { project: projectId, own, pills: shared.pills ? undefined : pills }));
}
/** "Reset this pill": back to its usual layout, undoable from the message. */
export async function resetPillGrid(place: string, pill: string, noun = 'pill') {
  const grids = { ...layoutNow(place).grids };
  delete grids[pill];
  const ok = await saveLayout(place, { grids }, () => del(`${path(place)}/grids/${pill}`));
  if (ok) say(`This ${noun} is back to its usual layout.`, 'info', { label: 'Undo', run: undo });
}
/** The whole view is sent each time, so two changes waiting offline (merged into one) lose nothing.
 *  For every profile (scope 'all', D46) only the switches changed are sent. */
export function saveView(place: string, change: View, scope: 'profile' | 'all' = 'profile') {
  const view = { ...layoutNow(place).view, ...change };
  return saveLayout(place, { view }, () => put(`${path(place)}/view`, scope === 'all' ? { ...change, scope } : view));
}

/** True while the media query matches (re-renders when it changes). */
export function useMedia(query: string): boolean {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const mq = mediaQuery(query);
  useEffect(() => {
    const on = () => force(undefined as never);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [mq]);
  return mq.matches;
}
const queries = new Map<string, MediaQueryList>();
const mediaQuery = (q: string) => queries.get(q) ?? (queries.set(q, matchMedia(q)), queries.get(q)!);


/** The Today panel pinned above the pills (not in any pill). */
export const PINNED = 'focus';

/** Desktop: the movable grid and pop-out windows. Phone: panels one under the other, swipe between pills. */
export const DESKTOP = '(min-width: 900px)';
export const WINDOWS = '(min-width: 760px)';
export const PHONE = '(max-width: 759px)';

/** A panel's name for people: its title, else its id made readable. */
export const titleOf = (p: { id: string; title?: string }) => p.title ?? p.id.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());
