// Dragging in the outline (D90) with a mouse or a finger, by the ⋮⋮ handle: a resource or a group
// goes between two rows, or into a group by dropping it on the group's heading. SortableJS is not
// used here: with lists inside lists its drops jump between the inner and the outer list.
import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';

export type Held = { kind: 'item' | 'group'; id: string };
export type Where = 'before' | 'after' | 'into';
export type Target = { kind: 'item' | 'group'; id: string; where: Where };

type Options = {
  /** Where a drop at this point would go, or null when it cannot. `from` is how far down the row the pointer is (0 to 1). */
  target: (held: Held, over: Held, from: number) => Target | null;
  onDrop: (held: Held, target: Target) => void;
  /** The pointer rested on this folded group. */
  onRest: (groupId: string) => void;
};

const SLOP = 4;
const REST_MS = 600;
const EDGE = 56;
const SCROLL_STEP = 12;

const rowOf = (el: Element | null) => el?.closest<HTMLElement>('[data-res], [data-res-group]') ?? null;
const heldBy = (row: HTMLElement): Held => (row.dataset.res ? { kind: 'item', id: row.dataset.res } : { kind: 'group', id: row.dataset.resGroup! });

function scrollerOf(el: Element): Element {
  for (let at = el.parentElement; at; at = at.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
  }
  return document.scrollingElement!;
}

function scrollNearEdge(scroller: Element, y: number) {
  const page = scroller === document.scrollingElement;
  const box = page ? { top: 0, bottom: innerHeight } : scroller.getBoundingClientRect();
  if (y < box.top + EDGE) scroller.scrollTop -= SCROLL_STEP;
  else if (y > box.bottom - EDGE) scroller.scrollTop += SCROLL_STEP;
}

function floatingCopy(row: HTMLElement): HTMLElement {
  const copy = row.cloneNode(true) as HTMLElement;
  copy.classList.add('res-float');
  copy.style.width = `${row.offsetWidth}px`;
  copy.setAttribute('aria-hidden', 'true');
  document.body.append(copy);
  return copy;
}

export function useOutlineDrag(root: RefObject<HTMLElement | null>, options: Options) {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let stop: (() => void) | null = null;

    const begin = (e: PointerEvent) => {
      const handle = (e.target as Element).closest('.res-drag');
      const row = rowOf(handle);
      if (!handle || !row || e.button !== 0 || !e.isPrimary || stop) return;
      const held = heldBy(row);
      const start = { x: e.clientX, y: e.clientY };
      const scroller = scrollerOf(el);
      let point = start;
      let copy: HTMLElement | null = null;
      let marked: HTMLElement | null = null;
      let drop: Target | null = null;
      let rest: { id: string; timer: number } | null = null;
      let frame = 0;

      const mark = (at: HTMLElement | null, where?: Where) => {
        if (marked && marked !== at) delete marked.dataset.drop;
        marked = at;
        if (at && where) at.dataset.drop = where;
      };
      const restOn = (id: string | null) => {
        if (rest?.id === id) return;
        if (rest) clearTimeout(rest.timer);
        rest = id ? { id, timer: window.setTimeout(() => latest.current.onRest(id), REST_MS) } : null;
      };
      const look = () => {
        const under = rowOf(document.elementFromPoint(point.x, point.y));
        const over = under && el.contains(under) ? under : null;
        const box = over?.getBoundingClientRect();
        drop = over && box ? latest.current.target(held, heldBy(over), (point.y - box.top) / box.height) : null;
        const selector = drop && (drop.kind === 'item' ? `[data-res="${drop.id}"]` : `[data-res-group="${drop.id}"]`);
        mark(selector ? el.querySelector<HTMLElement>(selector) : null, drop?.where);
        restOn(drop?.kind === 'group' && drop.where === 'into' ? drop.id : null);
      };
      const tick = () => {
        scrollNearEdge(scroller, point.y);
        look();
        frame = requestAnimationFrame(tick);
      };
      const lift = () => {
        copy = floatingCopy(row);
        row.classList.add('drag-ghost');
        document.documentElement.classList.add('res-dragging');
        window.getSelection()?.removeAllRanges();
        frame = requestAnimationFrame(tick);
      };
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        point = { x: ev.clientX, y: ev.clientY };
        if (!copy && Math.hypot(point.x - start.x, point.y - start.y) > SLOP) lift();
        if (copy) copy.style.transform = `translate(${point.x + 8}px, ${point.y - copy.offsetHeight / 2}px)`;
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        point = { x: ev.clientX, y: ev.clientY };
        if (copy) look();
        const target = copy && drop;
        stop?.();
        if (target) latest.current.onDrop(held, target);
      };
      const cancel = () => stop?.();
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      };
      stop = () => {
        stop = null;
        cancelAnimationFrame(frame);
        restOn(null);
        mark(null);
        copy?.remove();
        row.classList.remove('drag-ghost');
        document.documentElement.classList.remove('res-dragging');
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', cancel);
        removeEventListener('keydown', key, true);
      };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', cancel);
      addEventListener('keydown', key, true);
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
