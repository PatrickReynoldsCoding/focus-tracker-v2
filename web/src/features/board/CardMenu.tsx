// The menu of a card, a to-do or a list item (D96): a right click, a hold, or a plain list item's ⋯. Done, Edit,
// what other features add (registerCardMenuItem: the focus queue, the day, tags), Move to and Delete. On a board
// it uses the board's own changes (`useBoardCardMenu`); away from one (the Today list, the focus queue, Plan my
// week) it loads what it needs when asked (`useCardMenu`).

import type { ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useState } from 'preact/hooks';
import { del, optimistic, patch, post } from '../../core/api';
import { useMenuPress, type MenuSpot, type PressProps } from '../../core/item-menu';
import { Menu, MenuItem, SubMenu } from '../../core/menu';
import { useCardMenuItems, type CardMenuItemDef } from '../../core/registry';
import { useData } from '../../core/ui';
import { cardChanged, deleteCard, moveCard, tickCard, type BoardCtx } from './actions';
import { openColumns, type Card, type Column } from './model';
import { columnsOf, OpenCard } from './OpenCard';

type Fields = Record<string, unknown>;
type MenuCard = { id: string; title: string; done?: string | null; project_id?: string | null; list_id?: string | null };
type Place = { id: string; name: string };

export type CardMenuTarget = {
  card: MenuCard;
  /** A plain list's item: no tick, day or queue. */
  plain?: boolean;
  /** Missing: no Done line. */
  tick?: (done: boolean) => void;
  /** Missing: the card's dialog, loaded on its own. */
  open?: () => void;
  /** Where it can move and how. Missing: its board's columns, loaded when Move to is opened. */
  move?: { places: Place[]; to: (place: Place) => void };
  /** Show changed fields on screen at once. */
  update: (fields: Fields) => void;
  remove: () => void;
  /** Lines of the screen's own, after Edit. */
  extra?: ComponentChildren;
};

/** With more places than this, they are in a menu of their own. */
const MAX_FLAT_PLACES = 3;

function PlaceLines({ places, to, prefix = '' }: { places: Place[]; to: (p: Place) => void; prefix?: string }) {
  return (
    <>
      {places.map((p) => (
        <MenuItem key={p.id} icon="➜" onClick={() => to(p)}>
          {prefix}
          {p.name}
        </MenuItem>
      ))}
    </>
  );
}

/** The other columns of a card that is not on a board here. */
function LoadedPlaces({ id }: { id: string }) {
  const { data: card, error } = useData<Card>(`/tasks/${id}`);
  const { data: columns } = useData<(Column & { is_done?: boolean })[]>(card ? columnsOf(card) : null);
  if (!card || !columns) return <p class="muted small files-menu-note">{error ?? 'Loading…'}</p>;
  const places = columns.filter((c) => !c.is_done && c.id !== card.column_id);
  if (!places.length) return <p class="muted small files-menu-note">No other column to move it to.</p>;
  return <PlaceLines places={places} to={(p) => optimistic(() => () => {}, () => post(`/tasks/${id}/move`, { column_id: p.id }), `Moved to ${p.name}`)} />;
}

function MoveLines({ target }: { target: CardMenuTarget }) {
  if (!target.move)
    return (
      <SubMenu icon="➜" label="Move to…">
        <LoadedPlaces id={target.card.id} />
      </SubMenu>
    );
  const { places, to } = target.move;
  if (places.length <= MAX_FLAT_PLACES) return <PlaceLines places={places} to={to} prefix="Move to " />;
  return (
    <SubMenu icon="➜" label="Move to…">
      <PlaceLines places={places} to={to} />
    </SubMenu>
  );
}

