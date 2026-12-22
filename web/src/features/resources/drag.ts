// Dragging in the outline (D91): a mouse drags a row by any part that is not a button, a finger by
// its ⋮⋮ handle. The rows stay still; a line or a box shows where the row would go (spot.ts). The
// page or the panel scrolls near its edges. SortableJS is not used: with lists inside lists its
// drops jump between the inner and the outer list.
import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import { spotAt, type DrawnRow, type Kind, type Spot } from './spot';

export type Held = { kind: Kind; id: string };
export type OutlineRow = Omit<DrawnRow, 'top' | 'bottom' | 'end'>;

type Options = {
  /** The rows on screen, top to bottom, without the held one and what is in it. */
  rows: (held: Held) => OutlineRow[];
  depthOf: (held: Held) => number;
  onDrop: (held: Held, spot: Spot) => void;
  /** The pointer rested on this folded group's name. */
  onRest: (groupId: string) => void;
};
type Point = { x: number; y: number };

const SLOP = 4;
const REST_MS = 500;
const INDENT = 24;
/** How far outside the list a drop still counts. */
const REACH = 140;
const SCROLL_ZONE = 64;
const MAX_SCROLL = 16;
const TOWARDS = 8;
const NOT_A_HANDLE = 'button:not(.res-fold), input, textarea, select';

const selectorOf = ({ kind, id }: Held) => (kind === 'item' ? `[data-res="${id}"]` : `[data-res-group="${id}"]`);
const rowOf = (el: Element) => el.closest<HTMLElement>('[data-res], [data-res-group]');
const heldBy = (row: HTMLElement): Held => (row.dataset.res ? { kind: 'item', id: row.dataset.res } : { kind: 'group', id: row.dataset.resGroup! });

/** The panel (when it scrolls inside) and the page, innermost first. */
function scrollersOf(el: Element): Element[] {
  const found: Element[] = [];
  for (let at = el.parentElement; at && at !== document.body; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight + 1) found.push(at);
  }
  return [...found, document.scrollingElement!];
}

/** The part of the window or the panel that can be seen: not under the header or the phone's bar. */
function viewOf(scroller: Element): { top: number; bottom: number } {
  const header = document.querySelector('.shell .top')?.getBoundingClientRect().bottom ?? 0;
  const bar = document.querySelector<HTMLElement>('nav.tabs');
  const floor = bar?.offsetHeight ? bar.getBoundingClientRect().top : innerHeight;
  if (scroller === document.scrollingElement) return { top: header, bottom: floor };
  const box = scroller.getBoundingClientRect();
  return { top: Math.max(box.top, header), bottom: Math.min(box.bottom, floor) };
}

/** Faster the nearer the edge, and only towards where the pointer went: a row picked up beside an edge does not scroll away. The first scroller that still can takes it, so at a panel's end the page goes on. */
function scrollNearEdge(scrollers: Element[], y: number, startY: number) {
  for (const scroller of scrollers) {
    const view = viewOf(scroller);
    const zone = Math.min(SCROLL_ZONE, (view.bottom - view.top) / 4);
    const past = y < view.top + zone ? y - (view.top + zone) : y > view.bottom - zone ? y - (view.bottom - zone) : 0;
    if (!past || Math.sign(past) * (y - startY) < TOWARDS) continue;
    const before = scroller.scrollTop;
    scroller.scrollTop += Math.sign(past) * Math.ceil(Math.min(1, Math.abs(past) / zone) * MAX_SCROLL);
    if (scroller.scrollTop !== before) return;
  }
}

function floating(row: HTMLElement): HTMLElement {
  const chip = document.createElement('div');
  chip.className = 'res-float';
  chip.setAttribute('aria-hidden', 'true');
  chip.textContent = row.querySelector('.res-title, .res-gname')?.textContent ?? '';
  document.body.append(chip);
  return chip;
}

function swallowClick() {
  const stop = (e: Event) => (e.preventDefault(), e.stopPropagation());
  addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stop, { capture: true }), 50);
}

