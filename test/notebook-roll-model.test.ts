// Long notebook pages as rolled paper (web/src/features/notebooks/roll-model.ts, D79 step 5): the
// curl strips, the scroll range, the rubber band past the ends, the glide and spring, keeping a
// caret in view and finding a tap in a note's Markdown.
import { describe, expect, it } from 'vitest';
import {
  band,
  BAND_MAX,
  caretIndex,
  curlHeight,
  curlStrips,
  give,
  keepInView,
  PAPER_AT,
  rollGeometry,
  rollTurn,
  scrollRange,
  STRIPS,
  stepRoll,
  unband,
} from '../web/src/features/notebooks/roll-model';

describe('the rolls and curls', () => {
  it('keeps both rolls one size, scaled with the page, and curls that fit between them', () => {
    const g = rollGeometry(360, 508);
    expect(g.R).toBe(8);
    expect(g.curl).toBe(50);
    expect(g.top).toBeCloseTo(g.R * PAPER_AT + g.proj, 6);
    expect(g.bottom).toBeCloseTo(508 - g.R * PAPER_AT - g.proj, 6);
    expect(g.flat).toBeCloseTo(g.bottom - g.top, 6);
    expect(g.zone).toBeGreaterThanOrEqual(44);
    expect(rollGeometry(100, 200).R).toBe(7);
    expect(rollGeometry(2000, 2800).R).toBe(13);
  });
  it('draws no curls with reduced motion: the flat part reaches the rolls', () => {
    const g = rollGeometry(360, 508, false);
    expect(g.curl).toBe(0);
    expect(g.top).toBeCloseTo(g.R * PAPER_AT, 6);
    expect(curlStrips(g)).toEqual({ top: [], bottom: [] });
  });
  it('squashes each strip by the cosine of its angle round the roll', () => {
    // the sum of cos((k + ½)·π/2n)/n tends to 2/π
    expect(curlHeight(100, 200) / 100).toBeCloseTo(2 / Math.PI, 4);
    const g = rollGeometry(400, 560);
    const { top, bottom } = curlStrips(g);
    expect(top).toHaveLength(STRIPS);
    expect(bottom).toHaveLength(STRIPS);
    for (let k = 1; k < STRIPS; k++) {
      expect(top[k].scale).toBeLessThan(top[k - 1].scale);
      expect(top[k].shade).toBeGreaterThan(top[k - 1].shade);
    }
  });
  it('lays the strips edge to edge from the flat part to the rolls', () => {
    const g = rollGeometry(400, 560);
    const { top, bottom } = curlStrips(g);
    expect(top[0].y + g.len * top[0].scale).toBeCloseTo(g.top, 6);
    for (let k = 1; k < STRIPS; k++) expect(top[k].y + g.len * top[k].scale).toBeCloseTo(top[k - 1].y, 6);
    expect(top[STRIPS - 1].y).toBeCloseTo(g.R * PAPER_AT, 6);
    expect(bottom[0].y).toBeCloseTo(g.bottom, 6);
    const last = bottom[STRIPS - 1];
    expect(last.y + g.len * last.scale).toBeCloseTo(560 - g.R * PAPER_AT, 6);
    // and they show the content next to the flat part, a strip's length each
    expect(top.map((s) => s.from)).toEqual(top.map((_, k) => -(k + 1) * g.len));
    expect(bottom[0].from).toBeCloseTo(g.flat, 6);
    expect(bottom[1].from - bottom[0].from).toBeCloseTo(g.len, 6);
  });
  it('scrolls from the first line to the last', () => {
    const g = rollGeometry(400, 560);
    const r = scrollRange(2000, 26, g);
    expect(r.lo).toBe(10);
    expect(r.hi).toBeCloseTo(2000 - g.flat, 6);
    expect(scrollRange(100, 26, g)).toEqual({ lo: 10, hi: 10 });
  });
  it('turns the rolls with the paper, wrapping', () => {
    expect(rollTurn(0, 4)).toBe(0);
    expect(rollTurn(5, 4)).toBeCloseTo(3, 6);
    expect(rollTurn(-5, 4)).toBeCloseTo(1, 6);
  });
});

describe('the rubber band', () => {
  it('gives less and less past an end, never more than 70px', () => {
    expect(band(50, 0, 100)).toBe(50);
    expect(band(-10, 0, 100)).toBeCloseTo(-give(10), 6);
    expect(give(10)).toBeLessThan(10);
    expect(give(400) - give(200)).toBeLessThan(give(200) - give(0));
    expect(give(1e6)).toBeLessThanOrEqual(BAND_MAX);
    expect(band(1e6, 0, 100)).toBeLessThanOrEqual(100 + BAND_MAX);
  });
  it('can be taken hold of where it shows', () => {
    for (const raw of [-300, -20, 40, 130, 600]) expect(band(unband(band(raw, 0, 100), 0, 100), 0, 100)).toBeCloseTo(band(raw, 0, 100), 6);
  });
  it('springs back to the end without passing it', () => {
    let m = { p: 100 + 60, v: 0 };
    let n = 0;
    for (; n < 400; n++) {
      const r = stepRoll(m, 0, 100, 1);
      expect(r.p).toBeGreaterThanOrEqual(100);
      m = r;
      if (r.done) break;
    }
    expect(m.p).toBe(100);
    expect(n).toBeLessThan(60);
    // a fling into the start stops there too
    m = { p: 20, v: -40 };
    for (n = 0; n < 400; n++) {
      const r = stepRoll(m, 0, 100, 1);
      expect(r.p).toBeGreaterThanOrEqual(-BAND_MAX);
      m = r;
      if (r.done) break;
    }
    expect(m.p).toBe(0);
  });
  it('glides with friction and stops', () => {
    let m = { p: 0, v: 10 };
    let n = 0;
    for (; n < 600; n++) {
      const r = stepRoll(m, 0, 10_000, 1);
      m = r;
      if (r.done) break;
    }
    expect(m.p).toBeGreaterThan(150);
    expect(m.p).toBeLessThan(210);
    expect(n).toBeLessThan(600);
  });
});

describe('writing on a long page', () => {
  it('moves the paper as little as it can to show the caret', () => {
    expect(keepInView(100, 150, 170, 0, 400)).toBe(100);
    expect(keepInView(100, 520, 540, 0, 400)).toBe(540 - 400 + 8);
    expect(keepInView(100, 60, 80, 0, 400)).toBe(52);
    expect(keepInView(100, 600, 1200, 0, 400)).toBe(592);
  });
  it('finds where a tap landed in the Markdown', () => {
    const md = '# Plan\n\nSowed **chillies** indoors on the sill.\n\n- three trays\n- one of Padron';
    expect(caretIndex(md, 'Sowed chillies ind', 'oors on the sill.')).toBe(md.indexOf('oors'));
    expect(caretIndex(md, 'three tr', 'ays')).toBe(md.indexOf('ays'));
    expect(caretIndex(md, 'Sowed chil', 'lies indoors')).toBe(md.indexOf('lies'));
    expect(caretIndex(md, '', '')).toBe(md.length);
    expect(caretIndex(md, 'nothing like it', 'here at all')).toBe(md.length);
  });
});
