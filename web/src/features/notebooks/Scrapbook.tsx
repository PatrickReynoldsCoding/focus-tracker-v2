// Writing, sticking and pasting on notebook pages (D79, step 4; mock-up docs/mockups/notebooks-scrapbook.html,
// after the 2009 Courier concept): a slim tool tray (hand, four pens, eraser | sticky note,
// picture, pocket | undo), a pocket of the notebook's pictures and sticky-note pads, and the open
// pages' layers drawn in an overlay above the pages while the book is at rest. The pens and the
// colours are the owner's to change (pens.ts, InkBar.tsx, D97).
//
// Gestures:
// - Hand: one finger or the mouse turns pages on paper (as before) and moves the thing it lands
//   on; a tap selects a thing (its round handle turns and resizes it, × removes it), a double tap
//   writes on a sticky note.
// - Pens, eraser: one finger or the mouse draws; a page then turns only from its outer edge (a
//   40 px strip) or the ‹ › buttons.
// - A stylus writes anywhere on a page, whatever the tool: with the hand it takes the pen up by
//   itself, and the edges that turn the page are paper to it. Its eraser end rubs out (D104).
//   Its other side button opens the pen wheel where it is (PenWheel.tsx, D107).
//   Its lines are as wide as it presses, and once it has drawn, fingers do not (palm.ts): a finger
//   then turns, scrolls and pans the pages as with the hand (D97).
// - Two fingers on a photo or a sticky note move, pinch and twist it, whatever the tool; anywhere
//   else on the book they zoom it, and turn a full spread round (view.ts, D97, D100).
// - Across the gutter (two pages side by side): a thing belongs to the page its centre is over,
//   and goes over to the facing page (in the same change) when its centre does; it may hang over
//   the gutter. A stroke drawn across the gutter is split there, one stroke a page, in one change
//   (Undo takes it all back).
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { localStorageGet, localStorageSet, say } from '../../core/api';
import {
  addPoint,
  UNITS,
  clampPose,
  tuckIn,
  clippings,
  handleTurn,
  itemId,
  LEAST_MOVE,
  LIMITS,
  onItem,
  overFacing,
  reachSpan,
  rehome,
  roomFor,
  splitStroke,
  startWidth,
  STICKIES,
  tilt,
  toUnits,
  unitScale,
  ERASE_REACH,
  topZ,
  touchesStroke,
  twoFinger,
  type Item,
  type Layer,
  type Pose,
  type Pt,
  type StickyColor,
  type Stroke,
} from './layer-model';
import { useLayers, type LayerStore } from './layer-store';
import { inParts, STRAY, thin } from './ink';
import { LayerView, LiveInk, poseStyle, useScrollFollow } from './Layer';
import { InkBar } from './InkBar';
import { liveStroke, type LiveStroke } from './live-ink';
import { falseEraser, Palm, PEN_BLINK, penAct, sameLine, tipDown, type Lift } from './palm';
import { inkCss } from './pens';
import { usePens } from './usePens';
import { shrinkImage } from './shrink';
import { HOME, turned, type View } from './view';
import './scrapbook.css';

export type Tool = 'hand' | 'pen' | 'eraser';
type Sel = { key: string; id: string } | null;
/** An open page the overlay draws: its layer key (null: Contents, New page or blank), its side, and
 *  whether its things may hang over the gutter onto the facing page (two pages, neither rolled).
 *  `spread`: a full spread, whose units are twice as big; `full`: drawn across both sides. */
export type Pane = { key: string | null; side: 'l' | 'r'; reach?: boolean; spread?: boolean; full?: boolean };
/** What the overlay hands to the book (Book.tsx): a finger that does not draw, and two that zoom. */
export type PaperHands = {
  finger: (e: PointerEvent) => void;
  letGo: () => void;
  pinchStart: () => void;
  pinch: (a: Two, b: Two) => void;
  /** `undone`: it was a palm, so the book goes back to how it was. */
  pinchEnd: (undone?: boolean) => void;
};
type Two = [[number, number], [number, number]];
type Step = ReturnType<LayerStore['begin']>;

const FINGERS_KEY = 'ft.nb.fingers';
/** Whether fingers draw on this device, or null while no pen has drawn on it (they do). */
export const savedFingers = (): boolean | null => {
  const saved = localStorageGet(FINGERS_KEY);
  return saved === null ? null : saved === '1';
};
export const saveFingers = (draw: boolean) => localStorageSet(FINGERS_KEY, draw ? '1' : '0');

/** The state the overlay, the tray and the pocket share (one per open book). */
export function useScrap(store: LayerStore) {
  const [tool, setTool] = useState<Tool>('hand');
  const { box, change } = usePens();
  /** The pen in hand (0 to 3), and whether its menu is open. */
  const [pen, setPen] = useState(0);
  const [penMenu, setPenMenu] = useState(false);
  const [sel, setSel] = useState<Sel>(null);
  const [editing, setEditing] = useState<Sel>(null);
  const [pocket, setPocketState] = useState(false);
  /** The notebook's settings, over the tray (BookSettings.tsx). */
  const [settings, setSettings] = useState(false);
  /** Where on screen the pen wheel is open (PenWheel.tsx). */
  const [wheel, setWheelState] = useState<[number, number] | null>(null);
  const setPocket = (on: boolean) => (setPocketState(on), on && setSettings(false));
  const [dropId, setDropId] = useState<string | null>(null);
  const [fingers, setFingersState] = useState(savedFingers);
  const palm = useRef(new Palm()).current;
  const root = useRef<HTMLDivElement>(null);
  const dropTimer = useRef(0);
  const panes = useRef<Pane[]>([]);
  const putDownAt = useRef(0);
  const paper = useRef<PaperHands | null>(null);
  const view = useRef<View>(HOME);
  return {
    store,
    tool,
    setTool: (t: Tool) => (setTool(t), setPenMenu(false), setSettings(false), setSel(null), setEditing(null)),
    /** The owner's four pens and colours, and a change of them. */
    box,
    change,
    pen,
    penMenu,
    setPenMenu,
    /** Take a pen; the one already in hand opens its menu. */
    takePen: (i: number) => {
      setPenMenu(tool === 'pen' && pen === i && !penMenu);
      setPen(i);
      setSettings(false);
      setTool('pen');
      setSel(null);
      setEditing(null);
    },
    paper,
    /** How the book is zoomed and turned (Book.tsx changes it). */
    view,
    sel,
    setSel,
    editing,
    setEditing,
    pocket,
    setPocket,
    wheel,
    setWheel: (at: [number, number] | null) => {
      setWheelState(at);
      if (at) (setPenMenu(false), setSettings(false));
    },
    settings,
    setSettings: (on: boolean) => {
      setSettings(on);
      if (on) (setPocketState(false), setPenMenu(false));
    },
    dropId,
    root,
    panes,
    putDownAt,
    palm,
    /** Whether fingers draw; null while no pen has drawn on this device (they do). */
    fingers,
    setFingers: (draw: boolean) => (saveFingers(draw), setFingersState(draw)),
    /** The page element of a layer key in the overlay. */
    paneEl: (key: string) => root.current?.querySelector<HTMLElement>(`.nb-pane[data-key="${CSS.escape(key)}"]`) ?? null,
    /** Show a new thing landing. */
    dropped(id: string) {
      setDropId(id);
      clearTimeout(dropTimer.current);
      dropTimer.current = window.setTimeout(() => setDropId(null), 600);
    },
  };
}
export type Scrap = ReturnType<typeof useScrap>;

