// The curve through a stroke's points and which of them are kept (web/src/features/notebooks/ink.ts, D104).
import { describe, expect, it } from 'vitest';
import { inParts, pathD, pressedD, STRAY, thin } from '../web/src/features/notebooks/ink';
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
