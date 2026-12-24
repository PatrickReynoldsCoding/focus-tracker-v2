// The drawing tray's pens and palettes (web/src/features/notebooks/pens.ts): reading what was
// kept, the changes, and the colour maths.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOX,
  hexToHsv,
  hsvToHex,
  inkCss,
  isHex,
  NAMED_HEX,
  PALETTES,
  parseBox,
  removePalette,
  savePalette,
  setBarColor,
  setPen,
  toHex,
  triangleAt,
  trianglePoint,
  usePalette,
} from '../web/src/features/notebooks/pens';

describe('parseBox', () => {
  it('gives the defaults for anything that is not a box', () => {
    for (const raw of [undefined, null, 3, 'x', [], {}, { pens: 'no', bar: 4, saved: {} }]) expect(parseBox(raw)).toEqual(DEFAULT_BOX);
  });
  it('keeps the good parts, clamps widths and drops bad colours', () => {
    const b = parseBox({
      pens: [{ kind: 'marker', c: '#ABCDEF', w: 999 }, { kind: 'nope', c: 'blue', w: 1 }, { kind: 'pen' }],
      bar: ['red', '#FFFFFF', 'url(x)', 'toString'],
      barName: 'Mine',
      saved: [{ id: 'a', name: '  A  ', colors: ['ink', 'red'] }, { id: 'b', name: 'one colour', colors: ['ink'] }, null],
    });
    expect(b.pens).toEqual([{ kind: 'marker', c: '#abcdef', w: 30 }, { kind: 'hl', c: 'yellow', w: 12 }, { kind: 'pen', c: 'red', w: 4.5 }, { kind: 'pencil', c: 'black', w: 5 }]);
    expect(b.bar).toEqual(['red', '#ffffff']);
    expect(b.barName).toBe('Mine');
    expect(b.saved).toEqual([{ id: 'a', name: 'A', colors: ['ink', 'red'] }]);
  });
  it('gives a pencil to pens kept before there was one, and leaves those alone (D108)', () => {
    const three = DEFAULT_BOX.pens.slice(0, 3).map((p) => ({ ...p, c: 'mint' }));
    expect(parseBox({ pens: three }).pens).toEqual([...three, DEFAULT_BOX.pens[3]]);
  });
  it('reads back what it wrote', () => {
    const b = savePalette(setPen(DEFAULT_BOX, 0, { c: '#123456', w: 7 }), 'Mine', 'p1');
    expect(parseBox(JSON.parse(JSON.stringify(b)))).toEqual(b);
  });
});

describe('changes', () => {
  it('sets a pen, with the new kind’s width unless one is given', () => {
    expect(setPen(DEFAULT_BOX, 0, { kind: 'hl' }).pens[0]).toEqual({ kind: 'hl', c: 'ink', w: 30 });
    expect(setPen(DEFAULT_BOX, 0, { kind: 'marker', w: 20 }).pens[0].w).toBe(20);
    expect(setPen(DEFAULT_BOX, 1, { c: 'mint' }).pens[1]).toEqual({ kind: 'hl', c: 'mint', w: 30 });
    expect(setPen(DEFAULT_BOX, 2, { w: 1 }).pens[2].w).toBe(3);
    expect(DEFAULT_BOX.pens[0]).toEqual({ kind: 'pen', c: 'ink', w: 4.5 });
  });
  it('shows a palette, then forgets its name once a colour changes', () => {
    const b = usePalette(DEFAULT_BOX, PALETTES[1]);
    expect([b.barName, b.bar]).toEqual(['Scholar', PALETTES[1].colors]);
    const c = setBarColor(b, 1, '#000000');
    expect([c.barName, c.bar[1]]).toEqual(['', '#000000']);
    expect(PALETTES[1].colors[1]).toBe('#d3ac2b');
    expect(setBarColor(b, 9, 'red')).toBe(b);
    expect(setBarColor(b, 0, 'nope')).toBe(b);
  });
  it('saves, replaces by name and removes palettes', () => {
    expect(savePalette(DEFAULT_BOX, '   ', 'p0')).toBe(DEFAULT_BOX);
    const one = savePalette(DEFAULT_BOX, ` ${'x'.repeat(50)} `, 'p1');
    expect(one.saved[0].name).toHaveLength(40);
    const two = savePalette(usePalette(savePalette(DEFAULT_BOX, 'Sea', 'p1'), PALETTES[2]), 'SEA', 'p2');
    expect(two.saved).toEqual([{ id: 'p1', name: 'SEA', colors: PALETTES[2].colors }]);
    expect(two.barName).toBe('SEA');
    const gone = removePalette(two, 'p1');
    expect([gone.saved, gone.barName]).toEqual([[], '']);
  });
  it('keeps 30 palettes at most', () => {
    let b = DEFAULT_BOX;
    for (let i = 0; i < 31; i++) b = savePalette(b, `P${i}`, `id${i}`);
    expect(b.saved).toHaveLength(30);
    expect(savePalette(b, 'p3', 'new').saved).toHaveLength(30);
  });
});

