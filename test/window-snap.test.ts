// Pop-out windows maximised or snapped to a half of the browser window (web/src/features/layout/snap.ts).
import { describe, expect, it } from 'vitest';
import { snapRect } from '../web/src/features/layout/snap';

describe('snapRect', () => {
  it('fills the browser window, or one half of it, with no gap where the halves meet', () => {
    expect(snapRect('max', 1281, 801)).toEqual({ x: 0, y: 0, w: 1281, h: 801 });
    expect(snapRect('left', 1281, 801)).toEqual({ x: 0, y: 0, w: 641, h: 801 });
    expect(snapRect('right', 1281, 801)).toEqual({ x: 641, y: 0, w: 640, h: 801 });
    expect(snapRect('top', 1281, 801)).toEqual({ x: 0, y: 0, w: 1281, h: 401 });
    expect(snapRect('bottom', 1281, 801)).toEqual({ x: 0, y: 401, w: 1281, h: 400 });
  });
});
