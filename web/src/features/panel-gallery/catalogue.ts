// What the Panel gallery lists (D72), worked out from the registry each time: the real panels, the
// square ones you can add, move, resize and remove on a page. Those are the panels of the places a
// panel layout arranges (the grid of Today, which the Desktop page also draws, and of a project
// page), less the fixed ones drawn above or below the grid (such as the sticky notes' layer), also those whose flag is off or that
// another panel replaces; every kind of panel the panel sources of those places make (a note, a
// list, a to-do list ... each its own card: PanelSourceDef.variants); and the drawn copies of the
// Android widgets. A panel registered for more than one such place is one card that says where it
// can go. Cards are grouped by what they are for (CONCEPTS: Notes, Lists, To-dos ...), so two panels
// for the same thing sit side by side. A grid panel, source or grid place registered tomorrow is
// listed with no change to the gallery; one no concept claims goes to Other.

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
  drawnBy?: string;
  variant?: string;
}
/** core/registry.tsx PanelVariant: one kind of panel a source makes. */
export interface PanelVariant {
  id: string;
  title: string;
  kind?: string;
  description?: string;
  drawnBy?: string;
  small?: boolean;
  feature?: string;
  fileTypes?: string[];
}
export interface PanelSourceDef {
  id: string;
  title?: string;
  order: number;
  feature?: string;
  resolve?: (id: string) => PanelDef<any> | null;
  variants?: PanelVariant[];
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
  /** The Android code it copies. */
  drawnBy?: string;
}

/** A version the gallery can draw: the panel as it is, its small and compact versions, its pill,
 *  a view (Board / List, a phone's short focus card), a source's panel drawn on its own as the
 *  Desktop page and a pop-out window draw it (`alone`), or a size of a drawn copy. */
export type VersionKind = 'full' | 'small' | 'compact' | 'pill' | 'view' | 'alone' | 'android';

export interface Entry {
  /** Unique: `<place>/<panel id>`, `<place>/source:<id>/<variant>` (`<place>/source:<id>` for a source
   *  that names no variants) or `<place>/copy:<id>` (the first place it can go). */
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
  /** What it is for (CONCEPTS), the default grouping. */
  concept: string;
  /** The code that draws it: '<file under web/src/features/>#<component>' (or a file alone), or for a drawn copy the Android code it copies. */
  drawnBy?: string;
  description?: string;
  panel?: PanelDef<any>;
  source?: PanelSourceDef;
  /** For a source's card: the kind of panel it shows (none: every panel the source makes). */
  variant?: PanelVariant;
  copy?: CopyInfo;
}

export interface Group {
  id: string;
  label: string;
  about: string;
}

/** What panels are for, in order: the gallery's default grouping, so every panel for one thing (every
 *  kind of note panel, say) is side by side. A concept with nothing in it is not shown. */
export const CONCEPTS: Group[] = [
  { id: 'notes', label: 'Notes', about: 'Every panel that shows a note: a note file, a project’s notes, on Today, a project page or the Desktop page.' },
  { id: 'lists', label: 'Lists', about: 'Plain lists (shopping, ideas) as panels, in full or one item at a time.' },
  { id: 'todos', label: 'To-dos', about: 'Panels with to-dos to tick: Today’s, and each to-do list put on a page.' },
  { id: 'habits', label: 'Habits', about: 'Habits with their check-ins.' },
  { id: 'focus', label: 'Focus & sessions', about: 'The day’s focus, work sessions and the Pomodoro.' },
  { id: 'board', label: 'Board', about: 'A project’s cards in their columns.' },
  { id: 'whiteboards', label: 'Whiteboards', about: 'Sketch boards: one on Today, or a project’s list of them.' },
  { id: 'resources', label: 'Resources & links', about: 'Links, files and linked items of a project.' },
  { id: 'criteria', label: 'Acceptance criteria', about: 'What has to be true for a project to be done.' },
  { id: 'notebooks', label: 'Notebooks', about: 'A project’s shelf of notebooks, stacks fanning out (D79).' },
  { id: 'widgets', label: 'Widgets', about: 'The Android widgets are drawn by the phone, not the web app: these are HTML copies of their layouts, filled from the same example data. The GNOME desktop app shows the Desktop page, whose panels are Today’s.' },
  { id: 'other', label: 'Other', about: 'Panels no concept claims yet. Give one a concept in features/panel-gallery/catalogue.ts (CONCEPT_OF_ID).' },
];

