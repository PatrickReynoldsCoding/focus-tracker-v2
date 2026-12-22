// A small pop-up menu under a button (Files: the New button, an item's ⋯; a panel's ⋯), or at the pointer for a
// right click or a hold (`at`, core/item-menu.ts). It opens upwards when there is no room below, closes on a tap
// outside or Escape, and adds no browser history entry. A SubMenu line shows its own lines in the menu's place.
import { createContext, type ComponentChildren } from 'preact';
import { createPortal } from 'preact/compat';
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { MenuSpot } from './item-menu';
import { FINGER, placeAt } from './place-at';

/** Which SubMenu is open in this menu (null: the menu's own lines). */
const OpenPage = createContext<{ page: string | null; setPage: (id: string | null) => void }>({ page: null, setPage: () => {} });
/** True for the lines inside the SubMenu that is open. */
const InPage = createContext(false);
const useHidden = () => useContext(OpenPage).page !== null && !useContext(InPage);

/** The click that ends a tap outside only closes the menu: it does not open what is under it. */
function swallowClick() {
  const stop = (e: Event) => (e.preventDefault(), e.stopPropagation());
  addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stop, { capture: true }), 600);
}

export function Menu({ anchor, at, onClose, children, label }: { anchor: HTMLElement; at?: MenuSpot; onClose: () => void; children: ComponentChildren; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const place = () => {
    const m = ref.current!.getBoundingClientRect();
    if (at) return setPos(placeAt(at, m, { width: window.innerWidth, height: window.innerHeight }));
    const a = anchor.getBoundingClientRect();
    const gap = 6;
    const below = a.bottom + gap + m.height <= window.innerHeight - 8;
    const top = below ? a.bottom + gap : Math.max(8, a.top - gap - m.height);
    const left = Math.min(Math.max(8, a.right - m.width), window.innerWidth - m.width - 8);
    setPos({ top, left });
  };
  useLayoutEffect(() => {
    place();
    ref.current?.querySelector<HTMLElement>('button, a')?.focus({ preventScroll: true });
    // Other lines (a SubMenu, lines that load) make it another size.
    const ro = new ResizeObserver(place);
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, [anchor, at]);
  // Opened by a right click or a hold: the item stays marked, and a finger that goes on to move is dragging it.
  useEffect(() => {
    if (!at) return;
    anchor.setAttribute('data-menu-open', '');
    const moved = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - at.x, e.touches[0].clientY - at.y) > FINGER && onClose();
    const lifted = () => removeEventListener('touchmove', moved);
    if (at.touch) {
      addEventListener('touchmove', moved, { passive: true });
      addEventListener('touchend', lifted, { once: true });
    }
    return () => {
      anchor.removeAttribute('data-menu-open');
      lifted();
      removeEventListener('touchend', lifted);
    };
  }, [anchor, at]);
  useEffect(() => {
    const away = (e: Event) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || (!at && anchor.contains(t))) return;
      if (at && (e as PointerEvent).button === 0) swallowClick();
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault(); // a dialog under the menu stays open
        e.stopPropagation();
        onClose();
        anchor.focus();
      }
    };
    const gone = () => onClose();
    // A phone's address bar showing or hiding changes the height only: the menu stays.
    const width = window.innerWidth;
    const resized = () => window.innerWidth !== width && onClose();
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', resized);
    window.addEventListener('hashchange', gone);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', resized);
      window.removeEventListener('hashchange', gone);
    };
  }, [anchor, at, onClose]);
  const menu = (
    <div ref={ref} class="files-menu" role="menu" aria-label={label} style={pos ? { top: `${pos.top}px`, left: `${pos.left}px` } : { visibility: 'hidden', top: '0', left: '0' }} onClick={(e) => (e.target as HTMLElement).closest('button, a') && !(e.target as HTMLElement).closest('[data-stay]') && onClose()}>
      <OpenPage.Provider value={{ page, setPage }}>{children}</OpenPage.Provider>
    </div>
  );
  // At the pointer it is drawn over the page, so no panel clips it; over a dialog, inside that dialog.
  return at ? createPortal(menu, anchor.closest('dialog') ?? document.body) : menu;
}

/** A line that shows more lines in the menu's place, under a line that goes back. */
export function SubMenu({ icon, label, children }: { icon?: ComponentChildren; label: string; children: ComponentChildren }) {
  const id = useId();
  const { page, setPage } = useContext(OpenPage);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (page === id) back.current?.focus({ preventScroll: true });
  }, [page === id]);
  if (page === id)
    return (
      <InPage.Provider value={true}>
        <button ref={back} type="button" role="menuitem" data-stay class="files-menu-item files-menu-back" aria-label={`Back from ${label}`} onClick={() => setPage(null)}>
          <span class="files-menu-ico" aria-hidden="true">
            ‹
          </span>
          <span>{label}</span>
        </button>
        {children}
      </InPage.Provider>
    );
  if (page !== null) return null;
  return (
    <button type="button" role="menuitem" data-stay aria-haspopup="menu" class="files-menu-item" onClick={() => setPage(id)}>
      <span class="files-menu-ico" aria-hidden="true">
        {icon}
      </span>
      <span>{label}</span>
      <span class="files-menu-more" aria-hidden="true">
        ›
      </span>
    </button>
  );
}

/** `checked` (true or false) makes it one of a set of choices, ticked while it is the current one. */
export function MenuItem({ icon, children, onClick, danger, href, external, checked }: { icon?: ComponentChildren; children: ComponentChildren; onClick?: () => void; danger?: boolean; href?: string; external?: boolean; checked?: boolean }) {
  if (useHidden()) return null;
  const inner = (
    <>
      <span class="files-menu-ico" aria-hidden="true">
        {checked ? '✓' : icon}
      </span>
      <span>{children}</span>
    </>
  );
  if (href)
    return (
      <a role="menuitem" class="files-menu-item" href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} onClick={onClick}>
        {inner}
      </a>
    );
  return (
    <button type="button" role={checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={checked} class={`files-menu-item ${danger ? 'danger' : ''}`} onClick={onClick}>
      {inner}
    </button>
  );
}
