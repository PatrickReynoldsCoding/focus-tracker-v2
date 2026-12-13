// Where a notebook's section tabs go (web/src/features/notebooks/tabs-model.ts, D79 sections).
import { describe, expect, it } from 'vitest';
import { clearOf, layTabs, TAB_COMPACT, TAB_GAP, TAB_MAX, TAB_MIN } from '../web/src/features/notebooks/tabs-model';

const inside = (slots: { top: number; height: number }[], segs: [number, number][]) =>
  slots.every((s) => segs.some(([a, b]) => s.top >= a - 0.5 && s.top + s.height <= b + 0.5));

describe('section tabs', () => {
  it('the edge less the controls', () => {
    expect(clearOf(60, 800, [[400, 480]])).toEqual([[60, 400], [480, 800]]);
    expect(clearOf(60, 800, [[0, 100], [790, 900]])).toEqual([[100, 790]]);
    expect(clearOf(60, 800, [[0, 900]])).toEqual([]);
  });

  it('a few tabs are full size, stacked from the top, and keep clear of the middle', () => {
    const segs = clearOf(60, 800, [[390, 470]]);
    const { slots, compact } = layTabs(3, segs);
    expect(compact).toBe(false);
    expect(slots.map((s) => s.top)).toEqual([60, 60 + TAB_MAX + TAB_GAP, 60 + 2 * (TAB_MAX + TAB_GAP)]);
    expect(slots.every((s) => s.height === TAB_MAX)).toBe(true);
    // The fourth would cross the middle: it starts below it.
    const four = layTabs(4, segs).slots;
    expect(four[3].top).toBe(470);
    expect(inside(four, segs)).toBe(true);
  });

  it('many tabs get smaller, then only their colour (compact), always in order and clear of the controls', () => {
    const segs = clearOf(60, 330, [[159, 231]]); // a phone on its side
    const ten = layTabs(10, segs);
    expect(ten.slots).toHaveLength(10);
    expect(inside(ten.slots, segs)).toBe(true);
    expect(ten.compact).toBe(true);
    expect(ten.slots.every((s, i) => i === 0 || s.top > ten.slots[i - 1].top)).toBe(true);
    const two = layTabs(2, segs);
    expect(two.compact).toBe(false);
    expect(two.slots[0].height).toBeGreaterThanOrEqual(TAB_COMPACT);
  });

  it('too many for the edge: slivers, still each its own place, on the edge', () => {
    const segs = clearOf(60, 330, [[159, 231]]);
    const { slots, compact } = layTabs(40, segs);
    expect(compact).toBe(true);
    expect(slots).toHaveLength(40);
    expect(slots.every((s) => s.height >= 2 && s.height < TAB_MIN)).toBe(true);
    expect(new Set(slots.map((s) => s.top)).size).toBe(40);
    expect(inside(slots, segs)).toBe(true);
  });

  it('none, or no room', () => {
    expect(layTabs(0, [[0, 500]]).slots).toEqual([]);
    expect(layTabs(3, []).slots).toEqual([]);
  });
});
