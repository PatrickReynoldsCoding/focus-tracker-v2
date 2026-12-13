// Long pages as rolled paper (D79, step 5; mock-up docs/mockups/notebooks-roll.html). A note, list
// or to-do taller than its page becomes a strip of paper rolled at both ends: the middle lies flat,
// the last stretch at each end curls over its roll (STRIPS strips, each squashed by the cosine of
// its angle round the roll and shaded), and past an end the paper gives like a rubber band.
// Pure maths only (tested in test/notebook-roll-model.test.ts); Roll.tsx draws it.
//
// Positions are page pixels. `p` is how far the paper has scrolled: the content's y = c (from the
// top of the sheet) shows at page y = top - p + c while it is in the flat part.

/** Strips in each curl. */
export const STRIPS = 9;
/** Past an end the paper gives at most this far... */
export const BAND_MAX = 70;
/** ...less and less: this is how soon it stiffens. */
export const BAND_SOFT = 160;

/** Where the paper leaves a roll, in radii from the page's edge (a roll lies from 0 to 2 radii). */
export const PAPER_AT = 1.9;

export type RollGeo = {
  /** A roll's radius (both rolls keep this size). */
  R: number;
  /** Length of paper (content px) curled over each roll; 0 with reduced motion (no curls). */
  curl: number;
  /** Content px in one curl strip. */
  len: number;
  /** How tall a curl shows on the page. */
  proj: number;
  /** The flat part: from `top` to `bottom` (page px). */
  top: number;
  bottom: number;
  flat: number;
  /** Height of the band at each end (roll and curl) that a drawing tool leaves for scrolling. */
  zone: number;
};

const clamp = (lo: number, x: number, hi: number) => Math.max(lo, Math.min(hi, x));

export const stripAngle = (k: number, n = STRIPS) => ((k + 0.5) * Math.PI) / 2 / n;

/** How tall `len` px of paper bent over a quarter of the roll shows (the sum of its squashed strips). */
export function curlHeight(len: number, n = STRIPS): number {
  let t = 0;
  for (let k = 0; k < n; k++) t += (len / n) * Math.cos(stripAngle(k, n));
  return t;
}

/** The rolls and curls of a page `pw` × `ph` px. Both rolls are always there, at one size. */
export function rollGeometry(pw: number, ph: number, curls = true): RollGeo {
  const R = clamp(7, Math.round(pw * 0.022), 13);
  const curl = curls ? Math.round(clamp(36, pw * 0.14, 80)) : 0;
  const proj = curlHeight(curl);
  // The rolls lie inside the page (a page can reach the window's edges), the paper leaving each a
  // little short of its far side.
  const top = R * PAPER_AT + proj;
  const bottom = ph - R * PAPER_AT - proj;
  return { R, curl, len: curl / STRIPS, proj, top, bottom, flat: bottom - top, zone: Math.max(44, Math.ceil(top + R * 0.2)) };
}

export type Strip = {
  /** Page y of the strip's top edge. */
  y: number;
  /** Squashed by this (cos of its angle). */
  scale: number;
  /** How dark it is shaded (0..1). */
  shade: number;
  /** The content it shows starts this far from `p` (the top curl's are above it, so negative). */
  from: number;
};

/** Where each curl strip lies, nearest the flat part first. They do not move as the paper
 *  scrolls; only the content inside them does (`from` + p), so a frame only moves content. */
export function curlStrips(g: RollGeo, n = STRIPS): { top: Strip[]; bottom: Strip[] } {
  const top: Strip[] = [];
  const bottom: Strip[] = [];
  if (!g.curl) return { top, bottom };
  let above = g.top;
  let below = g.bottom;
  for (let k = 0; k < n; k++) {
    const a = stripAngle(k, n);
    const h = g.len * Math.cos(a);
    const shade = 0.06 + 0.42 * Math.sin(a);
    above -= h;
    top.push({ y: above, scale: Math.cos(a), shade, from: -(k + 1) * g.len });
    bottom.push({ y: below, scale: Math.cos(a), shade, from: g.flat + k * g.len });
    below += h;
  }
  return { top, bottom };
}

/** How far a sheet `H` px tall (its top margin `padTop`) can scroll: from its first line just
 *  under the top curl to its end just over the bottom curl. */
