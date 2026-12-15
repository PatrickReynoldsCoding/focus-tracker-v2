// Where a pop-out window lies when maximised or snapped to a half of the browser window (popout.tsx).

export type Snap = 'max' | 'left' | 'right' | 'top' | 'bottom';

/** Where a maximised or snapped window lies: the whole browser window, or a half of it. */
export function snapRect(snap: Snap, width: number, height: number): { x: number; y: number; w: number; h: number } {
  const halfW = Math.round(width / 2);
  const halfH = Math.round(height / 2);
  if (snap === 'left') return { x: 0, y: 0, w: halfW, h: height };
  if (snap === 'right') return { x: halfW, y: 0, w: width - halfW, h: height };
  if (snap === 'top') return { x: 0, y: 0, w: width, h: halfH };
  if (snap === 'bottom') return { x: 0, y: halfH, w: width, h: height - halfH };
  return { x: 0, y: 0, w: width, h: height };
}
