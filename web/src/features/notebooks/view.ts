// Zooming the open book, turning a full spread with two fingers (D100), and when a swipe turns a
// page (D97). Pure maths (tested in test/notebook-view.test.ts); Book.tsx and Scrapbook.tsx feed it.
//
// A view is a scale `z`, a shift `x`, `y` (px) and a turn `r` (degrees, clockwise, -180 to 180) of
// the book, drawn as translate(x, y) rotate(r) scale(z) about the book's top left corner, which
// lies at `left`, `top` in the window when z is 1.

export type View = { z: number; x: number; y: number; r: number };
type Point = [number, number];
type TwoFingers = [Point, Point];
export type Frame = { left: number; top: number; w: number; h: number; W: number; H: number };
export const HOME: View = { z: 1, x: 0, y: 0, r: 0 };
export const isHome = (v: View) => v.z === 1 && v.r === 0;
export const MAX_ZOOM = 6;
/** Closer to life size than this when the fingers lift, the book goes back to it: a swipe with two
 *  fingers down for a moment must not leave a book that pans instead of turning. */
const SNAP = 1.08;
/** Zoomed in, the page can be pulled this far clear of the controls at the top and the foot. */
const CLEAR_TOP = 60;
const CLEAR_FOOT = 76;
/** Two fingers have to twist this far (degrees) before the page turns with them: fingers that only
 *  pinch always twist a little. */
const TWIST_SLACK = 6;
/** Let go this close (degrees) to upright or a quarter turn, the page goes to it. */
const TURN_SNAP = 5;

const between = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** How far the book may be shifted at a scale: its edges stay at or past the window's. */
function range(z: number, at: number, size: number, room: number, before = 0, after = 0): [number, number] {
  const lo = room - at - z * size - after;
  const hi = before - at;
  return lo > hi ? [(lo + hi) / 2, (lo + hi) / 2] : [lo, hi];
}
/** How far the box round the book, turned by `r`, may be shifted from the book's own place. Upright,
 *  the box is the book. */
export function limits(z: number, f: Frame, r = 0) {
  const moved = z !== 1 || r !== 0;
  const box = boxRound(f, r);
  return { x: range(z, f.left, box.w, f.W), y: range(z, f.top, box.h, f.H, moved ? CLEAR_TOP : 0, moved ? CLEAR_FOOT : 0) };
}
/** The size of the upright box round the book turned by `r`, at life size. */
function boxRound(f: Frame, r: number): { w: number; h: number } {
  if (r === 0) return { w: f.w, h: f.h };
  const [cos, sin] = [Math.abs(Math.cos(radians(r))), Math.abs(Math.sin(radians(r)))];
  return { w: f.w * cos + f.h * sin, h: f.w * sin + f.h * cos };
}
/** The smallest scale: life size, or when turned, less if the whole book only then fits the window. */
function leastZoom(f: Frame, r: number): number {
  if (r === 0) return 1;
  const box = boxRound(f, r);
  return Math.min(1, f.W / box.w, f.H / box.h);
}
export function clampView(v: View, f: Frame): View {
  const z = between(v.z, leastZoom(f, v.r), MAX_ZOOM);
  if (z === 1 && v.r === 0) return HOME;
  const allowed = limits(z, f, v.r);
  // From the book's top left corner to that of the box round it.
  const box = boxRound(f, v.r);
  const centre = turned([(z * f.w) / 2, (z * f.h) / 2], v.r);
  const corner = [centre[0] - (z * box.w) / 2, centre[1] - (z * box.h) / 2];
  return { z, r: v.r, x: between(v.x + corner[0], ...allowed.x) - corner[0], y: between(v.y + corner[1], ...allowed.y) - corner[1] };
}
/** Scaled, and turned to `r`, so that what was under `from` is now under `to` (window px). */
export function zoomAbout(v: View, z: number, from: Point, to: Point, f: Frame, r = v.r): View {
  const next = between(z, leastZoom(f, r), MAX_ZOOM);
  const onBook = turned([(from[0] - f.left - v.x) / v.z, (from[1] - f.top - v.y) / v.z], -v.r);
  const [qx, qy] = turned(onBook, r);
  return clampView({ z: next, r, x: to[0] - f.left - next * qx, y: to[1] - f.top - next * qy }, f);
}
/** Two fingers from `a` to `b`. `turns`: the page turns as they twist (a full spread). */
export function pinch(v: View, a: TwoFingers, b: TwoFingers, f: Frame, turns = false): View {
  const mid = (p: TwoFingers): Point => [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
  const gap = (p: TwoFingers) => Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) || 1;
  return zoomAbout(v, (v.z * gap(b)) / gap(a), mid(a), mid(b), f, turns ? wholeTurn(v.r + twist(a, b)) : v.r);
}
/** How far two fingers have twisted (degrees), less the slack. */
function twist(a: TwoFingers, b: TwoFingers): number {
  const angle = (p: TwoFingers) => (Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]) * 180) / Math.PI;
  const by = wholeTurn(angle(b) - angle(a));
  return Math.sign(by) * Math.max(0, Math.abs(by) - TWIST_SLACK);
}
/** The fingers have lifted: a page nearly upright or at a quarter turn goes to it, and an upright
 *  one near life size goes back to that. */
export function settleView(v: View, f: Frame): View {
  const quarter = Math.round(v.r / 90) * 90;
  const settled = v.r !== quarter && Math.abs(v.r - quarter) <= TURN_SNAP ? turnTo(v, wholeTurn(quarter), f) : v;
  return settled.r === 0 && settled.z < SNAP ? HOME : settled;
}
/** Upright again, as pages turn only then. */
export const uprightView = (v: View, f: Frame): View => settleView(turnTo(v, 0, f), f);
/** Turned to `r` about the middle of the window. */
function turnTo(v: View, r: number, f: Frame): View {
  const middle: Point = [f.W / 2, f.H / 2];
  return zoomAbout(v, v.z, middle, middle, f, r);
}

// ---------- turning ----------

const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** The same angle within -180 to 180. */
const wholeTurn = (degrees: number) => degrees - 360 * Math.round(degrees / 360);
/** A point turned about 0, 0. Not turned at all, it comes back exactly as it was. */
export function turned([x, y]: Point, degrees: number): Point {
  if (degrees === 0) return [x, y];
  const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
  return [x * cos - y * sin, x * sin + y * cos];
}

/** Whether the book is already at that side's edge, so that dragging on turns the page (never while
 *  the page is turned). */
export function atEdge(v: View, f: Frame, dx: number): boolean {
  if (v.r !== 0) return false;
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
