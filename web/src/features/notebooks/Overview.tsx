// All pages of the open notebook at once: little sheets under their sections' headings. Drag them
// (or Alt+arrows) to rearrange, tick some (or all) to move them to another notebook or delete them, tap one to open it.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { change, newId, optimistic, patch, post, version } from '../../core/api';
import type { FileItem } from '../../core/registry';
import { Dialog, useData } from '../../core/ui';
import { MiniCover } from './Cover';
import { LayerView } from './Layer';
import { DRAWING, layerKey } from './layer-model';
import { useLayers, type LayerStore } from './layer-store';
import { pagesLabel, type Book, type Notebooks } from './model';
import { bookOrder, dropAt, entriesOf, moveKeys, step, type Box, type Target } from './overview-model';
import { SectionChip } from './Sections';
import './overview.css';

type PageFile = FileItem & { paper?: string; spread?: boolean };

/** The server deletes this many pages at a time (MAX_DELETE in src/modules/notebooks.ts). */
const DELETE_AT_ONCE = 5;
const DRAG_AFTER = 8;
const HOLD_MS = 350;
const HOLD_SLOP = 10;
const EDGE = 70;
const EDGE_SPEED = 14;

type Gesture = { key: string; keys: string[]; id: number; x0: number; y0: number; x: number; y: number; on: boolean; to: Target | null; timer?: number; frame?: number; stop: () => void };

/** One page as a small sheet of paper: title (a drawing shows none, as in the book), a little of what is on it and what is drawn on it. */
function Sheet({ file, k, store }: { file: PageFile; k: string; store: LayerStore }) {
  const count = file.count ?? 0;
  return (
    <span class={`nb-ov-sheet nb-ov-${file.type === 'whiteboard' ? 'dots' : file.paper === 'grid' ? 'squared' : (file.paper ?? 'lined')}`}>
      {file.type !== DRAWING && <span class="nb-ov-title">{file.name}</span>}
      {file.type === 'note' && file.preview && <span class="nb-ov-text">{file.preview}</span>}
      {(file.type === 'list' || file.type === 'todo') && <span class="nb-ov-text">{`${count} ${file.type === 'todo' ? 'to-do' : 'item'}${count === 1 ? '' : 's'}`}</span>}
      {file.type === 'whiteboard' && file.thumbnail && <img class="nb-ov-wb" src={`/api/whiteboards/${file.id}/thumbnail`} alt="" loading="lazy" draggable={false} />}
      {store.has(k) && <LayerView layer={store.layer(k)} store={store} k={k} />}
    </span>
  );
}

