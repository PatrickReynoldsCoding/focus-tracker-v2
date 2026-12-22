// The saved layout of a page (GET /api/layout/<place>): the desktop grid, Today's pills, each
// pill's own grid and the switches. One copy per mode and place, shared by every component that
// needs it (the grid, the phone's stack, the pills, Today settings). A change shows at once and is saved behind;
// a refused save puts the old one back with a message.

import { useEffect, useReducer } from 'preact/hooks';
import { del, get, HttpError, mode, newId, patch, post, put, say, undo, version } from '../../core/api';
import * as offline from '../../core/offline';
import { signal, useSignal } from '../../core/signal';
import { readyLayout, readyPage } from '../../../../src/core/ready-layouts';
import type { Grid, Pill } from './types';

export type { Cell, Grid, PanelPrefs, Pill, Pos } from './types';
export type View = { focusCard?: 'compact' | 'full' | 'hidden'; pillCounts?: boolean; pillSwipe?: boolean; pillLast?: boolean; pillAll?: boolean };
/** grid: the page's grid (on Today, the All pill's); grids: each pill's own grid, by pill id.
 *  own (project pages): the projects with pills of their own, kept as the place 'project-<id>' (D92).
 *  layouts, uses (project pages): the named layouts, and the one each project uses (D93).
 *  panels: the Desktop page's own panel ids (null = the usual ones, `usual`); other pages have none. */
export type LayoutData = { grid: Grid | null; pills: Pill[] | null; grids: Record<string, Grid>; view: View; panels?: string[] | null; usual?: string[]; own?: string[]; layouts?: NamedLayout[]; uses?: Record<string, string> };
const EMPTY: LayoutData = { grid: null, pills: null, grids: {}, view: {} };
/** A place with nothing saved: a ready-made layout (D94) is itself. */
function unsaved(place: string): LayoutData {
  const start = readyPage(place);
  return start ? { ...EMPTY, grid: start.grid, pills: start.pills, grids: start.grids } : EMPTY;
}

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
    if (rev === localRev && inFlight === 0 && mode.value === m) set(m, place, { grid: d.grid, pills: d.pills, grids: d.grids ?? {}, view: d.view ?? {}, panels: d.panels, usual: d.usual, own: d.own, layouts: d.layouts, uses: d.uses });
  } catch {
    // Offline with no saved copy, or the server is unhappy: draw the default layout.
    if (!cache.value[k]) set(m, place, unsaved(place));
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

export const layoutNow = (place: string): LayoutData => cache.value[keyOf(mode.value, place)] ?? unsaved(place);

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
/** Back to the usual pills (a ready-made layout: its own). */
export const resetPills = (place: string) => saveLayout(place, { pills: unsaved(place).pills }, () => del(`${path(place)}/pills`));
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
/** The place that keeps a named layout (D93). */
export const namedPlace = (layoutId: string) => `projects-${layoutId}`;
export type NamedLayout = { id: string; name: string };
/** The layouts always there: the one projects use until they pick, and a project's own. */
export const STANDARD = 'standard';
export const OWN = 'own';

/** The layout a project uses: OWN, STANDARD, or the id of a ready-made one or one made here. `shared` is the place 'project'. */
export function layoutOf(shared: LayoutData | undefined, projectId: string): string {
  if (shared?.own?.includes(projectId)) return OWN;
  const id = shared?.uses?.[projectId];
  return id && (readyLayout(id) || shared?.layouts?.some((l) => l.id === id)) ? id : STANDARD;
}
/** The place that keeps it. */
export const placeOf = (layout: string, projectId: string) => (layout === OWN ? ownPlace(projectId) : layout === STANDARD ? 'project' : namedPlace(layout));

/** Show a place as the server is about to save it, so it is not asked for meanwhile. */
function prefill(place: string, d: LayoutData) {
  set(mode.value, place, d);
  loadedAt.set(keyOf(mode.value, place), version.value);
}
/** The place 'project' with a project using another layout. */
function using(shared: LayoutData, projectId: string, layout: string): Partial<LayoutData> {
  const { [projectId]: _before, ...uses } = shared.uses ?? {};
  const own = (shared.own ?? []).filter((id) => id !== projectId);
  return { own: layout === OWN ? [...own, projectId] : own, uses: layout === OWN || layout === STANDARD ? uses : { ...uses, [projectId]: layout } };
}

/** Change the layout a project uses. Its own starts as a copy of the one on screen (`pills`). */
export async function chooseLayout(projectId: string, layout: string, pills: Pill[]): Promise<boolean> {
  const shared = layoutNow('project');
  const from = layoutNow(placeOf(layoutOf(shared, projectId), projectId));
  if (layout === OWN) prefill(ownPlace(projectId), { ...from, pills });
  return saveLayout('project', using(shared, projectId, layout), () => post('/layout/project/use', { project: projectId, layout, pills: from.pills ? undefined : pills }));
}

/** Make a layout, a copy of the page on screen, and use it for this project. */
export async function createLayout(projectId: string, name: string, pills: Pill[]): Promise<boolean> {
  const shared = layoutNow('project');
  const from = layoutNow(placeOf(layoutOf(shared, projectId), projectId));
  const id = newId();
  prefill(namedPlace(id), { ...from, pills });
  const layouts = [...(shared.layouts ?? []), { id, name }];
  return saveLayout('project', { layouts, ...using(shared, projectId, id) }, () => post('/layout/project/layouts', { id, name, project: projectId, pills: from.pills ? undefined : pills }));
}

export const renameLayout = (id: string, name: string) =>
  saveLayout('project', { layouts: (layoutNow('project').layouts ?? []).map((l) => (l.id === id ? { ...l, name } : l)) }, () => patch(`/layout/project/layouts/${id}`, { name }));

/** Delete a layout: the projects that used it are on Standard again. */
export function deleteLayout(id: string) {
  const { layouts = [], uses = {} } = layoutNow('project');
  return saveLayout('project', { layouts: layouts.filter((l) => l.id !== id), uses: Object.fromEntries(Object.entries(uses).filter(([, used]) => used !== id)) }, () => del(`/layout/project/layouts/${id}`));
}

/** "Reset this pill": back to its usual layout, undoable from the message. */
export async function resetPillGrid(place: string, pill: string, noun = 'pill') {
  const grids = { ...layoutNow(place).grids };
  const start = unsaved(place).grids[pill];
  if (start) grids[pill] = start;
  else delete grids[pill];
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
