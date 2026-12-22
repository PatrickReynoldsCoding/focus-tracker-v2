// What a saved layout is made of (GET /api/layout/<place>). Types only, so members.ts and its tests need no browser.

/** A panel's place: column, width, order, a fixed height on a computer (h) and on a phone (ph). */
export type Pos = { x: number; y: number; w: number; h?: number | null; ph?: number | null };
/** A place in cells (free arranging, D65): column, row, width in columns, height in rows. */
export type Cell = { x: number; y: number; w: number; h: number };
/** cells / phone: free places (flag free-panels) on a computer (12 columns) and a phone (4). */
/** A panel's own settings here (D84): grow false keeps it within its height (it scrolls); the usual grows it
 *  to its content. title: its name on this page. */
export type PanelPrefs = { grow?: boolean; title?: string };
export type Grid = { items: Record<string, Pos>; removed: string[]; cells?: Record<string, Cell>; phone?: Record<string, Cell>; panels?: Record<string, PanelPrefs> };
export type Pill = { id: string; name: string; icon: string | null; panels: string[] };