export function useOutlineDrag(root: RefObject<HTMLElement | null>, options: Options) {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let stop: (() => void) | null = null;

    const begin = (e: PointerEvent) => {
      const pressed = e.target as Element;
      const onHandle = !!pressed.closest('.res-drag');
      const row = rowOf(pressed);
      if (!row || e.button !== 0 || !e.isPrimary || stop) return;
      if (!onHandle && (e.pointerType !== 'mouse' || pressed.closest(NOT_A_HANDLE))) return;
      const held = heldBy(row);
      const start: Point = { x: e.clientX, y: e.clientY };
      const scrollers = scrollersOf(el);
      const line = document.createElement('div');
      line.className = 'res-line';
      let point = start;
      let chip: HTMLElement | null = null;
      let spot: Spot | null = null;
      let boxed: HTMLElement | null = null;
      let rest: { id: string; timer: number } | null = null;
      let frame = 0;

      const measured = (r: OutlineRow): DrawnRow[] => {
        const drawn = el.querySelector(selectorOf(r));
        if (!drawn) return [];
        const box = drawn.getBoundingClientRect();
        const isBare = r.inside === 'held' || r.inside === 'nothing';
        const end = isBare ? drawn.parentElement!.getBoundingClientRect().bottom : box.bottom;
        return [{ ...r, top: box.top, bottom: box.bottom, end }];
      };
      const isNear = (list: DOMRect) => point.x > list.left - REACH && point.x < list.right + REACH && point.y > list.top - REACH && point.y < list.bottom + REACH;
      const restOn = (id: string | null) => {
        if ((rest?.id ?? null) === id) return;
        if (rest) clearTimeout(rest.timer);
        rest = id ? { id, timer: window.setTimeout(() => latest.current.onRest(id), REST_MS) } : null;
      };
      const show = (list: DOMRect) => {
        const mark = spot?.mark;
        const into = mark && 'into' in mark ? el.querySelector<HTMLElement>(selectorOf({ kind: 'group', id: mark.into })) : null;
        if (boxed !== into) boxed?.classList.remove('res-into');
        boxed = into;
        into?.classList.add('res-into');
        line.hidden = !mark || 'into' in mark;
        if (mark && !('into' in mark)) {
          const left = list.left + mark.depth * INDENT;
          Object.assign(line.style, { top: `${mark.line - 2}px`, left: `${left}px`, width: `${list.right - left}px` });
        }
      };
      const look = () => {
        const list = el.querySelector('.res-list')!.getBoundingClientRect();
        const rows = latest.current.rows(held).flatMap(measured);
        const steps = Math.round((point.x - start.x) / INDENT);
        spot = isNear(list) ? spotAt(rows, point.y, latest.current.depthOf(held) + steps) : null;
        show(list);
        restOn(spot && 'into' in spot.mark ? spot.mark.into : null);
      };
      const tick = () => {
        scrollNearEdge(scrollers, point.y, start.y);
        look();
        frame = requestAnimationFrame(tick);
      };
      const lift = () => {
        chip = floating(row);
        document.body.append(line);
        (held.kind === 'group' ? row.parentElement! : row).classList.add('drag-ghost');
        document.documentElement.classList.add('res-dragging');
        window.getSelection()?.removeAllRanges();
        tick();
      };
      const follow = (ev: PointerEvent) => {
        point = { x: ev.clientX, y: ev.clientY };
        if (chip) chip.style.transform = `translate(${point.x + 16}px, ${point.y + 12}px)`;
      };
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        follow(ev);
        if (!chip && Math.hypot(point.x - start.x, point.y - start.y) > SLOP) (lift(), follow(ev));
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        follow(ev);
        if (chip) (look(), swallowClick());
        const target = chip && spot;
        stop?.();
        if (target) latest.current.onDrop(held, target);
      };
      const cancel = () => stop?.();
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape' || !chip) return;
        ev.preventDefault();
        ev.stopPropagation();
        swallowClick();
        cancel();
      };
      // A link or a picture would start the browser's own drag.
      const noNativeDrag = (ev: Event) => ev.preventDefault();
      stop = () => {
        stop = null;
        cancelAnimationFrame(frame);
        restOn(null);
        boxed?.classList.remove('res-into');
        line.remove();
        chip?.remove();
        (held.kind === 'group' ? row.parentElement : row)?.classList.remove('drag-ghost');
        document.documentElement.classList.remove('res-dragging');
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', cancel);
        removeEventListener('keydown', key, true);
        removeEventListener('dragstart', noNativeDrag, true);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', cancel);
      addEventListener('keydown', key, true);
      addEventListener('dragstart', noNativeDrag, true);
      if (!onHandle) return;
      // A finger's press belongs to the handle, not to the hold that arranges panels; a mouse selects no text.
      e.stopPropagation();
      e.preventDefault();
    };
    el.addEventListener('pointerdown', begin);
    return () => {
      stop?.();
      el.removeEventListener('pointerdown', begin);
    };
  }, []);
}