function CardMenu({ target, anchor, at, onEdit, onDialog, onClose }: { target: CardMenuTarget; anchor: HTMLElement; at?: MenuSpot; onEdit: () => void; onDialog: (def: CardMenuItemDef) => void; onClose: () => void }) {
  const added = useCardMenuItems();
  const { card, plain = false, tick, update, remove, extra } = target;
  const save = (fields: Fields, said?: string) => {
    const before = Object.fromEntries(Object.keys(fields).map((k) => [k, (card as Fields)[k] ?? null]));
    void optimistic(
      () => {
        update(fields);
        return () => update(before);
      },
      () => patch(`/tasks/${card.id}`, fields),
      said,
    );
  };
  return (
    <Menu anchor={anchor} at={at} label={`More for ${card.title}`} onClose={onClose}>
      {tick && (
        <MenuItem icon="✓" onClick={() => tick(!card.done)}>
          {card.done ? 'Not done' : 'Done'}
        </MenuItem>
      )}
      <MenuItem icon="✎" onClick={onEdit}>
        Edit
      </MenuItem>
      {extra}
      {added.map((def) => {
        const Lines = def.lines;
        if (Lines) return <Lines key={def.id} card={card} plain={plain} save={save} openDialog={() => onDialog(def)} />;
        return (
          <MenuItem key={def.id} icon={def.icon} onClick={() => onDialog(def)}>
            {def.label}
          </MenuItem>
        );
      })}
      {!card.done && <MoveLines target={target} />}
      <MenuItem icon="🗑" danger onClick={remove}>
        Delete
      </MenuItem>
    </Menu>
  );
}

/**
 * A card's menu: put `press` on the card and draw `menu` in or beside it. `openAt` opens it under a ⋯ button.
 * What it opens is drawn over the page, so a tap in it is never a tap on the card.
 */
export function useCardMenu(makeTarget: () => CardMenuTarget): { press: PressProps; menu: ComponentChildren; isOpen: boolean; openAt: (button: HTMLElement) => void } {
  const press = useMenuPress();
  const [spot, setSpot] = useState<{ anchor: HTMLElement; at?: MenuSpot } | null>(null);
  const [dialog, setDialog] = useState<{ def: CardMenuItemDef; host: Element } | null>(null);
  const [editing, setEditing] = useState<Element | null>(null);
  const hostOf = (el: Element | undefined) => el?.closest('dialog') ?? document.body;
  const target = spot || dialog || editing ? makeTarget() : null;
  const Opened = dialog?.def.dialog;
  const menu = target && (
    <>
      {spot && (
        <CardMenu
          target={target}
          anchor={spot.anchor}
          at={spot.at}
          onEdit={target.open ?? (() => setEditing(hostOf(spot.anchor)))}
          onDialog={(def) => setDialog({ def, host: hostOf(spot.anchor) })}
          onClose={() => setSpot(null)}
        />
      )}
      {dialog && Opened && createPortal(<Opened card={target.card} update={target.update} onClose={() => setDialog(null)} />, dialog.host)}
      {editing && createPortal(<OpenCard id={target.card.id} onClose={() => setEditing(null)} />, editing)}
    </>
  );
  return {
    press: press((at) => setSpot({ anchor: at.el, at })),
    menu,
    isOpen: !!spot,
    openAt: (button) => setSpot(spot ? null : { anchor: button }),
  };
}

/** The menu of a card drawn on its board or in a panel of it. */
export function useBoardCardMenu(b: BoardCtx, c: Card, onOpen: (c: Card) => void) {
  return useCardMenu(() => ({
    card: c,
    plain: b.kind === 'list',
    tick: b.done && ((done) => void tickCard(b, c, done)),
    open: () => onOpen(c),
    move: {
      places: openColumns(b.get(), b.done).filter((g) => g.id !== c.column_id),
      to: (place) => void moveCard(b, c.id, place.id, b.get().find((g) => g.id === place.id)?.cards.length ?? 0),
    },
    update: (fields) => cardChanged(b, c, fields),
    remove: () => void deleteCard(b, c),
  }));
}

/** Delete a card away from its board, once `hide` took it off the screen (it returns how to put it back). */
export const removeCard = (card: MenuCard, hide: () => () => void) => void optimistic(hide, () => del(`/tasks/${card.id}`), `Deleted ${card.title}`);
