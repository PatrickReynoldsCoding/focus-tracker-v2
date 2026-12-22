// The All pages screen's order and drop maths (overview-model.ts).
import { describe, expect, it } from 'vitest';
import { bookOrder, dropAt, entriesOf, moveKeys, step, type Box } from '../web/src/features/notebooks/overview-model';

const pages = ['a', 'b', 'c', 'd'].map((id) => ({ type: 'note', id }));
const [a, b, c, d] = pages.map((p) => `note:${p.id}`);
const sections = [{ id: 's', first: 2 }, { id: 't', first: 4 }];
const order = bookOrder(pages, sections);

describe('notebook overview', () => {
  it('puts each divider before its first page, empty ones at the end', () => {
    expect(order).toEqual([a, b, 'section:s', c, d, 'section:t']);
    expect(bookOrder([], [{ id: 's', first: 0 }])).toEqual(['section:s']);
  });

  it('moves several pages, keeping their order', () => {
    expect(moveKeys(order, [d, a], { before: c })).toEqual([b, 'section:s', a, d, c, 'section:t']);
    expect(moveKeys(order, [a], { after: 'section:s' })).toEqual([b, 'section:s', a, c, d, 'section:t']);
    expect(moveKeys(order, [a], 'end')).toEqual([b, 'section:s', c, d, 'section:t', a]);
  });

  it('changes nothing when dropped on itself, where it was, or nowhere', () => {
    expect(moveKeys(order, [a, c], { after: c })).toBe(order);
    expect(moveKeys(order, [a], { before: b })).toBe(order);
    expect(moveKeys(order, [a], { before: 'note:gone' })).toBe(order);
  });

  it('steps one place, across a divider too', () => {
    expect(step(order, c, -1)).toEqual([a, b, c, 'section:s', d, 'section:t']);
    expect(step(order, a, 1)).toEqual([b, a, 'section:s', c, d, 'section:t']);
    expect(step(order, a, -1)).toBe(order);
  });

  it('numbers the pages, ignores unknown keys and appends missing pages', () => {
    const rows = entriesOf(['note:gone', c, 'section:s', a, a], pages.slice(0, 3), [sections[0]]);
    expect(rows.map((r) => (r.kind === 'page' ? `${r.num} ${r.key}` : `${r.key} ${r.count}`))).toEqual([`1 ${c}`, 'section:s 2', `2 ${a}`, `3 ${b}`]);
  });

  it('finds where a drop lands', () => {
    const box = (key: string, left: number, top: number, section?: boolean): Box => ({ key, section, left, top, right: left + (section ? 210 : 100), bottom: top + (section ? 40 : 100) });
    const boxes = [box(a, 0, 0), box(b, 110, 0), box('section:s', 0, 110, true), box(c, 0, 160)];
    expect(dropAt(boxes, 20, 50).to).toEqual({ before: a });
    expect(dropAt(boxes, 190, 50).to).toEqual({ after: b });
    expect(dropAt(boxes, 100, 130).to).toEqual({ after: 'section:s' });
    expect(dropAt(boxes, 190, 200).to).toEqual({ after: c });
    expect(dropAt(boxes, 20, 500).to).toBe('end');
    expect(dropAt([], 0, 0).to).toBe('end');
  });
});