export function Overview({ book, store, shown, onPick, onClose, onNewPage }: {
  book: Book;
  store: LayerStore;
  /** The pages open now ("<type>:<id>"). */
  shown: string[];
  onPick: (key: string) => void;
  onClose: () => void;
  onNewPage?: () => void;
}) {
  useLayers(store);
  const notebook = book.notebook;
  const sections = book.sections ?? [];
  // A new order shows at once; it is dropped when the book is loaded again or the save fails.
  const [local, setLocal] = useState<{ book: Book; order: string[] } | null>(null);
  const order = local?.book === book ? local.order : bookOrder(book.pages, sections);
  const entries = entriesOf(order, book.pages as PageFile[], sections);
  const pageKeys = entries.filter((e) => e.kind === 'page').map((e) => e.key);
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  const chosen = pageKeys.filter((k) => sel.has(k));
  const [drag, setDrag] = useState<{ key: string; keys: string[] } | null>(null);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const dragged = useRef(false);
  const focusNext = useRef<string | null>(null);

  const save = (next: string[]) => {
    if (next === order) return;
    void optimistic(
      () => (setLocal({ book, order: next }), () => setLocal(null)),
      () => patch(`/notebooks/${notebook.id}`, { order: next }),
      'Pages rearranged',
    );
  };
  const toggle = (k: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (!n.delete(k)) n.add(k);
      return n;
    });

  const allChosen = pageKeys.length > 0 && chosen.length === pageKeys.length;
  const removeChosen = async () => {
    const many = chosen.length > 1;
    if (!confirm(`Delete ${many ? `these ${chosen.length} pages` : 'this page'} and everything on ${many ? 'them' : 'it'}? Undo brings ${many ? 'them' : 'it'} back.`)) return;
    setDeleting(true);
    await store.flush(); // so that Undo brings the latest ink back
    const batch = newId();
    let sent = 0;
    const done = await change(async () => {
      for (; sent < chosen.length; sent += DELETE_AT_ONCE) await post(`/notebooks/${notebook.id}/pages/delete`, { pages: chosen.slice(sent, sent + DELETE_AT_ONCE), batch });
      return true;
    }, many ? `${chosen.length} pages deleted` : 'Page deleted');
    setDeleting(false);
    if (done) setSel(new Set());
    else if (sent) version.value++; // some went before it failed: show what is left
  };

  const buttons = () => [...(list.current?.querySelectorAll<HTMLButtonElement>('.nb-ov-open') ?? [])];
  const buttonOf = (k: string) => buttons().find((b) => b.dataset.key === k);

  // Open at the pages on show.
  useLayoutEffect(() => {
    const b = buttons().find((b) => shown.includes(b.dataset.key!)) ?? buttons()[0];
    const s = scroller.current!;
    if (!b) return root.current!.focus();
    const r = b.getBoundingClientRect();
    s.scrollTop += r.top - s.getBoundingClientRect().top - (s.clientHeight - r.height) / 2;
    b.focus({ preventScroll: true });
  }, []);
  // A page moved by the keyboard keeps the focus.
  useLayoutEffect(() => {
    if (focusNext.current) buttonOf(focusNext.current)?.focus();
    focusNext.current = null;
  });

  // ---------- dragging ----------

  const aim = (g: Gesture) => {
    const host = list.current!;
    const boxes: Box[] = [...host.querySelectorAll<HTMLElement>('[data-ov]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { key: el.dataset.ov!, section: el.classList.contains('nb-ov-sec'), left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    const d = dropAt(boxes, g.x, g.y);
    const useful = moveKeys(order, g.keys, d.to) !== order;
    g.to = useful ? d.to : null;
    const b = bar.current;
    if (!b) return;
    b.hidden = !useful || !d.box;
    if (b.hidden) return;
    const at = host.getBoundingClientRect();
    const box = d.box!;
    const under = d.side === 'under';
    b.style.left = `${(under ? box.left : d.side === 'left' ? box.left : box.right) - at.left - (under ? 0 : 3)}px`;
    b.style.top = `${(under ? box.bottom : box.top) - at.top}px`;
    b.style.width = under ? `${box.right - box.left}px` : '6px';
    b.style.height = under ? '6px' : `${box.bottom - box.top}px`;
  };
  const follow = (g: Gesture) => {
    if (ghost.current) ghost.current.style.transform = `translate(${g.x}px, ${g.y}px) translate(-50%, -60%) rotate(-4deg)`;
    aim(g);
  };
  // The list scrolls by itself near its top and bottom.
  const roll = () => {
    const g = gesture.current;
    const s = scroller.current;
    if (!g?.on || !s) return;
    const r = s.getBoundingClientRect();
    const near = g.y < r.top + EDGE ? g.y - r.top - EDGE : g.y > r.bottom - EDGE ? g.y - r.bottom + EDGE : 0;
    if (near) {
      s.scrollTop += Math.max(-1, Math.min(1, near / EDGE)) * EDGE_SPEED;
      aim(g);
    }
    g.frame = requestAnimationFrame(roll);
  };
  const lift = (g: Gesture) => {
    clearTimeout(g.timer);
    g.on = true;
    dragged.current = true;
    setDrag({ key: g.key, keys: g.keys });
  };
  useLayoutEffect(() => {
    const g = gesture.current;
    if (!drag || !g) return;
    follow(g);
    g.frame = requestAnimationFrame(roll);
  }, [drag]);

  const end = (drop: boolean) => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    clearTimeout(g.timer);
    cancelAnimationFrame(g.frame ?? 0);
    g.stop();
    if (!g.on) return;
    if (bar.current) bar.current.hidden = true;
    setDrag(null);
    if (drop && g.to) save(moveKeys(order, g.keys, g.to));
  };
  // The window's listeners call the latest of these.
  const act = useRef({ end, follow, lift });
  act.current = { end, follow, lift };

  const down = (e: PointerEvent, key: string) => {
    dragged.current = false;
    if (e.button !== 0 || gesture.current) return;
    const touch = e.pointerType === 'touch';
    const move = (ev: PointerEvent) => {
      const g = gesture.current;
      if (!g || ev.pointerId !== g.id) return;
      g.x = ev.clientX;
      g.y = ev.clientY;
      if (g.on) return act.current.follow(g);
      const far = Math.hypot(g.x - g.x0, g.y - g.y0);
      if (touch) {
        if (far > HOLD_SLOP) act.current.end(false); // a scroll, not a hold
      } else if (far > DRAG_AFTER) act.current.lift(g);
    };
    const up = (ev: PointerEvent) => ev.pointerId === gesture.current?.id && act.current.end(true);
    const cancel = (ev: PointerEvent) => ev.pointerId === gesture.current?.id && act.current.end(false);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    const g: Gesture = {
      key,
      keys: sel.has(key) ? chosen : [key],
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      on: false,
      to: null,
      stop: () => (removeEventListener('pointermove', move), removeEventListener('pointerup', up), removeEventListener('pointercancel', cancel)),
    };
    if (touch) g.timer = window.setTimeout(() => act.current.lift(g), HOLD_MS);
    gesture.current = g;
  };

  // ---------- keys, and keeping the book underneath still ----------

  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest?.('dialog')) return;
    if (e.key === 'Escape') {
      if (gesture.current?.on) end(false);
      else if (chosen.length) setSel(new Set());
      else onClose();
      e.preventDefault();
      return e.stopPropagation();
    }
    // The book turns pages with these.
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) return;
    e.stopPropagation();
    if (!e.key.startsWith('Arrow')) return;
    const all = buttons();
    const on = all.find((b) => b === document.activeElement);
    const side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.altKey) {
      e.preventDefault();
      if (!on || !side) return;
      focusNext.current = on.dataset.key!;
      return save(step(order, on.dataset.key!, side));
    }
    e.preventDefault();
    if (!on) return all[0]?.focus();
    if (side) return all[all.indexOf(on) + side]?.focus();
    // Up and down: the nearest page in the next row.
    const from = on.getBoundingClientRect();
    const dir = e.key === 'ArrowDown' ? 1 : -1;
    const next = all
      .map((b) => ({ b, r: b.getBoundingClientRect() }))
      .filter(({ r }) => (r.top - from.top) * dir > 4)
      .sort((a, z) => (a.r.top - z.r.top) * dir || Math.abs(a.r.left - from.left) - Math.abs(z.r.left - from.left))[0];
    next?.b.focus();
  };
  const keysNow = useRef(keys);
  keysNow.current = keys;
  useEffect(() => {
    const key = (e: KeyboardEvent) => keysNow.current(e);
    // Not passive, and there before any touch starts, so that a drag can stop the list scrolling.
    const still = (e: TouchEvent) => gesture.current?.on && e.preventDefault();
    const el = root.current!;
    addEventListener('keydown', key, true);
    el.addEventListener('touchmove', still, { passive: false });
    return () => {
      removeEventListener('keydown', key, true);
      el.removeEventListener('touchmove', still);
      act.current.end(false);
    };
  }, []);

  const held = drag && entries.find((e) => e.key === drag.key);
  return (
    <div
      ref={root}
      class={`nb-ov ${drag ? 'dragging' : ''}`}
      role="dialog"
      aria-label={`All pages in ${notebook.name}`}
      tabIndex={-1}
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => (e.target as HTMLElement).closest('.nb-ov-item') && e.preventDefault()}
    >
      <header class="nb-ov-head">
        <h2>All pages</h2>
        <span class="nb-ov-count">{pagesLabel(pageKeys.length)}</span>
        {pageKeys.length > 0 && (
          <button type="button" class="nb-ov-btn" onClick={() => setSel(new Set(allChosen ? [] : pageKeys))}>
            {allChosen ? 'Select none' : 'Select all'}
          </button>
        )}
        {onNewPage && (
          <button type="button" class="nb-ov-btn" onClick={onNewPage}>
            New page
          </button>
        )}
        <button type="button" class="nb-ov-btn nb-ov-x" aria-label="Close all pages" title="Close all pages" onClick={onClose}>
          ×
        </button>
      </header>
      <div class="nb-ov-scroll" ref={scroller}>
        {entries.length === 0 && <p class="nb-ov-none">No pages yet.</p>}
        <ul class="nb-ov-grid" ref={list}>
          {entries.map((e) =>
            e.kind === 'section' ? (
              <li key={e.key} class="nb-ov-sec" data-ov={e.key} style={`--sec: var(--nb-${e.section.color})`}>
                <SectionChip color={e.section.color} />
                <h3>{e.section.name}</h3>
                <span>{e.count ? pagesLabel(e.count) : 'No pages yet'}</span>
              </li>
            ) : (
              <li key={e.key} class={`nb-ov-item ${e.file.spread === true ? 'spread' : ''} ${sel.has(e.key) ? 'sel' : ''} ${drag?.keys.includes(e.key) ? 'lifted' : ''}`} data-ov={e.key}>
                <button
                  type="button"
                  class="nb-ov-open"
                  data-key={e.key}
                  aria-label={`Page ${e.num}: ${e.file.name}`}
                  aria-current={shown.includes(e.key) ? 'page' : undefined}
                  onPointerDown={(ev) => down(ev, e.key)}
                  onDragStart={(ev) => ev.preventDefault()}
                  onClick={(ev) => {
                    if (dragged.current && ev.detail !== 0) return;
                    if (chosen.length) toggle(e.key);
                    else onPick(e.key);
                  }}
                >
                  <Sheet file={e.file} k={layerKey(e.file.type, e.file.id)} store={store} />
                  <span class="nb-ov-cap">
                    <b>{e.num}</b> {e.file.name}
                  </span>
                </button>
                <button type="button" class="nb-ov-tick" aria-pressed={sel.has(e.key)} aria-label={`Select ${e.file.name}`} onClick={() => toggle(e.key)}>
                  <span aria-hidden="true">✓</span>
                </button>
              </li>
            ),
          )}
          <div class="nb-ov-bar" ref={bar} hidden aria-hidden="true" />
        </ul>
      </div>
      {chosen.length > 0 && (
        <div class="nb-ov-foot">
          <span role="status">{chosen.length} selected</span>
          <button type="button" class="nb-ov-btn" disabled={deleting} onClick={() => setMoving(true)}>
            Move to notebook…
          </button>
          <button type="button" class="nb-ov-btn" disabled={deleting} onClick={() => void removeChosen()}>
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
          <button type="button" class="nb-ov-btn" onClick={() => setSel(new Set())}>
            Clear
          </button>
        </div>
      )}
      {drag && held?.kind === 'page' && (
        <div class={`nb-ov-ghost ${held.file.spread === true ? 'spread' : ''}`} ref={ghost} aria-hidden="true">
          <Sheet file={held.file} k={held.key} store={store} />
          {drag.keys.length > 1 && <b>{drag.keys.length}</b>}
        </div>
      )}
      {moving && (
        <MoveDialog
          from={notebook.id}
          count={chosen.length}
          onClose={() => setMoving(false)}
          onMove={async (to, name) => {
            setMoving(false);
            void store.flush();
            const done = chosen.length === 1 ? `Moved to ${name}` : `${chosen.length} pages moved to ${name}`;
            const ok = await change(async () => (await post(`/notebooks/${notebook.id}/pages/move`, { pages: chosen, to }), true), done);
            if (ok) setSel(new Set());
          }}
        />
      )}
    </div>
  );
}

/** The other notebooks; tapping one moves the selected pages to the end of it. */
function MoveDialog({ from, count, onClose, onMove }: { from: string; count: number; onClose: () => void; onMove: (to: string, name: string) => void }) {
  const { data, error } = useData<Notebooks>('/notebooks');
  const others = data?.notebooks.filter((n) => n.id !== from);
  return (
    <Dialog title={count === 1 ? 'Move 1 page to…' : `Move ${count} pages to…`} onClose={onClose}>
      {!others ? (
        <p>{error ?? 'Loading…'}</p>
      ) : others.length === 0 ? (
        <p>There is no other notebook to move to. Make one first.</p>
      ) : (
        <ul class="nb-ov-books">
          {others.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => onMove(n.id, n.name)}>
                <MiniCover color={n.color} material={n.material} size={32} />
                <span>{n.name}</span>
                <small>{pagesLabel(n.pages)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
