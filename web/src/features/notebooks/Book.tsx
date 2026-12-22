// The open notebook (D79): #/nb/<id>[/<spread>], drawn alone over a dark desk. It flies up from
// the cover that was tapped, the band slides off and the cover swings open. Two pages side by side
// on a wide screen, one at a time on a phone. Pages turn by dragging or swiping (touch, pen or
// mouse), tapping a corner, the arrows, the slider (a quick riffle), the scroll wheel or ← →.
// ↗ lifts a page into the file's own page; Back comes back to the same page. The ribbon marks the
// page the book was left open at (kept on the notebook, so on every device): opening the book from
// its cover riffles to it. A note, list or
// to-do is written on in place, and rolls up when it is longer than the page (step 5, Roll.tsx). Any page can
// be written on, with sticky notes and photos stuck on it (step 4, Scrapbook.tsx). Sections start
// at a divider page of their colour and have index tabs on the book's edge (Tabs.tsx).
//
// The leaves are moved by hand (classes and styles set on the elements), not by re-rendering, so
// a riffle through many pages stays smooth; the render only draws what is on each face.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, change, localStorageGet, localStorageSet, post } from '../../core/api';
import { useFileTypes, type FileItem } from '../../core/registry';
import { Loading, useData } from '../../core/ui';
import { coverStyle } from './Cover';
import { layerKey } from './layer-model';
import { LayerStore } from './layer-store';
import { LayerOverlay, LeafLayer, Pocket, ToolTray, useScrap, useScrapKeys, type Pane } from './Scrapbook';
import { forgetFace, keepRibbon, leaveBook, patternOf, reducedMotion, rememberFace, resumeFace, ribbonFace, ribbonOf, RIBBON_CONTENTS, sameRibbon, takeFlight, type Book, type Section } from './model';
import { bookFaces, FaceContent, paperOf, type Face } from './Pages';
import { RollHub, RollsOver, useRolled, type PageCtl } from './Roll';
import { MoveToSectionDialog, NewSectionDialog, SectionDialog } from './Sections';
import { SectionTabs } from './Tabs';
import { clearOf, layTabs, type TabSlot } from './tabs-model';
import { TocPopup, tocEntries } from './Toc';
import { rollGeometry } from './roll-model';

const PERSPECTIVE = 2400;
/** The controls hidden (a dot brings them back), kept on this device. */
const BARE_KEY = 'ft.nb.bare';
const SPIN_LIMIT = 12; // a riffle animates at most this many leaves; the rest turn at once
/** The ribbon is moved about 2 s after a turn settles (a turn takes up to 0.8 s). */
const RIBBON_AFTER = 2800;
const reduced = reducedMotion;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

// Fitting the book to the screen (D79). The book reaches the window's top and bottom edges, and
// the controls float over it (owner, step 5). Two pages show when the screen is wider than tall and
// each can be 280px wide: they keep an A5 shape (1 : 1.41) with the full height, squarer on short
// screens (to 1 : 1.15), narrower when the width runs out. Otherwise one page fills the window,
// edge to edge: as wide as the screen and as tall (a long note rolls, so any shape will do).
const HOME = 1.41;
const SQUARE = 1.15;
const COMFY = 360;
const MIN_TWO = 280;
/** Paper margin above and below two pages (the cover board shows 7px of it). */
const MARGIN = 8;
/** Room beside two pages for their edges and the cover. */
const SIDE = 24;
/** With a drawing tool, a page turns only from this strip along its outer edge. */
export const TURN_EDGE = 40;
/** A page's bottom outer corner (the page number and the page-turn corner) is this wide. */
const CORNER = 84;
/** `top`: how far below the page's top its content starts (px), so the floating bar does not cover it. */
type Mode = { double: boolean; pw: number; ph: number; top: number };
export function fitBook(W: number, H: number): Mode {
  if (W > H) {
    const ph = Math.floor(H - 2 * MARGIN);
    const pw = Math.floor(Math.min((W - 2 * SIDE - 20) / 2, Math.max(ph / HOME, Math.min(COMFY, ph / SQUARE))));
    if (pw >= MIN_TWO) return { double: true, pw, ph, top: clearOfBar(W, H, true, pw, ph) };
  }
  return { double: false, pw: Math.floor(W), ph: Math.floor(H), top: clearOfBar(W, H, false, Math.floor(W), Math.floor(H)) };
}

