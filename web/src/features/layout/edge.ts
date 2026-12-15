// Where a hold arranges the panels: only on a panel's edge (D82). Anywhere else in a panel a hold or a
// right click belongs to what is under it, such as a habit's menu.

/** The strip along each side, in px: a finger needs more than a mouse. */
const EDGE = { touch: 24, mouse: 12 };
/** On a button, a link or a field only this outermost part counts, so a hold on one keeps its own meaning. */
const RIM = 8;
const CONTROLS = 'button, a, input, textarea, select, label, summary, [role="button"], [contenteditable], .ProseMirror, .ub-drag';

type Point = { clientX: number; clientY: number; pointerType: string; target: EventTarget | null };

/** Is this press on the edge of the panel drawn at `box`? */
export function onEdge(e: Point, box: { left: number; top: number; right: number; bottom: number }): boolean {
  const inside = Math.min(e.clientX - box.left, box.right - e.clientX, e.clientY - box.top, box.bottom - e.clientY);
  const control = (e.target as Element | null)?.closest?.(CONTROLS);
  return inside <= (control ? RIM : e.pointerType === 'mouse' ? EDGE.mouse : EDGE.touch);
}