/** A panel's concept from its kind (a source's panels; pickers group by it) ... */
const CONCEPT_OF_KIND: Record<string, string> = { note: 'notes', list: 'lists', todo: 'todos', whiteboard: 'whiteboards' };
/** ... else from its id (the same id on two pages is the same concept) ... */
const CONCEPT_OF_ID: Record<string, string> = {
  notes: 'notes',
  todos: 'todos',
  'today-list': 'todos',
  habits: 'habits',
  focus: 'focus',
  pomodoro: 'focus',
  session: 'focus',
  sessions: 'focus',
  board: 'board',
  whiteboards: 'whiteboards',
  resources: 'resources',
  links: 'resources',
  criteria: 'criteria',
  notebooks: 'notebooks',
};
/** ... else from where it lives; else Other. */
const CONCEPT_OF_PLACE: Record<string, string> = { android: 'widgets' };
export const conceptOf = (c: { kind?: string; id: string; place: string }): string =>
  (c.kind ? CONCEPT_OF_KIND[c.kind] : undefined) ?? CONCEPT_OF_ID[c.id] ?? CONCEPT_OF_PLACE[c.place] ?? 'other';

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
const WHERE: Record<string, string[]> = { today: ['Today', 'Desktop'], project: ['Project'], android: ['Phone widget'] };
export const whereOf = (places: string[]): string[] => [...new Set(places.flatMap((p) => WHERE[p] ?? [p.replace(/^./, (c) => c.toUpperCase())]))];

/** A panel of a grid place that sits in the grid: not drawn above or below it (`fixed`). */
export const isGridPanel = (p: PanelDef<any>) => !p.fixed;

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

/** The versions of a source's panel: as it is, small, in a pill (on Today), and drawn on its own by
 *  `resolve` where the Desktop page can hold it. */
function sourceVersions(place: string, s: PanelSourceDef, v?: PanelVariant): VersionKind[] {
  const out: VersionKind[] = ['full'];
  if (!v || v.small) out.push('small');
  if (place === 'today') out.push('pill');
  if (s.resolve && whereOf([place]).includes('Desktop')) out.push('alone');
  return out;
}

/** Every grid panel, every kind of panel each panel source makes, and every drawn copy, each once
 *  (an `override` keeps one entry, as the registry does). */
export function catalogue(reg: RegistryView, copies: CopyInfo[] = []): Entry[] {
  const out: Entry[] = [];
  const grid = new Set(reg.gridPlaces());
  for (const place of reg.places().filter((p) => grid.has(p))) {
    for (const p of reg.panels(place).filter(isGridPanel)) {
      const same = out.find((e) => e.what === 'panel' && samePanel(e.panel!, p));
      if (same) same.places.push(place);
      else
        out.push({
          key: `${place}/${p.id}`,
          place,
          places: [place],
          id: p.id,
          title: titleOf(p),
          what: 'panel',
          feature: p.feature,
          versions: versionsOf(place, p),
          concept: conceptOf({ kind: p.kind, id: p.id, place }),
          drawnBy: p.drawnBy,
          description: p.description,
          panel: p,
        });
    }
    for (const s of reg.sources(place)) {
      // A source that names no variants is one card with every panel it makes.
      for (const v of s.variants?.length ? s.variants : [undefined]) {
        out.push({
          key: v ? `${place}/source:${s.id}/${v.id}` : `${place}/source:${s.id}`,
          place,
          places: [place],
          id: s.id,
          title: v ? v.title : `${titleOf(s)} (one panel per file)`,
          what: 'source',
          feature: s.feature,
          versions: sourceVersions(place, s, v),
          concept: conceptOf({ kind: v?.kind, id: s.id, place }),
          drawnBy: v?.drawnBy,
          description: v?.description,
          source: s,
          variant: v,
        });
      }
    }
  }
  for (const c of copies) {
    out.push({ key: `${c.place}/copy:${c.id}`, place: c.place, places: [c.place], id: c.id, title: c.title, what: 'copy', versions: ['android'], concept: conceptOf({ id: c.id, place: c.place }), drawnBy: c.drawnBy, description: c.description, copy: c });
  }
  return out;
}

// ---------- panel types: one card per piece of code that draws panels ----------

/** A type of panel: every entry drawn by the same code (`drawnBy`), one card in the gallery and in
 *  Add panel's Browse panel types, listing where it is used ("Notes: on a project page · a note on
 *  Today · a project’s notes on Today"). An entry that names no drawing code is a type of its own. */
export interface PanelType {
  /** Its `drawnBy`, or the entry's key when it names none. */
  key: string;
  title: string;
  /** The first use's concept. */
  concept: string;
  drawnBy?: string;
  /** Every entry drawn by this code, in the catalogue's order; the first is the one the card draws. */
  uses: Entry[];
  /** Every place any use can go. */
  places: string[];
}

