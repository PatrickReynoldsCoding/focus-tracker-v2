// Drawing ink (D104): the curve through a stroke's points, and which points are worth keeping.
// Pure helpers only (tested in test/notebook-ink.test.ts).
//
// A stroke is drawn with every point the pen reports, as Xournal++ does, and the curve goes through
// each of them, so small letters keep their loops and corners. Once it is finished only the points
// the curve needs are kept (`thin`): the line stays within a hair of what was drawn, and a full page
// stays small enough to save.
import type { Pt } from './layer-model';

type Full = Required<Pt>;
type XY = readonly [number, number];
type Curve = { from: Full; c1: XY; c2: XY; to: Full };

const r2 = (n: number) => Math.round(n * 100) / 100;
const full = (p: Pt): Full => [p[0], p[1], p[2] ?? 0.5];
const apart = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The handle beside `p`, for the piece of curve between it and `next` (`before`: the point on its other side). */
function handle(before: Pt, p: Pt, next: Pt): XY {
  const a = apart(before, p);
  const b = apart(p, next);
  if (!a || !b) return [p[0], p[1]];
  // Centripetal Catmull-Rom: it does not overshoot or loop where points are unevenly spaced.
  const ab = Math.sqrt(a * b);
  const at = (i: 0 | 1) => (a * next[i] - b * before[i] + (2 * a + 3 * ab + b) * p[i]) / (3 * (a + ab));
  return [at(0), at(1)];
}

/** The piece of curve between two points, given the points either side. */
function curveOf(before: Pt, a: Pt, b: Pt, after: Pt): Curve {
  return { from: full(a), c1: handle(before, a, b), c2: handle(after, b, a), to: full(b) };
}
const curveAt = (pts: Pt[], i: number) => curveOf(pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]);

/** How far (page units) straight pieces may stray from the curve they stand for. */
const FLAT = 0.03;
/** The curve as points close enough together to join with straight pieces, without its first point. */
function flatten({ from, c1, c2, to }: Curve, out: Full[]) {
  const bend = Math.max(Math.hypot(from[0] - 2 * c1[0] + c2[0], from[1] - 2 * c1[1] + c2[1]), Math.hypot(c1[0] - 2 * c2[0] + to[0], c1[1] - 2 * c2[1] + to[1]));
  const n = Math.max(1, Math.min(64, Math.ceil(Math.sqrt((0.75 * bend) / FLAT))));
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const u = 1 - t;
    const at = (i: 0 | 1) => u * u * u * from[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t * t * t * to[i];
    out.push([at(0), at(1), from[2] + t * (to[2] - from[2])]);
  }
  out.push(to);
}

/** A line of one width as an SVG path (to stroke), from point `from` to point `to`. */
export function pathD(pts: Pt[], from = 0, to = pts.length - 1): string {
  const f = (n: number) => r2(n).toString();
  if (!pts.length) return '';
  let d = `M${f(pts[from][0])} ${f(pts[from][1])}`;
  if (to <= from) return `${d}l0.1 0`;
  for (let i = from; i < to; i++) {
    const { c1, c2, to: end } = curveAt(pts, i);
    d += pts.length === 2 ? `L${f(end[0])} ${f(end[1])}` : `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(end[0])} ${f(end[1])}`;
  }
  return d;
}

// A pen's line is as wide as it is pressed, as in Xournal++ (D109). It has its own
// width at the pressure of ordinary writing: the owner's hand is mostly between 0.2 and 0.45.
const WRITING = 0.4;
/** Less than this counts as this: a thinner line would break up into dots on the screen. */
const LEAST_PRESSURE = 0.1;
export const pressedWidth = (w: number, pressure = WRITING) => (w * Math.max(LEAST_PRESSURE, pressure)) / WRITING;
/** A bend sharper than this (radians) is rounded with a dot, not turned through. */
const BEND = 0.6;
type Step = { at: Full; r: number; dir: number; len: number };

/**
 * The outline (to fill) of a line whose width follows the pen's pressure: one shape along each
 * smooth stretch, down its left side and back up its right, with a dot at the ends and at sharp
 * bends. Every shape runs the same way round, so where they overlap they add up (nonzero fill) and
 * never cut a hole.
 */
