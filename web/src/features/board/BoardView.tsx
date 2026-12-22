// Board view: the columns side by side (a project's statuses, a to-do's groups, a plain list's
// columns), the Done column last and, with Hide done, folded into a slim strip that still takes
// a dropped card. Any other column can be folded too, into a strip at the board's left edge (D89).

import { useRef, useState } from 'preact/hooks';
import { useMenuPress, type MenuSpot } from '../../core/item-menu';
import { Menu, MenuItem } from '../../core/menu';
import { Panels, type CardTileProps } from '../../core/registry';
import { AddInput, InlineEdit, Linkify, plainPreview } from '../../core/ui';
import { addCard, addColumn, columnPlace, deleteColumn, moveCard, moveColumn, renameColumn, type BoardCtx } from './actions';
import { useBoardCardMenu } from './CardMenu';
import { FoldColumnButton, FoldedColumns } from './column-fold';
import { DoneStripLabel } from './done';
import { useCardDrag } from './drag';
import { Tick } from './ListView';
import { useFoldedColumns } from './memory';
import type { Card, Column } from './model';

/** A column's heading: its name (click to rename), count, ‹ › to reorder and ✕; the Done column has neither. `onFold` adds ⇤ (Board view). */
export function ColumnHead({ b, cols, col, count, what, earlier = '‹', later = '›', onFold }: { b: BoardCtx; cols: Column[]; col: Column; count: number; what: string; earlier?: string; later?: string; onFold?: () => void }) {
  const fixedDone = col === b.done;
  const { at, count: n } = columnPlace(b, cols, col);
  const press = useMenuPress();
  const [spot, setSpot] = useState<MenuSpot | null>(null);
  const [renames, setRenames] = useState(0);
  const canMove = !fixedDone && at >= 0;
  return (
    <header class="column-head" {...press(setSpot)}>
      <InlineEdit value={col.name} class="column-name" edit={renames} onSave={(name) => renameColumn(b, col, name)} />
      <span class="muted">{count}</span>
      {onFold && <FoldColumnButton name={col.name} onFold={onFold} />}
      {!fixedDone && at > 0 && (
        <button class="icon small column-move" aria-label={`Move ${col.name} earlier`} title="Move earlier" onClick={() => moveColumn(col, at - 1)}>
          {earlier}
        </button>
      )}
      {!fixedDone && at >= 0 && at < n - 1 && (
        <button class="icon small column-move" aria-label={`Move ${col.name} later`} title="Move later" onClick={() => moveColumn(col, at + 1)}>
          {later}
        </button>
      )}
      {!fixedDone && (
        <button class="icon small" aria-label={`Delete column ${col.name}`} onClick={() => deleteColumn(b, col, what)}>
          ✕
        </button>
      )}
      {spot && (
        <Menu anchor={spot.el} at={spot} label={`Options for ${col.name}`} onClose={() => setSpot(null)}>
          <MenuItem icon="✎" onClick={() => setRenames(renames + 1)}>
            Rename
          </MenuItem>
          {onFold && (
            <MenuItem icon="⇤" onClick={onFold}>
              Collapse
            </MenuItem>
          )}
          {canMove && at > 0 && (
            <MenuItem icon={earlier} onClick={() => moveColumn(col, at - 1)}>
              Move earlier
            </MenuItem>
          )}
          {canMove && at < n - 1 && (
            <MenuItem icon={later} onClick={() => moveColumn(col, at + 1)}>
              Move later
            </MenuItem>
          )}
          {!fixedDone && (
            <MenuItem icon="🗑" danger onClick={() => deleteColumn(b, col, what)}>
              Delete
            </MenuItem>
          )}
        </Menu>
      )}
    </header>
  );
}

/** The tick on an open card: one tap moves it into Done, without opening the card. */
function QuickDone({ b, c }: { b: BoardCtx; c: Card }) {
  const stop = (e: Event) => e.stopPropagation();
  return (
    <span class="kcard-done" onClick={stop} onKeyDown={stop}>
      <Tick b={b} c={c} done={false} />
    </span>
  );
}

