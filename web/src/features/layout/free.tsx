// Free arranging (DECISIONS D65, flag `free-panels`; mockup docs/mockups/arrange-free.html): one way
// to arrange panels on a phone and on a computer. Panels sit on cells (12 columns on a computer, 4 on
// a phone; rows of ROW px), each with its own place and size. Hold a panel's edge or header (a finger,
// or a long mouse press; edge.ts, D82) and every panel can be arranged: drag one anywhere (a dashed outline shows
// where it lands),
// drag a side to size it, ✕ to remove it, ⋯ for its other actions (Pop out). The gap a panel leaves
// stays a gap; a panel it lands on moves straight down, and so on (`settle`), so nothing ever moves up.
// Done, Esc or a tap anywhere outside the panels finishes. The places are saved in the grid's `cells` (computer)
// or `phone` (phone); a panel with no saved place yet goes below the others, as tall as its content.
// A saved height is the most a panel takes: with less to show it is drawn shorter and the panels below
// move up (fit.ts, reflow.ts, D83). Every panel has ⚙ Panel settings (D84, PanelSettings.tsx): by default
// it grows to fit its content with no scroll bar (the saved height then does not limit it; sizing its
// height switches that off), and it can be renamed here (rename.ts).
// Everything here works on the places as drawn; `save` turns them back.

import type { VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Menu, MenuItem } from '../../core/menu';
import { PanelFrame, usePanelAdder, type OwnSettings, type PanelDef } from '../../core/registry';
import { signal, type Signal } from '../../core/signal';
import { isEink } from '../../core/theme';
import { AddFeature } from './AddFeature';
import { AddPanelButton } from './adding';
import { PanelSettings } from './PanelSettings';
import { onHandle } from './edge';
import { contentHeights, savedRows, saveRows, type Rows } from './fit';
import { places, sortedIds } from './grid';
import { reflow } from './reflow';
import { applyTitle, ownTitle } from './rename';
import type { Carried, GridStore } from './scope';
import { COLS, PHONE, titleOf, useMedia, type Cell, type Grid, type PanelPrefs } from './store';

/** Row height and the space between panels, in px. */
export const ROW = 44;
const GAP = 12;
const PHONE_COLS = 4;
const MIN = { cells: { w: 2, h: 2 }, phone: { w: 1, h: 2 } };
/** How long a press waits, and how far it may wander and still be a hold (px). */
const HOLD_MS = 450;
const SLOP = 10;
/** While arranging, a tap on anything but these finishes. */
const ARRANGING_UI = '.fr-item, .fr-bar, .sec-head, dialog, .toast, .files-menu';
/** The rows a panel that grows (D84) is drawn: all its content, unless it fills any height or is not measured yet. */
const grownRows = (needs: number | undefined) => (needs !== undefined && needs < FILLS ? needs : undefined);
/** A panel with no saved place: as tall as its content, at most this many rows. */
const MAX_AUTO_ROWS = 16;
const DEFAULT_ROWS = 6;
/** The rows of a panel that fills any height (a quote): always the height it was given. */
const FILLS = 999;
/** How long shorter content must last before its panel shrinks, and how long a page may take to load first (ms). */
const SETTLE_MS = 120;
const LOADING_MS = 1000;

type Kind = 'cells' | 'phone';
type Places = Record<string, Cell>;

const overlaps = (a: Cell, b: Cell) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Put `id` at `at` and move every panel it lands on straight down, as far as needed, then the
 *  panels those land on, and so on. Nothing moves up: gaps stay gaps. */
export function settle(base: Places, id: string, at: Cell): Places {
  const out: Places = { [id]: at };
  const fixed: Cell[] = [at];
  const rest = Object.entries(base)
    .filter(([k]) => k !== id)
    .sort(([, a], [, b]) => a.y - b.y || a.x - b.x);
  for (const [k, p0] of rest) {
    const p = { ...p0 };
    for (let guard = 0; guard < 500; guard++) {
      const hit = fixed.filter((f) => overlaps(f, p));
      if (!hit.length) break;
      p.y = Math.max(...hit.map((f) => f.y + f.h));
    }
    fixed.push(p);
    out[k] = p;
  }
  return out;
}

