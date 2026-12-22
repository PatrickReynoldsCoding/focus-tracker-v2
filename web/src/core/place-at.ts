/** px: a menu opened by a finger starts this far from it, and a finger that moves this far is dragging. */
export const FINGER = 12;
const EDGE = 8;

/** Where a menu opened at the pointer goes: down and right of it, turned round where there is no room. */
export function placeAt(at: { x: number; y: number; touch: boolean }, menu: { width: number; height: number }, view: { width: number; height: number }) {
  const gap = at.touch ? FINGER : 0;
  const inside = (v: number, size: number, room: number) => Math.max(EDGE, Math.min(v, room - size - EDGE));
  const below = at.y + gap + menu.height <= view.height - EDGE;
  const right = at.x + menu.width <= view.width - EDGE;
  return { top: inside(below ? at.y + gap : at.y - gap - menu.height, menu.height, view.height), left: inside(right ? at.x : at.x - menu.width, menu.width, view.width) };
}
