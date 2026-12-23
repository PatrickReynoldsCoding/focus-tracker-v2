// The curve through a stroke's points and which of them are kept (web/src/features/notebooks/ink.ts, D104).
import { describe, expect, it } from 'vitest';
import { inParts, pathD, pressedD, pressedWidth, STRAY, thin } from '../web/src/features/notebooks/ink';
import type { Pt } from '../web/src/features/notebooks/layer-model';

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Handwriting-like: small loops, a sharp turn and changing pressure, a point every 0.6 units. */
const written = (n = 600): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const t = i / 14;
    return [r2(100 + t * 6 + 9 * Math.cos(t)), r2(200 + 12 * Math.sin(t) + (i % 90 < 45 ? i % 45 : 45 - (i % 45)) * 0.3), r2(0.45 + 0.3 * Math.sin(t / 2))];
  });
/** Points along an SVG path made of M, L and C, close together. */
function along(d: string): [number, number][] {
  const out: [number, number][] = [];
  let at = [0, 0];
  for (const [, cmd, rest] of d.matchAll(/([MLC])([^MLC]*)/g)) {
    const n = rest.trim().split(/[\s]+/).map(Number);
    if (cmd !== 'C') out.push((at = [n[0], n[1]]) as [number, number]);
    else {
      for (let k = 1; k <= 200; k++) {
        const t = k / 200;
        const u = 1 - t;
        out.push([0, 1].map((j) => u ** 3 * at[j] + 3 * u * u * t * n[j] + 3 * u * t * t * n[j + 2] + t ** 3 * n[j + 4]) as [number, number]);
      }
      at = [n[4], n[5]];
    }
  }
  return out;
}
const farthest = (pts: Pt[], line: [number, number][]) => Math.max(...pts.map((p) => Math.min(...line.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))));

describe('the curve', () => {
  it('goes through every point, corners too', () => {
    const pts: Pt[] = [[0, 0], [10, 0], [10, 10], [40, 12]];
    const ends = along(pathD(pts));
    for (const p of pts) expect(farthest([p], ends)).toBeLessThan(0.01);
  });
  it('is a dot for one point and a straight line for two', () => {
    expect(pathD([[0, 0]])).toBe('M0 0l0.1 0');
    expect(pathD([[0, 0], [10, 0]])).toBe('M0 0L10 0');
    expect(pathD([])).toBe('');
  });
  it('is the same drawn whole or in pieces', () => {
    const pts = written(60);
    const curves = (d: string) => d.slice(d.indexOf('C'));
    expect(curves(pathD(pts, 0, 20)) + curves(pathD(pts, 20))).toBe(curves(pathD(pts)));
  });
  it('copes with points on top of each other', () => {
    const d = pathD([[5, 5], [5, 5], [9, 5], [9, 5]]) + pressedD([[5, 5, 0.2], [5, 5, 0.2], [9, 5, 0.3]], 4);
    expect(d).not.toMatch(/NaN|Infinity/);
  });
});

describe('the outline of a pressed line', () => {
  /** The outline's shapes, dots as many-sided ones, as the fill rule sees them. */
  const shapes = (d: string): number[][][] =>
    d.split('z').filter(Boolean).map((one) => {
      const dot = one.match(/^M(\S+) (\S+)a(\S+) /);
      if (!dot) return one.slice(1).split('L').map((c) => c.split(' ').map(Number));
      const [x, y, r] = dot.slice(1).map(Number);
      return Array.from({ length: 24 }, (_, k) => [x + r - r * Math.cos((k * Math.PI) / 12), y + r * Math.sin((k * Math.PI) / 12)]);
    });
  const winding = (all: number[][][], x: number, y: number) =>
    all.reduce((sum, poly) => sum + poly.reduce((n, a, i) => {
      const b = poly[(i + 1) % poly.length];
      const side = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
      return n + (a[1] <= y && b[1] > y && side > 0 ? 1 : a[1] > y && b[1] <= y && side < 0 ? -1 : 0);
    }, 0), 0);
  /** Points of ink across the line's whole width, all along it, that the fill leaves out. */
  const gaps = (pts: Pt[], w: number) => {
    const all = shapes(pressedD(pts, w));
    const out: number[][] = [];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let k = 0; k < 4; k++) for (const part of [-0.85, -0.5, 0.013, 0.5, 0.85]) {
        const t = k / 4 + 0.03;
        const r = (part * pressedWidth(w, Math.min(a[2]!, b[2]!))) / 2;
        const [x, y] = [a[0] + t * (b[0] - a[0]) - ((b[1] - a[1]) / len) * r, a[1] + t * (b[1] - a[1]) + ((b[0] - a[0]) / len) * r];
        if (!winding(all, x, y)) out.push([x, y]);
      }
    }
    return out;
  };
  it('has no cracks or holes, in loops and corners too', () => {
    expect(gaps(written(), 4.5)).toEqual([]);
    expect(gaps(thin(written()).map((p): Pt => [...p]).slice(0, 2), 4.5)).toEqual([]);
    expect(gaps(written(), 14)).toEqual([]);
  });
  it('has none where the line turns back on itself', () => {
    const back: Pt[] = [0, 1, 2, 3, 4, 3, 2, 1, 0].map((x, i) => [x * 5, i * 0.2, 0.6]);
    expect(gaps(back, 5)).toEqual([]);
  });
  it('is a dot for one point', () => {
    expect(pressedD([[5, 5, 0.5]], 4)).toBe('M3 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0z');
  });
});

describe('the points kept', () => {
  it('are far fewer, and the line stays where it was drawn', () => {
    const pts = written();
    const kept = thin(pts);
    expect(kept.length).toBeLessThan(pts.length / 3);
    expect(farthest(pts, along(pathD(kept)))).toBeLessThan(STRAY * 1.5);
  });
  it('are the first and last of a straight line, and one more where the pressure changes', () => {
    const straight = Array.from({ length: 50 }, (_, i): Pt => [i, 0, 0.5]);
    expect(thin(straight)).toEqual([straight[0], straight[49]]);
    const pressed = straight.map((p, i): Pt => [p[0], 0, i === 25 ? 0.9 : 0.5]);
    expect(thin(pressed)).toContainEqual([25, 0, 0.9]);
  });
  it('are all of a dot or a dash', () => {
    expect(thin([[1, 1]])).toEqual([[1, 1]]);
    expect(thin([[1, 1], [2, 2]])).toEqual([[1, 1], [2, 2]]);
  });
  it('of a closed loop still make the loop', () => {
    const loop = Array.from({ length: 61 }, (_, i): Pt => [r2(50 + 10 * Math.cos((i * Math.PI) / 30)), r2(50 + 10 * Math.sin((i * Math.PI) / 30))]);
    const kept = thin(loop);
    expect(kept.length).toBeGreaterThan(4);
    expect(farthest(loop, along(pathD(kept)))).toBeLessThan(STRAY * 1.5);
  });
  it('of a very long line come in parts that meet', () => {
    const pts = written(25);
    const parts = inParts(pts, 10);
    expect(parts.map((p) => p.length)).toEqual([10, 10, 7]);
    expect(parts[1][0]).toEqual(parts[0][9]);
    expect(inParts(pts, 25)).toHaveLength(1);
    expect(inParts([[1, 1]], 10)).toEqual([[[1, 1]]]);
  });
});
