// Where a hold arranges the panels: on a panel's edge or its header (D82). Anywhere else in a panel a
// hold or a right click belongs to what is under it, such as a habit's menu.

/** The strip along each side, in px: a finger needs more than a mouse. */
const EDGE = { touch: 24, mouse: 12 };
/** On a button, a link or a field only this outermost part counts, so a hold on one keeps its own meaning. */
const RIM = 8;
const CONTROLS = 'button, a, input, textarea, select, label, summary, [role="button"], [contenteditable], .ProseMirror, .ub-drag';
const HEADER = '.card-head, h2, h3';
/** The title may be a link to the panel's own page: a tap opens it, a hold arranges. */
const TITLE_LINK = ':is(h2, h3) a';

/** A menu drawn over the panel's edge, or past it, is not the edge. */
const MENU = '.files-menu';

/** Is this press on the edge or the header of the panel drawn in `panel`? */
export function onHandle(e: PointerEvent, panel: Element): boolean {
  if ((e.target as Element | null)?.closest(MENU)) return false;
  const box = panel.getBoundingClientRect();
  const inside = Math.min(e.clientX - box.left, box.right - e.clientX, e.clientY - box.top, box.bottom - e.clientY);
  const control = (e.target as Element | null)?.closest(CONTROLS);
  if (inside <= (control ? RIM : e.pointerType === 'mouse' ? EDGE.mouse : EDGE.touch)) return true;
  if (control && !control.matches(TITLE_LINK)) return false;
  // The header: from the card's top to the bottom of its first row, when that is a title.
  const head = (panel.matches('.card') ? panel : panel.querySelector('.card'))?.firstElementChild;
  return !!head?.matches(HEADER) && e.clientY <= head.getBoundingClientRect().bottom;
}
