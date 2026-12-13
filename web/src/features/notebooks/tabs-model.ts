// Where a notebook's section tabs go (D79): staggered down the book's outer edge, one slot per
// section in book order, the same slot on either side. The edge is given as the stretches clear of
// the floating controls (the bar at the top, ‹ › in the middle, the tray at the foot). Pure, so it
// is tested (test/notebook-tabs-model.test.ts).

/** A stretch of the edge a tab may lie on: [top, bottom] in px. */
export type TabSeg = [number, number];
export type TabSlot = { top: number; height: number };

/** The tallest a tab is, and the gap between two. */
export const TAB_MAX = 92;
export const TAB_GAP = 4;
/** Shorter than this a tab has no room for its name: only its colour shows, and the name on press. */
export const TAB_COMPACT = 34;
/** A tab this short or shorter is a sliver: very many sections on a short screen, laid edge to edge. */
export const TAB_MIN = 6;

/**
 * Lay `n` tabs down the stretches, top first: each `step` apart (the tallest that lets them all
 * fit, at most TAB_MAX + TAB_GAP), and a tab that would cross the end of a stretch starts the next.
 * Too many to fit so: slivers, `total / n` apart, still each in its own place on the stretches.
 */
export function layTabs(n: number, segs: TabSeg[]): { slots: TabSlot[]; compact: boolean } {
  const parts = segs.filter(([a, b]) => b - a >= 2);
  if (n <= 0 || !parts.length) return { slots: [], compact: false };
  const total = parts.reduce((t, [a, b]) => t + b - a, 0);
  let step = Math.min(TAB_MAX + TAB_GAP, total / n);
  while (step - TAB_GAP >= TAB_MIN) {
    const slots = place(n, parts, step);
    if (slots) return { slots, compact: step - TAB_GAP < TAB_COMPACT };
    step *= 0.95;
  }
  const thin = total / n;
  const slots = Array.from({ length: n }, (_, i) => {
    let off = i * thin;
    for (const [a, b] of parts) {
      if (off < b - a) return { top: Math.round(a + off), height: Math.max(2, Math.floor(Math.min(thin, b - a - off) - 1)) };
      off -= b - a;
    }
    const [, b] = parts[parts.length - 1];
    return { top: Math.round(b - 2), height: 2 };
  });
  return { slots, compact: true };
}

function place(n: number, parts: TabSeg[], step: number): TabSlot[] | null {
  const out: TabSlot[] = [];
  let k = 0;
  let y = parts[0][0];
  while (out.length < n) {
    if (k >= parts.length) return null;
    const [, end] = parts[k];
    if (y + step - TAB_GAP > end + 0.5) {
      k++;
      if (k < parts.length) y = parts[k][0];
      continue;
    }
    out.push({ top: Math.round(y), height: Math.max(TAB_MIN, Math.floor(step - TAB_GAP)) });
    y += step;
  }
  return out;
}

/** The stretches of an edge from `top` to `bottom` less the parts covered (each [top, bottom]). */
export function clearOf(top: number, bottom: number, covered: TabSeg[]): TabSeg[] {
  let segs: TabSeg[] = [[top, bottom]];
  for (const [ca, cb] of covered) {
    segs = segs.flatMap(([a, b]): TabSeg[] => (cb <= a || ca >= b ? [[a, b]] : ([[a, ca], [cb, b]] as TabSeg[]).filter(([x, y]) => y > x)));
  }
  return segs;
}
