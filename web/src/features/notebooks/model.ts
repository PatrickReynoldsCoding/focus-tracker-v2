// Notebooks (DECISIONS D79): what the server answers (src/modules/notebooks.ts) and small helpers.
import type { FileItem, FilesFolder } from '../../core/registry';

export const FLAG = 'notebooks';
export const KIND = 'notebook';
export const COLORS = ['green', 'red', 'blue', 'teal', 'mustard', 'plum', 'orange', 'brown', 'charcoal'] as const;
export const MATERIALS = [
  { id: 'cloth', label: 'Cloth' },
  { id: 'leather', label: 'Leather' },
  { id: 'kraft', label: 'Kraft' },
] as const;

/** The papers a page can have; lined is the usual, and is not kept on the page (D97). */
export const PAPERS = [
  { id: 'lined', label: 'Lined', cls: 'nb-lined' },
  { id: 'grid', label: 'Squared', cls: 'nb-grid' },
  { id: 'dots', label: 'Dotted', cls: 'nb-dotted' },
  { id: 'plain', label: 'Plain', cls: 'nb-bare-paper' },
] as const;
export type Paper = (typeof PAPERS)[number]['id'];
/** A page of a notebook: a file, its paper, and whether it is a full spread (one big page across both sides: a drawing not made for one side). */
export type PageFile = FileItem & { paper?: Paper; spread?: boolean };

/** How far apart a paper's lines, squares or dots are, as a multiple of the usual (1, not kept): the notebook's own (D105). */
export type Spacing = Partial<Record<Exclude<Paper, 'plain'>, number>>;
/** The limits are the server's (src/modules/notebooks.ts). */
export const SPACING = { min: 0.7, max: 2, step: 0.1 };
/** What the paper's styles read it from (notebooks.css). */
export const spacingVars = (s: Spacing): [string, string][] => (['lined', 'grid', 'dots'] as const).map((paper) => [`--nb-space-${paper}`, String(s[paper] ?? 1)]);

export type Notebook = {
  id: string;
  name: string;
  parent_id: string | null;
  project_id: string | null;
  color: string;
  material: string;
  stack_id: string | null;
  order: string[];
  /** The bookmark ribbon: the page it was last left open at ("<type>:<id>", "section:<id>" or "contents"). */
  ribbon?: string | null;
  sections?: { id: string; name: string; color: string }[];
  spacing?: Spacing;
  pages: number;
  created: string;
  updated_at: string;
  /** Put on this project's shelf, not the project's own. */
  extra?: true;
};
export type Stack = { id: string; name: string };
export type Notebooks = { notebooks: Notebook[]; stacks: Stack[] };
/** A section of a notebook, in book order: `first` is the index in `pages` of its first page (the
 *  number of pages before its divider), `count` how many pages it has. */
export type Section = { id: string; name: string; color: string; first: number; count: number };
export type Book = { notebook: Notebook; stack: Stack | null; pages: PageFile[]; sections?: Section[] };

/** Each cover colour's E-ink pattern (eink.css has one per tag colour). */
const PATTERN: Record<string, string> = { green: 'green', red: 'red', blue: 'blue', teal: 'teal', mustard: 'yellow', plum: 'purple', orange: 'orange', brown: 'pink', charcoal: 'grey' };
export const patternOf = (color: string) => PATTERN[color] ?? 'grey';
/** The section a page (by index in `pages`) is in: the last divider before it; null for none. */
export function sectionOfPage(sections: Section[], index: number): Section | null {
  for (let i = sections.length - 1; i >= 0; i--) if (sections[i].first <= index) return sections[i];
  return null;
}

/** The cover a folder of kind notebook keeps in its meta (JSON text from the Files listing). */
export function coverOf(f: FilesFolder): { color: string; material: string } {
  let m: Record<string, unknown> = {};
  if (f.meta && typeof f.meta === 'object') m = f.meta as Record<string, unknown>;
  else if (typeof f.meta === 'string') {
    try {
      m = JSON.parse(f.meta) ?? {};
    } catch {
      m = {};
    }
  }
  return { color: String(m.color ?? 'green'), material: String(m.material ?? 'cloth') };
}

export const pagesLabel = (n: number) => `${n} page${n === 1 ? '' : 's'}`;
// ---------- opening and leaving the open notebook (#/nb/<id>/<face>) ----------

