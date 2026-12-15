// Panels as tall as their content (D83): moving what is below a shorter panel up, and back. A panel's
// saved height (free arranging, D65) is the most it may take; with less to show it is drawn shorter.
// `reflow` works both ways: from the saved places to the ones on screen, and back.

/** A place in cells (store.ts's Cell; written out so the server's tests can import this file alone). */
type Place = { x: number; y: number; w: number; h: number };
type Places = Record<string, Place>;

/** The same arrangement with other heights: each panel keeps its distance to the lowest panel above
 *  it (one it shares a column with); a panel with none above stays where it is. */
export function reflow(from: Places, heightOf: (id: string) => number): Places {
  const out: Places = {};
  const seen: string[] = [];
  for (const [id, c] of Object.entries(from).sort(([, a], [, b]) => a.y - b.y || a.x - b.x)) {
    const above = seen.filter((k) => from[k].x < c.x + c.w && c.x < from[k].x + from[k].w && from[k].y + from[k].h <= c.y);
    const was = Math.max(0, ...above.map((k) => from[k].y + from[k].h));
    const is = Math.max(0, ...above.map((k) => out[k].y + out[k].h));
    out[id] = { ...c, y: c.y - was + is, h: heightOf(id) };
    seen.push(id);
  }
  return out;
}