function CardTile({ b, c, onOpen }: { b: BoardCtx; c: Card; onOpen: (c: Card) => void }) {
  const preview = c.note ? plainPreview(c.note) : '';
  const more = useBoardCardMenu(b, c, onOpen);
  return (
    <li data-id={c.id} class={`kcard c-${c.color || 'none'}`} {...more.press} tabIndex={0} onClick={() => onOpen(c)} onKeyDown={(e) => e.key === 'Enter' && onOpen(c)}>
      <span class="kcard-body">
        <span class="kcard-title">
          <Linkify text={c.title} />
        </span>
        {preview && <span class="kcard-note">{preview}</span>}
        <Panels<CardTileProps> place="card-under" props={{ card: c }} />
      </span>
      {c.note && !preview && (
        <span class="note-dot" aria-label="Has a note">
          ¶
        </span>
      )}
      <Panels<CardTileProps> place="card-tile" props={{ card: c }} />
      {b.done && c.column_id !== b.done.id && <QuickDone b={b} c={c} />}
      <Panels place="card-extra" props={{ card: c, b, view: 'board' }} />
      {more.menu}
    </li>
  );
}

const ADD = { project: 'Add a card', todo: 'Add a to-do', list: 'Add an item' };

function ColumnView({ b, cols, col, group, onOpen, folded, onUnfold, onFold }: { b: BoardCtx; cols: Column[]; col: Column; group: string; onOpen: (c: Card) => void; folded: boolean; onUnfold: () => void; onFold?: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  useCardDrag(list, group, (id, to, index) => moveCard(b, id, to, index));
  if (folded) {
    return (
      <section class="column done-col done-strip">
        <DoneStripLabel name={col.name} count={col.cards.length} onOpen={onUnfold} />
        <ul class="cards ub-drag" ref={list} data-col={col.id} aria-label="Drop here to mark done" />
      </section>
    );
  }
  return (
    <section class={`column${col === b.done ? ' done-col' : ''}`}>
      <ColumnHead b={b} cols={cols} col={col} count={col.cards.length} what="cards" onFold={onFold} />
      <ul class="cards ub-drag" ref={list} data-col={col.id}>
        {col.cards.map((c) => (
          <CardTile key={c.id} b={b} c={c} onOpen={onOpen} />
        ))}
      </ul>
      <AddInput placeholder={ADD[b.kind]} onAdd={(title) => addCard(b, col.id, title)} />
    </section>
  );
}

export function BoardView({ b, board, cols, group, onOpen, folded, onUnfold }: { b: BoardCtx; board: string; cols: Column[]; group: string; onOpen: (c: Card) => void; folded: boolean; onUnfold: () => void }) {
  const [foldedIds, setFolded] = useFoldedColumns(board);
  const isFoldedLeft = (c: Column) => c !== b.done && foldedIds.has(c.id);
  const foldedLeft = cols.filter(isFoldedLeft);
  const add = (
    <div class="column add-column" key="add-column">
      <AddInput placeholder="Add a column" onAdd={(name) => addColumn(b, name)} />
    </div>
  );
  return (
    <div class="board horizontal" style={{ '--folded-count': foldedLeft.length }}>
      <FoldedColumns b={b} cols={foldedLeft} group={group} onOpen={(c) => setFolded(c.id, false)} />
      {cols.filter((c) => !isFoldedLeft(c)).map((c) => [
        // New columns go before the Done column, so the box to add one sits there.
        c === b.done ? add : null,
        <ColumnView key={`${c.id}${c === b.done && folded ? '-folded' : ''}`} b={b} cols={cols} col={c} group={group} onOpen={onOpen} folded={c === b.done && folded} onUnfold={onUnfold} onFold={c === b.done ? undefined : () => setFolded(c.id, true)} />,
      ])}
      {!b.done && add}
    </div>
  );
}
