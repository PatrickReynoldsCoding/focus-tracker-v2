// Zooming the open notebook, when a swipe turns a page, and where a full spread lies (D97).
import { describe, expect, it } from 'vitest';
import { atEdge, clampView, HOME, limits, MAX_ZOOM, pinch, settleView, speed, track, turnsPage, zoomAbout, type Frame, type Trail } from '../web/src/features/notebooks/view';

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
    expect(clampView({ z: 0.5, x: 40, y: 9 }, f)).toEqual(HOME);
    expect(zoomAbout(HOME, 99, [0, 0], [0, 0], f).z).toBe(MAX_ZOOM);
    const v = clampView({ z: 2, x: 5000, y: -5000 }, f);
    expect(f.left + v.x).toBeCloseTo(0);
    expect(v.y).toBe(limits(2, f).y[0]);
    expect(settleView({ z: 1.05, x: 3, y: 3 })).toEqual(HOME);
  });
  it('knows when a drag has nowhere left to pan, so the page turns', () => {
    const left = clampView({ z: 2, x: 5000, y: 0 }, f);
    expect(atEdge(left, f, 50)).toBe(true);
    expect(atEdge(left, f, -50)).toBe(false);
    expect(atEdge(HOME, f, -50)).toBe(true);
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
