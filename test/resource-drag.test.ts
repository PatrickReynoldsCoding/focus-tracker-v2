import { describe, expect, it } from 'vitest';
import { spotAt, type DrawnRow } from '../web/src/features/resources/spot';

const HEIGHT = 40;
type Short = [id: string, kind: 'item' | 'group', depth: number, parentId: string | null, inside?: DrawnRow['inside']];
/** Rows of 40 px one under the other; an open group with no rows reaches 40 px further. */
function drawn(...rows: Short[]): DrawnRow[] {
  let top = 0;
  return rows.map(([id, kind, depth, parentId, inside = 'closed']) => {
    const row = { id, kind, depth, parentId, inside, top, bottom: top + HEIGHT, end: top + HEIGHT * (inside === 'held' || inside === 'nothing' ? 2 : 1) };
    top = row.end;
    return row;
  });
}
const at = (rows: DrawnRow[], id: string, part: number) => rows.find((r) => r.id === id)!.top + HEIGHT * part;

// plan / Design [ colours / Icons [ set ] ] / Old
const list = drawn(['plan', 'item', 0, null], ['Design', 'group', 0, null, 'rows'], ['colours', 'item', 1, 'Design'], ['Icons', 'group', 1, 'Design', 'rows'], ['set', 'item', 2, 'Icons'], ['Old', 'group', 0, null]);

describe('where a dragged row goes', () => {
  it('goes to the very top, also from above the list', () => {
    for (const y of [-60, 0, at(list, 'plan', 0.4)]) expect(spotAt(list, y, 2)).toMatchObject({ groupId: null, place: { before_id: 'plan' } });
  });

  it('goes to the end from below the list, at the top level', () => {
    expect(spotAt(list, 999, 2)).toMatchObject({ groupId: null, place: { after_id: 'Old' } });
  });

  it('the middle of a name is into the group, the top of it is before it', () => {
    expect(spotAt(list, at(list, 'Design', 0.5), 0)).toMatchObject({ groupId: 'Design', mark: { into: 'Design' } });
    expect(spotAt(list, at(list, 'Old', 0.5), 0)).toMatchObject({ groupId: 'Old', place: {} });
    expect(spotAt(list, at(list, 'Old', 0.2), 2)).toMatchObject({ groupId: null, place: { before_id: 'Old' } });
  });

  it('under the last inner row, further left is an outer level', () => {
    const y = at(list, 'set', 0.8);
    expect(spotAt(list, y, 2)).toMatchObject({ groupId: 'Icons', place: { after_id: 'set' }, mark: { depth: 2 } });
    expect(spotAt(list, y, 1)).toMatchObject({ groupId: 'Design', place: { after_id: 'Icons' }, mark: { depth: 1 } });
    expect(spotAt(list, y, -3)).toMatchObject({ groupId: null, place: { after_id: 'Design' }, mark: { depth: 0 } });
  });

  it('between two rows of a group stays in the group, however far left', () => {
    expect(spotAt(list, at(list, 'colours', 0.8), 0)).toMatchObject({ groupId: 'Design', place: { after_id: 'colours' } });
  });

  it('a group’s only row moved left leaves it, and moved nowhere stays', () => {
    const rows = drawn(['Design', 'group', 0, null, 'held'], ['Old', 'group', 0, null]);
    expect(spotAt(rows, at(rows, 'Design', 1.5), 1)).toMatchObject({ groupId: 'Design' });
    expect(spotAt(rows, at(rows, 'Design', 1.5), 0)).toMatchObject({ groupId: null, place: { after_id: 'Design' } });
  });

  it('the space in an empty group is into it', () => {
    const rows = drawn(['Empty', 'group', 0, null, 'nothing']);
    expect(spotAt(rows, at(rows, 'Empty', 1.4), 0)).toMatchObject({ groupId: 'Empty', mark: { into: 'Empty' } });
    expect(spotAt(rows, at(rows, 'Empty', 1.9), 0)).toMatchObject({ groupId: null, place: { after_id: 'Empty' } });
  });

  it('every height gives a place', () => {
    for (let y = -50; y < 400; y++) for (const wished of [-1, 0, 1, 2, 5]) expect(spotAt(list, y, wished)).toBeTruthy();
    expect(spotAt([], 10, 0)).toMatchObject({ groupId: null, place: {} });
  });
});