export function pressedD(pts: Pt[], w: number, from = 0, to = pts.length - 1): string {
  const f = (n: number) => r2(n).toString();
  if (!pts.length) return '';
  const line = [full(pts[from])];
  for (let i = from; i < to; i++) flatten(curveAt(pts, i), line);
  const dot = ({ at, r }: Pick<Step, 'at' | 'r'>) => `M${f(at[0] - r)} ${f(at[1])}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`;

  // Each point with the way on from it.
  const steps: Step[] = [];
  for (const p of line) {
    const last = steps[steps.length - 1];
    if (last) {
      const len = apart(last.at, p);
      if (!len) continue;
      last.len = len;
      last.dir = Math.atan2(p[1] - last.at[1], p[0] - last.at[0]);
    }
    steps.push({ at: p, r: pressedWidth(w, p[2]) / 2, dir: last?.dir ?? 0, len: 0 });
  }
  if (steps.length === 1) return dot(steps[0]);

  let d = dot(steps[0]);
  let left: string[] = [];
  let right: string[] = [];
  const side = ({ at, r }: Step, dir: number) => {
    const [nx, ny] = [-Math.sin(dir) * r, Math.cos(dir) * r];
    left.push(`${f(at[0] + nx)} ${f(at[1] + ny)}`);
    right.push(`${f(at[0] - nx)} ${f(at[1] - ny)}`);
  };
  const shape = () => {
    d += `M${left.join('L')}L${right.reverse().join('L')}z`;
    left = [];
    right = [];
  };
  side(steps[0], steps[0].dir);
  for (let i = 1; i < steps.length - 1; i++) {
    const [before, step] = [steps[i - 1], steps[i]];
    const turn = Math.atan2(Math.sin(step.dir - before.dir), Math.cos(step.dir - before.dir));
    // Also where the line is wider than the bend is round: its inner side would run backwards.
    if (Math.abs(turn) > BEND || Math.abs(turn) * step.r > Math.min(before.len, step.len)) {
      side(step, before.dir);
      shape();
      d += dot(step);
      side(step, step.dir);
    } else side(step, before.dir + turn / 2);
  }
  const end = steps[steps.length - 1];
  side(end, steps[steps.length - 2].dir);
  shape();
  return d + dot(end);
}

// ---------- which points to keep ----------

/** How far (page units) the kept line may stray from the drawn one: about a tenth of a pixel. */
export const STRAY = 0.2;
/** And how far its pressure may. */
const PRESSURE_STRAY = 0.03;

/** How badly the line misses a point: over 1 is too much. */
function miss(line: Full[], p: Pt, stray: number): number {
  let near = Infinity;
  let pressure = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
    if (d >= near) continue;
    near = d;
    pressure = a[2] + t * (b[2] - a[2]);
  }
  return Math.max(near / stray, p[2] === undefined ? 0 : Math.abs(pressure - p[2]) / PRESSURE_STRAY);
}

/** Only the points the curve needs: it still passes within `stray` of every point drawn. */
export function thin(pts: Pt[], stray = STRAY): Pt[] {
  if (pts.length < 3) return pts;
  let kept = [0, pts.length - 1];
  for (;;) {
    const next = [0];
    for (let k = 0; k < kept.length - 1; k++) {
      const [a, b] = [kept[k], kept[k + 1]];
      if (b - a > 1) {
        const line = [full(pts[a])];
        flatten(curveOf(pts[kept[k - 1] ?? a], pts[a], pts[b], pts[kept[k + 2] ?? b]), line);
        let worst = 1;
        let at = -1;
        for (let i = a + 1; i < b; i++) {
          const m = miss(line, pts[i], stray);
          if (m > worst) [worst, at] = [m, i];
        }
        if (at > 0) next.push(at);
      }
      next.push(b);
    }
    if (next.length === kept.length) return kept.map((i) => pts[i]);
    kept = next;
  }
}

/** A long line as several of at most `max` points, each starting where the last one ended. */
export function inParts(pts: Pt[], max: number): Pt[][] {
  const parts: Pt[][] = [];
  for (let i = 0; i === 0 || i < pts.length - 1; i += max - 1) parts.push(pts.slice(i, i + max));
  return parts;
}
