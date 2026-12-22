// Where the desktop grid keeps its layout. By default a page's own (`layout.<page>`, with its
// removed panels); Today's pills (pills.tsx) give each pill its own: the grid (or the phone's stack)
// inside a pill reads and saves that pill's layout, and Remove, Add and Reset act on the pill.

import { createContext } from 'preact';
import type { PanelAdderTarget, PanelDef } from '../../core/registry';
import type { Grid, PanelPrefs } from './store';

export interface GridStore {
  /** Changes when the store does, so the grid is drawn afresh (a pill's id). */
  key: string;
  /** What is being arranged, for people ('the pill “Home”'). */
  label: string;
  saved: Grid | null;
  /** The saved layout now (read by event handlers). */
  read: () => Grid | null;
  save: (g: Grid) => Promise<boolean>;
  /** A panel's Remove (take the panel out of the pill); `base` is the grid with the places on screen. */
  remove: (p: PanelDef<any>, base?: Grid) => void;
  removeLabel: string;
  /** Put panels on (for a pill: its sheet). The page's own grid opens Add panels instead. */
  add: () => void;
  addLabel: string;
  /** Where Add panel puts things here (adding.tsx). */
  target?: PanelAdderTarget;
  /** Back to the usual layout, and its text. */
  reset: () => void;
  resetLabel: string;
  /** The grid (drag by the title, resize from the corner) even on a narrow screen, not the phone's
   *  stack: the Desktop page in a narrow window with a mouse. */
  grid?: boolean;
  /** One of several boards on the page (a computer's sections, sections.tsx): they are arranged
   *  together, and a panel can be dragged from one to another. */
  section?: SectionLink;
}

/** A panel being carried to another section: its size, settings and where the press holds it (px). */
export type Carried = { id: string; w: number; h: number; prefs?: PanelPrefs; cx: number; cy: number; gx: number; gy: number };
export interface SectionLink {
  arranging: boolean;
  setArranging: (on: boolean) => void;
  /** The pointer is over another section that would take the panel (null: the panel was let go). */
  over: (at: { cx: number; cy: number; id: string } | null) => boolean;
  /** Let go over another section: true when it took the panel. */
  drop: (p: Carried) => boolean;
  /** How this board places a panel dropped on it: its grid with the panel in. */
  receiver: { current: ((p: Carried) => Grid) | null };
}

export const GridScope = createContext<GridStore | null>(null);