let flight: { rect: DOMRect; at: number } | null = null;
let cameFrom: string | null = null;
const lastFace = new Map<string, number>();
/** The page on that face: a full spread takes one face on a phone and two on a computer, so the same
 *  page can be another face once the screen has turned. */
const lastKey = new Map<string, string | null>();

/** Open a notebook. `from`: the cover tapped, which the book flies up from. */
export function openNotebook(id: string, from?: Element | null) {
  flight = from ? { rect: from.getBoundingClientRect(), at: Date.now() } : null;
  cameFrom = location.hash;
  lastFace.delete(id);
  location.hash = `/nb/${id}`;
}
/** The cover the book should fly up from, once, if it was tapped just now. */
export function takeFlight(): DOMRect | null {
  const f = flight;
  flight = null;
  return f && Date.now() - f.at < 2500 ? f.rect : null;
}
/** Keep the face on show in the address (no new history entry), so Back from a page returns to it. */
export function rememberFace(id: string, face: number, key: string | null) {
  lastFace.set(id, face);
  lastKey.set(id, key);
  history.replaceState(history.state, '', `#/nb/${id}/${face}`);
}
/** The face to open at: the one last shown here, else the address's; null: open from the cover. */
export function resumeFace(id: string, param: string | undefined): number | null {
  const kept = lastFace.get(id);
  if (kept !== undefined) return kept;
  const n = param === undefined ? NaN : Number(param);
  return Number.isFinite(n) ? n : null;
}
export const resumeKey = (id: string) => (lastFace.has(id) ? (lastKey.get(id) ?? null) : null);
/** The book was closed: the next opening starts from the cover, at the ribbon. */
export function forgetFace(id: string) {
  lastFace.delete(id);
}

// ---------- the ribbon: the page a notebook was last left open at, kept on the server. It is not
// drawn (D97: the owner had the ribbon taken off the page), but the book still opens there. ----------

export const RIBBON_CONTENTS = 'contents';
/** The ribbon as last moved on this device, before the server (or the saved copy) has it. */
const ribbonHere = new Map<string, string>();
export const keepRibbon = (id: string, key: string) => ribbonHere.set(id, key);
/** Where the ribbon lies: as moved here this session, else as the server has it. */
export const ribbonOf = (id: string, server: string | null | undefined) => ribbonHere.get(id) ?? server ?? null;
/** The face a ribbon opens at (0 is Contents): its page's face, or Contents when the page is gone. */
export function ribbonFace(keys: (string | null)[], ribbon: string | null): number {
  if (!ribbon || ribbon === RIBBON_CONTENTS) return 0;
  const i = keys.indexOf(ribbon);
  return i < 0 ? 0 : i;
}
/** Two ribbons are the same place: none at all is Contents. */
export const sameRibbon = (a: string | null | undefined, b: string | null | undefined) => (a || RIBBON_CONTENTS) === (b || RIBBON_CONTENTS);

/** Close the open notebook: back where it was opened from, else the Files tab's Notebooks. */
export function leaveBook() {
  if (cameFrom !== null) {
    cameFrom = null;
    history.back();
  } else location.hash = '/files?view=notebooks';
}

/** Notebooks grouped for a shelf or desk: loose ones and stacks, in name order, a stack where its first notebook is. */
export type ShelfItem = { kind: 'notebook'; nb: Notebook } | { kind: 'stack'; stack: Stack; items: Notebook[] };
export function shelfItems(notebooks: Notebook[], stacks: Stack[]): ShelfItem[] {
  const byStack = new Map<string, Notebook[]>();
  const out: ShelfItem[] = [];
  const known = new Map(stacks.map((s) => [s.id, s]));
  for (const nb of notebooks) {
    const s = nb.stack_id ? known.get(nb.stack_id) : undefined;
    if (!s) {
      out.push({ kind: 'notebook', nb });
      continue;
    }
    let items = byStack.get(s.id);
    if (!items) {
      byStack.set(s.id, (items = []));
      out.push({ kind: 'stack', stack: s, items });
    }
    items.push(nb);
  }
  return out;
}

/** Reduced motion asked for, or E-ink: pages turn at once, long pages scroll plainly. */
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.theme === 'eink';
