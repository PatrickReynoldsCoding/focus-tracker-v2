// What the Panel gallery lists (D72), worked out from the registry each time: the real panels, the
// square ones you can add, move, resize and remove on a page. Those are the panels of the places a
// panel layout arranges (the grid of Today, which the Desktop page also draws, and of a project
// page), less the fixed ones drawn above or below the grid, also those whose flag is off or that
// another panel replaces; the panel sources of those places; and the drawn copies of the Android
// widgets. A panel registered for more than one such place is one card that says where it can go.
// Nothing here names a panel, so a grid panel or a grid place registered tomorrow is listed with no
// change to the gallery; a place no group claims goes to Other.

/** What the gallery reads of a registered panel (core/registry.tsx PanelDef; kept apart here so this
 *  file has no browser code and the tests can load it). */
export interface PanelDef<P = any> {
  id: string;
  title?: string;
  order: number;
  feature?: string;
  wide?: boolean;
  override?: boolean;
  description?: string;
  icon?: string;
  alwaysShown?: boolean;
  fixed?: 'top' | 'bottom';
  attachTo?: string;
  kind?: string;
  replaces?: string[];
  covers?: string[];
  scope?: 'profile' | 'all' | 'device';
  render: (props: P) => any;
  small?: (props: P) => any;
  compact?: (props: P) => any;
  count?: (props: P) => string | number | null | undefined;
  oneCopy?: (props: P) => string | null;
  summary?: () => string | null | undefined;
}
export interface PanelSourceDef {
  id: string;
  title?: string;
  order: number;
  feature?: string;
}

/** The registry as the gallery reads it (core/registry.tsx: allPlaces, allGridPlaces, allPanels, allSources). */
export interface RegistryView {
  places: () => string[];
  /** The places some panel layout arranges: the pages with a movable grid. */
  gridPlaces: () => string[];
  panels: (place: string) => PanelDef<any>[];
  sources: (place: string) => PanelSourceDef[];
}

/** A drawn copy of something that is not a web panel (an Android widget), as the catalogue needs it. */
export interface CopyInfo {
  id: string;
  title: string;
  /** Where it lives, for "By page" (android). */
  place: string;
  description?: string;
  /** The names of its versions (sizes). */
  versions: string[];
}

/** A version the gallery can draw: the panel as it is, its small and compact versions, its pill,
 *  a view (Board / List, a phone's short focus card), or a size of a drawn copy. */
export type VersionKind = 'full' | 'small' | 'compact' | 'pill' | 'view' | 'android';

export interface Entry {
  /** Unique: `<place>/<panel id>`, `<place>/source:<id>` or `<place>/copy:<id>` (the first place it can go). */
  key: string;
  /** The place it is drawn for here (its first place). */
  place: string;
  /** Every place it can go, in the registry's order (more than one when the same panel is registered for several). */
  places: string[];
  id: string;
  title: string;
  what: 'panel' | 'source' | 'copy';
  /** The flag it needs (off: still listed, marked off). */
  feature?: string;
  versions: VersionKind[];
  /** Its group "By use". */
  group: string;
  description?: string;
  panel?: PanelDef<any>;
  source?: PanelSourceDef;
  copy?: CopyInfo;
}

export interface Group {
  id: string;
  label: string;
  about: string;
}

/** The groups "By use", in order (a group with nothing in it is not shown). */
export const GROUPS: Group[] = [
  { id: 'day', label: 'Your day', about: 'Panels for Today. Each can also go in a pill, a pop-out window or on the Desktop page.' },
  { id: 'projects', label: 'Projects', about: 'Panels on a project’s page. Example project: Kitchen renovation.' },
  { id: 'files', label: 'Files on a page', about: 'One panel for each note, list, to-do or whiteboard put on Today, and each list linked to a project (panel sources).' },
  { id: 'apps', label: 'Phone & desktop apps', about: 'The Android widgets are drawn by the phone, not the web app: these are HTML copies of their layouts, filled from the same example data. The GNOME desktop app shows the Desktop page, so its panels are the ones above.' },
  { id: 'other', label: 'Other', about: 'Pages with a movable grid that no group claims yet. Give a new place a group in features/panel-gallery/catalogue.ts.' },
];

/** Which group each place belongs to "By use"; panel sources are Files on a page. */
const PLACE_GROUP: Record<string, string> = {
  today: 'day',
  project: 'projects',
  android: 'apps',
};
export const groupOf = (place: string, what: Entry['what']): string => (what === 'source' ? 'files' : (PLACE_GROUP[place] ?? 'other'));

/** The page each place is on, for "By page" (a place not named here shows as its own name). */
export const PAGES: Record<string, string> = {
  today: 'Today and the Desktop page',
  project: 'Project page',
  android: 'Android widgets',
};
export const pageOf = (place: string) => PAGES[place] ?? place;
const PAGE_ORDER = Object.keys(PAGES);
export const pageRank = (place: string) => {
  const i = PAGE_ORDER.indexOf(place);
  return i < 0 ? PAGE_ORDER.length : i;
};