/** Half on a full spread, whose units are twice as big. */
const scaleOf = (s: Scrap, key: string) => unitScale(s.panes.current.find((p) => p.key === key)?.spread);
type PaneBox = { left: number; top: number; width: number; height: number };
/** An open page on screen, as it would lie were the book not turned: turned back about its middle. */
function boxOf(s: Scrap, el: HTMLElement): PaneBox {
  const around = el.getBoundingClientRect();
  const { r, z } = s.view.current;
  if (r === 0) return around;
  const [width, height] = [el.offsetWidth * z, el.offsetHeight * z];
  return { left: around.left + (around.width - width) / 2, top: around.top + (around.height - height) / 2, width, height };
}
/** A point on screen, turned back with that page. */
function pointOn(s: Scrap, box: PaneBox, x: number, y: number): [number, number] {
  const middle = [box.left + box.width / 2, box.top + box.height / 2];
  const [dx, dy] = turned([x - middle[0], y - middle[1]], -s.view.current.r);
  return [middle[0] + dx, middle[1] + dy];
}
const unitsAt = (s: Scrap, key: string, x: number, y: number): Pt | null => {
  const el = s.paneEl(key);
  if (!el) return null;
  const box = boxOf(s, el);
  return toUnits(...pointOn(s, box, x, y), box, s.store.scrollOf(key));
};
/** The open page (with a layer) under a point on screen. */
function paneAt(s: Scrap, x: number, y: number): string | null {
  for (const el of s.root.current?.querySelectorAll<HTMLElement>('.nb-pane[data-key]') ?? []) {
    const box = boxOf(s, el);
    const [px, py] = pointOn(s, box, x, y);
    if (px >= box.left && px <= box.left + box.width && py >= box.top && py <= box.top + box.height) return el.dataset.key!;
  }
  return null;
}
/** The page new things go on: the selected thing's, else the right page, else the left. */
function targetPane(s: Scrap): string | null {
  if (s.sel && s.panes.current.some((p) => p.key === s.sel!.key)) return s.sel.key;
  const withKey = s.panes.current.filter((p) => p.key);
  return (withKey.find((p) => p.side === 'r') ?? withKey[0])?.key ?? null;
}
/** The middle of what shows of a page, in page units. */
function middleOf(s: Scrap, key: string): Pt {
  const el = s.paneEl(key);
  const sy = s.store.scrollOf(key);
  if (!el) return [500, 600 + sy];
  const r = boxOf(s, el);
  return [500, sy + (r.height / r.width) * 500];
}

/** Put a new thing on a page, show it landing and select it (a new sticky note opens for writing). */
export function putItem(s: Scrap, key: string, it: Omit<Item, 'id' | 'z'>) {
  const layer = s.store.layer(key);
  const full = roomFor(layer, it);
  if (full) return say(full);
  const item: Item = { ...it, ...clampPose(it.kind, it), id: itemId(), z: topZ(layer.items) + 1 };
  s.store.edit([key], () => layer.items.push(item));
  s.setSel({ key, id: item.id });
  s.dropped(item.id);
  if (item.kind === 'sticky' && !item.text) window.setTimeout(() => s.setEditing({ key, id: item.id }), 450);
}
const newSticky = (at: Pt, color: StickyColor, k: number): Omit<Item, 'id' | 'z'> => ({ kind: 'sticky', x: at[0], y: at[1], w: startWidth('sticky') * k, rot: tilt(4), color, text: '' });
const newPhoto = (at: Pt, src: string, k: number): Omit<Item, 'id' | 'z'> => ({ kind: 'img', x: at[0], y: at[1], w: startWidth('img') * k, rot: tilt(5), src, tape: Math.random() < 0.5 ? 1 : 2 });

/** Pictures from the device or the clipboard: shrunk, then put on the page. */
export async function addPicture(s: Scrap, file: Blob, key = targetPane(s), at?: Pt) {
  if (!key) return say('Turn to a page to put a picture on it.');
  const src = await shrinkImage(file);
  if (!src) return say('That picture could not be read.', 'error');
  putItem(s, key, newPhoto(at ?? middleOf(s, key), src, scaleOf(s, key)));
}

/** A page's layer drawn in its leaf, so it turns with the page (hidden by CSS while the overlay
 *  shows it). It lies beside the page's face in the leaf, not in it, so a thing hanging over the
 *  gutter swings with its page, whole, like a sticker stuck to it (D79). */
export function LeafLayer({ store, k, side, reach, on, half }: { store: LayerStore; k: string; side: 'l' | 'r'; reach: boolean; on: boolean; half?: 'l' | 'r' }) {
  useLayers(store, k);
  if (!store.has(k)) return null;
  return (
    <div class={`nb-ll ${side} ${on ? 'nb-on' : ''} ${half ? 'half' : ''}`} data-k={k}>
      {half ? (
        <div class={`nb-half-in ${half}`}>
          <LayerView layer={store.layer(k)} store={store} k={k} />
        </div>
      ) : (
        <LayerView layer={store.layer(k)} store={store} k={k} reach={reach ? side : null} />
      )}
    </div>
  );
}

let saidFull = 0;
/** Say why a thing cannot go over to the facing page, at most every few seconds (it is asked on every move). */
function sayFull(why: string) {
  if (performance.now() - saidFull < 4000) return;
  saidFull = performance.now();
  say(why);
}

// ---------- the overlay: the open pages' layers above the pages ----------

const PEN_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

type Act =
  | { kind: 'stroke'; pid: number; touch: boolean; pen: boolean; key: string; stroke: Stroke; live: LiveStroke; feels: boolean; last: number }
  | { kind: 'erase'; pid: number; touch: boolean; pen: boolean; key: string; step: Step }
  | { kind: 'move'; pid: number; key: string; item: Item; step: Step; grab: Pt; from: Pt; moved: boolean }
  | { kind: 'turn'; pid: number; key: string; item: Item; step: Step; start: Pose; from: Pt }
  | { kind: 'two'; pids: [number, number]; key: string; item: Item; step: Step; start: Pose; a: [Pt, Pt]; at: Map<number, [number, number]> }
  /** Two fingers on the book, not on a thing: they zoom it. */
  | { kind: 'zoom'; pids: [number, number]; from: Two; at: Map<number, [number, number]> }
  | { kind: 'idle'; pids: Set<number> };

/** Where a pointer event is on a page, with its pressure when it is a pen's (`feels`: a marker's and a highlighter's lines keep one width). */
function inkAt(s: Scrap, key: string, e: PointerEvent, feels: boolean): Pt | null {
  const p = unitsAt(s, key, e.clientX, e.clientY);
  if (p && feels && e.pointerType === 'pen') p[2] = e.pressure;
  return p;
}
/** What a stylus uses as it does with a mouse, rather than writing over it. */
const PEN_LEAVES = '.nb-penwheel, button, a, input, textarea, select, dialog, [data-nb-ui], .nb-tray-wrap, .nb-pocket, .nb-bar, .nb-tabs, .nb-chrome';
/** The moves the browser put together in one event. */
const each = (e: PointerEvent): PointerEvent[] => {
  const all = e.getCoalescedEvents?.() ?? [];
  return all.length ? all : [e];
};
/** How far ahead of the pen (ms) its line is drawn: further looks quicker, but the tip then wobbles
 *  (at 12 it is about half a px out in small letters, at 18 over one). */
const GUESS_AHEAD = 13;
/** Where the browser thinks the pen will be a moment from now. */
const nextOf = (e: PointerEvent): PointerEvent[] => {
  const last = each(e).at(-1)!.timeStamp;
  return (e.getPredictedEvents?.() ?? []).filter((p) => p.timeStamp > last && p.timeStamp - last <= GUESS_AHEAD);
};

