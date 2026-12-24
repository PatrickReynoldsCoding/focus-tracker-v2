// The open notebook's layer helpers (web/src/features/notebooks/layer-model.ts, D79 step 4): page
// units, ink smoothing, the eraser, two-finger moves, the server's limits and picture sizes.
import { describe, expect, it } from 'vitest';
import { HAND_REACH, HAND_RESTS, Palm, penAct, PEN_GONE, PEN_LOST, sideHeld, tipDown, falseEraser, sameLine } from '../web/src/features/notebooks/palm';
import {
  addPoint,
  clampPose,
  clippings,
  fitSide,
  handleTurn,
  itemId,
  mendMoves,
  normalize,
  overFacing,
  reachSpan,
  rehome,
  splitStroke,
  onItem,
  isPressed,
  sameLayer,
  snapshot,
  roomFor,
  shrinkTries,
  snapAngle,
  toScreen,
  toUnits,
  touchesStroke,
  tuckIn,
  twoFinger,
  type Layer,
  type Pt,
  type Stroke,
} from '../web/src/features/notebooks/layer-model';
import { pressedWidth } from '../web/src/features/notebooks/ink';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('page units', () => {
  const box = { left: 100, top: 50, width: 400 };
  it('maps the page width to 0..1000 and y in the same units', () => {
    expect(toUnits(100, 50, box)).toEqual([0, 0]);
    expect(toUnits(500, 50, box)).toEqual([1000, 0]);
    expect(toUnits(300, 450, box)).toEqual([500, 1000]);
  });
  it('moves with the page content when it has scrolled', () => {
    expect(toUnits(300, 50, box, 250)).toEqual([500, 250]);
    const p: Pt = [420, 1777];
    const [x, y] = toScreen(p, box, 300);
    const back = toUnits(x, y, box, 300);
    close(back[0], p[0]);
    close(back[1], p[1]);
  });
});

describe('ink', () => {
  it('skips points too close to the last and keeps them on the page', () => {
    const pts: Pt[] = [];
    expect(addPoint(pts, [10, 10])).toBe(true);
    expect(addPoint(pts, [10.2, 10.3])).toBe(false);
    expect(addPoint(pts, [20, 10])).toBe(true);
    addPoint(pts, [-50, 30000]);
    expect(pts[2]).toEqual([0, 20000]);
  });
  it('rubs out a stroke the eraser touches, and not one it misses', () => {
    const s = { id: 'a', kind: 'pen' as const, c: 'ink' as const, w: 4, pts: [[0, 0], [100, 0]] as Pt[] };
    expect(touchesStroke(s, [50, 10])).toBe(true);
    expect(touchesStroke(s, [50, 40])).toBe(false);
    expect(touchesStroke({ ...s, pts: [[0, 0]] }, [5, 5])).toBe(true);
  });
});

describe('pen pressure', () => {
  const pressed = (pts: Pt[], kind: Stroke['kind'] = 'pen'): Stroke => ({ id: 'a', kind, c: 'ink', w: 4, pts });
  it('keeps how hard the pen pressed, eased so the width does not jitter', () => {
    const pts: Pt[] = [];
    addPoint(pts, [10, 10, 0.2]);
    addPoint(pts, [20, 10, 0.6]);
    expect(pts).toEqual([[10, 10, 0.2], [20, 10, 0.4]]);
  });
  it('grows a dot pressed harder on the spot', () => {
    const pts: Pt[] = [[10, 10, 0.1]];
    expect(addPoint(pts, [10.2, 10, 0.7])).toBe(true);
    expect(addPoint(pts, [10.2, 10, 0.3])).toBe(false);
    expect(pts).toEqual([[10, 10, 0.7]]);
  });
  it('is as wide as it is pressed, and the pen’s own width at the pressure of ordinary writing', () => {
    close(pressedWidth(4), 4);
    close(pressedWidth(4, 0.4), 4);
    close(pressedWidth(4, 0.2), 2);
    close(pressedWidth(4, 0.8), 8);
    close(pressedWidth(4, 0), 1);
  });
  it('is only for a pen’s strokes that have it', () => {
    expect(isPressed(pressed([[0, 0, 0.5]]))).toBe(true);
    expect(isPressed({ ...pressed([[0, 0, 0.5]]), kind: 'pencil' })).toBe(true);
    expect(isPressed(pressed([[0, 0]]))).toBe(false);
    expect(isPressed(pressed([[0, 0, 0.5]], 'hl'))).toBe(false);
  });
  it('survives a load, and a split at the gutter', () => {
    const s = pressed([[900, 0, 0.2], [1100, 0, 0.6]]);
    expect(normalize({ strokes: [s] }).strokes[0].pts).toEqual(s.pts);
    expect(normalize({ strokes: [{ ...s, pts: [[1, 2, 7]] }] }).strokes[0].pts).toEqual([[1, 2]]);
    const { own, facing } = splitStroke(s, 'l', () => 'b');
    expect(own[0].pts).toEqual([[900, 0, 0.2], [1000, 0, 0.4]]);
    expect(facing[0].pts).toEqual([[0, 0, 0.4], [100, 0, 0.6]]);
  });
});

