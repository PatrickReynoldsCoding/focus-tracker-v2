// Zooming the open book, and when a swipe turns a page (D97). Pure maths (tested in
// test/notebook-view.test.ts); Book.tsx and Scrapbook.tsx feed it.
//
// A view is a scale `z` and a shift `x`, `y` (px) of the book, drawn as translate(x, y) scale(z)
// about the book's top left corner, which lies at `left`, `top` in the window when z is 1.

export type View = { z: number; x: number; y: number };
export type Frame = { left: number; top: number; w: number; h: number; W: number; H: number };
export const HOME: View = { z: 1, x: 0, y: 0 };
export const MAX_ZOOM = 6;
/** Closer to life size than this when the fingers lift, the book goes back to it: a swipe with two
 *  fingers down for a moment must not leave a book that pans instead of turning. */
const SNAP = 1.08;
/** Zoomed in, the page can be pulled this far clear of the controls at the top and the foot. */
const CLEAR_TOP = 60;
const CLEAR_FOOT = 76;

const between = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** How far the book may be shifted at a scale: its edges stay at or past the window's. */
function range(z: number, at: number, size: number, room: number, before = 0, after = 0): [number, number] {
  const lo = room - at - z * size - after;
  const hi = before - at;
  return lo > hi ? [(lo + hi) / 2, (lo + hi) / 2] : [lo, hi];
}
export function limits(z: number, f: Frame) {
  const zoomed = z > 1;
  return { x: range(z, f.left, f.w, f.W), y: range(z, f.top, f.h, f.H, zoomed ? CLEAR_TOP : 0, zoomed ? CLEAR_FOOT : 0) };
}
export function clampView(v: View, f: Frame): View {
  const z = between(v.z, 1, MAX_ZOOM);
  if (z === 1) return HOME;
  const r = limits(z, f);
  return { z, x: between(v.x, ...r.x), y: between(v.y, ...r.y) };
}
/** Scaled so that what was under `from` is now under `to` (window px). */
export function zoomAbout(v: View, z: number, from: [number, number], to: [number, number], f: Frame): View {
  const next = between(z, 1, MAX_ZOOM);
  const qx = (from[0] - f.left - v.x) / v.z;
  const qy = (from[1] - f.top - v.y) / v.z;
  return clampView({ z: next, x: to[0] - f.left - next * qx, y: to[1] - f.top - next * qy }, f);
}
/** Two fingers from `a` to `b`. */
export function pinch(v: View, a: [[number, number], [number, number]], b: [[number, number], [number, number]], f: Frame): View {
  const mid = (p: [[number, number], [number, number]]): [number, number] => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
  const gap = (p: [[number, number], [number, number]]) => Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) || 1;
  return zoomAbout(v, (v.z * gap(b)) / gap(a), mid(a), mid(b), f);
}
export const settleView = (v: View): View => (v.z < SNAP ? HOME : v);
/** Whether the book is already at that side's edge, so that dragging on turns the page. */
export function atEdge(v: View, f: Frame, dx: number): boolean {
  if (v.z <= 1) return true;
  const [lo, hi] = limits(v.z, f).x;
  return dx < 0 ? v.x <= lo + 1 : v.x >= hi - 1;
}

// ---------- swipes ----------

/** Where the finger has been lately, to tell a flick from a stop. */
export type Trail = [x: number, t: number][];
const LATELY = 100;
export function track(trail: Trail, x: number, t: number) {
  trail.push([x, t]);
  while (trail.length > 2 && t - trail[0][1] > LATELY) trail.shift();
}
/** The finger's speed (px a ms) over the last moments; 0 when it had stopped before it lifted. */
export function speed(trail: Trail, now: number): number {
  const last = trail[trail.length - 1];
  if (!last || now - last[1] > LATELY) return 0;
  // The oldest of the last moments, or the one before the last when a busy screen gave only that.
  const lately = trail.findIndex(([, t]) => now - t <= LATELY);
  const first = trail[Math.max(0, Math.min(lately, trail.length - 2))];
  return (last[0] - first[0]) / Math.max(8, now - first[1]);
}
/** A flick this quick turns the page however short it was. */
const FLICK = 0.1;
/** Without a flick, this much of the page's width (at most FAR px) turns it. */
const PART = 0.2;
const FAR = 140;
/** Whether letting go turns the page: `way` is -1 for a swipe to the left (the next page). */
export function turnsPage(dx: number, v: number, way: 1 | -1, pageWidth: number): boolean {
  const along = dx * way;
  const pace = v * way;
  if (pace <= -FLICK) return false;
  return along > 0 && (pace >= FLICK || along >= Math.min(FAR, pageWidth * PART));
}