export function LayerOverlay({ s, panes, double, rolled }: { s: Scrap; panes: Pane[]; double: boolean; rolled: Set<string> }) {
  const { store, tool } = s;
  useLayers(store);
  const [, bump] = useState(0);
  const act = useRef<Act | null>(null);
  const lastTap = useRef<{ id: string; t: number }>({ id: '', t: 0 });
  /** What the pen was doing when the browser broke it off with the tip still down (`end`: a line's last point). */
  const broken = useRef<{ t: number; key: string; end: Pt | null } | null>(null);
  /** Where and when the pen's last line ended: its signal may only have dropped out (D110). */
  const lift = useRef<(Lift & { key: string; end: Pt }) | null>(null);
  s.panes.current = panes;

  /** Show a thing's new pose without re-rendering (it and its selection ring). */
  const poseDom = (it: Item) => {
    for (const el of s.root.current?.querySelectorAll<HTMLElement>(`[data-id="${it.id}"], [data-chrome="${it.id}"]`) ?? []) {
      el.style.setProperty('--x', String(it.x));
      el.style.setProperty('--y', String(it.y));
      el.style.setProperty('--w', String(it.w));
      el.style.setProperty('--rot', `${it.rot}deg`);
    }
  };
  // Two pages side by side: each page's side, and the facing page's key (null: one page, or the
  // facing page is Contents, New page or blank, which take nothing).
  const sideOf = (key: string) => s.panes.current.find((p) => p.key === key)?.side ?? 'r';
  const facingOf = (key: string): string | null => {
    const ps = s.panes.current;
    return ps.length === 2 ? (ps.find((p) => p.key !== key)?.key ?? null) : null;
  };
  /** Where a thing's centre or a stroke may go from this page: over the facing page too, when there is one. */
  const spanOf = (key: string) => reachSpan(sideOf(key), !!facingOf(key));
  const setPose = (key: string, it: Item, p: Pose) => {
    Object.assign(it, clampPose(it.kind, p, spanOf(key)));
    poseDom(it);
  };
  /** When a move, pinch or turn ends: nudge the thing back wholly onto its page where the layer clips it (not over the gutter). */
  const tuck = (key: string, it: Item) => {
    const pane = s.paneEl(key);
    const el = pane?.querySelector<HTMLElement>(`[data-id="${it.id}"]`);
    if (!pane || !el || !el.offsetWidth) return;
    const box = boxOf(s, pane);
    const top = s.store.scrollOf(key);
    const h = (el.offsetHeight / el.offsetWidth) * it.w;
    Object.assign(it, tuckIn(it, h, sideOf(key), !!facingOf(key), { top, bottom: top + (box.height / box.width) * UNITS }));
    poseDom(it);
  };
  /** A thing whose centre has gone over the facing page goes over to it, in the same change. The page it is on now. */
  const settle = (key: string, it: Item, step: Step): string => {
    const to = facingOf(key);
    const side = sideOf(key);
    if (!to || !overFacing(it.x, side)) return key;
    const dest = store.layer(to);
    const full = roomFor(dest, it);
    if (full) {
      // No room there: it stays on its own page, at the gutter.
      setPose(key, it, clampPose(it.kind, it));
      sayFull(full);
      return key;
    }
    store.join(step, to);
    const from = store.layer(key);
    from.items = from.items.filter((i) => i !== it);
    Object.assign(it, rehome(it, side, store.scrollOf(key), store.scrollOf(to)));
    it.z = topZ(dest.items) + 1;
    dest.items.push(it);
    store.noteMove(it, key, to);
    s.setSel({ key: to, id: it.id });
    bump((n) => n + 1);
    return to;
  };
  /** Keep a stroke: split where it crosses the gutter, one stroke a page, in one change. */
  const keepStroke = (key: string, drawn: Stroke) => {
    const to = facingOf(key);
    const st = { ...drawn, pts: thin(drawn.pts, STRAY * scaleOf(s, key)) };
    const parts = to ? splitStroke(st, sideOf(key), itemId, store.scrollOf(key), store.scrollOf(to)) : { own: [st], facing: [] };
    // The server takes so many points in one stroke: a very long one is kept as several.
    const kept = (list: Stroke[]) => list.flatMap((one) => inParts(one.pts, LIMITS.points).map((pts, i) => ({ ...one, id: i ? itemId() : one.id, pts })));
    if (!to || !parts.facing.length) return store.edit([key], () => store.layer(key).strokes.push(...kept(parts.own)));
    store.edit([key, to], () => {
      store.layer(key).strokes.push(...kept(parts.own));
      store.layer(to).strokes.push(...kept(parts.facing));
    });
  };
  const find = (key: string, id: string) => store.layer(key).items.find((i) => i.id === id);
  /** The thing under a point (the top one), by its shape on the page. */
  const itemAt = (key: string, p: Pt): Item | null => {
    const items = [...store.layer(key).items].sort((a, b) => (b.z ?? 0) - (a.z ?? 0));
    const pane = s.paneEl(key);
    for (const it of items) {
      const el = pane?.querySelector<HTMLElement>(`[data-id="${it.id}"]`);
      const h = el ? (el.offsetHeight / el.offsetWidth) * it.w : it.w;
      if (onItem(it, h, p, 12)) return it;
    }
    return null;
  };
  const toFront = (key: string, it: Item) => {
    const top = topZ(store.layer(key).items);
    if ((it.z ?? 0) < top || store.layer(key).items.filter((x) => (x.z ?? 0) === top).length > 1) it.z = top + 1;
  };

  // Pointer moves and ends are followed on the window, so they are not lost when a thing moves
  // to the other page (and its element with it) or the finger leaves the overlay. Before the next
  // paint, so a stroke straight after a tap on the tray is the pen's just taken.
  useLayoutEffect(() => {
    const move = (e: PointerEvent) => {
      const a = act.current;
      if (!a) return;
      if (a.kind === 'two') {
        if (!a.at.has(e.pointerId)) return;
        a.at.set(e.pointerId, [e.clientX, e.clientY]);
        const b1 = a.at.get(a.pids[0])!;
        const b2 = a.at.get(a.pids[1])!;
        const u1 = unitsAt(s, a.key, b1[0], b1[1]);
        const u2 = unitsAt(s, a.key, b2[0], b2[1]);
        if (u1 && u2) setPose(a.key, a.item, twoFinger(a.start, a.a[0], a.a[1], u1, u2));
        return;
      }
      if (a.kind === 'zoom') {
        if (!a.at.has(e.pointerId)) return;
        a.at.set(e.pointerId, [e.clientX, e.clientY]);
        s.paper.current?.pinch(a.from, [a.at.get(a.pids[0])!, a.at.get(a.pids[1])!]);
        return;
      }
      if (a.kind === 'idle' || e.pointerId !== a.pid) return;
      e.preventDefault();
      // The tip lifted while a side button is still held: no pointerup comes until that is let go.
      if (e.pointerType === 'pen' && (a.kind === 'stroke' || a.kind === 'erase') && !tipDown(e.buttons)) return up(e);
      if (a.kind === 'stroke') {
        const width = s.paneEl(a.key) ? boxOf(s, s.paneEl(a.key)!).width : UNITS;
        const least = (LEAST_MOVE * UNITS) / width;
        const { pts } = a.stroke;
        let grew = false;
        for (const one of each(e)) {
          const p = inkAt(s, a.key, one, a.feels);
          // Some pens end with a move that presses nothing, as the tip leaves the glass.
          if (!p || (p[2] === 0 && pts[pts.length - 1][2])) continue;
          a.last = one.timeStamp;
          grew = addPoint(pts, p, least, spanOf(a.key)) || grew;
        }
        if (grew) {
          const ahead: Pt[] = [];
          for (const one of a.pen ? nextOf(e) : []) {
            const p = unitsAt(s, a.key, one.clientX, one.clientY);
            if (p) addPoint(ahead, a.feels ? [p[0], p[1], pts.at(-1)![2]!] : p, least, spanOf(a.key));
          }
          a.live.draw(ahead);
        }
      } else if (a.kind === 'erase') {
        // The eraser rubs out on whichever open page it is over.
        for (const one of each(e)) {
          const k = paneAt(s, one.clientX, one.clientY) ?? a.key;
          const p = unitsAt(s, k, one.clientX, one.clientY);
          if (!p) continue;
          store.join(a.step, k);
          erase(k, p);
        }
      } else if (a.kind === 'move') {
        if (!a.moved && Math.hypot(e.clientX - a.from[0], e.clientY - a.from[1]) < 5) return;
        if (!a.moved) toFront(a.key, a.item);
        a.moved = true;
        s.root.current?.classList.add('nb-holding');
        const p = unitsAt(s, a.key, e.clientX, e.clientY);
        if (p) setPose(a.key, a.item, { ...a.item, x: p[0] - a.grab[0], y: p[1] - a.grab[1] });
        // Across the gutter: once its centre is over the facing page, the thing belongs to that page.
        a.key = settle(a.key, a.item, a.step);
      } else if (a.kind === 'turn') {
        const p = unitsAt(s, a.key, e.clientX, e.clientY);
        if (p) setPose(a.key, a.item, handleTurn(a.start, a.from, p));
      }
    };
    const up = (e: PointerEvent) => {
      const a = act.current;
      if (!a) return;
      if (a.kind === 'idle') {
        a.pids.delete(e.pointerId);
        if (!a.pids.size) act.current = null;
        return;
      }
      if (a.kind === 'zoom') {
        if (!a.at.has(e.pointerId)) return;
        s.paper.current?.pinchEnd();
        act.current = { kind: 'idle', pids: new Set(a.pids.filter((p) => p !== e.pointerId)) };
        return;
      }
      if (a.kind === 'two') {
        if (!a.at.has(e.pointerId)) return;
        tuck(settle(a.key, a.item, a.step), a.item);
        store.end(a.step);
        // The finger still down does nothing until it lifts too.
        act.current = { kind: 'idle', pids: new Set(a.pids.filter((p) => p !== e.pointerId)) };
        return;
      }
      if (e.pointerId !== a.pid) return;
      act.current = null;
      s.root.current?.classList.remove('nb-holding');
      if (e.pointerType === 'pen' && e.type !== 'pointerup' && (a.kind === 'stroke' || a.kind === 'erase')) {
        broken.current = { t: performance.now(), key: a.key, end: a.kind === 'stroke' ? (a.stroke.pts.at(-1) ?? null) : null };
      }
      if (a.kind === 'stroke') {
        if (a.pen) lift.current = { last: a.last, at: [e.clientX, e.clientY], up: e.timeStamp, key: a.key, end: a.stroke.pts.at(-1)! };
        // A finger's stroke the system took away was a gesture; a pen's was still writing.
        if (e.type !== 'pointercancel' || !a.touch) keepStroke(a.key, a.stroke);
        a.live.handOver();
      } else if (a.kind === 'erase' || a.kind === 'turn') {
        if (a.kind === 'turn') tuck(a.key, a.item);
        store.end(a.step);
      } else if (a.kind === 'move') {
        if (a.moved) {
          tuck(a.key, a.item);
          return void store.end(a.step);
        }
        // A tap: selected already; a second tap soon after writes on a sticky note.
        const now = performance.now();
        if (a.item.kind === 'sticky' && lastTap.current.id === a.item.id && now - lastTap.current.t < 350) {
          lastTap.current = { id: '', t: 0 };
          s.setEditing({ key: a.key, id: a.item.id });
        } else lastTap.current = { id: a.item.id, t: now };
      }
    };
    // The pen takes the page over from a palm that landed first: what the palm did is taken back.
    const dropPalm = (penDown: boolean) => {
      const a = act.current;
      if (!a) return;
      if ((a.kind === 'stroke' || a.kind === 'erase') && a.touch) {
        if (a.kind === 'stroke') a.live.remove();
        else store.cancel(a.step);
      } else if (penDown && (a.kind === 'two' || ((a.kind === 'move' || a.kind === 'turn') && fingers.current.has(a.pid)))) store.cancel(a.step);
      else if (penDown && a.kind === 'zoom') s.paper.current?.pinchEnd(true);
      else if (!(penDown && a.kind === 'idle')) return;
      act.current = null;
      s.root.current?.classList.remove('nb-holding');
    };
    /** Every touch down as the pen lands is the hand that holds it: it does nothing until it lifts. */
    const restHand = () => {
      for (const id of fingers.current.keys()) s.palm.ignore(id);
      fingers.current.clear();
    };
    /** The pen's tip on a page: it writes (or rubs out), before anything else has the press. */
    const penOnPaper = (e: PointerEvent, does = penAct(e)): boolean => {
      const t = e.target as HTMLElement;
      if (!does || !t.closest?.('.nb-stage') || t.closest(PEN_LEAVES) || s.root.current?.matches('.nb-book.closed ~ .nb-over')) return false;
      if (tool === 'hand' && t.closest('.nb-item')) return false;
      dropPalm(true);
      s.paper.current?.letGo();
      restHand();
      if (act.current) return false;
      const key = paneAt(s, e.clientX, e.clientY);
      if (!key || !onFlat(key, e.clientY)) return false;
      const writing = document.activeElement as HTMLElement | null;
      if (writing?.closest('.nb-stage')) writing.blur();
      if (does === 'rub') startInk(e, key, 'eraser');
      else {
        if (tool === 'hand') s.setTool('pen');
        startInk(e, key, tool === 'eraser' ? 'eraser' : 'pen');
      }
      return true;
    };
    /** Whether the pen is writing or rubbing out (or, given its id, has hold of a thing). */
    const penBusy = (pid?: number) => {
      const a = act.current;
      return !!a && 'pid' in a && (a.pid === pid || ((a.kind === 'stroke' || a.kind === 'erase') && a.pen));
    };
    /** Nothing from the pen for so long that its lifting was missed: what it wrote is kept. */
    const penLost = () => {
      const a = act.current;
      act.current = null;
      if (a?.kind === 'stroke' || a?.kind === 'erase') broken.current = { t: 0, key: a.key, end: null };
      if (a?.kind === 'stroke') {
        keepStroke(a.key, a.stroke);
        a.live.handOver();
      } else if (a?.kind === 'erase') store.end(a.step);
    };
    /** Open the pen wheel here, or close the one that is open. False where it has no business. */
    const toggleWheel = (e: MouseEvent): boolean => {
      const t = e.target as HTMLElement;
      if (!t.closest?.('.nb-scene') || t.closest('.nb-ov, .nb-tray-wrap, .nb-pocket, dialog, textarea, input:not(.nb-penwheel *)')) return false;
      if (!s.panes.current.length || s.root.current?.matches('.nb-book.closed ~ .nb-over')) return false;
      s.setWheel(s.wheel ? null : [e.clientX, e.clientY]);
      return true;
    };
    /** No mouse cursor over the pages while a pen is at them; the mouse moving brings it back (D108). */
    const hideCursor = (e: PointerEvent, now: number) => {
      const scene = s.root.current?.closest<HTMLElement>('.nb-scene');
      if (!scene) return;
      if (e.pointerType === 'pen') scene.dataset.pen = '';
      else if (e.pointerType === 'mouse' && !s.palm.penNear(now)) delete scene.dataset.pen;
    };
    // Palm detection, before anything else sees the pointer. The tools stay in reach of the other
    // hand while the pen hovers, but not while it writes.
    const guard = (e: PointerEvent) => {
      const now = performance.now();
      hideCursor(e, now);
      if (e.pointerType === 'pen') {
        s.palm.pen(e.type, now, [e.clientX, e.clientY]);
        const side = s.palm.sidePressed(e.buttons);
        if (tool !== 'hand') dropPalm(e.type === 'pointerdown');
        // Squeezed while it writes, a side button does nothing.
        if (penBusy(e.pointerId)) return;
        if (side && toggleWheel(e)) {
          broken.current = null;
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        const was = broken.current;
        // With a side button held already, the tip touching the glass comes as a move.
        const lands = e.type === 'pointerdown' || (e.type === 'pointermove' && (e.button === 0 || e.button === 5));
        // Broken off with the tip still down: the pen goes on, with no press to say so.
        const goesOn = !lands && !!was && e.type === 'pointermove' && tipDown(e.buttons);
        if (!goesOn) broken.current = null;
        if (!lands && !goesOn) return;
        const ended = lift.current;
        let does = goesOn ? penAct({ button: 0, buttons: e.buttons }) : penAct(e);
        if (does === 'rub' && ended && falseEraser(ended.up, e.timeStamp)) does = 'write';
        if (!penOnPaper(e, does)) return;
        broken.current = null;
        s.palm.pen('pointerdown', now);
        const a = act.current as Act | null;
        if (a?.kind === 'stroke') {
          const before = was && now - was.t < PEN_BLINK ? was : ended && sameLine(ended, e.timeStamp, e.clientX, e.clientY) ? ended : null;
          if (before?.end && before.key === a.key) {
            a.stroke.pts.unshift([...before.end] as Pt);
            a.live.draw();
          }
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.type !== 'pointerdown' || e.pointerType !== 'touch') return;
      const t = e.target as HTMLElement;
      if (penBusy() && !s.palm.penNear(now)) penLost();
      // While the pen writes no touch does anything, wherever it lands.
      if (!penBusy()) {
        if (!t.closest?.('.nb-scene')) return;
        const onTools = !!t.closest('.nb-tray-wrap, .nb-pocket, .nb-bar, dialog');
        const hand = !t.closest(PEN_LEAVES) && s.palm.handRests(e.clientX, e.clientY, now);
        if (!(onTools ? s.palm.penDown(now) : hand || s.palm.penNear(now))) return;
      }
      s.palm.ignore(e.pointerId);
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // The tap an ignored touch would make comes just after it lifts.
    const guardClick = (e: MouseEvent) => {
      if (!s.palm.ignores((e as PointerEvent).pointerId)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // A side button pressed while writing opens no menu, nor does a palm that rests on the page
    // (the browser's menu would take the pen away). A mouse's right button opens the pen wheel
    // while a drawing tool is in hand.
    const guardMenu = (e: MouseEvent) => {
      const { pointerType, pointerId } = e as PointerEvent;
      const t = e.target as HTMLElement;
      const onWheel = !!t.closest?.('.nb-penwheel');
      // A pen's own menu event may say it is a mouse's; its press has been dealt with already.
      const byPen = pointerType === 'pen' || (pointerType === 'mouse' && s.palm.penNear(performance.now()));
      if (pointerType === 'mouse' && !byPen && (onWheel || (tool !== 'hand' && t.closest?.('.nb-stage')))) {
        if (toggleWheel(e)) e.preventDefault();
        return;
      }
      if (onWheel || (byPen && t.closest?.('.nb-scene'))) return e.preventDefault();
      if (!t.closest?.('.nb-stage')) return;
      const palm = pointerType === 'touch' && !t.closest('textarea, input') && (tool !== 'hand' || s.palm.ignores(pointerId) || s.palm.penNear(performance.now()));
      if (palm) e.preventDefault();
    };
    const lifted = (e: PointerEvent) => void (s.palm.ignores(e.pointerId) && window.setTimeout(() => s.palm.forget(e.pointerId), 500));
    // A second finger: two on a thing (or one on it) move, pinch and twist it, whatever the tool;
    // two anywhere else on the book zoom it. Taken before the book sees it.
    const zoom = (pid: number, first: [number, number], e: PointerEvent) => {
      const now: [number, number] = [e.clientX, e.clientY];
      act.current = { kind: 'zoom', pids: [pid, e.pointerId], from: [first, now], at: new Map([[pid, first], [e.pointerId, now]]) };
      s.paper.current?.pinchStart();
    };
    const second = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const onBook = !!(e.target as HTMLElement).closest?.('.nb-stage');
      if (!act.current && onBook) {
        // The first finger is the book's (turning, scrolling or resting on a page): take it over.
        const [pid, at] = [...fingers.current].find(([id]) => id !== e.pointerId) ?? [];
        if (pid === undefined || !at) return;
        s.paper.current?.letGo();
        act.current = { kind: 'idle', pids: new Set([pid]) };
        const k = paneAt(s, at[0], at[1]);
        const p = k && unitsAt(s, k, at[0], at[1]);
        const k2 = paneAt(s, e.clientX, e.clientY);
        const p2 = k2 && unitsAt(s, k2, e.clientX, e.clientY);
        const under = k && p ? itemAt(k, p) : null;
        const under2 = k2 && p2 ? itemAt(k2, p2) : null;
        e.stopPropagation();
        e.preventDefault();
        if (k && under) return twoOn(k, under, pid, at, e);
        if (k2 && under2) return twoOn(k2, under2, pid, at, e);
        return zoom(pid, at, e);
      }
      const a = act.current;
      if (!a || a.kind === 'two' || a.kind === 'zoom') return;
      if (a.kind === 'idle') {
        a.pids.add(e.pointerId);
        return void e.stopPropagation();
      }
      if (e.pointerId === a.pid) return;
      e.stopPropagation();
      e.preventDefault();
      let key = a.key;
      let item: Item | null = null;
      let first: [number, number] | null = null;
      if (a.kind === 'move' || a.kind === 'turn') {
        if (a.kind === 'move' && a.moved) store.end(a.step);
        if (a.kind === 'turn') store.end(a.step);
        item = a.item;
        first = lastAt.current.get(a.pid) ?? null;
      } else {
        // Drawing: the stroke so far is dropped, two fingers never draw.
        if (a.kind === 'stroke') a.live.remove();
        else if (a.kind === 'erase') store.end(a.step);
        first = lastAt.current.get(a.pid) ?? null;
        const p1 = first && unitsAt(s, key, first[0], first[1]);
        const p2 = unitsAt(s, key, e.clientX, e.clientY);
        item = (p1 && itemAt(key, p1)) || (p2 && itemAt(key, p2)) || (p1 && p2 && itemAt(key, [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2])) || null;
        if (!item) {
          const other = paneAt(s, e.clientX, e.clientY);
          const p = other && unitsAt(s, other, e.clientX, e.clientY);
          if (other && p && (item = itemAt(other, p))) key = other;
        }
      }
      s.root.current?.classList.remove('nb-holding');
      if (!item && first) return zoom(a.pid, first, e);
      if (!item || !first) return void (act.current = { kind: 'idle', pids: new Set([a.pid, e.pointerId]) });
      twoOn(key, item, a.pid, first, e);
    };
    const twoOn = (key: string, item: Item, pid: number, first: [number, number], e: PointerEvent) => {
      const a1 = unitsAt(s, key, first[0], first[1]);
      const a2 = unitsAt(s, key, e.clientX, e.clientY);
      if (!a1 || !a2) return void (act.current = { kind: 'idle', pids: new Set([pid, e.pointerId]) });
      const step = store.begin(key);
      toFront(key, item);
      s.setSel({ key, id: item.id });
      act.current = { kind: 'two', pids: [pid, e.pointerId], key, item, step, start: { x: item.x, y: item.y, w: item.w, rot: item.rot }, a: [a1, a2], at: new Map([[pid, first], [e.pointerId, [e.clientX, e.clientY]]]) };
    };
    // With something selected (or being written on), a press on the page puts it down: a tap
    // then does not open the page (Book.tsx reads `putDownAt`), a swipe still turns it.
    const putDown = (e: PointerEvent) => {
      if (s.wheel && !(e.target as HTMLElement).closest?.('.nb-penwheel')) {
        s.setWheel(null);
        s.putDownAt.current = performance.now();
      }
      if ((!s.sel && !s.editing) || act.current) return;
      const t = e.target as HTMLElement;
      if (!t.closest?.('.nb-book') || t.closest('.nb-over')) return;
      s.putDownAt.current = performance.now();
      s.setSel(null);
      if (s.editing) (document.activeElement as HTMLElement | null)?.blur();
    };
    // Where each pointer is now (the first finger of a two-finger gesture).
    // `fingers`: those down on the book.
    const track = (e: PointerEvent) => {
      const at: [number, number] = [e.clientX, e.clientY];
      lastAt.current.set(e.pointerId, at);
      if (e.pointerType !== 'touch') return;
      if (e.type === 'pointerdown' ? (e.target as HTMLElement).closest?.('.nb-stage') : fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, at);
    };
    const forget = (e: PointerEvent) => (lastAt.current.delete(e.pointerId), fingers.current.delete(e.pointerId));
    for (const type of PEN_EVENTS) addEventListener(type, guard, true);
    addEventListener('click', guardClick, true);
    addEventListener('contextmenu', guardMenu, true);
    addEventListener('pointerup', lifted);
    addEventListener('pointercancel', lifted);
    addEventListener('pointerdown', second, true);
    addEventListener('pointerdown', putDown, true);
    addEventListener('pointerdown', track, true);
    addEventListener('pointermove', track, true);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener('pointerup', forget);
    addEventListener('pointercancel', forget);
    return () => {
      for (const type of PEN_EVENTS) removeEventListener(type, guard, true);
      removeEventListener('click', guardClick, true);
      removeEventListener('contextmenu', guardMenu, true);
      removeEventListener('pointerup', lifted);
      removeEventListener('pointercancel', lifted);
      removeEventListener('pointerdown', second, true);
      removeEventListener('pointerdown', putDown, true);
      removeEventListener('pointerdown', track, true);
      removeEventListener('pointermove', track, true);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      removeEventListener('pointerup', forget);
      removeEventListener('pointercancel', forget);
    };
  }, [s]);
  const lastAt = useRef(new Map<number, [number, number]>());
  const fingers = useRef(new Map<number, [number, number]>());

  const erase = (key: string, p: Pt) => {
    const layer = store.layer(key);
    const keep = layer.strokes.filter((st) => !touchesStroke(st, p, ERASE_REACH * scaleOf(s, key)));
    if (keep.length === layer.strokes.length) return;
    layer.strokes = keep;
    bump((n) => n + 1);
  };

  /** Whether a point is on the part of a page that takes ink (a long page's rolled ends do not). */
  const onFlat = (key: string, y: number) => {
    const clip = store.clipOf(key);
    const el = s.paneEl(key);
    if (!clip || !el) return true;
    const at = (y - boxOf(s, el).top) / s.view.current.z;
    return at >= clip[0] && at <= clip[1];
  };
  /** Begin a stroke, or rubbing out, where the pointer is. */
  const startInk = (e: PointerEvent, key: string, does: 'pen' | 'eraser') => {
    const p = unitsAt(s, key, e.clientX, e.clientY);
    if (!p) return;
    if (s.sel) s.setSel(null);
    if (s.editing) s.setEditing(null);
    const touch = e.pointerType === 'touch';
    const pen = e.pointerType === 'pen';
    if (pen) {
      // Followed to its end even off the page or the window.
      try {
        s.root.current?.setPointerCapture(e.pointerId);
      } catch {
        /* a quick dot: the pen has left already, and its lifting still comes */
      }
      if (s.fingers === null) {
        s.setFingers(false);
        say('Pen found: fingers no longer draw. The finger button turns that back on.');
      }
    }
    if (s.wheel) s.setWheel(null);
    if (does === 'eraser') {
      act.current = { kind: 'erase', pid: e.pointerId, touch, pen, key, step: store.begin(key) };
      return erase(key, p);
    }
    if (store.layer(key).strokes.length >= LIMITS.strokes) return say('This page cannot take more ink: rub some out, or write on another page.');
    if (s.penMenu) s.setPenMenu(false);
    if (s.settings) s.setSettings(false);
    const mine = s.box.pens[s.pen];
    const feels = mine.kind === 'pen' || mine.kind === 'pencil';
    const stroke: Stroke = { id: itemId(), kind: mine.kind === 'marker' ? 'pen' : mine.kind, c: mine.c, w: Math.max(1, mine.w * scaleOf(s, key)), pts: [] };
    addPoint(stroke.pts, inkAt(s, key, e, feels) ?? p);
    const live = liveStroke(stroke, s.paneEl(key)?.querySelector<SVGSVGElement>('.nb-live') ?? null);
    act.current = { kind: 'stroke', pid: e.pointerId, touch, pen, key, stroke, live, feels, last: e.timeStamp };
  };

  const onDown = (e: PointerEvent) => {
    if (e.button > 0 || act.current) return;
    const t = e.target as HTMLElement;
    if (t.closest('textarea')) return;
    const paneEl = t.closest<HTMLElement>('.nb-pane[data-key]');
    const key = paneEl?.dataset.key;
    if (!key) return;
    const swatch = t.closest<HTMLElement>('[data-color-pick]');
    const handle = t.closest<HTMLElement>('[data-h]');
    const sel = s.sel;
    if (swatch && sel) {
      e.stopPropagation();
      const it = find(sel.key, sel.id);
      if (it) store.edit([sel.key], () => (it.color = swatch.dataset.colorPick as StickyColor));
      return;
    }
    if (handle?.dataset.h === 'del' && sel) {
      e.stopPropagation();
      const layer = store.layer(sel.key);
      store.edit([sel.key], () => (layer.items = layer.items.filter((i) => i.id !== sel.id)));
      s.setSel(null);
      return;
    }
    const p = unitsAt(s, key, e.clientX, e.clientY);
    if (!p) return;
    if (handle?.dataset.h === 'rot' && sel) {
      const it = find(sel.key, sel.id);
      if (!it) return;
      e.preventDefault();
      act.current = { kind: 'turn', pid: e.pointerId, key: sel.key, item: it, step: store.begin(sel.key), start: { x: it.x, y: it.y, w: it.w, rot: it.rot }, from: unitsAt(s, sel.key, e.clientX, e.clientY)! };
      return;
    }
    if (t.closest('.nb-draw')) {
      e.preventDefault();
      if (e.pointerType === 'touch' && s.fingers === false) {
        // The finger is not a pen here: it turns, scrolls or pans, as with the hand.
        if (s.sel) s.setSel(null);
        if (s.editing) s.setEditing(null);
        s.paper.current?.finger(e);
        return;
      }
      startInk(e, key, tool === 'eraser' ? 'eraser' : 'pen');
      return;
    }
    const itemEl = t.closest<HTMLElement>('.nb-item[data-id]');
    const it = itemEl && find(key, itemEl.dataset.id!);
    if (it) {
      e.preventDefault();
      if (s.editing?.id !== it.id) s.setEditing(null);
      s.setSel({ key, id: it.id });
      act.current = { kind: 'move', pid: e.pointerId, key, item: it, step: store.begin(key), grab: [p[0] - it.x, p[1] - it.y], from: [e.clientX, e.clientY], moved: false };
    }
  };

  const onText = (id: string, text: string) => {
    const ed = s.editing;
    s.setEditing(null);
    if (!ed) return;
    const it = find(ed.key, id);
    if (it && (it.text ?? '') !== text) store.edit([ed.key], () => (it.text = text));
  };

  return (
    <div
      class={`nb-over ${double ? 'two' : 'one'} ${tool !== 'hand' ? 'drawing' : ''}`}
      ref={s.root}
      onPointerDown={onDown}
      onDblClick={(e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('.nb-sticky[data-id]');
        const key = el?.closest<HTMLElement>('.nb-pane')?.dataset.key;
        if (el && key) s.setEditing({ key, id: el.dataset.id! });
      }}
    >
      {panes.map((p) =>
        p.key ? (
          <div key={p.key} class={`nb-pane ${p.side} ${p.full ? 'full' : ''}`} data-key={p.key} data-rolled={rolled.has(p.key) ? '' : undefined}>
            <LayerView layer={store.layer(p.key)} store={store} k={p.key} overlay dropId={s.dropId} editing={s.editing?.key === p.key ? s.editing.id : null} onText={onText} reach={p.reach ? p.side : null} />
            <LiveInk store={store} k={p.key} />
            {tool !== 'hand' && <div class={`nb-draw ${tool}`} />}
            {s.sel?.key === p.key && <Chrome s={s} layer={store.layer(p.key)} id={s.sel.id} k={p.key} />}
          </div>
        ) : null,
      )}
    </div>
  );
}

/** A selected thing's dashed ring, round turn-and-resize handle, × and (a sticky note) colours.
 *  Drawn outside the page's clip, so the handles show at the page's edge too. */
function Chrome({ s, layer, id, k }: { s: Scrap; layer: Layer; id: string; k: string }) {
  const it = layer.items.find((i) => i.id === id);
  const el = useRef<HTMLDivElement>(null);
  useScrollFollow(el, s.store, k, false);
  const [h, setH] = useState(0);
  // Its height follows the thing's own (a photo keeps its picture's shape).
  useEffect(() => {
    const pane = el.current?.closest('.nb-pane');
    const item = pane?.querySelector<HTMLElement>(`.nb-item[data-id="${id}"]`);
    if (!item) return;
    const fit = () => setH(item.offsetHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(item);
    return () => ro.disconnect();
  }, [id, it?.src]);
  if (!it) return null;
  return (
    <div class="nb-chrome" data-chrome={id} ref={el} style={`${poseStyle(it)}; --sy: ${s.store.scrollOf(k)}; height: ${h}px`}>
      <span class="nb-ring" />
      <button type="button" class="nb-h rot" data-h="rot" aria-label="Turn and resize" title="Turn and resize">
        ⟲
      </button>
      <button type="button" class="nb-h del" data-h="del" aria-label="Remove" title="Remove">
        ×
      </button>
      {it.kind === 'sticky' && (
        <span class="nb-swatches">
          {STICKIES.map((c) => (
            <button key={c} type="button" data-color-pick={c} class={`nb-sw ${it.color === c ? 'on' : ''}`} data-color={c} aria-label={`${c} note`} />
          ))}
        </span>
      )}
      {it.kind === 'sticky' && s.editing?.id !== id && (
        <button type="button" class="nb-h write" aria-label="Write on it" title="Write on it" onClick={() => s.setEditing({ key: s.sel!.key, id })}>
          ✎
        </button>
      )}
    </div>
  );
}

// ---------- the tool tray ----------

export const ICON: Record<string, string> = {
  finger: 'M9 13V5a1.7 1.7 0 0 1 3.4 0v6l4.6 1.1a2.4 2.4 0 0 1 1.9 2.7L18 21h-7.5L6 15.2a1.5 1.5 0 0 1 2.3-1.9L9 14M4 7a5 5 0 0 1 3-3.6M17 7a5 5 0 0 0-3-3.6',
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7S5 18.5 4.5 16L3.6 13a1.5 1.5 0 0 1 2.8-1L8 14.5',
  pen: 'M8 3h8l2 8-6 10-6-10zM12 21v-8M12 10a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  pencil: 'M4 20l1-5L16 4l4 4L9 19l-5 1zM14 6l4 4M5 15l4 4',
  marker: 'M8 13l3 3M14.5 4.5l5 5L11 18H6v-5zM4 21h9',
  hl: 'M9 15l-3 3H3l1.5-1.5L6 14l7-9 6 6-9 7zM3 21h18',
  eraser: 'M7 20h12M4.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8zM9 11l5 5',
  sticky: 'M4 4h16v11l-5 5H4zM15 20v-5h5',
  image: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 18l5-5 4 4 3-3 5 5M9 8.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
  pocket: 'M3 8h18v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM7 8V5h10v3M3 12h18',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM10.3 3h3.4l.5 2.6 1.9 1.1 2.5-.9 1.7 2.9-2 1.7v2.2l2 1.7-1.7 2.9-2.5-.9-1.9 1.1-.5 2.6h-3.4l-.5-2.6-1.9-1.1-2.5.9-1.7-2.9 2-1.7v-2.2l-2-1.7 1.7-2.9 2.5.9 1.9-1.1z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
};
export const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);
export const PEN_NAME = { pen: 'pen', pencil: 'pencil', marker: 'marker', hl: 'highlighter' } as const;

/** `settings`: the notebook's settings, shown over the tray while the gear is on. */
export function ToolTray({ s, onHide, settings }: { s: Scrap; onHide: () => void; settings: ComponentChildren }) {
  const file = useRef<HTMLInputElement>(null);
  const tool = (t: Tool, label: string) => (
    <button type="button" class={s.tool === t ? 'on' : ''} aria-pressed={s.tool === t} aria-label={label} title={label} onClick={() => s.setTool(t)}>
      <Icon d={ICON[t]} />
    </button>
  );
  const addSticky = () => {
    const key = targetPane(s);
    if (!key) return say('Turn to a page to put a sticky note on it.');
    putItem(s, key, newSticky(middleOf(s, key), 'yellow', scaleOf(s, key)));
  };
  const undo = () => {
    s.setSel(null);
    s.setEditing(null);
    if (!s.store.undo()) say('Nothing to undo');
  };
  return (
    <div class="nb-tray-wrap">
      {s.settings && <div class="nb-inks-at">{settings}</div>}
      {s.tool === 'pen' && !s.settings && (
        <div class="nb-inks-at">
          <InkBar box={s.box} change={s.change} pen={s.pen} menu={s.penMenu} onMenu={s.setPenMenu} />
        </div>
      )}
      <div class="nb-tray" role="toolbar" aria-label="Write and stick" style={`--buttons: ${s.fingers === null ? 12 : 13}`}>
        {tool('hand', 'Hand: turn pages, move things')}
        {s.box.pens.map((p, i) => {
          const on = s.tool === 'pen' && s.pen === i;
          return (
            <button key={i} type="button" class={`nb-penbtn ${on ? 'on' : ''}`} style={`--c: ${inkCss(p.c)}`} aria-pressed={on} aria-expanded={on && s.penMenu} aria-label={`Pen ${i + 1}: ${PEN_NAME[p.kind]}`} title={`Pen ${i + 1}: ${PEN_NAME[p.kind]}${on ? ' (tap to change it)' : ''}`} onClick={() => s.takePen(i)}>
              <Icon d={ICON[p.kind]} />
            </button>
          );
        })}
        {tool('eraser', 'Eraser')}
        {s.fingers !== null && (
          <button type="button" class={s.fingers ? 'on' : ''} aria-pressed={s.fingers} aria-label="Draw with fingers too" title={s.fingers ? 'Fingers draw too: tap for pen only' : 'Only the pen draws: tap to draw with fingers too'} onClick={() => s.setFingers(!s.fingers)}>
            <Icon d={ICON.finger} />
          </button>
        )}
        <span class="nb-sep" />
        <button type="button" aria-label="Sticky note" title="Sticky note" onClick={addSticky}>
          <Icon d={ICON.sticky} />
        </button>
        <button type="button" aria-label="Picture from your device" title="Picture from your device (or paste one)" onClick={() => file.current?.click()}>
          <Icon d={ICON.image} />
        </button>
        <button type="button" class={s.pocket ? 'on' : ''} aria-pressed={s.pocket} aria-label="Pocket: pictures and sticky notes" title="Pocket: pictures and sticky notes" onClick={() => s.setPocket(!s.pocket)}>
          <Icon d={ICON.pocket} />
        </button>
        <span class="nb-sep" />
        <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={undo}>
          <Icon d={ICON.undo} />
        </button>
        <span class="nb-sep" />
        <button type="button" class={s.settings ? 'on' : ''} aria-pressed={s.settings} aria-label="Notebook settings" title="Notebook settings" onClick={() => s.setSettings(!s.settings)}>
          <Icon d={ICON.gear} />
        </button>
        <button type="button" aria-label="Hide the controls" title="Hide the controls" onClick={onHide}>
          <Icon d="M6 9l6 6 6-6" />
        </button>
      </div>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          (e.target as HTMLInputElement).value = '';
          if (f) void addPicture(s, f);
        }}
      />
    </div>
  );
}

// ---------- the pocket: the notebook's pictures and sticky-note pads ----------

export function Pocket({ s }: { s: Scrap }) {
  const n = useLayers(s.store);
  const clips = useMemo(() => clippings(s.store.all()), [s.store, n]);
  const start = (e: PointerEvent, what: { src: string } | { color: StickyColor }) => {
    if (e.button > 0) return;
    e.preventDefault();
    const from = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pane = s.root.current?.querySelector<HTMLElement>('.nb-pane[data-key]');
    const pw = pane ? boxOf(s, pane).width : 300;
    const sticky = 'color' in what;
    const g = document.createElement('div');
    g.className = `nb-ghost ${sticky ? 'peel' : ''}`;
    g.style.width = `${(pw * startWidth(sticky ? 'sticky' : 'img')) / 1000}px`;
    g.style.setProperty('--rot', `${sticky ? -2 : tilt(5)}deg`);
    if (sticky) {
      const n = document.createElement('div');
      n.className = 'nb-ghost-sticky';
      n.dataset.color = what.color;
      g.append(n);
    } else {
      const ph = document.createElement('div');
      ph.className = 'nb-photo-in';
      const img = document.createElement('img');
      img.src = what.src;
      img.alt = '';
      ph.append(img);
      g.append(ph);
    }
    const sx = e.clientX;
    const sy = e.clientY;
    let far = false;
    const at = (x: number, y: number) => ((g.style.left = `${x}px`), (g.style.top = `${y}px`));
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!far && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) {
        far = true;
        document.body.append(g);
      }
      at(ev.clientX, ev.clientY);
      // The pocket slides away once the drag is under way, so both pages show.
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 24) s.setPocket(false);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      const place = (key: string, p: Pt) => putItem(s, key, sticky ? newSticky(p, what.color, scaleOf(s, key)) : newPhoto(p, what.src, scaleOf(s, key)));
      if (!far) {
        // A tap: onto the page in view.
        if (ev.type !== 'pointerup') return;
        const key = targetPane(s);
        if (!key) return say('Turn to a page to put it on.');
        s.setPocket(false);
        return place(key, middleOf(s, key));
      }
      const key = ev.type === 'pointerup' ? paneAt(s, ev.clientX, ev.clientY) : null;
      const p = key && unitsAt(s, key, ev.clientX, ev.clientY);
      if (key && p) {
        g.remove();
        return place(key, p);
      }
      g.classList.add('back');
      at(from.left + from.width / 2, from.top + from.height / 2);
      window.setTimeout(() => g.remove(), 320);
    };
    at(sx, sy);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };
  return (
    <aside class={`nb-pocket ${s.pocket ? 'open' : ''}`} aria-label="Pocket" aria-hidden={!s.pocket} inert={!s.pocket}>
      <div class="nb-pocket-head">
        <h4>Pictures</h4>
        <button type="button" class="nb-pocket-x" aria-label="Close the pocket" onClick={() => s.setPocket(false)}>
          ×
        </button>
      </div>
      {clips.length ? (
        <div class="nb-clips">
          {clips.map((src, i) => (
            <button key={i} type="button" class="nb-clip" aria-label="Put this picture on the page" onPointerDown={(e) => start(e, { src })}>
              <img src={src} alt="" draggable={false} />
            </button>
          ))}
        </div>
      ) : (
        <p class="nb-pocket-hint">No pictures in this notebook yet. Add one with the picture button, or paste one.</p>
      )}
      <h4>Sticky notes</h4>
      <div class="nb-pads">
        {STICKIES.map((c) => (
          <button key={c} type="button" class="nb-pad" data-color={c} aria-label={`Peel off a ${c} sticky note`} onPointerDown={(e) => start(e, { color: c })}>
            <span />
            <span />
            <span />
          </button>
        ))}
      </div>
      <p class="nb-pocket-hint">Drag a picture onto a page, or peel a sticky note off a pad. Tap one to put it on the page in view.</p>
    </aside>
  );
}