/** The first row where `c` fits among `taken` without overlapping (it keeps its column). */
function firstFree(c: Cell, taken: Cell[]): Cell {
  const p = { ...c, y: 0 };
  for (let guard = 0; guard < 2000; guard++) {
    const hit = taken.filter((t) => overlaps(t, p));
    if (!hit.length) return p;
    p.y = Math.min(...hit.map((t) => t.y + t.h));
  }
  return p;
}

/** Every drawn panel's place: the saved ones, then the others below them in the old reading order,
 *  as tall as their content (`rows`), at their old column on a computer and full width on a phone. */
export function placesFor(ids: string[], list: PanelDef<any>[], saved: Grid | null, kind: Kind, rows: (id: string) => number): Places {
  const own = (kind === 'phone' ? saved?.phone : saved?.cells) ?? {};
  const cols = kind === 'phone' ? PHONE_COLS : COLS;
  const out: Places = {};
  for (const id of ids) {
    const c = own[id];
    if (!c) continue;
    const w = Math.min(cols, Math.max(1, c.w));
    out[id] = { x: Math.min(c.x, cols - w), y: c.y, w, h: Math.max(1, c.h) };
  }
  const old = places(list, saved);
  const order = sortedIds(ids, old).filter((id) => !out[id]);
  const bottom = Math.max(0, ...Object.values(out).map((c) => c.y + c.h));
  const taken: Cell[] = [];
  for (const id of order) {
    const h = rows(id);
    let placed: Cell;
    if (kind === 'phone') placed = firstFree({ x: 0, y: 0, w: cols, h }, taken);
    else if (!old[id].auto) placed = firstFree({ x: old[id].x, y: 0, w: old[id].w, h }, taken);
    else {
      // Never placed: the column where it sits highest, as the older grid did.
      placed = firstFree({ x: 0, y: 0, w: old[id].w, h }, taken);
      for (let x = 1; x + old[id].w <= cols; x++) {
        const c = firstFree({ x, y: 0, w: old[id].w, h }, taken);
        if (c.y < placed.y) placed = c;
      }
    }
    taken.push(placed);
    out[id] = { ...placed, y: placed.y + bottom };
  }
  return out;
}

type Act = {
  kind: 'move' | 'size';
  id: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  pointer: number;
  /** Where the press grabbed the panel (move), or where it started (size), in px. */
  gx: number;
  gy: number;
  cx: number;
  cy: number;
  scroll0: number;
  base: Places;
  next: Places;
  /** Held over another section, which takes the panel when let go. */
  away?: boolean;
};