describe('which part of the pen', () => {
  it('writes with the tip and rubs out with the eraser end', () => {
    expect(penAct({ button: 0, buttons: 1 })).toBe('write');
    expect(penAct({ button: 5, buttons: 32 })).toBe('rub');
  });
  it('writes with a side button held too, but a side button alone does nothing', () => {
    expect(penAct({ button: 0, buttons: 3 })).toBe('write');
    expect(penAct({ button: 2, buttons: 2 })).toBe(null);
    expect(penAct({ button: 1, buttons: 4 })).toBe(null);
  });
  it('hears a side button once a press, whichever number it has, and never the tip or the eraser (D107)', () => {
    expect([0, 1, 32, 33].some(sideHeld)).toBe(false);
    expect([2, 3, 4, 8, 34].every(sideHeld)).toBe(true);
    const p = new Palm();
    expect([0, 2, 2, 3, 2, 0, 1, 32, 0, 4, 0].map((b) => p.sidePressed(b))).toEqual([false, true, false, false, false, false, false, false, false, true, false]);
  });
  it('knows the tip has lifted while a side button is still held', () => {
    expect(tipDown(1)).toBe(true);
    expect(tipDown(32)).toBe(true);
    expect(tipDown(2)).toBe(false);
  });
});

describe('undo', () => {
  const layer = (): Layer => ({ v: 1, strokes: [{ id: 'a', kind: 'pen', c: 'ink', w: 4, pts: [[0, 0]] }], items: [{ id: 'i', kind: 'sticky', x: 1, y: 1, w: 200, rot: 0 }] });
  it('keeps how a page was while its strokes and things change', () => {
    const l = layer();
    const was = snapshot(l);
    expect(sameLayer(l, was)).toBe(true);
    l.items[0].x = 9;
    expect(sameLayer(l, was)).toBe(false);
    expect(was.items[0].x).toBe(1);
    l.items[0].x = 1;
    l.strokes.push({ ...l.strokes[0], id: 'b' });
    expect(sameLayer(l, was)).toBe(false);
    expect(was.strokes).toHaveLength(1);
  });
});

describe('palm detection', () => {
  it('knows the pen is near while it reports and for a moment after', () => {
    const palm = new Palm();
    expect(palm.penNear(0)).toBe(false);
    palm.pen('pointermove', 100);
    expect(palm.penNear(100 + PEN_GONE - 1)).toBe(true);
    expect(palm.penDown(101)).toBe(false);
    expect(palm.penNear(100 + PEN_GONE)).toBe(false);
  });
  it('counts a pen held still as down, but not for ever if its lifting was missed', () => {
    const palm = new Palm();
    palm.pen('pointerdown', 0);
    expect(palm.penDown(PEN_GONE * 2)).toBe(true);
    expect(palm.penNear(PEN_LOST)).toBe(false);
    palm.pen('pointerup', PEN_LOST + 1);
    expect(palm.penDown(PEN_LOST + 2)).toBe(false);
  });
});