// The bar of controls floats over the top of the book (8 px down, 44 px tall: ← and Contents at
// the ends, the riffle slider beside Contents, at most 300 px). A page's content (its type label
// and title, and its drawings with it) starts below the bar wherever the bar lies over the page;
// both pages of a spread start at the same height. A long page needs none: its top roll is there.
const BAR_BOTTOM = 52;
const BAR_GAP = 6;
const RIFFLE = 300;
export function clearOfBar(W: number, H: number, double: boolean, pw: number, ph: number): number {
  if (double) {
    const riffleLeft = W - 60 - Math.min(RIFFLE, W - 120);
    if (W / 2 + pw <= riffleLeft && W / 2 - pw >= BAR_BOTTOM) return 0;
  }
  const pageTop = double ? (H - ph) / 2 : 0;
  // The type label lies 2.5% of the page down, the title a ruled line down (Pages.tsx, notebooks.css).
  const first = Math.min(ph * 0.025, 1.65 * Math.max(11, pw * 0.041));
  return Math.max(0, Math.ceil(BAR_BOTTOM + BAR_GAP - pageTop - first));
}
const measure = () => fitBook(innerWidth, innerHeight);
function useMode(): Mode {
  const [m, setM] = useState(measure);
  useEffect(() => {
    const on = () => setM((old) => {
      const n = measure();
      return n.double === old.double && n.pw === old.pw && n.ph === old.ph && n.top === old.top ? old : n;
    });
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, []);
  return m;
}

export function BookPage({ params }: { params: string[] }) {
  const id = params[0] ?? '';
  const { data, error } = useData<Book>(`/notebooks/${id}`);
  const mode = useMode();
  if (!data)
    return (
      <div class="nb-scene">
        <Loading error={error} />
      </div>
    );
  return <OpenBook key={`${id}:${mode.double}`} book={data} mode={mode} face={resumeFace(id, params[1])} />;
}

type Slot = { face: Face | 'cover'; index: number };

/** `face`: the face to open at (an index of faces: 0 is Contents); null opens from the closed cover,
 *  at the ribbon. */
function OpenBook({ book, mode, face: at }: { book: Book; mode: Mode; face: number | null }) {
  const { notebook, pages } = book;
  const types = useFileTypes();
  // Contents, the pages with a divider before each section, and the New page.
  const { faces, pageFace, dividerFace, sections } = useMemo(() => {
    const sections = book.sections ?? [];
    return { ...bookFaces(pages, sections), sections };
  }, [pages, book.sections]);
  const blank: Slot = { face: { kind: 'blank' }, index: -1 };
  const leaves = useMemo<[Slot, Slot][]>(() => {
    const out: [Slot, Slot][] = [[{ face: 'cover', index: -1 }, mode.double ? { face: faces[0], index: 0 } : blank]];
    if (mode.double) for (let i = 1; i < faces.length; i += 2) out.push([{ face: faces[i], index: i }, faces[i + 1] ? { face: faces[i + 1], index: i + 1 } : blank]);
    else faces.forEach((f, i) => out.push([{ face: f, index: i }, blank]));
    return out;
  }, [faces, mode.double]);
  const spreadOf = (i: number) => (mode.double ? (i % 2 === 0 ? i / 2 + 1 : (i + 1) / 2) : i + 1);
  const max = spreadOf(faces.length - 1);
  /** Each face's ribbon key: "<type>:<id>" for a page, "section:<id>" for a divider, "contents" for Contents. */
  const faceKeys = useMemo(() => faces.map((f) => (f.kind === 'page' ? layerKey(f.file.type, f.file.id) : f.kind === 'divider' ? `section:${f.section.id}` : f.kind === 'contents' ? RIBBON_CONTENTS : null)), [faces]);
  const first = at === null ? 0 : Math.max(1, Math.min(max, spreadOf(Math.max(0, Math.min(faces.length - 1, at)))));

  const [spread, setSpread] = useState(first);
  const store = useMemo(() => new LayerStore(notebook.id), [notebook.id]);
  const scrap = useScrap(store);
  useScrapKeys(scrap);
  const [bare, setBareState] = useState(() => localStorageGet(BARE_KEY) === '1');
  const setBare = (on: boolean) => {
    setBareState(on);
    localStorageSet(BARE_KEY, on ? '1' : '0');
    if (on) scrap.setPocket(false);
  };
  const hub = useMemo(() => new RollHub(), []);
  hub.putDownAt = scrap.putDownAt;
  const rolled = useRolled(hub);
  const cur = useRef(first);
  const leafEls = useRef<(HTMLDivElement | null)[]>([]);
  const timers = useRef<number[]>([]);
  const bookEl = useRef<HTMLDivElement>(null);
  const wrapEl = useRef<HTMLDivElement>(null);
  const sceneEl = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  // The ribbon: the page on show (the left one of two), kept on the notebook when the book is left
  // (closed, gone from, the app hidden) and about 2 s after a turn settles. Not an undo step, and
  // not sent when it is where it was.
  const ribbon = useRef({ want: null as string | null, saved: notebook.ribbon ?? null, timer: 0, held: false });
  useEffect(() => void (ribbon.current.saved = notebook.ribbon ?? null), [notebook.ribbon]);
  const ribbonAt = (sp: number) => {
    let i = Math.min(faces.length - 1, mode.double ? 2 * sp - 2 : sp - 1);
    while (i > 0 && !faceKeys[i]) i--; // New page: the page before it
    return faceKeys[i] ?? RIBBON_CONTENTS;
  };
  const sendRibbon = (keepalive = false) => {
    const r = ribbon.current;
    clearTimeout(r.timer);
    const want = r.want;
    if (!want || sameRibbon(want, r.saved)) return;
    const was = r.saved;
    r.saved = want;
    api('PATCH', `/notebooks/${notebook.id}`, { ribbon: want }, { keepalive }).catch(() => {
      if (r.saved === want) r.saved = was;
    });
  };
  const moveRibbon = (sp: number) => {
    const r = ribbon.current;
    if (r.held || sp < 1) return;
    r.want = ribbonAt(sp);
    keepRibbon(notebook.id, r.want);
    clearTimeout(r.timer);
    r.timer = window.setTimeout(() => sendRibbon(), RIBBON_AFTER);
  };
  /** The spread the ribbon opens at (read when the cover opens, from the latest data). */
  const latest = useRef({ keys: faceKeys, server: notebook.ribbon, spreadOf, max });
  latest.current = { keys: faceKeys, server: notebook.ribbon, spreadOf, max };
  const ribbonSpread = () => {
    const l = latest.current;
    return Math.max(1, Math.min(l.max, l.spreadOf(ribbonFace(l.keys, ribbonOf(notebook.id, l.server)))));
  };

  // The layers: loaded once, saved as they change, and at once when the book closes or the app is hidden.
  useEffect(() => {
    void store.load();
    const hidden = () => {
      if (document.visibilityState !== 'hidden') return;
      store.flush(true);
      sendRibbon(true);
    };
    const gone = () => (store.flush(true), sendRibbon(true));
    document.addEventListener('visibilitychange', hidden);
    addEventListener('pagehide', gone);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('pagehide', gone);
      store.flush(true);
      sendRibbon(true);
    };
  }, [store]);

  // While leaves move, the open pages' layers turn with their pages (drawn in the leaves); at rest
  // they are drawn in the overlay above the ribbon. CSS swaps the two: nb-leafy shows the copies in
  // the leaves, nb-moving hides the overlay. The copy that comes in shows two frames before the
  // other goes, so an Android WebView that paints it late never shows a frame with neither
  // (stickies, ink and rolls blinked out as a turn started and ended).
  const restAt = useRef(0);
  const restTimer = useRef(0);
  const turningLayers = useRef(false);
  const twoFrames = (f: () => void) => requestAnimationFrame(() => requestAnimationFrame(f));
  const layersTurn = () => {
    if (turningLayers.current) return;
    turningLayers.current = true;
    sceneEl.current?.classList.add('nb-leafy');
    twoFrames(() => turningLayers.current && sceneEl.current?.classList.add('nb-moving'));
  };
  const layersRest = () => {
    turningLayers.current = false;
    sceneEl.current?.classList.remove('nb-moving');
    twoFrames(() => !turningLayers.current && sceneEl.current?.classList.remove('nb-leafy'));
  };
  const moving = (ms: number, fresh = false) => {
    const until = performance.now() + ms;
    restAt.current = fresh ? until : Math.max(restAt.current, until);
    layersTurn();
    clearTimeout(restTimer.current);
    restTimer.current = window.setTimeout(layersRest, restAt.current - performance.now());
  };

  const kick = useRef<(dir: number) => void>(() => {});
  const busyTimer = useRef(0);
  /** Floating controls fade while a page turns. */
  const busy = (ms: number) => {
    sceneEl.current?.classList.add('nb-turning');
    clearTimeout(busyTimer.current);
    busyTimer.current = window.setTimeout(() => sceneEl.current?.classList.remove('nb-turning'), ms);
  };
  const zOf = (i: number, turned: boolean) => String(turned ? i + 1 : 5000 - i);
  const show = (s: number) => {
    cur.current = s;
    setSpread(s);
    if (s > 0) rememberFace(notebook.id, mode.double ? 2 * s - 2 : s - 1);
    moveRibbon(s);
  };
  /** Put leaves in place without animation. */
  const place = (from: number, to: number, s: number) => {
    for (let i = from; i < to; i++) {
      const l = leafEls.current[i];
      if (!l) continue;
      l.classList.add('nb-still');
      l.classList.remove('flipping');
      l.classList.toggle('turned', i < s);
      l.style.zIndex = zOf(i, i < s);
    }
    requestAnimationFrame(() => requestAnimationFrame(() => leafEls.current.forEach((l) => l?.classList.remove('nb-still'))));
  };
  const flip = (i: number, fwd: boolean, seconds: number) => {
    const l = leafEls.current[i];
    if (!l) return;
    const t = reduced() ? 0.01 : seconds;
    l.style.setProperty('--ft', `${t}s`);
    l.style.zIndex = String(fwd ? 9000 + i : 9000 - i);
    l.classList.remove('flipping', 'nb-still');
    void l.offsetWidth;
    l.classList.add('flipping');
    l.classList.toggle('turned', fwd);
    busy(t * 1000);
    moving(t * 1000 + 80);
    window.setTimeout(() => kick.current(fwd ? 1 : -1), t * 500);
    clearTimeout(timers.current[i]);
    timers.current[i] = window.setTimeout(() => {
      l.classList.remove('flipping');
      l.style.zIndex = zOf(i, l.classList.contains('turned'));
    }, t * 1000 + 40);
  };
  // The Contents button's list of pages; Esc, a tap outside or the button again close it.
  const [toc, setToc] = useState(false);
  const tocBtn = useRef<HTMLButtonElement>(null);
  const closeToc = () => {
    setToc(false);
    tocBtn.current?.focus();
  };
  const turnRef = useRef<(target: number, fast?: boolean) => void>(() => {});
  const turnTo = (target: number, fast = false) => {
    const t = Math.max(1, Math.min(max, target));
    const from = cur.current;
    if (t === from || closing.current) return;
    const dir = Math.sign(t - from);
    const steps = Math.abs(t - from);
    // A long riffle turns the far leaves at once and animates the last few.
    const animated = Math.min(steps, SPIN_LIMIT);
    if (steps > animated) {
      const mid = from + dir * (steps - animated);
      place(Math.min(from, mid), Math.max(from, mid), mid);
    }
    const startAt = from + dir * (steps - animated);
    const seconds = steps > 1 || fast ? 0.55 : 0.8;
    const gap = steps > 1 ? Math.max(30, Math.min(70, 600 / animated)) : 0;
    for (let n = 0; n < animated; n++) {
      const at = startAt + dir * n;
      const i = dir > 0 ? at : at - 1;
      if (n === 0 || !gap) flip(i, dir > 0, seconds);
      else window.setTimeout(() => flip(i, dir > 0, seconds), n * gap);
    }
    show(t);
  };
  turnRef.current = turnTo;

  // Opening: from the tapped cover, then a riffle to the ribbon (or straight to the page asked for).
  useLayoutEffect(() => {
    const b = bookEl.current!;
    if (first > 0) {
      place(0, leaves.length, first);
      b.classList.remove('closed');
      return;
    }
    place(0, leaves.length, 0);
    b.classList.add('closed');
    if (reduced()) {
      const at = ribbonSpread();
      b.classList.remove('closed');
      place(0, leaves.length, at);
      show(at);
      return;
    }
    const from = takeFlight();
    const cover = leafEls.current[0]?.querySelector('.nb-front') as HTMLElement | null;
    const wrap = wrapEl.current!;
    if (from && cover) {
      const to = cover.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      wrap.style.transformOrigin = `${to.left - w.left}px ${to.top - w.top}px`;
      const sx = from.width / to.width;
      const sy = from.height / to.height;
      wrap.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${sx}, ${sy})` }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.2,.85,.25,1)' });
    } else {
      wrap.animate([{ transform: 'translateY(40px) scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.85,.25,1)' });
    }
    const t1 = window.setTimeout(() => cover?.classList.add('unband'), from ? 600 : 380);
    let t3 = 0;
    const t2 = window.setTimeout(() => {
      // The book falls open at the ribbon: once the cover is up, the pages riffle over to it (the
      // ribbon stays put meanwhile).
      const at = ribbonSpread();
      b.classList.remove('closed');
      flip(0, true, 1);
      ribbon.current.held = at > 1;
      show(1);
      ribbon.current.held = false;
      if (at > 1) t3 = window.setTimeout(() => turnRef.current(at, true), 420);
    }, from ? 820 : 600);
    return () => (clearTimeout(t1), clearTimeout(t2), clearTimeout(t3));
  }, []);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const close = () => {
    if (closing.current) return;
    store.flush();
    // The ribbon stays where the book was left, not where the closing riffle passes.
    sendRibbon();
    ribbon.current.held = true;
    forgetFace(notebook.id);
    const s = cur.current;
    if (reduced() || s === 0) return leaveBook();
    moving(60_000);
    if (s > 1) turnTo(1, true);
    closing.current = true;
    const wait = s > 1 ? Math.min(s - 1, SPIN_LIMIT) * 50 + 560 : 0;
    window.setTimeout(() => {
      flip(0, false, 0.7);
      cur.current = 0;
      setSpread(0);
      bookEl.current?.classList.add('closed');
      window.setTimeout(() => {
        sceneEl.current?.classList.add('leaving');
        window.setTimeout(leaveBook, 260);
      }, 720);
    }, wait);
  };

  // Tapping a page lifts it into the file's own page.
  const openFace = (el: HTMLElement, face: Face) => {
    if (face.kind !== 'page') return;
    const t = types.find((x) => x.type === face.file.type);
    if (!t) return;
    const follow = () => (t.open ? t.open(face.file) : (location.hash = t.href(face.file).replace(/^#/, '')));
    if (t.external) return void window.open(t.href(face.file), '_blank', 'noopener');
    store.flush();
    if (reduced()) return follow();
    moving(1500);
    const r = el.getBoundingClientRect();
    const lift = document.createElement('div');
    lift.className = `nb-lift ${el.className}`;
    lift.innerHTML = el.innerHTML;
    // What is drawn and stuck on it lies beside the face, in the leaf.
    const drawn = el.parentElement?.querySelector(`.nb-ll[data-k="${CSS.escape(layerKey(face.file.type, face.file.id))}"] > .nb-layer`);
    if (drawn) lift.append(drawn.cloneNode(true));
    Object.assign(lift.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontSize: getComputedStyle(el).fontSize });
    document.body.append(lift);
    el.classList.add('nb-lifted');
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        lift.classList.add('up');
        Object.assign(lift.style, { left: '0px', top: '0px', width: '100vw', height: '100vh' });
      }),
    );
    window.setTimeout(() => {
      follow();
      lift.classList.add('gone');
      window.setTimeout(() => lift.remove(), 300);
    }, 420);
  };

  // Dragging and tapping pages (pointer events: touch, pen and mouse alike).
  const drag = useRef<{ pid: number; x: number; y: number; t: number; face: HTMLElement | null; slot: Face | null; leaf: number; fwd: boolean; moving: boolean; a: number; v: number; lx: number; lt: number; ui: boolean; roll: PageCtl | null; scroll: boolean; ly: number; sv: number } | null>(null);
  const dragEnded = useRef(0);
  const faceAt = (el: HTMLElement | null) => el?.closest<HTMLElement>('.nb-face[data-face]') ?? null;
  const keyOf = (f: Face | null | undefined) => (f?.kind === 'page' ? layerKey(f.file.type, f.file.id) : null);
  /** Writing on a page (a text box in the book has the focus): pages do not turn. */
  const typing = () => !!(document.activeElement as HTMLElement | null)?.matches?.('.nb-wrap textarea, .nb-wrap input');
  const onDown = (e: PointerEvent) => {
    if (e.button > 0 || closing.current) return;
    const t = e.target as HTMLElement;
    // A mouse in a text box selects text, as anywhere else.
    if (e.pointerType === 'mouse' && t.closest('textarea, input')) return;
    const face = faceAt(t);
    const idx = face ? Number(face.dataset.face) : -1;
    const slot = idx >= 0 ? faces[idx] : null;
    const roll = hub.get(keyOf(slot)) ?? null;
    drag.current = { pid: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), face, slot, leaf: -1, fwd: true, moving: false, a: 0, v: 0, lx: e.clientX, lt: performance.now(), ui: !!t.closest('[data-nb-ui]'), roll, scroll: false, ly: e.clientY, sv: 0 };
    // With a drawing tool the drawing surface lies over the page beside this edge strip: keep the
    // pointer, or its moves would go to the surface once it leaves the strip.
    if (scrap.tool !== 'hand' && !drag.current.ui) bookEl.current?.setPointerCapture(e.pointerId);
  };
  /** A palm on the page while the pen is at the screen (palm.ts) turns and opens nothing; a page
   *  already on the move is still followed to its end. */
  const isPalm = (e: PointerEvent) => {
    const d = drag.current;
    if (e.pointerType !== 'touch' || !d) return false;
    if (d.pid !== e.pointerId) return scrap.palm.ignores(e.pointerId);
    if (d.moving || d.scroll || !scrap.palm.penNear(performance.now())) return false;
    drag.current = null;
    return true;
  };
  const onMove = (e: PointerEvent) => {
    if (isPalm(e)) return;
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (d.scroll) {
      // Scrolling a long page: the paper follows the finger, and is let go with its speed.
      const now = performance.now();
      const v = ((d.ly - e.clientY) / Math.max(1, now - d.lt)) * 16.67;
      d.sv = d.sv * 0.4 + v * 0.6;
      d.ly = e.clientY;
      d.lt = now;
      d.roll!.drag(-dy);
      return;
    }
    if (!d.moving) {
      // A long page: the drag's first direction decides, up and down scrolls it, sideways turns.
      if (d.roll?.long() && Math.max(Math.abs(dx), Math.abs(dy)) >= 10 && Math.abs(dy) > Math.abs(dx)) {
        d.scroll = true;
        d.ly = e.clientY;
        d.lt = performance.now();
        bookEl.current?.setPointerCapture(e.pointerId);
        if (scrap.sel) scrap.setSel(null);
        d.roll.grab();
        d.roll.drag(-dy);
        return;
      }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy)) return;
      if (typing()) return void (drag.current = null);
      const s = cur.current;
      d.fwd = dx < 0;
      d.leaf = d.fwd ? s : s - 1;
      if ((d.fwd && s >= max) || (!d.fwd && d.leaf < 1)) return void (drag.current = null);
      // E-ink (and reduced motion): the page does not follow the finger, as every step would be a
      // redraw on an E-ink screen; a swipe past 40 px turns the page at once.
      if (reduced()) {
        if (Math.abs(dx) < 40) return;
        drag.current = null;
        dragEnded.current = performance.now();
        return void turnTo(s + (d.fwd ? 1 : -1));
      }
      const l = leafEls.current[d.leaf];
      if (!l) return void (drag.current = null);
      d.moving = true;
      moving(60_000, true);
      bookEl.current?.setPointerCapture(e.pointerId);
      clearTimeout(timers.current[d.leaf]);
      l.classList.remove('flipping');
      l.classList.add('nb-still', 'nb-swing');
      l.style.zIndex = '9500';
    }
    busy(400);
    const l = leafEls.current[d.leaf]!;
    const travel = 1.3 * mode.pw;
    const prevA = d.a || (d.fwd ? 0 : -180);
    d.a = d.fwd ? -180 * clamp01(-dx / travel) : -180 + 180 * clamp01(dx / travel);
    const now = performance.now();
    d.v = (e.clientX - d.lx) / Math.max(1, now - d.lt);
    d.lx = e.clientX;
    d.lt = now;
    if ((d.a + 90) * (prevA + 90) < 0) kick.current(d.a < prevA ? 1 : -1);
    l.style.transform = `perspective(${PERSPECTIVE}px) rotateY(${d.a}deg)`;
    l.style.setProperty('--sh', (Math.sin((-d.a * Math.PI) / 180) * 0.55).toFixed(3));
  };
  const onUp = (e: PointerEvent) => {
    if (isPalm(e)) return;
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.scroll) {
      dragEnded.current = performance.now();
      d.roll!.release(performance.now() - d.lt > 90 ? 0 : d.sv);
      return;
    }
    if (!d.moving) {
      // A tap on a button (Contents, New page, ↗, a tick) or in a text box is the button's own.
      if (d.ui || e.type !== 'pointerup' || performance.now() - d.t > 600) return;
      // A tap that put down a selected sticky note or photo does nothing more.
      if (performance.now() - scrap.putDownAt.current < 700) return;
      if (d.face && d.slot?.kind === 'page') {
        const r = d.face.getBoundingClientRect();
        const right = d.face.dataset.side === 'r';
        // With a drawing tool the page is covered but for its outer edge (and a long page's rolls):
        // a tap on the edge turns it.
        if (scrap.tool !== 'hand') {
          if (right ? r.right - e.clientX < TURN_EDGE : e.clientX - r.left < TURN_EDGE) turnTo(cur.current + (right ? 1 : -1));
          return;
        }
        // A tap on a page's outer corner turns it; elsewhere a note, list or to-do is written on in
        // place (↗ opens it), and anything else opens.
        const corner = r.bottom - e.clientY < 56 && (right ? r.right - e.clientX < 56 : e.clientX - r.left < 56);
        if (corner && !d.roll?.long()) return turnTo(cur.current + (right ? 1 : -1));
        if (d.roll?.tap(e.target as HTMLElement, e.clientX, e.clientY)) return;
        openFace(d.face, d.slot);
      } else if (d.face && d.slot?.kind !== 'contents' && d.slot?.kind !== 'new') turnTo(cur.current + (d.face.dataset.side === 'r' ? 1 : -1));
      return;
    }
    dragEnded.current = performance.now();
    const l = leafEls.current[d.leaf]!;
    const done = d.fwd ? d.a < -70 || d.v < -0.45 : d.a > -110 || d.v > 0.45;
    const turned = d.fwd ? done : !done;
    l.classList.remove('nb-still');
    l.style.setProperty('--ft', '0.42s');
    l.style.removeProperty('--sh');
    l.style.removeProperty('transform');
    l.classList.toggle('turned', turned);
    moving(480, true);
    timers.current[d.leaf] = window.setTimeout(() => {
      l.style.zIndex = zOf(d.leaf, turned);
      l.classList.remove('nb-swing');
    }, 440);
    if (done) show(cur.current + (d.fwd ? 1 : -1));
  };

  // The ‹ › buttons lie over the pages' edges: a swipe that starts on one turns the page too.
  const swipeFrom = { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, onClickCapture: (e: MouseEvent) => swallowClick(e) };
  // A drag that began on a button is a page turn, not a press.
  const swallowClick = (e: MouseEvent) => {
    if (performance.now() - dragEnded.current < 400) (e.stopPropagation(), e.preventDefault());
  };

  // Scroll wheel and keys.
  useEffect(() => {
    const scene = sceneEl.current!;
    let acc = 0;
    let last = 0;
    const wheel = (e: WheelEvent) => {
      if (toc || (e.target as HTMLElement).closest('dialog')) return;
      e.preventDefault();
      // Up and down over a long page scrolls its paper.
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        const roll = rollAt(e.clientX, e.clientY);
        if (roll) return roll.wheel(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1));
      }
      if (typing()) return;
      acc += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const now = performance.now();
      if (Math.abs(acc) > 60 && now - last > 110) {
        turnTo(cur.current + Math.sign(acc), true);
        acc = 0;
        last = now;
      }
    };
    const key = (e: KeyboardEvent) => {
      // With the list of pages open, Esc closes it (not the book) and the list has the other keys.
      if (toc) {
        if (e.key !== 'Escape') return;
        closeToc();
        return e.preventDefault();
      }
      if ((e.target as HTMLElement).closest('input, textarea, select, dialog')) return;
      const go = ({ ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 } as Record<string, number>)[e.key];
      if (go) turnTo(cur.current + go);
      else if (e.key === 'Home') turnTo(1);
      else if (e.key === 'End') turnTo(max);
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
    };
    scene.addEventListener('wheel', wheel, { passive: false });
    addEventListener('keydown', key);
    return () => (scene.removeEventListener('wheel', wheel), removeEventListener('keydown', key));
  });

  /** The long page on show under a point. */
  const rollAt = (x: number, y: number): PageCtl | undefined => {
    for (const p of panes) {
      const c = hub.get(p.key);
      const r = c?.long() ? c.el()?.getBoundingClientRect() : null;
      if (c && r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return c;
    }
  };
  const near = (i: number) => Math.abs(i - (mode.double ? 2 * spread - 1 : spread - 1)) <= (mode.double ? 4 : 2);
  const edge = (n: number) => (n > 0 ? Math.max(2, Math.min(12, 2 + n / 3)) : 0);
  const shownFaces = mode.double ? [2 * spread - 2, 2 * spread - 1] : [spread - 1];
  // New page: one tap makes it (no name: the server calls it "Page n") and turns to it.
  const goTo = useRef<string | null>(null);
  const makePage = async (type: string, section?: string) => {
    const r = await change(() => post<{ file: FileItem }>(`/notebooks/${notebook.id}/pages`, section === undefined ? { type } : { type, section }));
    if (r?.file) goTo.current = layerKey(r.file.type, r.file.id);
  };
  // Sections: their menus and New section are dialogs over the book.
  const [dlg, setDlg] = useState<{ kind: 'section'; section: Section } | { kind: 'move'; file: FileItem } | { kind: 'new' } | null>(null);
  /** The face a section's heading or tab turns to: its divider. */
  const sectionFace = (s: Section) => dividerFace[sections.findIndex((x) => x.id === s.id)] ?? 0;
  const fromToc = (d: NonNullable<typeof dlg>) => (setToc(false), setDlg(d));
  // A page or section just made (its face key): turn to it once the book has it.
  useEffect(() => {
    const i = goTo.current ? faceKeys.indexOf(goTo.current) : -1;
    if (i < 0) return;
    goTo.current = null;
    turnTo(spreadOf(i));
  }, [faceKeys]);
  /** Whether things on this face may hang over the gutter onto the facing page: two pages, and
   *  neither rolled up (a rolled page's paper moves under it; D79). */
  const reachOf = (i: number, side: 'l' | 'r') => {
    if (!mode.double) return false;
    const own = faceKeys[i];
    const facing = faceKeys[side === 'r' ? i - 1 : i + 1];
    return !(own && rolled.has(own)) && !(facing && rolled.has(facing));
  };
  const panes: Pane[] =
    spread > 0
      ? shownFaces.map((i, n) => {
          const f = faces[i];
          const side = mode.double && n === 0 ? 'l' : 'r';
          return { key: f?.kind === 'page' ? layerKey(f.file.type, f.file.id) : null, side, reach: reachOf(i, side) };
        })
      : [];
  const geo = rollGeometry(mode.pw, mode.ph, !reduced());
  // The tool tray floats over the foot of the book. Where it lies over a page's bottom outer corner
  // (a phone, a short screen), the page-turn corner and the page number sit just above it.
  const [foot, setFoot] = useState(0);
  const trayShown = spread > 0 && !bare;
  useLayoutEffect(() => {
    const fit = () => {
      const scene = sceneEl.current;
      const wrap = wrapEl.current;
      const tray = scene?.querySelector<HTMLElement>('.nb-tray');
      const holder = tray?.parentElement;
      if (!scene || !wrap || !tray || !holder) return setFoot(0);
      // offsets, not rects: they ignore the book's fly-in and the tray's centring transforms
      const trayRight = scene.clientWidth / 2 + tray.offsetWidth / 2;
      const outer = wrap.offsetLeft + wrap.offsetWidth;
      const bottom = wrap.offsetTop + wrap.offsetHeight;
      setFoot(trayRight > outer - CORNER ? Math.max(0, Math.ceil(bottom - (holder.offsetTop + tray.offsetTop) + 4)) : 0);
    };
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [mode, trayShown]);
  // The section tabs: down the book's outer edge, clear of the floating controls (measured, so they
  // follow the safe areas and the hidden controls), and in one-page mode also clear of ↗ at the
  // page's top and of the page number and turning corner at its foot.
  const [tabs, setTabs] = useState<{ slots: TabSlot[]; compact: boolean; w: number }>({ slots: [], compact: false, w: 0 });
  useLayoutEffect(() => {
    if (!sections.length) return setTabs({ slots: [], compact: false, w: 0 });
    const lay = () => {
      const scene = sceneEl.current;
      const wrap = wrapEl.current;
      if (!scene || !wrap) return;
      const sr = scene.getBoundingClientRect();
      const span = (sel: string): [number, number] | null => {
        const r = scene.querySelector(sel)?.getBoundingClientRect();
        return r && r.height ? [r.top - sr.top, r.bottom - sr.top] : null;
      };
      const bar = span('.nb-bar');
      const tray = span('.nb-tray');
      const turn = span('.nb-turn.next');
      let top = (bar ? bar[1] : 0) + 8 + (mode.double ? 0 : 44);
      let bottom = (tray ? tray[0] : scene.clientHeight - 52) - 8 - (mode.double ? 0 : 40);
      top = Math.max(top, wrap.offsetTop);
      bottom = Math.min(bottom, wrap.offsetTop + wrap.offsetHeight);
      const { slots, compact } = layTabs(sections.length, clearOf(top, bottom, turn ? [[turn[0] - 6, turn[1] + 6]] : []));
      const w = mode.double ? Math.max(14, Math.min(30, wrap.offsetLeft - 6)) : Math.round(Math.max(16, Math.min(28, mode.pw * 0.08 - 6)));
      setTabs({ slots: slots.map((x) => ({ top: x.top - wrap.offsetTop, height: x.height })), compact, w });
    };
    lay();
    addEventListener('resize', lay);
    return () => removeEventListener('resize', lay);
  }, [mode, bare, trayShown, sections.length]);
  /** A section is turned past (its tab on the left) once its divider is on the left page or under it. */
  const pastOf = (i: number) => (mode.double ? dividerFace[i] <= 2 * spread - 2 : dividerFace[i] < spread - 1);
  const face = (slot: Slot, i: number, side: 'l' | 'r') =>
    slot.face === 'cover' ? (
      <div class={`nb-face nb-front nb-cover-face nb-m-${notebook.material}`}>
        <span class="nb-label">{notebook.name}</span>
        <span class="nb-band" aria-hidden="true" />
      </div>
    ) : (
      <div
        class={`nb-face ${side === 'r' ? 'nb-front' : 'nb-back'} nb-paper ${paperOf(slot.face)} ${side} ${i === 0 ? 'nb-inside' : ''} ${shownFaces.includes(slot.index) ? 'nb-on' : ''}`}
        data-face={slot.index >= 0 ? slot.index : undefined}
        data-side={side}
        data-pat={slot.face.kind === 'divider' ? patternOf(slot.face.section.color) : undefined}
        style={slot.face.kind === 'divider' ? `--sec: var(--nb-${slot.face.section.color})` : undefined}
      >
        <FaceContent
          face={slot.face}
          near={slot.index >= 0 && near(slot.index)}
          side={side}
          notebookName={notebook.name}
          pages={pages}
          sections={sections}
          onJump={(p) => turnTo(spreadOf(pageFace[p] ?? p + 1))}
          onJumpSection={(sec) => turnTo(spreadOf(sectionFace(sec)))}
          onSection={(section) => setDlg({ kind: 'section', section })}
          onNew={makePage}
          onNewSection={() => setDlg({ kind: 'new' })}
          hub={hub}
          store={store}
          top={mode.top}
          pw={mode.pw}
          onOpen={(el) => openFace(el, slot.face as Face)}
        />
      </div>
    );
  /** A page's layer in its leaf, beside its face (so a thing can hang over the gutter and turn with it). */
  const leafLayer = (slot: Slot, side: 'l' | 'r') =>
    slot.face !== 'cover' && slot.face.kind === 'page' && near(slot.index) ? (
      <LeafLayer store={store} k={layerKey(slot.face.file.type, slot.face.file.id)} side={side} reach={reachOf(slot.index, side)} on={shownFaces.includes(slot.index)} />
    ) : null;

  return (
    <div class={`nb-scene ${mode.double ? 'two' : 'one'} ${bare ? 'nb-bare' : ''} ${scrap.tool !== 'hand' ? 'drawing' : ''}`} ref={sceneEl} style={`--turn-edge: ${TURN_EDGE}px`}>
      <div class="nb-stage">
        <div class={`nb-wrap ${mode.double ? 'two' : 'one'} ${foot ? 'nb-foot' : ''}`} ref={wrapEl} style={`--pw: ${mode.pw}px; --ph: ${mode.ph}px; --nb-top: ${mode.top}px; --nb-foot: ${foot}px; --roll-r: ${geo.R}px; --roll-zone: ${geo.zone}px; ${coverStyle(notebook)}`}>
          <div class="nb-book" ref={bookEl} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClickCapture={swallowClick}>
            <div class={`nb-board nb-m-${notebook.material}`} />
            <div class="nb-spine" />
            <div class="nb-edges l" style={`width: ${edge(spread - 1)}px`} />
            <div class="nb-edges r" style={`width: ${edge(leaves.length - 1 - spread)}px`} />
            {leaves.map(([front, back], i) => (
              <div key={i} class={`nb-leaf ${i === 0 ? 'nb-cover-leaf' : ''}`} ref={(el) => {
                  leafEls.current[i] = el;
                }}>
                {face(front, i, 'r')}
                {face(back, i, 'l')}
                {leafLayer(front, 'r')}
                {leafLayer(back, 'l')}
              </div>
            ))}
            <Ribbon length={mode.ph + 14} kick={kick} />
          </div>
          <RollsOver hub={hub} panes={panes} />
          <LayerOverlay s={scrap} panes={panes} double={mode.double} rolled={rolled} />
          {spread > 0 && tabs.slots.length > 0 && (
            <div class="nb-tabs-box" style={`--tab-w: ${tabs.w}px`}>
              <SectionTabs sections={sections} slots={tabs.slots} compact={tabs.compact} pastOf={pastOf} onJump={(sec) => turnTo(spreadOf(sectionFace(sec)), true)} swipe={swipeFrom} />
            </div>
          )}
        </div>
      </div>
      {/* The controls float over the book; ◌ hides them all but a dot that brings them back. */}
      <header class="nb-bar nb-chrome-ui">
        <button type="button" class="nb-close nb-glass" onClick={close} aria-label={`Close ${notebook.name}`}>
          ← <span class="nb-close-name">{notebook.name}</span>
        </button>
        <span class="nb-riffle nb-glass">
          <input type="range" min={1} max={Math.max(1, max)} value={Math.max(1, spread)} aria-label="Riffle through the pages" onInput={(e) => turnTo(Number((e.target as HTMLInputElement).value), true)} />
        </span>
        <button type="button" class="nb-contents-btn nb-glass" ref={tocBtn} onClick={() => (toc ? closeToc() : setToc(true))} aria-label="Contents" title="Contents" aria-haspopup="dialog" aria-expanded={toc}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
          </svg>
        </button>
      </header>
      {toc && (
        <TocPopup
          name={notebook.name}
          entries={tocEntries(faces)}
          shown={shownFaces}
          onPick={(f) => {
            setToc(false);
            turnTo(spreadOf(f), true);
          }}
          onClose={closeToc}
          onSection={(section) => fromToc({ kind: 'section', section })}
          onMove={(file) => fromToc({ kind: 'move', file })}
          onNewSection={() => fromToc({ kind: 'new' })}
        />
      )}
      {dlg?.kind === 'new' && <NewSectionDialog book={book} onClose={() => setDlg(null)} onMade={(sec) => (goTo.current = `section:${sec.id}`)} />}
      {dlg?.kind === 'section' && <SectionDialog book={book} section={dlg.section} onClose={() => setDlg(null)} onNewPage={(type, section) => void makePage(type, section)} />}
      {dlg?.kind === 'move' && <MoveToSectionDialog book={book} page={dlg.file} onClose={() => setDlg(null)} />}
      <button type="button" class="nb-turn prev nb-glass nb-chrome-ui" {...swipeFrom} onClick={() => turnTo(cur.current - 1)} disabled={spread <= 1} aria-label="Previous page">
        ‹
      </button>
      <button type="button" class="nb-turn next nb-glass nb-chrome-ui" {...swipeFrom} onClick={() => turnTo(cur.current + 1)} disabled={spread >= max} aria-label="Next page">
        ›
      </button>
      {spread > 0 && !bare && <ToolTray s={scrap} onHide={() => setBare(true)} />}
      <Pocket s={scrap} />
      {bare && (
        <button type="button" class="nb-show" onClick={() => setBare(false)} aria-label="Show the controls" title="Show the controls">
          <span />
        </button>
      )}
    </div>
  );
}

// ---------- the bookmark ribbon ----------
// It always lies on top in the gutter; its tail hangs below the book and swings (a damped spring)
// when a page turns past it.
const RIB_W = 10;
const TAIL = 44;
function ribbonPath(pts: [number, number][]) {
  const l: [number, number][] = [];
  const r: [number, number][] = [];
  pts.forEach((p, k) => {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(pts.length - 1, k + 1)];
    const m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (-(b[1] - a[1]) / m) * (RIB_W / 2);
    const ny = ((b[0] - a[0]) / m) * (RIB_W / 2);
    l.push([p[0] + nx, p[1] + ny]);
    r.push([p[0] - nx, p[1] - ny]);
  });
  const e = pts[pts.length - 1];
  const q = pts[pts.length - 2];
  const m = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1;
  const notch: [number, number] = [e[0] - ((e[0] - q[0]) / m) * 8, e[1] - ((e[1] - q[1]) / m) * 8];
  const f = (p: [number, number]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  return `M${l.map(f).join('L')}L${f(notch)}L${r.reverse().map(f).join('L')}Z`;
}
function Ribbon({ length, kick }: { length: number; kick: { current: (dir: number) => void } }) {
  const fill = useRef<SVGPathElement>(null);
  const hi = useRef<SVGPathElement>(null);
  useEffect(() => {
    let s = 0;
    let v = 0;
    let raf = 0;
    let last = 0;
    const draw = () => {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) pts.push([RIB_W / 2 + s * 0.12 * (k / 8) ** 2, (length * k) / 8]);
      for (let k = 1; k <= 8; k++) pts.push([RIB_W / 2 + s * 0.12 + s * (k / 8) ** 2, length + (TAIL * k) / 8]);
      fill.current?.setAttribute('d', ribbonPath(pts));
      hi.current?.setAttribute('d', `M${pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`);
    };
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      v += (-55 * s - 4.2 * v) * dt;
      s = Math.max(-40, Math.min(40, s + v * dt));
      draw();
      if (Math.abs(s) < 0.05 && Math.abs(v) < 0.5) {
        s = v = 0;
        draw();
        raf = 0;
      } else raf = requestAnimationFrame(step);
    };
    kick.current = (dir) => {
      if (reduced()) return;
      v += -dir * 170;
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(step);
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [length]);
  return (
    <svg class="nb-ribbon" width={RIB_W} height={length + TAIL} aria-hidden="true">
      <path ref={fill} class="fill" />
      <path ref={hi} class="hi" />
    </svg>
  );
}