export function scrollRange(H: number, padTop: number, g: RollGeo): { lo: number; hi: number } {
  const lo = Math.round(padTop * 0.4);
  return { lo, hi: Math.max(lo, H - g.flat) };
}

/** Past an end the paper gives less and less, up to BAND_MAX. */
export const give = (over: number) => BAND_MAX * (1 - Math.exp(-Math.max(0, over) / BAND_SOFT));

const ungive = (g: number) => (g >= BAND_MAX - 0.01 ? BAND_SOFT * 8 : -BAND_SOFT * Math.log(1 - Math.max(0, g) / BAND_MAX));

/** Where the paper shows for a finger that has pulled it to `raw` (rubber band past the ends). */
export function band(raw: number, lo: number, hi: number): number {
  if (raw < lo) return lo - give(lo - raw);
  if (raw > hi) return hi + give(raw - hi);
  return raw;
}

/** The finger position that shows the paper at `shown` (band's inverse), so a finger taking hold
 *  of paper that is springing back does not make it jump. */
export function unband(shown: number, lo: number, hi: number): number {
  if (shown < lo) return lo - ungive(lo - shown);
  if (shown > hi) return hi + ungive(shown - hi);
  return shown;
}

export type Motion = { p: number; v: number };

/** One frame of the paper let go (`dt` in 60 Hz frames): it glides with friction, and past an end
 *  springs back to it without passing it. `done` once it has stopped. */
export function stepRoll(m: Motion, lo: number, hi: number, dt: number): Motion & { done: boolean } {
  let { p, v } = m;
  if (p < lo || p > hi) {
    const end = p < lo ? lo : hi;
    const side = Math.sign(p - end);
    v = v * Math.pow(0.6, dt) + (end - p) * 0.18 * dt;
    p += v * dt;
    // Never further than the band allows, and never past the end on the way back.
    p = end + side * Math.min(BAND_MAX, Math.max(0, (p - end) * side));
    if ((p - end) * side <= 0.4 && Math.abs(v) < 6) return { p: end, v: 0, done: true };
    if ((p - end) * side <= 0) return { p: end, v: 0, done: true };
    return { p, v, done: false };
  }
  p += v * dt;
  v *= Math.pow(0.95, dt);
  if (p < lo || p > hi) return { p, v, done: false };
  return { p, v, done: Math.abs(v) < 0.15 };
}

/** How far a roll has turned: its lines and its knobs' grooves slide by this (px, wrapping at `period`). */
export const rollTurn = (p: number, period: number) => {
  const t = (p * 0.6) % period;
  return t < 0 ? t + period : t;
};

/** The position that brings content rows `y0`..`y1` into the part of the flat window that shows
 *  (`from`..`to`, content px below the flat part's top), moving as little as it can. */
export function keepInView(p: number, y0: number, y1: number, from: number, to: number, margin = 8): number {
  if (y1 - y0 > to - from - 2 * margin) return y0 - from - margin;
  if (y0 < p + from + margin) return y0 - from - margin;
  if (y1 > p + to - margin) return y1 - to + margin;
  return p;
}

/** Where in a note's Markdown a tap landed, from the text shown around it (`before` and `after`
 *  the tapped point, as rendered). The marks that are not shown (* _ ` ~ # >) are skipped while
 *  matching. The end of the text when it cannot be found. */
export function caretIndex(md: string, before: string, after: string): number {
  let plain = '';
  const at: number[] = [];
  for (let i = 0; i < md.length; i++)
    if (!'*_`~#>'.includes(md[i])) {
      plain += md[i];
      at.push(i);
    }
  at.push(md.length);
  const b = before.slice(-24);
  const a = after.slice(0, 24);
  const tail = /\S*$/.exec(b)![0];
  const head = /^\S*/.exec(a)![0];
  for (const [s, off] of [
    [b + a, b.length],
    [b, b.length],
    [a, 0],
    [b.slice(-8) + a.slice(0, 8), Math.min(8, b.length)],
    [tail + head, tail.length],
    [b.slice(-8), Math.min(8, b.length)],
    [a.slice(0, 8), 0],
  ] as [string, number][]) {
    if (s.trim().length < 3) continue;
    const i = plain.indexOf(s);
    if (i >= 0) return at[i + off];
  }
  return md.length;
}