/** A component's name in words: 'ListPanel' → 'List panel', 'OneAtATime' → 'One at a time'. */
export const componentWords = (c: string) =>
  c
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .map((w, i) => (i ? w.toLowerCase() : w))
    .join(' ');

/** The words of a use's title that say where it is ("A list on Today" → "A list"). */
const WHERE_WORDS = /,?\s+(on Today|on the Desktop|on a project page|linked to the project)$/i;

/** A type's name: a grid panel's own (Notes), the one use's, else its uses' names without where they
 *  are ("List or to-do list", "List one at a time"), else the drawing component's in words. */
function typeTitle(uses: Entry[], drawnBy?: string): string {
  const panel = uses.find((u) => u.what === 'panel');
  if (panel) return panel.title;
  if (uses.length === 1 || !drawnBy) return uses[0].title;
  const names = [...new Set(uses.map((u) => u.title.replace(WHERE_WORDS, '').replace(/^An? /, '').trim()).filter(Boolean))].join(' or ');
  if (names) return names[0].toUpperCase() + names.slice(1);
  const [file, part] = drawnBy.split('#');
  return componentWords(part ?? file.split('/').pop()!.replace(/\.\w+$/, ''));
}

const PAGE_WORDS: Record<string, string> = { today: 'Today', project: 'a project page', android: 'the phone' };
/** How a use reads in a type's list: "a note on Today", "Notes on a project page". */
export function useLabel(e: Entry): string {
  if (e.what === 'panel') return `${e.title} on ${e.places.map((p) => PAGE_WORDS[p] ?? p).join(' and ')}`;
  return e.title.replace(/^A /, 'a ');
}

/** The catalogue as types: entries that share drawing code are one. */
export function panelTypes(entries: Entry[]): PanelType[] {
  const out: PanelType[] = [];
  const byKey = new Map<string, PanelType>();
  for (const e of entries) {
    const key = e.drawnBy ?? e.key;
    const t = byKey.get(key);
    if (t) {
      t.uses.push(e);
      for (const p of e.places) if (!t.places.includes(p)) t.places.push(p);
      continue;
    }
    const n: PanelType = { key, title: '', concept: e.concept, drawnBy: e.drawnBy, uses: [e], places: [...e.places] };
    byKey.set(key, n);
    out.push(n);
  }
  for (const t of out) t.title = typeTitle(t.uses, t.drawnBy);
  return out;
}

/** The types that can go on one place's page (Today, which the Desktop page and pills share, or a
 *  project page), each with only the uses that can: `canUse` says which (flags on, Add panel takes
 *  them). The copies of the Android widgets never can. */
export function placeTypes(types: PanelType[], place: string, canUse: (e: Entry) => boolean): PanelType[] {
  return types
    .map((t) => ({ ...t, uses: t.uses.filter((u) => u.what !== 'copy' && (u.what === 'source' ? u.place === place : u.places.includes(place)) && canUse(u)) }))
    .filter((t) => t.uses.length)
    .map((t) => ({ ...t, places: [place] }));
}

/** The file types a type's uses show (their kinds' `fileTypes`), for the file picker. */
export const fileTypesOf = (t: PanelType): string[] => [...new Set(t.uses.flatMap((u) => u.variant?.fileTypes ?? []))];

/** A `drawnBy` as a card shows it: the file's name and the component ('OnToday.tsx · NotePanel'; an
 *  index file with its folder: 'whiteboards/index.tsx · TodayBoard'). */
export function drawnByLabel(d?: string): string | null {
  if (!d) return null;
  const [file, part] = d.split('#');
  const name = /(^|\/)index\.\w+$/.test(file) ? file.split('/').slice(-2).join('/') : file.split('/').pop()!;
  return part ? `${name} · ${part}` : name;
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
  return [e.title, e.id, e.variant?.id ?? '', e.concept, e.drawnBy ?? '', ...e.places, ...e.places.map(pageOf), ...whereOf(e.places), e.description ?? '', e.feature ?? ''].some((x) => x.toLowerCase().includes(s));
}

/** The version filter chips. */
export const VERSION_CHIPS: { id: VersionKind | 'all'; label: string }[] = [
  { id: 'all', label: 'All versions' },
  { id: 'full', label: 'Full' },
  { id: 'small', label: 'Small (under 420 px)' },
  { id: 'compact', label: 'Compact' },
  { id: 'pill', label: 'Pill' },
  { id: 'view', label: 'Views' },
  { id: 'alone', label: 'Desktop / window' },
  { id: 'android', label: 'Android' },
];

/** The id of a type's card on the page. */
export const cardId = (t: { key: string }) => `pg-${t.key.replace(/[^\w-]/g, '_')}`;
