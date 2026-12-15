// Panels as tall as their content (web/src/features/layout/reflow.ts, D83).
import { describe, expect, it } from 'vitest';
import { reflow } from '../web/src/features/layout/reflow';

const heights = (h: Record<string, number>, of: Record<string, { h: number }>) => (id: string) => h[id] ?? of[id].h;

describe('reflow', () => {
  const saved = {
    today: { x: 0, y: 0, w: 6, h: 20 },
    note: { x: 0, y: 20, w: 6, h: 5 },
    far: { x: 0, y: 28, w: 6, h: 4 }, // a gap of 3 left on purpose
    side: { x: 6, y: 0, w: 6, h: 15 },
    under: { x: 6, y: 16, w: 6, h: 4 },
    wide: { x: 0, y: 32, w: 12, h: 3 },
  };

  it('moves what is below a shorter panel up, keeps gaps and leaves other columns alone', () => {
    const r = reflow(saved, heights({ today: 12 }, saved));
    expect(r.today).toEqual({ x: 0, y: 0, w: 6, h: 12 });
    expect(r.note.y).toBe(12);
    expect(r.far.y).toBe(20);
    expect([r.side, r.under]).toEqual([saved.side, saved.under]);
    expect(r.wide.y).toBe(24);
  });

  it('a panel under two others stays below the lower one', () => {
    const r = reflow(saved, heights({ today: 1, note: 1, far: 1 }, saved));
    expect(r.wide.y).toBe(20); // "under" still ends at 20
  });

  it('a panel with nothing above it stays where it was put', () => {
    expect(reflow({ a: { x: 0, y: 7, w: 4, h: 9 } }, () => 2)).toEqual({ a: { x: 0, y: 7, w: 4, h: 2 } });
  });

  it('an empty panel takes no room', () => {
    expect(reflow(saved, heights({ today: 0 }, saved)).note.y).toBe(0);
  });

  it('gives the saved places back from the ones on screen', () => {
    const r = reflow(saved, heights({ today: 3, side: 1, far: 0 }, saved));
    expect(reflow(r, (id) => saved[id as keyof typeof saved].h)).toEqual(saved);
  });
});
