// Where a dragged row would go (D91), from the pointer and the rows on screen. Every point in the
// list means something: the middle of a group's name is "into it"; anywhere else is the gap above or
// below a row. Under the last row of an inner group more than one level is possible: the pointer
// moved to the left picks an outer one.
import type { Place } from '../../../../src/core/resource-outline';

export type Kind = 'item' | 'group';
/** A row as drawn, top to bottom, without the dragged one and what is in it. */
export type DrawnRow = {
  id: string;
  kind: Kind;
  parentId: string | null;
  depth: number;
  /** An open group's contents: rows, only the dragged one, or nothing. A folded group and a resource are closed. */
  inside: 'rows' | 'held' | 'nothing' | 'closed';
  top: number;
  bottom: number;
  /** An open group without rows reaches below its name, to here; otherwise `bottom`. */
  end: number;
};
/** `mark`: a line at a height and a depth, or a box round a group's name. */
export type Spot = { groupId: string | null; place: Place; mark: { line: number; depth: number } | { into: string } };

const BEFORE = 0.35;
const AFTER = 0.7;
const AFTER_OPEN = 0.8;
/** The strip at the end of an empty group that means after it, in px. */
const TAIL = 14;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

const beforeRow = (row: DrawnRow): Spot => ({ groupId: row.parentId, place: { before_id: row.id }, mark: { line: row.top, depth: row.depth } });
const intoGroup = (row: DrawnRow): Spot => ({ groupId: row.id, place: {}, mark: { into: row.id } });

/** After a row, or after a group it is the last of: whichever is nearest the wished depth. */
function afterRow(rows: DrawnRow[], index: number, wished: number): Spot {
  const row = rows[index];
  const next = rows[index + 1];
  const depth = clamp(wished, next?.depth ?? 0, row.depth);
  let at = row;
  while (at.depth > depth) at = rows.find((r) => r.id === at.parentId)!;
  return { groupId: at.parentId, place: { after_id: at.id }, mark: { line: row.end, depth } };
}

/** `wished`: the depth the pointer points at (the row's own, less one for each step to the left). */
export function spotAt(rows: DrawnRow[], y: number, wished: number): Spot {
  if (!rows.length) return { groupId: null, place: {}, mark: { line: y, depth: 0 } };
  if (y < rows[0].top) return beforeRow(rows[0]);
  const last = rows[rows.length - 1];
  if (y > last.end) return afterRow(rows, rows.length - 1, 0);

  // A row's share reaches down to the next one, so the space between them is not a dead spot.
  const index = rows.filter((r) => r.top <= y).length - 1;
  const row = rows[index];
  const from = (y - row.top) / (row.bottom - row.top);
  if (row.kind === 'item') return from < 0.5 ? beforeRow(row) : afterRow(rows, index, wished);
  if (from < BEFORE) return beforeRow(row);
  if (row.inside === 'closed') return from < AFTER ? intoGroup(row) : afterRow(rows, index, wished);
  if (row.inside === 'rows') return from < AFTER_OPEN ? intoGroup(row) : beforeRow(rows[index + 1]);
  const isPastIt = row.inside === 'held' ? y > row.bottom : y > row.end - TAIL;
  return isPastIt && wished <= row.depth ? afterRow(rows, index, wished) : intoGroup(row);
}
