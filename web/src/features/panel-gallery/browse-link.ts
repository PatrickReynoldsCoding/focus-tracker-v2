// How Add panel's Browse panel types (D72) talks to its previews. The previews are the Panel gallery
// in an <iframe> of this app (#/panels?embed&…), which runs in gallery mode there only: example data,
// nothing saved. The page around it, with the real data, says in the address which types to show and
// how each can be added; the frame says which card was clicked, and only that: the page checks the
// message came from its own frame and its own origin, and does the adding itself. No browser code at
// load, so the tests can read it.

import { fileTypesOf, type Entry, type PanelType } from './catalogue';

/** The message the frame sends when a card is clicked. */
export const PICK = 'ft-panel-gallery:pick';

/** How a type can be added to the page: added at once, by choosing a file, or it is there already. */
export type HowToAdd = 'add' | 'file' | 'on';

export interface EmbedParams {
  /** The catalogue place: 'today' (also the Desktop page and Today's pills) or 'project'. */
  place: string;
  /** The keys of the entries (uses) that can go on the page. */
  uses: Set<string>;
  /** Type key → how it is added (none listed: 'add'). */
  how: Map<string, HowToAdd>;
}

const list = (v: string | null) => (v ? v.split(',').filter(Boolean).map(decodeURIComponent) : []);
const join = (v: string[]) => v.map(encodeURIComponent).join(',');

/** The frame's address. */
export function embedHash(p: { place: string; uses: string[]; file: string[]; on: string[] }): string {
  return `#/panels?embed=1&place=${encodeURIComponent(p.place)}&uses=${encodeURIComponent(join(p.uses))}&file=${encodeURIComponent(join(p.file))}&on=${encodeURIComponent(join(p.on))}`;
}

/** The frame's parameters, from its address; null when the gallery is not embedded. */
export function embedParams(hash: string = (globalThis as { location?: { hash: string } }).location?.hash ?? ''): EmbedParams | null {
  const q = new URLSearchParams(hash.split('?')[1] ?? '');
  if (!q.has('embed')) return null;
  const how = new Map<string, HowToAdd>();
  for (const k of list(q.get('file'))) how.set(k, 'file');
  for (const k of list(q.get('on'))) how.set(k, 'on');
  return { place: q.get('place') || 'today', uses: new Set(list(q.get('uses'))), how };
}

/** The type key a message names, if it is a click sent by our own frame from our own origin; else null. */
export function pickedKey(e: { origin: string; source: unknown; data: unknown }, want: { origin: string; frame: unknown }, keys: Iterable<string>): string | null {
  if (e.origin !== want.origin || !want.frame || e.source !== want.frame) return null;
  const d = e.data as { type?: unknown; key?: unknown } | null;
  if (!d || typeof d !== 'object' || d.type !== PICK || typeof d.key !== 'string') return null;
  for (const k of keys) if (k === d.key) return k;
  return null;
}

/** How a type is added here: a grid panel not on the page now is added at once; one that shows files
 *  opens the picker (a page can show many); else it is on the page already. */
export function howToAdd(t: PanelType, addable: string[], acceptedFiles: Set<string>): HowToAdd {
  if (t.uses.some((u) => u.what === 'panel' && addable.includes(u.id))) return 'add';
  if (fileTypesOf(t).some((x) => acceptedFiles.has(x))) return 'file';
  return 'on';
}

/** Whether a use can go on the page: a grid panel the page shows (its flag on, not replaced), or a kind
 *  of a source's panel whose flags are on and whose files the page takes. */
export const usableOn =
  (o: { panels: Set<string>; files: Set<string>; flags: Record<string, boolean> }) =>
  (e: Entry): boolean => {
    const on = (f?: string) => !f || !!o.flags[f];
    if (e.what === 'panel') return o.panels.has(e.id);
    return e.what === 'source' && on(e.feature) && on(e.variant?.feature) && (e.variant?.fileTypes ?? []).some((t) => o.files.has(t));
  };
