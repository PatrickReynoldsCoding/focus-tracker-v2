// Folding a column in Board view (D89): ⇤ in a column's heading folds it into a slim strip with
// its name and how many cards on it are not done. Folded columns gather at the board's left edge,
// pinned there while the other columns scroll; tapping a strip opens its column again, and cards
// can still be dropped on it. Remembered on this device for each board (memory.ts). The Done
// column folds with Hide done instead (done.tsx).

import { useRef } from 'preact/hooks';
import { moveCard, type BoardCtx } from './actions';
import { useCardDrag } from './drag';
import type { Column } from './model';
import './column-fold.css';

/** The button in an open column's heading that folds it. */
export function FoldColumnButton({ name, onFold }: { name: string; onFold: () => void }) {
  return (
    <button class="icon small column-fold" aria-label={`Collapse ${name}`} title="Collapse to the left" onClick={onFold}>
      ⇤
    </button>
  );
}

/** A folded column: its name and pending count; a tap opens it, a dropped card joins it. */
function FoldedColumn({ b, col, group, onOpen }: { b: BoardCtx; col: Column; group: string; onOpen: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  useCardDrag(list, group, (id, to, index) => moveCard(b, id, to, index));
  const pendingCount = col.cards.filter((c) => !c.done).length;
  return (
    <section class="column fold-strip">
      <button class="fold-strip-btn" onClick={onOpen} aria-label={`${col.name}: ${pendingCount} cards to do. Show the column`} title={`Show ${col.name}`}>
        <span class="fold-strip-open" aria-hidden="true">
          ⇥
        </span>
        <span class="fold-strip-name">{col.name}</span>
        <span class="fold-strip-count">{pendingCount}</span>
      </button>
      <ul class="cards ub-drag" ref={list} data-col={col.id} aria-label={`Drop here to move to ${col.name}`} />
    </section>
  );
}

/** The folded columns, side by side at the board's left edge. */
export function FoldedColumns({ b, cols, group, onOpen }: { b: BoardCtx; cols: Column[]; group: string; onOpen: (col: Column) => void }) {
  if (!cols.length) return null;
  return (
    <div class="fold-left">
      {cols.map((col) => (
        <FoldedColumn key={col.id} b={b} col={col} group={group} onOpen={() => onOpen(col)} />
      ))}
    </div>
  );
}