/** Keys and pasting while the book is open: Ctrl/⌘+Z undoes here (not the app's undo), Delete
 *  removes the selected thing, Esc puts it down or closes the pocket; a pasted picture lands on
 *  the page in view. */
export function useScrapKeys(s: Scrap) {
  const ref = useRef(s);
  ref.current = s;
  useEffect(() => {
    const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"], dialog');
    const key = (e: KeyboardEvent) => {
      const s = ref.current;
      if (typing(e.target) || document.querySelector('.nb-ov')) return;
      const k = e.key.toLowerCase();
      let done = true;
      if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) {
        s.setSel(null);
        if (!s.store.undo()) say('Nothing to undo');
      } else if (k === 'escape' && s.settings) s.setSettings(false);
      else if (k === 'escape' && s.pocket) s.setPocket(false);
      else if (k === 'escape' && s.sel) s.setSel(null);
      else if ((k === 'delete' || k === 'backspace') && s.sel) {
        const { key: pk, id } = s.sel;
        const layer = s.store.layer(pk);
        s.store.edit([pk], () => (layer.items = layer.items.filter((i) => i.id !== id)));
        s.setSel(null);
      } else done = false;
      if (done) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const paste = (e: ClipboardEvent) => {
      if (typing(e.target) || document.querySelector('.nb-ov')) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (!f) return;
      e.preventDefault();
      void addPicture(ref.current, f);
    };
    addEventListener('keydown', key, true);
    addEventListener('paste', paste);
    return () => (removeEventListener('keydown', key, true), removeEventListener('paste', paste));
  }, []);
}