describe('the hand between words', () => {
  it('is taken for resting beside the pen for longer than a touch elsewhere', () => {
    const palm = new Palm();
    expect(palm.handRests(500, 500, 0)).toBe(false);
    palm.pen('pointerup', 100, [500, 500]);
    expect(palm.penNear(100 + PEN_GONE)).toBe(false);
    expect(palm.handRests(600, 650, 100 + PEN_GONE)).toBe(true);
    expect(palm.handRests(500 + HAND_REACH, 500, 100 + PEN_GONE)).toBe(false);
    expect(palm.handRests(600, 650, 100 + HAND_RESTS)).toBe(false);
  });
});

describe('moving things', () => {
  const start = { x: 500, y: 500, w: 300, rot: 0 };
  it('two fingers moving together move the thing', () => {
    const p = twoFinger(start, [400, 500], [600, 500], [450, 600], [650, 600]);
    close(p.x, 550);
    close(p.y, 600);
    close(p.w, 300);
    close(p.rot, 0);
  });
  it('spreading grows it and twisting turns it about the fingers', () => {
    const p = twoFinger(start, [400, 500], [600, 500], [500, 300], [500, 700]);
    close(p.w, 600);
    close(p.rot, 90);
    close(p.x, 500);
    close(p.y, 500);
  });
  it('the handle grows and turns about the centre', () => {
    const p = handleTurn(start, [600, 500], [500, 700]);
    close(p.w, 600);
    close(p.rot, 90);
  });
  it('snaps near straight and keeps sizes and places sensible', () => {
    expect(snapAngle(2)).toBe(0);
    expect(snapAngle(91.5)).toBe(90);
    expect(snapAngle(190)).toBe(-170);
    expect(clampPose('sticky', { x: -20, y: -5, w: 5, rot: 0 })).toEqual({ x: 0, y: 0, w: 120, rot: 0 });
    expect(clampPose('img', { x: 2000, y: 50, w: 5000, rot: 45 }).w).toBe(1100);
  });
  it('finds a point on a turned thing', () => {
    const it = { x: 500, y: 500, w: 400, rot: 90 };
    expect(onItem(it, 100, [500, 680])).toBe(true); // along its (now upright) length
    expect(onItem(it, 100, [680, 500])).toBe(false);
  });
});

describe('layers', () => {
  it('drops what cannot be drawn and fills in defaults', () => {
    const l = normalize({ v: 1, strokes: [{ id: 's', kind: 'pen', c: 'purple', w: 4, pts: [[1, 2], ['x', 3]] }, { id: 't', pts: [] }], items: [{ id: 'i', kind: 'img' }, { id: 'n', kind: 'sticky', x: 10, y: 20, w: 300, rot: 3, color: 'nope' }, { kind: 'banana' }] });
    expect(l.strokes).toEqual([{ id: 's', kind: 'pen', c: 'ink', w: 4, pts: [[1, 2]] }]);
    expect(l.items).toEqual([{ id: 'n', kind: 'sticky', x: 10, y: 20, w: 300, rot: 3, text: '', color: 'yellow' }]);
  });
  it('makes short ids that sort by time', () => {
    const a = itemId(1_000);
    const b = itemId(1_000);
    const c = itemId(2_000_000_000_000);
    expect(a < b && b < c).toBe(true);
    expect(c.length).toBeLessThanOrEqual(16);
  });
  it('lists the pictures once each, newest first', () => {
    const l = (items: { id: string; src: string }[]): Layer => ({ v: 1, strokes: [], items: items.map((i) => ({ ...i, kind: 'img' as const, x: 0, y: 0, w: 500, rot: 0 })) });
    expect(clippings([l([{ id: 'a1', src: 'A' }, { id: 'a3', src: 'B' }]), l([{ id: 'a2', src: 'C' }, { id: 'a4', src: 'A' }])])).toEqual(['A', 'B', 'C']);
  });
  it('keeps to the server’s limits', () => {
    const l: Layer = { v: 1, strokes: [], items: [] };
    for (let i = 0; i < 12; i++) l.items.push({ id: `p${i}`, kind: 'img', x: 0, y: 0, w: 500, rot: 0, src: 'data:image/webp;base64,AA' });
    expect(roomFor(l, { kind: 'sticky' })).toBeNull();
    expect(roomFor(l, { kind: 'img', src: 'x' })).toMatch(/12 pictures/);
    expect(roomFor({ v: 1, strokes: [], items: [] }, { kind: 'img', src: 'x'.repeat(1_900_000) })).toMatch(/full/);
  });
});

