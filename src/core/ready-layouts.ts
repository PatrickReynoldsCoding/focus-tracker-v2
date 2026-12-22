// The ready-made layouts for project pages (DECISIONS D94), used by the server and by the web app.
// Each is the page 'projects-<id>' (src/modules/layout.ts), always there: what is saved for that page
// goes over it, so a change to it is kept and a reset brings this back. Places are cells: 12 columns,
// rows of 44 px; `h` is the most a panel takes. A panel without a place goes below the others.

type Cell = { x: number; y: number; w: number; h: number };
type ReadyGrid = { items: Record<string, never>; removed: string[]; cells?: Record<string, Cell> };
type ReadyPill = { id: string; name: string; icon: string | null; panels: string[] };
export type ReadyLayout = { id: string; name: string; hint: string; grid: ReadyGrid | null; pills: ReadyPill[]; grids: Record<string, ReadyGrid> };

/** A section: its panels in order (a phone's order), each with [x, y, w, h], or null for below the others. */
type Section = [id: string, name: string, icon: string | null, panels: Record<string, [number, number, number, number] | null>];

function ready(id: string, name: string, hint: string, sections: Section[], removed: string[] = []): ReadyLayout {
  return {
    id,
    name,
    hint,
    grid: removed.length ? { items: {}, removed } : null,
    pills: sections.map(([pill, title, icon, panels]) => ({ id: pill, name: title, icon, panels: Object.keys(panels) })),
    grids: Object.fromEntries(
      sections.map(([pill, , , panels]) => [pill, { items: {}, removed: [], cells: Object.fromEntries(Object.entries(panels).flatMap(([p, c]) => (c ? [[p, { x: c[0], y: c[1], w: c[2], h: c[3] }]] : []))) }]),
    ),
  };
}

const WORK: Section = ['work', 'Work', '🎯', { session: [0, 0, 12, 3], board: [0, 3, 12, 14], 'linked-lists': null }];

export const READY_LAYOUTS: ReadyLayout[] = [
  ready('sidebyside', 'Side by side', 'The board with the notes beside it', [
    ['work', 'Work', '🎯', { session: [0, 0, 12, 3], board: [0, 3, 8, 14], notes: [8, 3, 4, 14], 'linked-lists': null }],
    ['files', 'Files', '📎', { resources: [0, 0, 6, 8], whiteboards: [6, 0, 6, 8] }],
    ['more', 'More', null, { notebooks: [0, 0, 6, 6], links: [6, 0, 6, 6], habits: [0, 6, 6, 6], sessions: [6, 6, 6, 6] }],
  ]),
  ready('writing', 'Writing', 'Big notes, with files beside them', [
    ['write', 'Write', '📚', { notes: [0, 0, 8, 16], resources: [8, 0, 4, 8], notebooks: [8, 8, 4, 8] }],
    WORK,
    ['more', 'More', null, { whiteboards: [0, 0, 6, 6], links: [6, 0, 6, 6], habits: [0, 6, 6, 6], sessions: [6, 6, 6, 6] }],
  ]),
  ready('research', 'Research', 'Resources first, notes beside them', [
    ['sources', 'Sources', '🧠', { resources: [0, 0, 7, 14], notes: [7, 0, 5, 14] }],
    ['ideas', 'Ideas', '✨', { whiteboards: [0, 0, 4, 8], notebooks: [4, 0, 4, 8], links: [8, 0, 4, 8] }],
    WORK,
    ['more', 'More', null, { habits: [0, 0, 6, 6], sessions: [6, 0, 6, 6] }],
  ]),
  ready('drawing', 'Drawing', 'Whiteboards across the top', [
    ['draw', 'Draw', '✨', { whiteboards: [0, 0, 12, 12] }],
    ['notes', 'Notes and files', '📚', { notes: [0, 0, 6, 10], resources: [6, 0, 6, 10], notebooks: [0, 10, 12, 6] }],
    WORK,
    ['more', 'More', null, { links: [0, 0, 4, 6], habits: [4, 0, 4, 6], sessions: [8, 0, 4, 6] }],
  ]),
  ready('together', 'All together', 'Every panel in one section', [
    [
      'all',
      'Project',
      '🏠',
      {
        session: [0, 0, 12, 3],
        board: [0, 3, 12, 12],
        notes: [0, 15, 4, 8],
        resources: [4, 15, 4, 8],
        whiteboards: [8, 15, 4, 8],
        notebooks: [0, 23, 4, 6],
        links: [4, 23, 4, 6],
        habits: [8, 23, 4, 6],
        sessions: [0, 29, 12, 6],
        'linked-lists': null,
      },
    ],
  ]),
  ready('simple', 'Simple', 'Only the board, lists and notes', [['work', 'Work', '🎯', { board: [0, 0, 12, 14], notes: [0, 14, 12, 10], 'linked-lists': null }]], [
    'session',
    'notebooks',
    'whiteboards',
    'resources',
    'links',
    'habits',
    'sessions',
  ]),
];

export const readyLayout = (id: string | undefined): ReadyLayout | undefined => READY_LAYOUTS.find((l) => l.id === id);

const PAGE = 'projects-';
/** The ready-made layout a page ('projects-<id>') starts as, if it is one. */
export const readyPage = (page: string): ReadyLayout | undefined => (page.startsWith(PAGE) ? readyLayout(page.slice(PAGE.length)) : undefined);
