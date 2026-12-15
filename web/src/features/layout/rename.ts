// A panel renamed in its ⚙ Panel settings (D84): its title's text is swapped on the page. Panels draw
// their own headers, so the name is the longest piece of text in the header's heading (an icon or a
// project label beside it is shorter), and the panel's own name comes back when the new one is cleared.

const HEADING = ':scope > .fr-body .card > :is(.card-head, h2, h3):first-child';
const original = new WeakMap<Text, string>();

/** The text of the panel's title, if it has one. */
export function titleText(item: HTMLElement): Text | null {
  const head = item.querySelector<HTMLElement>(HEADING);
  const heading = head?.matches('h2, h3') ? head : head?.querySelector<HTMLElement>('h2, h3');
  if (!heading) return null;
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  let best: Text | null = null;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if ((n.parentElement?.closest('button.icon, .muted') ?? null) !== null) continue;
    if ((original.get(n) ?? n.data).trim().length > (best ? (original.get(best) ?? best.data).trim().length : 0)) best = n;
  }
  return best;
}

/** Show `title` as the panel's name, or (null) its own name again. */
export function applyTitle(item: HTMLElement, title: string | null): void {
  const text = titleText(item);
  if (!text) return;
  if (title === null) {
    const was = original.get(text);
    if (was !== undefined && text.data !== was) text.data = was;
    original.delete(text);
    return;
  }
  if (text.data === title) return;
  // Not our name: the panel's own, drawn first or again (the list was renamed).
  original.set(text, text.data);
  text.data = title;
}

/** The panel's own name as drawn (before any rename), for the settings' placeholder. */
export function ownTitle(item: HTMLElement): string | null {
  const text = titleText(item);
  return text ? (original.get(text) ?? text.data).trim() : null;
}