describe('picture sizes', () => {
  it('fits the long side to 1600 and leaves small pictures alone', () => {
    expect(fitSide(4000, 3000)).toEqual({ w: 1600, h: 1200 });
    expect(fitSide(900, 3600)).toEqual({ w: 400, h: 1600 });
    expect(fitSide(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it('tries lower quality first, then smaller and smaller', () => {
    const t = shrinkTries(4000, 3000);
    expect(t[0]).toEqual({ w: 1600, h: 1200, q: 0.8 });
    expect(t[1]).toEqual({ w: 1600, h: 1200, q: 0.65 });
    for (let i = 2; i < t.length; i++) expect(t[i].w).toBeLessThan(t[i - 1].w);
    expect(t[t.length - 1].w).toBeLessThanOrEqual(240);
  });
});

describe('across the gutter of a two-page spread', () => {
  it('lets a thing’s centre and a stroke reach the facing page only when there is one', () => {
    expect(reachSpan('r', true)).toEqual([-1000, 1000]);
    expect(reachSpan('l', true)).toEqual([0, 2000]);
    expect(reachSpan('r', false)).toEqual([0, 1000]);
    expect(clampPose('sticky', { x: -1500, y: 10, w: 300, rot: 0 }, reachSpan('r', true)).x).toBe(-1000);
    expect(clampPose('sticky', { x: 2500, y: 10, w: 300, rot: 0 }, [-5000, 5000]).x).toBe(2000); // never past the server's limit
    const pts: Pt[] = [];
    addPoint(pts, [-300, 10], 2.5, reachSpan('r', true));
    addPoint(pts, [1300, 10], 2.5, reachSpan('r', true));
    expect(pts).toEqual([[-300, 10], [1000, 10]]);
  });
  it('re-homes a thing to the page its centre is over, in that page’s units', () => {
    expect(overFacing(-1, 'r')).toBe(true);
    expect(overFacing(0, 'r')).toBe(false);
    expect(overFacing(1000, 'l')).toBe(false);
    expect(overFacing(1000.5, 'l')).toBe(true);
    // From the right page to the left: x gains a page width.
    expect(rehome({ id: 'a', x: -200, y: 300 }, 'r')).toEqual({ id: 'a', x: 800, y: 300 });
    // From the left page to the right, which has scrolled 500 down (the left 100).
    expect(rehome({ x: 1250, y: 300 }, 'l', 100, 500)).toEqual({ x: 250, y: 700 });
    // Never above the top of the content.
    expect(rehome({ x: 1250, y: 50 }, 'l', 400, 0).y).toBe(0);
  });
  it('splits a stroke where it crosses the gutter, one stroke a page, in each page’s units', () => {
    let n = 0;
    const newId = () => `n${++n}`;
    const st: Stroke = { id: 's1', kind: 'pen', c: 'ink', w: 4.5, pts: [[800, 100], [900, 100], [1100, 300], [1200, 300], [900, 500]] };
    const { own, facing } = splitStroke(st, 'l', newId, 0, 200);
    // left page: up to the gutter, then back from it
    expect(own).toEqual([
      { ...st, id: 's1', pts: [[800, 100], [900, 100], [1000, 200]] },
      { ...st, id: 'n2', pts: [[1000, 433.33], [900, 500]] },
    ]);
    // right page: shifted a page width left and 200 down (it has scrolled further)
    expect(facing).toEqual([{ ...st, id: 'n1', pts: [[0, 400], [100, 500], [200, 500], [0, 633.33]] }]);
    // A stroke that stays on its page is left whole.
    const flat: Stroke = { ...st, pts: [[10, 10], [500, 20]] };
    expect(splitStroke(flat, 'r', newId)).toEqual({ own: [flat], facing: [] });
    // From the right page onto the left.
    const back = splitStroke({ ...st, pts: [[100, 0], [-100, 100]] }, 'r', newId);
    expect(back.own[0].pts).toEqual([[100, 0], [0, 50]]);
    expect(back.facing[0].pts).toEqual([[1000, 50], [900, 100]]);
  });
  it('mends a move when either page comes back changed elsewhere (409)', () => {
    const item = { id: 'i1', kind: 'sticky' as const, x: 300, y: 300, w: 300, rot: 0, text: 'hi' };
    const moves = [{ item, from: 'note:a', to: 'note:b' }];
    // The page it went to, saved elsewhere without it: it is put back on.
    const to: Layer = { v: 1, strokes: [], items: [{ id: 'x', kind: 'sticky', x: 1, y: 1, w: 200, rot: 0, z: 4 }] };
    expect(mendMoves(to, 'note:b', moves)).toBe(true);
    expect(to.items.map((i) => [i.id, i.z ?? 0])).toEqual([['x', 4], ['i1', 5]]);
    expect(mendMoves(to, 'note:b', moves)).toBe(false); // there already
    // The page it left, saved elsewhere with it still on: it is taken off.
    const from: Layer = { v: 1, strokes: [], items: [{ ...item, x: 900 }] };
    expect(mendMoves(from, 'note:a', moves)).toBe(true);
    expect(from.items).toEqual([]);
    // Another page is left alone.
    const other: Layer = { v: 1, strokes: [], items: [] };
    expect(mendMoves(other, 'note:c', moves)).toBe(false);
  });

  describe('tuckIn', () => {
    const win = { top: 0, bottom: 1400 };
    const note = { x: 500, y: 500, w: 400, rot: 0 };
    it('leaves a thing that is wholly on the page', () => {
      expect(tuckIn(note, 400, 'r', true, win)).toEqual(note);
    });
    it('pulls it in from the outer edge, the top and the foot, not further than it has to', () => {
      expect(tuckIn({ ...note, x: 950 }, 400, 'r', true, win).x).toBe(800);
      expect(tuckIn({ ...note, x: 30 }, 400, 'l', true, win).x).toBe(200);
      expect(tuckIn({ ...note, y: 20 }, 400, 'r', true, win).y).toBe(200);
      expect(tuckIn({ ...note, y: 1390 }, 400, 'r', true, win).y).toBe(1200);
    });
    it('lets it hang over the gutter when a page lies against it', () => {
      expect(tuckIn({ ...note, x: -100 }, 400, 'r', true, win).x).toBe(-100);
      expect(tuckIn({ ...note, x: 1100 }, 400, 'l', true, win).x).toBe(1100);
      expect(tuckIn({ ...note, x: -100 }, 400, 'r', false, win).x).toBe(200);
    });
    it('counts the turn: a note on its corner is wider than it is', () => {
      const r = tuckIn({ x: 950, y: 500, w: 400, rot: 45 }, 400, 'r', true, win);
      expect(r.x).toBeCloseTo(1000 - 400 * Math.SQRT1_2 * 1, 0);
    });
    it('keeps the top and the near edge of one too big for the room', () => {
      const r = tuckIn({ x: 500, y: 700, w: 1100, rot: 0 }, 1500, 'l', false, { top: 0, bottom: 1000 });
      expect(r.y).toBe(750);
    });
  });
});

describe('a pen whose signal drops out (D110)', () => {
  const lift = { last: 1000, at: [100, 100] as [number, number], up: 1100 };
  it('goes on with its line when it is back sooner than a hand could be', () => {
    expect(sameLine(lift, 1130, 110, 105)).toBe(true);
    expect(sameLine({ ...lift, last: 1095 }, 1160, 110, 105)).toBe(false);
  });
  it('begins another when it was silent too long, or is too far off', () => {
    expect(sameLine({ ...lift, last: 900 }, 1130, 110, 105)).toBe(false);
    expect(sameLine(lift, 1130, 130, 100)).toBe(false);
  });
  it('is not its eraser end so soon after writing', () => {
    expect(falseEraser(1100, 1146)).toBe(true);
    expect(falseEraser(1100, 1400)).toBe(false);
  });
});