/** Where a place's panels can go, as the small tags on a card (the Desktop page draws Today's panels). */
const WHERE: Record<string, string[]> = { today: ['Today', 'Desktop'], project: ['Project'] };
export const whereOf = (places: string[]): string[] => [...new Set(places.flatMap((p) => WHERE[p] ?? [p.replace(/^./, (c) => c.toUpperCase())]))];

/** Flags of tools that float over a page rather than sit in its grid: the sticky notes (their layer
 *  and their buttons card). The owner does not count them as panels (2026-11-29). */
const TOOL_FLAGS = new Set(['stickies']);

/** A panel of a grid place that sits in the grid: not drawn above or below it, and not a floating tool. */
export const isGridPanel = (p: PanelDef<any>) => !p.fixed && !(p.feature && TOOL_FLAGS.has(p.feature));

/** The same panel registered for two places: the same id, and the same code or the same name and
 *  description (a habits list on Today and a project's habits share an id but are not the same). */
const samePanel = (a: PanelDef<any>, b: PanelDef<any>) => a.id === b.id && (a.render === b.render || ((a.title ?? '') === (b.title ?? '') && (a.description ?? '') === (b.description ?? '')));

/** Panels with views of their own (the board's Board and List views). */
const PANEL_VIEWS: Record<string, true> = { 'project/board': true };

/** The versions a panel has, from what it registers. */
export function versionsOf(place: string, p: PanelDef<any>): VersionKind[] {
  // A panel with views is drawn once for each view in place of its one full version.
  const v: VersionKind[] = hasViews(place, p.id) ? ['full', 'view'] : ['full'];
  if (p.small) v.push('small');
  if (p.compact) v.push('compact');
  if (p.count) v.push('pill');
  return v;
}
export const hasViews = (place: string, id: string) => !!PANEL_VIEWS[`${place}/${id}`];

const titleOf = (p: { id: string; title?: string }) => p.title ?? p.id.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Every grid panel, panel source and drawn copy, each once (an `override` keeps one entry, as the registry does). */
export function catalogue(reg: RegistryView, copies: CopyInfo[] = []): Entry[] {
  const out: Entry[] = [];
  const grid = new Set(reg.gridPlaces());
  for (const place of reg.places().filter((p) => grid.has(p))) {
    for (const p of reg.panels(place).filter(isGridPanel)) {
      const same = out.find((e) => e.what === 'panel' && samePanel(e.panel!, p));
      if (same) same.places.push(place);
      else out.push({ key: `${place}/${p.id}`, place, places: [place], id: p.id, title: titleOf(p), what: 'panel', feature: p.feature, versions: versionsOf(place, p), group: groupOf(place, 'panel'), description: p.description, panel: p });
    }
    for (const s of reg.sources(place)) {
      out.push({ key: `${place}/source:${s.id}`, place, places: [place], id: s.id, title: `${titleOf(s)} (one panel per file)`, what: 'source', feature: s.feature, versions: ['full', 'small', 'pill'], group: groupOf(place, 'source'), source: s });
    }
  }
  for (const c of copies) {
    out.push({ key: `${c.place}/copy:${c.id}`, place: c.place, places: [c.place], id: c.id, title: c.title, what: 'copy', versions: ['android'], group: groupOf(c.place, 'copy'), description: c.description, copy: c });
  }
  return out;
}

/** Small words on a card: what the registry says about the panel. */
export function tagsOf(e: Entry, flags: Record<string, boolean>): { text: string; kind?: 'flag' | 'off' }[] {
  const t: { text: string; kind?: 'flag' | 'off' }[] = [];
  if (e.feature) t.push(flags[e.feature] ? { text: `flag ${e.feature}`, kind: 'flag' } : { text: `off · ${e.feature}`, kind: 'off' });
  const p = e.panel;
  if (p?.alwaysShown) t.push({ text: 'always shown' });
  if (p?.attachTo) t.push({ text: `under ${p.attachTo}` });
  if (p?.kind) t.push({ text: p.kind });
  if (p?.replaces?.length) t.push({ text: `replaces ${p.replaces.join(', ')}` });
  if (p?.covers?.length) t.push({ text: `covers ${p.covers.join(', ')}` });
  if (p?.oneCopy) t.push({ text: 'one copy' });
  if (p?.override) t.push({ text: 'override' });
  if (e.what === 'copy') t.push({ text: 'drawn copy, not the phone’s own' });
  return t;
}

/** Whether an entry matches the search box (title, id, place, page, description). */
export function matches(e: Entry, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [e.title, e.id, ...e.places, ...e.places.map(pageOf), ...whereOf(e.places), e.description ?? '', e.feature ?? ''].some((x) => x.toLowerCase().includes(s));
}

/** The version filter chips. */
export const VERSION_CHIPS: { id: VersionKind | 'all'; label: string }[] = [
  { id: 'all', label: 'All versions' },
  { id: 'full', label: 'Full' },
  { id: 'small', label: 'Small (under 420 px)' },
  { id: 'compact', label: 'Compact' },
  { id: 'pill', label: 'Pill' },
  { id: 'view', label: 'Views' },
  { id: 'android', label: 'Android' },
];
