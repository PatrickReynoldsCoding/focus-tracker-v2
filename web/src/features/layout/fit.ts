// Panels as tall as their content (D83): how tall that is, measured on the page. reflow.ts then places
// the panels.

import { localStorageSet, mode } from '../../core/api';

/** Boxes inside a panel that take the height left over and scroll. */
const SCROLLERS = '.tp-list-scroll, .tp-note.panel-small :is(.tp-note-scroll, .ed-view, .ed:not(.is-full) .ed-scroll)';

/** How tall each panel's content is, in px. Null: it fills whatever height it is given (`data-fills`). */
export function contentHeights(items: HTMLElement[]): Map<HTMLElement, number | null> {
  const out = new Map<HTMLElement, number | null>();
  const roomy: HTMLElement[] = [];
  for (const el of items) {
    const body = el.querySelector<HTMLElement>(':scope > .fr-body')!;
    if (!el.classList.contains('fr-auto') && body.querySelector('[data-fills]')) {
      out.set(el, null);
      continue;
    }
    // Scrolled content is measured as it stands, so it keeps its scroll position.
    let hidden = Math.max(0, body.scrollHeight - body.clientHeight);
    body.querySelectorAll<HTMLElement>(SCROLLERS).forEach((s) => (hidden += Math.max(0, s.scrollHeight - s.clientHeight)));
    // (A box of no height has nothing scrolled: only its content counts, not a button hanging over its edge.)
    if (hidden > 1 && body.clientHeight) out.set(el, body.clientHeight + hidden);
    else roomy.push(el);
  }
  // The others are stretched to their box: let go of them for a moment.
  roomy.forEach((el) => el.classList.add('fr-measure'));
  for (const el of roomy) {
    const kids = Array.from(el.querySelector(':scope > .fr-body')!.children) as HTMLElement[];
    const drawn = kids.filter((k) => k.offsetHeight > 0);
    out.set(el, drawn.length ? Math.max(...drawn.map((k) => k.offsetTop + k.offsetHeight)) - Math.min(...drawn.map((k) => k.offsetTop)) : 0);
  }
  roomy.forEach((el) => el.classList.remove('fr-measure'));
  return out;
}

// ---------- the last heights, kept on the device so a page opens as it was left ----------

export type Rows = Record<string, number>;
const KEEP_PAGES = 30;
const storeKey = () => `ft.fit.${mode.value}`;

function pages(): Record<string, Rows> {
  try {
    return JSON.parse(localStorage.getItem(storeKey()) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
export const savedRows = (page: string): Rows => pages()[page] ?? {};
export function saveRows(page: string, rows: Rows): void {
  const { [page]: _, ...others } = pages();
  localStorageSet(storeKey(), JSON.stringify(Object.fromEntries([...Object.entries(others).slice(1 - KEEP_PAGES), [page, rows]])));
}
