// A right click (a hold on a touch screen) on an item opens its menu (D95, flag `item-menus`). Put what
// `useMenuPress` gives on the item and draw a `<Menu anchor at>` for the spot. A hold that goes on to move is
// a drag: the menu closes itself (core/menu.tsx). A panel's edge and header keep the hold for arranging the
// panels (D82): they take the event first (features/layout).

import { useEffect } from 'preact/hooks';
import { useFlag } from './features';

export const ITEM_MENUS = 'item-menus';

/** Where a menu was asked for: the item, and the pointer in the window. */
export type MenuSpot = { el: HTMLElement; x: number; y: number; touch: boolean };

const FIELD = 'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]';
/** A link in an item's text leaves the app: the browser's own menu (open in a new tab, copy) is the useful one. */
const OUTSIDE_LINK = 'a[target="_blank"]';
/** Something else has the press: an item being dragged by its handle. */
const HANDLE = '[data-no-menu]';

type Options = {
  /** The item itself is a link out of the app, so its menu opens on the link too. */
  onLinks?: boolean;
};

export type PressProps = { 'data-has-menu'?: ''; onContextMenu?: (e: MouseEvent) => void };

/** What to put on an item: `press(open)`; nothing while the flag is off. */
export function useMenuPress() {
  const on = useFlag(ITEM_MENUS);
  useEffect(() => {
    if (on) watchHolds();
  }, [on]);
  return (open: (spot: MenuSpot) => void, { onLinks }: Options = {}): PressProps =>
    on
      ? {
          'data-has-menu': '',
          onContextMenu: (e) => {
            const target = e.target as Element;
            if (target.closest(FIELD) || target.closest(HANDLE) || (!onLinks && target.closest(OUTSIDE_LINK))) return;
            e.preventDefault();
            e.stopPropagation();
            const el = e.currentTarget as HTMLElement;
            if (el.hasAttribute('data-menu-open')) return; // the phone's own long press, just after ours
            const touch = (e as PointerEvent).pointerType === 'touch' || (e as PointerEvent).pointerType === 'pen';
            window.getSelection()?.removeAllRanges(); // a right click on a Mac selects the word under it
            if (touch) navigator.vibrate?.(12);
            open({ el, touch, ...pointIn(el, e) });
          },
        }
      : {};
}

// ---------- a hold ----------
// Phones send `contextmenu` on a long press, but not all (Safari on an iPhone does not). A finger that rests on an
// item for HOLD_MS sends one itself, by the same way: what arranges panels (it waits a little less) still comes first.

const HOLD_MS = 550;
const SLOP = 10; // px a finger may move before a hold counts as a scroll or a drag

/** The tap some browsers make when the finger lifts is not a tap on the item; one in the menu is. */
function swallowTapAfterHold() {
  const stop = (e: Event) => {
    if ((e.target as Element).closest('.files-menu')) return;
    e.preventDefault();
    e.stopPropagation();
  };
  addEventListener('click', stop, true);
  const lifted = () => setTimeout(() => removeEventListener('click', stop, true), 100);
  addEventListener('pointerup', lifted, { once: true, capture: true });
  addEventListener('pointercancel', lifted, { once: true, capture: true });
}

let watching = false;
/** Once for the whole page, from the first item that has a menu. */
function watchHolds() {
  if (watching) return;
  watching = true;
  let hold: { timer: number; id: number; x: number; y: number } | null = null;
  const cancel = () => {
    if (hold) clearTimeout(hold.timer);
    hold = null;
  };
  addEventListener(
    'pointerdown',
    (e) => {
      cancel();
      const target = e.target as Element;
      if (e.pointerType === 'mouse' || !e.isPrimary || !target.closest?.('[data-has-menu]')) return;
      const { clientX, clientY, pointerId, pointerType } = e;
      const fire = () => {
        hold = null;
        const asked = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX, clientY, pointerId, pointerType });
        if (!target.dispatchEvent(asked)) swallowTapAfterHold();
      };
      hold = { timer: window.setTimeout(fire, HOLD_MS), id: pointerId, x: clientX, y: clientY };
    },
    true,
  );
  addEventListener('pointermove', (e) => hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > SLOP && cancel(), { capture: true, passive: true });
  for (const type of ['pointerup', 'pointercancel', 'contextmenu', 'scroll']) addEventListener(type, cancel, { capture: true, passive: true });
}
/** The pointer, or for the keyboard's menu key (no pointer) the item's lower left. */
function pointIn(el: HTMLElement, e: MouseEvent) {
  const r = el.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  return inside && (e.clientX || e.clientY) ? { x: e.clientX, y: e.clientY } : { x: r.left + 8, y: Math.min(r.bottom, innerHeight) };
}
