// Zooming the open notebook, when a swipe turns a page, and where a full spread lies (D97).
import { describe, expect, it } from 'vitest';
import { atEdge, clampView, HOME, limits, MAX_ZOOM, pinch, settleView, speed, track, turned, turnsPage, uprightView, zoomAbout, type Frame, type Trail, type View } from '../web/src/features/notebooks/view';

const f: Frame = { left: 34, top: 8, w: 1612, h: 914, W: 1680, H: 930 };

describe('zoom', () => {
  it('keeps what is under the fingers under them', () => {
    const v = zoomAbout(HOME, 2, [800, 400], [800, 400], f);
    expect(v.z).toBe(2);
    expect(f.left + v.x + 2 * (800 - f.left)).toBeCloseTo(800);
    expect(f.top + v.y + 2 * (400 - f.top)).toBeCloseTo(400);
    const p = pinch(HOME, [[700, 400], [900, 400]], [[650, 420], [1050, 420]], f);
    expect(p.z).toBeCloseTo(2);
    expect(f.left + p.x + 2 * (800 - f.left)).toBeCloseTo(850);
  });
  it('stays between life size and the most, with no desk showing at the sides', () => {
    expect(clampView({ ...HOME, z: 0.5, x: 40, y: 9 }, f)).toEqual(HOME);
    expect(zoomAbout(HOME, 99, [0, 0], [0, 0], f).z).toBe(MAX_ZOOM);
    const v = clampView({ ...HOME, z: 2, x: 5000, y: -5000 }, f);
    expect(f.left + v.x).toBeCloseTo(0);
    expect(v.y).toBe(limits(2, f).y[0]);
    expect(settleView({ ...HOME, z: 1.05, x: 3, y: 3 }, f)).toEqual(HOME);
  });
  it('knows when a drag has nowhere left to pan, so the page turns', () => {
    const left = clampView({ ...HOME, z: 2, x: 5000, y: 0 }, f);
    expect(atEdge(left, f, 50)).toBe(true);
    expect(atEdge(left, f, -50)).toBe(false);
    expect(atEdge(HOME, f, -50)).toBe(true);
  });
});

describe('turning a full spread with two fingers', () => {
  const MIDDLE: [number, number] = [f.W / 2, f.H / 2];
  /** Two fingers `gap` apart about a point, at an angle. */
  const fingers = (at: [number, number], gap: number, degrees: number): [[number, number], [number, number]] => {
    const [dx, dy] = turned([gap / 2, 0], degrees);
    return [[at[0] - dx, at[1] - dy], [at[0] + dx, at[1] + dy]];
  };
  const twisted = (degrees: number, gap = 200, from: View = HOME) => pinch(from, fingers(MIDDLE, 200, 0), fingers(MIDDLE, gap, degrees), f, true);
  /** Where a point of the book is in the window. */
  const onScreen = (v: View, p: [number, number]) => {
    const [x, y] = turned([p[0] * v.z, p[1] * v.z], v.r);
    return [f.left + v.x + x, f.top + v.y + y];
  };

  it('follows the twist past a little slack, either way, and only when asked to', () => {
    expect(twisted(46, 400).r).toBeCloseTo(40);
    expect(twisted(-46, 400).r).toBeCloseTo(-40);
    expect(twisted(5, 400).r).toBe(0);
    expect(pinch(HOME, fingers(MIDDLE, 200, 0), fingers(MIDDLE, 400, 46), f).r).toBe(0);
    expect(twisted(46, 200, { ...HOME, r: 170 }).r).toBeCloseTo(-150);
  });
  it('keeps what is between the fingers there, turned and zoomed', () => {
    const at: [number, number] = [900, 500];
    const v = pinch(HOME, fingers(at, 200, 0), fingers(at, 500, 36), f, true);
    expect(v.z).toBeCloseTo(2.5);
    const [x, y] = onScreen(v, [at[0] - f.left, at[1] - f.top]);
    expect(x).toBeCloseTo(at[0]);
    expect(y).toBeCloseTo(at[1]);
  });
  it('can be made small enough to show all of it on its side, in the middle of the window', () => {
    const v = clampView({ ...HOME, z: 0.1, r: 90 }, f);
    expect(v.z).toBeCloseTo(f.H / f.w);
    const corners = ([[0, 0], [f.w, 0], [0, f.h], [f.w, f.h]] as [number, number][]).map((p) => onScreen(v, p));
    const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(f.W / 2);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(f.H);
  });
  it('goes to upright or a quarter turn when let go near it, and stays at any other angle', () => {
    expect(settleView({ ...twisted(46, 400), r: 87 }, f).r).toBe(90);
    expect(settleView({ ...twisted(46, 400), r: -178 }, f).r).toBe(-180);
    expect(settleView(clampView({ ...HOME, r: 3 }, f), f)).toEqual(HOME);
    expect(settleView(twisted(46, 400), f).r).toBeCloseTo(40);
  });
  it('is put straight for another page, still zoomed if it was, and a drag never turns the page while it is not', () => {
    expect(uprightView(twisted(46), f)).toEqual(HOME);
    const straight = uprightView(twisted(46, 400), f);
    expect([straight.r, straight.z]).toEqual([0, 2]);
    expect(atEdge(twisted(46), f, 50)).toBe(false);
  });
});

describe('swipes', () => {
  const run = (pts: [number, number][]) => {
    const t: Trail = [];
    for (const [x, at] of pts) track(t, x, at);
    return t;
  };
  it('turns on a short flick, and on a slow drag a fifth of the page long', () => {
    const flick = run([[500, 0], [480, 20], [455, 40], [420, 60]]);
    expect(speed(flick, 65)).toBeLessThan(-0.9);
    expect(turnsPage(-80, speed(flick, 65), -1, 806)).toBe(true);
    expect(turnsPage(-150, 0, -1, 806)).toBe(true);
    expect(turnsPage(-100, 0, -1, 806)).toBe(false);
    expect(turnsPage(-80, 0, -1, 390)).toBe(true);
  });
  it('does not turn when the finger goes back, and a stop is no flick', () => {
    expect(turnsPage(-200, 0.5, -1, 806)).toBe(false);
    expect(turnsPage(30, 0, -1, 806)).toBe(false);
    expect(speed(run([[500, 0], [300, 50]]), 200)).toBe(0);
  });
});