export function FreeBoard({ place, props, panels, all, store }: { place: string; props: any; panels: PanelDef<any>[]; all: PanelDef<any>[]; store: GridStore }) {
  const phone = useMedia(PHONE);
  const kind: Kind = phone ? 'phone' : 'cells';
  const cols = phone ? PHONE_COLS : COLS;
  const Adder = usePanelAdder();
  const link = store.section;
  const [alone, setAlone] = useState(false);
  const arranging = link ? link.arranging : alone;
  const setArranging = link ? link.setArranging : setAlone;
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; p: PanelDef<any> } | null>(null);
  const [settingsOf, setSettingsOf] = useState<{ p: PanelDef<any>; ownName: string | null } | null>(null);
  /** Each panel's frame, where it puts its own settings for ⚙ Panel settings. */
  const frames = useRef(new Map<string, Signal<OwnSettings | null>>());
  const frameOf = (id: string) => frames.current.get(id) ?? (frames.current.set(id, signal<OwnSettings | null>(null)), frames.current.get(id)!);
  const [width, setWidth] = useState(0);
  const [act, setAct] = useState<Act | null>(null);
  /** Content heights in rows, as last measured (project pages share a layout, not their content). */
  const page = `${store.key}|${kind}|${place === 'project' ? location.hash : ''}`;
  const [rowsOf, setRowsOf] = useState<Rows>(() => savedRows(page));
  const box = useRef<HTMLDivElement>(null);

  const top = panels.filter((p) => p.fixed === 'top');
  const bottomFixed = panels.filter((p) => p.fixed === 'bottom');
  const drawn = panels
    .filter((p) => !p.fixed)
    .map((p) => ({ p, node: p.render(props) as VNode | null }))
    .filter((x) => x.node);
  const ids = drawn.map((x) => x.p.id);
  const saved = store.saved;
  const own = (phone ? saved?.phone : saved?.cells) ?? {};
  const prefs: Record<string, PanelPrefs> = saved?.panels ?? {};
  const grows = (id: string) => prefs[id]?.grow !== false;
  /** While arranging, a panel with nothing in it shows as an empty box. */
  const needs = (id: string) => (arranging && rowsOf[id] !== undefined ? Math.max(MIN[kind].h, rowsOf[id]) : rowsOf[id]);
  const most = placesFor(
    ids,
    drawn.map((x) => x.p),
    saved,
    kind,
    (id) => (grows(id) ? grownRows(needs(id)) : undefined) ?? Math.min(MAX_AUTO_ROWS, needs(id) ?? DEFAULT_ROWS),
  );
  const base = reflow(most, (id) => (grows(id) ? grownRows(needs(id)) : undefined) ?? Math.min(most[id].h, needs(id) ?? most[id].h));
  const shown = act?.next ?? base;
  const colW = width / cols;
  const now = useRef({ base, shown, act, arranging });
  now.current = { base, shown, act, arranging };

  // The board's width decides the columns' width.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---------- as tall as the content (fit.ts, D83) ----------

  const rowsRef = useRef(rowsOf);
  const settling = useRef(0);
  const opened = useRef(Date.now());
  /** The panels whose last height is known: they keep it while the page loads. */
  const known = useRef(new Set(Object.keys(rowsOf)));
  /** Measure the panels. A panel that needs more gets it at once; one that needs less waits a moment
   *  (`settled`), so the page does not jump while its content is still loading. */
  const measure = (settled = false) => {
    const el = box.current;
    if (!el || !el.clientWidth || now.current.act) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>(':scope > .fr-item'));
    const next = { ...rowsRef.current };
    let waiting = false;
    const loading = !settled && Date.now() < opened.current + LOADING_MS;
    for (const [item, px] of contentHeights(items)) {
      const id = item.dataset.panel!;
      const rows = px === null ? FILLS : px ? Math.ceil((px + GAP - 1) / ROW) : 0;
      const keeps = loading && known.current.has(id);
      if (!keeps && (settled || item.classList.contains('fr-auto') || rows >= (next[id] ?? Infinity))) next[id] = rows;
      else waiting ||= rows !== next[id];
    }
    if (items.some((i) => next[i.dataset.panel!] !== rowsRef.current[i.dataset.panel!])) {
      rowsRef.current = next;
      setRowsOf(next);
      saveRows(page, next);
    }
    clearTimeout(settling.current);
    if (waiting) settling.current = window.setTimeout(() => measureNow.current(true), Math.max(SETTLE_MS, opened.current + LOADING_MS - Date.now()));
  };
  const measureNow = useRef(measure);
  measureNow.current = measure;
  /** Each renamed panel's name on the page (its own again once the name is cleared). */
  const renamePanels = () => box.current?.querySelectorAll<HTMLElement>(':scope > .fr-item').forEach((el) => applyTitle(el, prefs[el.dataset.panel!]?.title ?? null));
  const renameNow = useRef(renamePanels);
  renameNow.current = renamePanels;
  useLayoutEffect(() => {
    renamePanels();
    measure();
  });
  useEffect(() => () => clearTimeout(settling.current), []);
  // Content that changes by itself (it loads, a group folds, typing).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        renameNow.current();
        measureNow.current();
      });
    };
    const mo = new MutationObserver(soon);
    el.querySelectorAll(':scope > .fr-item > .fr-body').forEach((body) => mo.observe(body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'open', 'hidden', 'style'] }));
    el.addEventListener('load', soon, true); // a picture
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      el.removeEventListener('load', soon, true);
    };
  }, [ids.join(' '), width > 0]);

  const finish = () => {
    setArranging(false);
    setMenu(null);
  };
  // Esc finishes; so does a tap outside the panels (not a swipe there, which scrolls the page).
  useEffect(() => {
    if (!arranging) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && finish();
    let tap: { pointer: number; x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      const outside = e.isPrimary && e.button === 0 && !(e.target as Element).closest(ARRANGING_UI);
      tap = outside ? { pointer: e.pointerId, x: e.clientX, y: e.clientY } : null;
    };
    const up = (e: PointerEvent) => {
      if (tap?.pointer === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= SLOP) finish();
      tap = null;
    };
    const cancel = () => (tap = null);
    addEventListener('keydown', key);
    addEventListener('pointerdown', down, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', cancel, true);
    return () => {
      removeEventListener('keydown', key);
      removeEventListener('pointerdown', down, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', cancel, true);
    };
  }, [arranging]);

  /** The grid with every drawn panel's place (a panel placed for the first time keeps where it showed), with the
   *  most each may take: its own as before, or the height just given to `sized`. */
  const gridWith = (drawnAt: Places, sized?: string): Grid => {
    const next = reflow(drawnAt, (id) => Math.max(1, own[id] && most[id] && id !== sized ? most[id].h : drawnAt[id].h));
    const g: Grid = { ...(store.read() ?? { items: {}, removed: [] }) };
    g[kind] = { ...((kind === 'phone' ? g.phone : g.cells) ?? {}), ...next };
    // Given a height by hand, a panel keeps it (and scrolls) instead of growing.
    if (sized && g.panels?.[sized]?.grow !== false) g.panels = { ...g.panels, [sized]: { ...g.panels?.[sized], grow: false } };
    return g;
  };
  /** Save it. */
  const save = (drawnAt: Places, sized?: string) => void store.save(gridWith(drawnAt, sized));

  // A panel dropped here from another section lands under the pointer; what it lands on moves down.
  const receive = (p: Carried): Grid => {
    const b = box.current!.getBoundingClientRect();
    const w = Math.min(cols, p.w);
    const last = Math.max(0, ...Object.values(base).map((c) => c.y + c.h));
    const at = { x: Math.max(0, Math.min(cols - w, Math.round((p.cx - b.left - p.gx) / colW))), y: Math.max(0, Math.min(last, Math.round((p.cy - b.top - p.gy) / ROW))), w, h: p.h };
    const others = { ...base };
    delete others[p.id];
    const g = gridWith(settle(others, p.id, at));
    const panels = { ...g.panels };
    delete panels[p.id];
    if (p.prefs) panels[p.id] = p.prefs;
    return { ...g, panels };
  };
  useLayoutEffect(() => {
    if (link) link.receiver.current = receive;
  });
  useEffect(
    () => () => {
      if (link) link.receiver.current = null;
    },
    [],
  );

  /** Change a panel's settings here (D84); a panel with none left is left out. */
  const savePrefs = (id: string, next: PanelPrefs) => {
    const g: Grid = { ...(store.read() ?? { items: {}, removed: [] }) };
    const panels = { ...g.panels };
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as PanelPrefs;
    if (Object.keys(kept).length) panels[id] = kept;
    else delete panels[id];
    g.panels = panels;
    store.save(g);
  };
  const openSettings = (p: PanelDef<any>) => {
    setMenu(null);
    const el = box.current?.querySelector<HTMLElement>(`:scope > .fr-item[data-panel="${CSS.escape(p.id)}"]`);
    setSettingsOf({ p, ownName: el ? ownTitle(el) : null });
  };
  const saveNow = useRef(save);
  saveNow.current = save;

  // ---------- the press: hold an edge or a header to arrange, then move ----------
  const press = useRef<{ id: string; x: number; y: number; pointer: number; timer: number; ready: boolean; el: HTMLElement } | null>(null);

  const swallowClick = () => {
    const stop = (e: Event) => (e.preventDefault(), e.stopPropagation());
    addEventListener('click', stop, { capture: true, once: true });
    addEventListener('contextmenu', stop, { capture: true, once: true });
    setTimeout(() => {
      removeEventListener('click', stop, { capture: true });
      removeEventListener('contextmenu', stop, { capture: true });
    }, 600);
  };

  const onPointerDown = (e: PointerEvent, id: string, el = e.currentTarget as HTMLElement) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = e.target as HTMLElement;
    const side = t.closest<HTMLElement>('.fr-grab')?.dataset.side as Act['side'] | undefined;
    if (arranging && side) return startSize(e, id, side);
    if (t.closest('.fr-x, .fr-more, .fr-gear')) return;
    if (!arranging && !onHandle(e, el)) return;
    const p = { id, x: e.clientX, y: e.clientY, pointer: e.pointerId, timer: 0, ready: arranging, el };
    press.current = p;
    if (arranging) return;
    el.classList.add('fr-pressing');
    p.timer = window.setTimeout(() => startArranging(p), HOLD_MS);
  };

  const startArranging = (p: NonNullable<typeof press.current>) => {
    clearTimeout(p.timer);
    p.el.classList.remove('fr-pressing');
    // A list item picked up by its own drag keeps the press.
    if (press.current !== p || p.el.querySelector('.sortable-chosen')) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.getSelection()?.removeAllRanges();
    navigator.vibrate?.(12);
    p.ready = true;
    setArranging(true);
    swallowClick();
  };
  /** A phone's own long press can come a little before ours: on an edge or header it arranges too, before any item's own menu. */
  const onContextMenu = (e: Event) => {
    const p = press.current;
    if (!p || p.ready || p.el.querySelector('.sortable-chosen')) return;
    e.preventDefault();
    e.stopPropagation();
    startArranging(p);
  };

  /** A press in the gap beside a panel is on that panel's edge. */
  const onGapDown = (e: PointerEvent) => {
    const el = Array.from(box.current!.querySelectorAll<HTMLElement>(':scope > .fr-item')).find((i) => {
      const r = i.getBoundingClientRect();
      const reach = GAP / 2;
      return e.clientX >= r.left - reach && e.clientX <= r.right + reach && e.clientY >= r.top - reach && e.clientY <= r.bottom + reach;
    });
    if (el) onPointerDown(e, el.dataset.panel!, el);
  };

  const cancelPress = () => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    p.el.classList.remove('fr-pressing');
    press.current = null;
  };

  const startMove = (e: PointerEvent) => {
    const p = press.current!;
    const r = p.el.getBoundingClientRect();
    press.current = null;
    try {
      p.el.setPointerCapture(p.pointer);
    } catch {
      /* the pointer is gone */
    }
    const b = now.current.base;
    setAct({ kind: 'move', id: p.id, pointer: p.pointer, gx: p.x - r.left, gy: p.y - r.top, cx: e.clientX, cy: e.clientY, scroll0: scrollY, base: b, next: b });
  };

  const startSize = (e: PointerEvent, id: string, side: NonNullable<Act['side']>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is gone */
    }
    const b = now.current.base;
    setAct({ kind: 'size', id, side, pointer: e.pointerId, gx: e.clientX, gy: e.clientY, cx: e.clientX, cy: e.clientY, scroll0: scrollY, base: b, next: b });
  };

  /** Where the panel being moved or sized goes now, the others settled around it. */
  const targetOf = (a: Act): Cell => {
    const me = a.base[a.id];
    const b = box.current!.getBoundingClientRect();
    const min = MIN[kind];
    if (a.kind === 'move') {
      const x = Math.round((a.cx - b.left - a.gx) / colW);
      const y = Math.round((a.cy - b.top - a.gy) / ROW);
      // At most one row below the lowest other panel, so holding at the bottom edge cannot grow the page for ever.
      const last = Math.max(0, ...Object.entries(a.base).filter(([k]) => k !== a.id).map(([, c]) => c.y + c.h));
      return { ...me, x: Math.max(0, Math.min(cols - me.w, x)), y: Math.max(0, Math.min(last + 1, y)) };
    }
    const dx = Math.round((a.cx - a.gx) / colW);
    const dy = Math.round((a.cy + scrollY - (a.gy + a.scroll0)) / ROW);
    const t = { ...me };
    if (a.side === 'right') t.w = Math.max(min.w, Math.min(cols - me.x, me.w + dx));
    if (a.side === 'left') {
      const x = Math.max(0, Math.min(me.x + me.w - min.w, me.x + dx));
      t.w = me.w + (me.x - x);
      t.x = x;
    }
    if (a.side === 'bottom') t.h = Math.max(min.h, me.h + dy);
    if (a.side === 'top') {
      const y = Math.max(0, Math.min(me.y + me.h - min.h, me.y + dy));
      t.h = me.h + (me.y - y);
      t.y = y;
    }
    return t;
  };

  // Follow the pointer while moving or sizing; the page scrolls near the top and bottom edges.
  useEffect(() => {
    if (!act) return;
    let raf = 0;
    const update = (cx: number, cy: number) => {
      const away = act.kind === 'move' && !!link?.over({ cx, cy, id: act.id });
      setAct((a) => {
        if (!a) return a;
        const moved = { ...a, cx, cy, away };
        if (away) return { ...moved, next: a.base };
        return { ...moved, next: settle(a.base, a.id, targetOf(moved)) };
      });
    };
    const move = (e: PointerEvent) => e.pointerId === act.pointer && update(e.clientX, e.clientY);
    const up = (e: PointerEvent) => {
      if (e.pointerId !== act.pointer) return;
      const a = now.current.act;
      link?.over(null);
      const carried = a?.kind === 'move' && a.away && e.type === 'pointerup' ? { id: a.id, w: a.base[a.id].w, h: Math.max(1, most[a.id]?.h ?? a.base[a.id].h), prefs: prefs[a.id], cx: a.cx, cy: a.cy, gx: a.gx, gy: a.gy } : null;
      if (carried ? !link!.drop(carried) : a && !a.away) if (a) saveNow.current(a.next, a.next[a.id].h !== a.base[a.id].h ? a.id : undefined);
      setAct(null);
    };
    const block = (e: TouchEvent) => e.preventDefault();
    const tick = () => {
      const a = now.current.act;
      if (!a) return;
      const edge = 70;
      const v = a.cy < edge ? -(edge - a.cy) / 4 : a.cy > innerHeight - edge ? (a.cy - (innerHeight - edge)) / 4 : 0;
      if (v) {
        scrollBy(0, v);
        update(a.cx, a.cy);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    document.addEventListener('touchmove', block, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      document.removeEventListener('touchmove', block);
    };
  }, [act?.id, act?.kind, act?.pointer]);

  // Before anything moves: a press that wanders is a scroll (or nothing); once arranging, it moves.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p || e.pointerId !== p.pointer) return;
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP;
      if (!far) return;
      if (p.ready) startMove(e);
      else cancelPress();
    };
    const up = (e: PointerEvent) => press.current && e.pointerId === press.current.pointer && cancelPress();
    // While a hold is waiting or ready, the finger does not scroll the page.
    const block = (e: TouchEvent) => press.current?.ready && e.preventDefault();
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    document.addEventListener('touchmove', block, { passive: false });
    return () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      document.removeEventListener('touchmove', block);
    };
  });

  /** Arrow keys while arranging: move by a cell; with Shift, size. */
  const keys = (e: KeyboardEvent, id: string) => {
    if (!arranging) return;
    const me = base[id];
    const min = MIN[kind];
    const t = { ...me };
    const k = e.key;
    if (e.shiftKey) {
      if (k === 'ArrowRight') t.w = Math.min(cols - me.x, me.w + 1);
      else if (k === 'ArrowLeft') t.w = Math.max(min.w, me.w - 1);
      else if (k === 'ArrowDown') t.h = me.h + 1;
      else if (k === 'ArrowUp') t.h = Math.max(min.h, me.h - 1);
      else return;
    } else if (k === 'ArrowRight') t.x = Math.min(cols - me.w, me.x + 1);
    else if (k === 'ArrowLeft') t.x = Math.max(0, me.x - 1);
    else if (k === 'ArrowDown') t.y = me.y + 1;
    else if (k === 'ArrowUp') t.y = Math.max(0, me.y - 1);
    else return;
    e.preventDefault();
    save(settle(base, id, t), t.h !== me.h ? id : undefined);
  };

  const remove = (p: PanelDef<any>) => {
    setMenu(null);
    store.remove(p);
  };
  const addPanels = () => (Adder && store.target ? setAdding(true) : store.add());

  const px = (c: Cell) => ({ left: c.x * colW + GAP / 2, top: c.y * ROW + GAP / 2, width: c.w * colW - GAP, height: Math.max(0, c.h * ROW - GAP) });
  // Room to drop below the last panel while arranging (the panel being moved does not count, so the
  // page does not grow under the finger).
  const settled = act?.kind === 'move' ? Object.entries(act.next).filter(([k]) => k !== act.id).map(([, c]) => c) : Object.values(shown);
  const rows = Math.max(0, ...settled.map((c) => c.y + c.h), act?.kind === 'move' ? act.next[act.id].y + act.next[act.id].h : 0) + (arranging ? (link ? 1 : 4) : 0);
  const ghost = act && !act.away ? px(act.next[act.id]) : null;
  const calm = isEink();

  return (
    <div class="lg-page">
      {top.map((p) => (
        <Slot key={p.id} node={p.render(props)} />
      ))}
      {!drawn.length && !link && (
        <div class="card lg-none">
          <p class="muted">No panels here.</p>
          <div class="row">
            <button class="primary small" onClick={addPanels}>
              {store.addLabel}
            </button>
            <button class="ghost small" onClick={store.reset}>
              {store.resetLabel}
            </button>
          </div>
        </div>
      )}
      <div
        ref={box}
        class={`fr-board ${arranging ? 'fr-arranging' : ''} ${act ? 'fr-acting' : ''} ${calm ? 'fr-calm' : ''}`}
        data-place={place}
        data-kind={kind}
        style={{ height: `${rows * ROW}px`, '--fr-col': `${colW}px`, '--fr-row': `${ROW}px` }}
        onContextMenuCapture={onContextMenu}
        onDragStart={(e) => (arranging || press.current?.ready) && e.preventDefault()}
        onPointerDown={(e) => !arranging && e.target === e.currentTarget && onGapDown(e as unknown as PointerEvent)}
      >
        {ghost && <div class="fr-ghost" style={{ left: `${ghost.left}px`, top: `${ghost.top}px`, width: `${ghost.width}px`, height: `${ghost.height}px` }} aria-hidden="true" />}
        {width > 0 &&
          drawn.map(({ p, node }) => {
            const c = shown[p.id];
            if (!c) return null;
            const r = px(c);
            const moving = act?.kind === 'move' && act.id === p.id;
            const b = box.current?.getBoundingClientRect();
            const style = moving && b ? { left: `${act.cx - b.left - act.gx}px`, top: `${act.cy - b.top - act.gy}px`, width: `${r.width}px`, height: `${r.height}px` } : { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` };
            return (
              <div
                key={p.id}
                class={`fr-item ${moving ? 'fr-moving' : ''} ${act?.kind === 'size' && act.id === p.id ? 'fr-sizing' : ''} ${own[p.id] ? '' : 'fr-auto'} ${c.h ? '' : 'fr-empty'} ${grows(p.id) ? 'fr-grow' : ''}`}
                data-panel={p.id}
                style={style}
                tabIndex={arranging ? 0 : undefined}
                aria-label={arranging ? `${titleOf(p)}: arrow keys move it, Shift + arrow keys size it` : undefined}
                onPointerDown={(e) => onPointerDown(e as unknown as PointerEvent, p.id)}
                onKeyDown={(e) => keys(e as unknown as KeyboardEvent, p.id)}
              >
                <div class="fr-body">
                  <PanelFrame.Provider value={frameOf(p.id)}>{node}</PanelFrame.Provider>
                </div>
                <button class="fr-gear" aria-label={`Panel settings: ${prefs[p.id]?.title ?? titleOf(p)}`} title="Panel settings" onClick={() => openSettings(p)}>
                  ⚙
                </button>
                {arranging && (
                  <>
                    {(['top', 'right', 'bottom', 'left'] as const).map((s) => (
                      <span key={s} class={`fr-grab fr-${s}`} data-side={s} aria-hidden="true" />
                    ))}
                    {!p.alwaysShown && (
                      <button class="fr-x" aria-label={`${store.removeLabel}: ${titleOf(p)}`} title={store.removeLabel} onClick={() => remove(p)}>
                        ✕
                      </button>
                    )}
                    <button class="fr-more" aria-label={`More for ${titleOf(p)}`} aria-haspopup="menu" onClick={(e) => setMenu({ anchor: e.currentTarget as HTMLElement, p })}>
                      ⋯
                    </button>
                    {act?.kind === 'size' && act.id === p.id && (
                      <span class="fr-tip">
                        {c.w} × {c.h}
                      </span>
                    )}
                  </>
                )}
              </div>
            );
          })}
      </div>
      {Adder && store.target && drawn.length > 0 && !arranging && !link && <AddPanelButton onClick={addPanels} />}
      {bottomFixed.map((p) => (
        <Slot key={p.id} node={p.render(props)} />
      ))}
      {arranging && !link && (
        <div class="fr-bar" role="toolbar" aria-label="Arranging panels">
          <span class="fr-bar-text muted small">Drag a panel anywhere; drag a side to size it. A panel shrinks to fit its content, up to the height you give it.</span>
          <button class="ghost small" onClick={addPanels}>
            + {store.addLabel.replace(/…$/, '')}
          </button>
          <button class="ghost small" onClick={store.reset}>
            ↺ Reset
          </button>
          <button class="primary small fr-done" onClick={finish}>
            Done
          </button>
        </div>
      )}
      {menu && (
        <Menu anchor={menu.anchor} label={titleOf(menu.p)} onClose={() => setMenu(null)}>
          <MenuItem icon="⚙" onClick={() => openSettings(menu.p)}>
            Panel settings…
          </MenuItem>
          {(menu.p.menu?.(props) ?? []).map((a) => (
            <MenuItem
              key={a.label}
              icon={a.icon}
              onClick={() => {
                setMenu(null);
                a.run();
              }}
            >
              {a.label}
            </MenuItem>
          ))}
          {!menu.p.alwaysShown && (
            <MenuItem icon="✕" danger onClick={() => remove(menu.p)}>
              {store.removeLabel}
            </MenuItem>
          )}
        </Menu>
      )}
      {settingsOf && (
        <PanelSettings
          name={prefs[settingsOf.p.id]?.title ?? titleOf(settingsOf.p)}
          ownName={settingsOf.ownName}
          where={store.label}
          prefs={prefs[settingsOf.p.id] ?? {}}
          own={frameOf(settingsOf.p.id)}
          actions={settingsOf.p.menu?.(props) ?? []}
          onPrefs={(next) => savePrefs(settingsOf.p.id, next)}
          onRemove={settingsOf.p.alwaysShown ? undefined : () => remove(settingsOf.p)}
          removeLabel={store.removeLabel}
          onClose={() => setSettingsOf(null)}
        />
      )}
      {adding && (Adder && store.target ? <Adder.component place={place} {...store.target} onClose={() => setAdding(false)} /> : <AddFeature place={place} all={all} onClose={() => setAdding(false)} />)}
    </div>
  );
}

function Slot({ node }: { node: VNode | null }) {
  return node;
}