describe('colours', () => {
  it('goes from hex to hsv and back', () => {
    for (const hex of [...Object.values(NAMED_HEX), '#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#808080', ...PALETTES.slice(1).flatMap((p) => p.colors)]) {
      const { h, s, v } = hexToHsv(hex);
      expect(hsvToHex(h, s, v)).toBe(hex);
    }
    expect(hsvToHex(360, 1, 1)).toBe('#ff0000');
  });
  it('names, hex and styles', () => {
    expect(isHex('#AbCdEf')).toBe(true);
    expect(isHex('#abc')).toBe(false);
    expect(toHex('ink')).toBe('#1f3a7a');
    expect(inkCss('ink')).toBe('var(--nb-c-ink)');
    expect(inkCss('#112233')).toBe('#112233');
  });
  it('has ten good built-in palettes', () => {
    expect(PALETTES.map((p) => p.name)).toEqual(['Notebook', 'Scholar', 'Harbor', 'Gecko', 'Brisk', 'Pebble', 'Harvest', 'Uncorked', 'Scuba', 'Mauve']);
    for (const p of PALETTES) {
      expect(p.colors.length).toBeGreaterThanOrEqual(2);
      expect(p.colors.length).toBeLessThanOrEqual(10);
      for (const c of p.colors) expect(isHex(toHex(c))).toBe(true);
      expect(parseBox({ bar: p.colors }).bar).toEqual(p.colors);
    }
  });
});

describe('the pen wheel’s triangle (D107)', () => {
  it('has the pure colour at the left, white at the top right and black at the bottom right', () => {
    const [pure, white, black] = [triangleAt(-1, 0), triangleAt(0.5, -Math.sqrt(3) / 2), triangleAt(0.5, Math.sqrt(3) / 2)];
    expect(hsvToHex(0, pure.s, pure.v)).toBe('#ff0000');
    expect(hsvToHex(0, white.s, white.v)).toBe('#ffffff');
    expect(hsvToHex(0, black.s, black.v)).toBe('#000000');
  });
  it('gives back the point a colour is at', () => {
    for (const hex of ['#1f3a7a', '#b3261e', '#f5d33f', '#888888', '#ffffff']) {
      const { h, s, v } = hexToHsv(hex);
      const at = triangleAt(...trianglePoint(s, v));
      expect(hsvToHex(h, at.s, at.v)).toBe(hex);
    }
  });
  it('takes the nearest point when the pen is outside it', () => {
    const { s, v } = triangleAt(3, 0);
    expect(s).toBeCloseTo(0);
    expect(v).toBeCloseTo(0.5);
    expect(triangleAt(-5, 0)).toEqual({ s: 1, v: 1 });
  });
});
