// A page's layer (D79, step 4): ink, sticky notes and photos on a notebook page, kept by the server
// per page (`/api/layers/<type>/<fileId>`). Pure helpers only (tested in test/notebook-layers.test.ts).
//
// Units: x runs 0..1000 across the page's width; y is in the same units from the top of the page's
// content, so 1000 is one page width down. y can pass the foot of the page: a long page will
// scroll, and the layer moves with its content (`scrollY`, in the same units).

/** One of the named inks (a token in styles.css, black on E-ink), or any colour as '#rrggbb' (D97). */
export type Ink = string;
/** x, y and, from a pen that feels pressure, how hard it pressed (0..1). */
export type Pt = [x: number, y: number, pressure?: number];
export type Stroke = { id: string; kind: 'pen' | 'hl'; c: Ink; w: number; pts: Pt[] };
export type StickyColor = 'yellow' | 'pink' | 'mint' | 'blue';
export type Item = {
  id: string;
  kind: 'img' | 'sticky';
  /** The centre. */
  x: number;
  y: number;
  /** The width; a sticky note is square, a photo keeps its picture's shape. */
  w: number;
  /** Degrees, clockwise. */
  rot: number;
  z?: number;
  src?: string;
  text?: string;
  color?: StickyColor;
  tape?: 0 | 1 | 2;
};
export type Layer = { v: 1; strokes: Stroke[]; items: Item[] };

export const UNITS = 1000;
const INKS = new Set(['ink', 'black', 'red', 'green', 'yellow', 'pink', 'mint']);
const HEX = /^#[0-9a-f]{6}$/;
export const isInk = (c: unknown): c is Ink => typeof c === 'string' && (INKS.has(c) || HEX.test(c));
export const STICKIES: StickyColor[] = ['yellow', 'pink', 'mint', 'blue'];
export const PEN_W = 4.5;
export const HL_W = 30;
/** How close (beyond a stroke's half width) the eraser has to come. */
export const ERASE_REACH = 14;
/** The pages that can be made from a notebook's New page (no links in a notebook). */
export const PAGE_KINDS = ['note', 'list', 'todo', 'whiteboard', 'drawing'] as const;
/** The page to draw on: always a full spread, with nothing on it but its name (D99). */
export const DRAWING = 'drawing';
/** What the server keeps on one page (src/modules/page-layers.ts); more is refused. */
export const LIMITS = { maxY: 20_000, strokes: 3000, points: 2000, items: 60, photos: 12, photoChars: 400 * 1024, layerBytes: 1_800_000, itemMinX: -1000, itemMaxX: 2000 } as const;

const SIZES = { img: { min: 150, max: 1100, start: 550 }, sticky: { min: 120, max: 800, start: 360 } } as const;
export const startWidth = (kind: Item['kind']) => SIZES[kind].start;
/** A full spread is 1000 units across both sides of the book, so a unit is twice as big there: pens,
 *  the eraser and new things are drawn at half the units, to look the same as on one page (D97). */
export const unitScale = (spread: boolean | undefined) => (spread ? 0.5 : 1);
/** The lowest thing on a page (page units), so a shorter window can roll the page and still show it. */
export function footOf(l: Layer): number {
  let y = 0;
  for (const s of l.strokes) for (const p of s.pts) if (p[1] > y) y = p[1];
  for (const it of l.items) y = Math.max(y, it.y + it.w / 2);
  return y;
}

export const emptyLayer = (): Layer => ({ v: 1, strokes: [], items: [] });
export const isEmpty = (l: Layer) => !l.strokes.length && !l.items.length;
export const layerKey = (type: string, id: string) => `${type}:${id}`;

/** An id that sorts by when it was made (the pocket shows the newest pictures first). */
let lastId = '';
export function itemId(now = Date.now()): string {
  let id = now.toString(36).padStart(9, '0') + Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  if (id <= lastId) id = lastId.slice(0, -1) + String.fromCharCode(lastId.charCodeAt(lastId.length - 1) + 1);
  return (lastId = id);
}

const isPressure = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1;
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
/** A layer from the server, checked: anything it cannot draw is dropped. */
export function normalize(raw: unknown): Layer {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { strokes?: unknown; items?: unknown };
  const strokes: Stroke[] = [];
  for (const s of Array.isArray(o.strokes) ? o.strokes : []) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.pts)) continue;
    const pts = (s.pts as unknown[]).filter((p): p is Pt => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p): Pt => (isPressure(p[2]) ? [p[0], p[1], p[2]] : [p[0], p[1]]));
    if (!pts.length) continue;
    const kind = s.kind === 'hl' ? 'hl' : 'pen';
    strokes.push({ id: String(s.id ?? itemId()), kind, c: isInk(s.c) ? s.c : kind === 'hl' ? 'yellow' : 'ink', w: num(s.w, kind === 'hl' ? HL_W : PEN_W), pts });
  }
  const items: Item[] = [];
  for (const it of Array.isArray(o.items) ? o.items : []) {
    if (!it || typeof it !== 'object' || (it.kind !== 'img' && it.kind !== 'sticky')) continue;
    if (it.kind === 'img' && typeof it.src !== 'string') continue;
    const out: Item = { id: String(it.id ?? itemId()), kind: it.kind, x: num(it.x, 500), y: num(it.y, 500), w: num(it.w, startWidth(it.kind)), rot: num(it.rot) };
    if (typeof it.z === 'number') out.z = it.z;
    if (it.kind === 'img') {
      out.src = it.src;
      out.tape = it.tape === 1 || it.tape === 2 ? it.tape : 0;
    } else {
      out.text = typeof it.text === 'string' ? it.text : '';
      out.color = STICKIES.includes(it.color) ? it.color : 'yellow';
    }
    items.push(out);
  }
  return { v: 1, strokes, items };
}

// ---------- coordinates ----------

/** A point on screen in page units. `box`: the page on screen; `scrollY`: how far its content has scrolled. */
export function toUnits(x: number, y: number, box: { left: number; top: number; width: number }, scrollY = 0): Pt {
  const u = box.width / UNITS;
  return [(x - box.left) / u, (y - box.top) / u + scrollY];
}
/** A point in page units on screen. */
export function toScreen(p: Pt, box: { left: number; top: number; width: number }, scrollY = 0): Pt {
  const u = box.width / UNITS;
  return [box.left + p[0] * u, box.top + (p[1] - scrollY) * u];
}

// ---------- ink ----------

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** How much of a new reading counts, so the line's width does not jitter. */
const PRESSURE_EASE = 0.5;
/** Add a point to a stroke being drawn, unless it is too close to the last one to matter. `span`:
 *  how far x may go (on a two-page spread a stroke may cross the gutter: `reachSpan`). */
export function addPoint(pts: Pt[], p: Pt, min = 2.5, span: Span = PAGE): boolean {
  const q = pts[pts.length - 1];
  if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < min) {
    // Pressing harder on the spot: a dot grows, though the pen has not moved.
    if (p[2] === undefined || q[2] === undefined || p[2] <= q[2]) return false;
    q[2] = r2(p[2]);
    return true;
  }
  const at: Pt = [r1(Math.max(span[0], Math.min(span[1], p[0]))), r1(Math.max(0, Math.min(LIMITS.maxY, p[1])))];
  if (p[2] !== undefined) at[2] = r2(q?.[2] === undefined ? p[2] : q[2] + (p[2] - q[2]) * PRESSURE_EASE);
  pts.push(at);
  return true;
}

/** A smooth SVG path through the points: quadratic curves through the midpoints. */
export function pathD(pts: Pt[]): string {
  const f = (n: number) => r1(n).toString();
  if (!pts.length) return '';
  if (pts.length === 1) return `M${f(pts[0][0])} ${f(pts[0][1])}l0.1 0`;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f((pts[i][0] + pts[i + 1][0]) / 2)} ${f((pts[i][1] + pts[i + 1][1]) / 2)}`;
  const e = pts[pts.length - 1];
  return `${d}L${f(e[0])} ${f(e[1])}`;
}

// A pen's line grows wider the harder it presses: from 0.35 of its width to 1.65, and its own width
// at half pressure, which is what a pen that feels none reports.
const LIGHTEST = 0.35;
const PRESSURE_GAIN = 1.3;
export const pressedWidth = (w: number, pressure = 0.5) => w * (LIGHTEST + PRESSURE_GAIN * pressure);
/** How far apart (page units) a pressed line's curves are sampled. */
const SAMPLE = 4;
/** A bend sharper than this (radians) is rounded with a dot, or its outside would show a notch. */
const BEND = 0.2;

/** The curve `pathD` draws, as points close enough together to join with straight pieces. */
function sampled(pts: Pt[]): Required<Pt>[] {
  const full = pts.map((p): Required<Pt> => [p[0], p[1], p[2] ?? 0.5]);
  if (full.length < 3) return full;
  const mid = (a: Required<Pt>, b: Required<Pt>): Required<Pt> => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const out = [full[0]];
  let from = full[0];
  for (let i = 1; i < full.length - 1; i++) {
    const c = full[i];
    const to = mid(c, full[i + 1]);
    const n = Math.max(1, Math.ceil((Math.hypot(c[0] - from[0], c[1] - from[1]) + Math.hypot(to[0] - c[0], to[1] - c[1])) / SAMPLE));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const at = (j: 0 | 1 | 2) => (1 - t) * (1 - t) * from[j] + 2 * t * (1 - t) * c[j] + t * t * to[j];
      out.push([at(0), at(1), at(2)]);
    }
    from = to;
  }
  out.push(full[full.length - 1]);
  return out;
}

/**
 * The outline (to fill) of a line whose width follows the pen's pressure: a four-sided piece
 * between each two points, and a dot at the ends and sharp bends. Every piece runs the same way
 * round, so where they overlap they add up (nonzero fill) and never cut a hole.
 */
export function pressedD(pts: Pt[], w: number): string {
  const f = (n: number) => r2(n).toString();
  const line = sampled(pts);
  const radius = (p: Required<Pt>) => pressedWidth(w, p[2]) / 2;
  const dot = (p: Required<Pt>) => {
    const r = radius(p);
    return `M${f(p[0] - r)} ${f(p[1])}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z`;
  };
  if (!line.length) return '';
  let d = dot(line[0]);
  let was: number | null = null;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (was !== null && Math.cos(dir - was) < Math.cos(BEND)) d += dot(a);
    was = dir;
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    const ra = radius(a);
    const rb = radius(b);
    d += `M${f(a[0] + nx * ra)} ${f(a[1] + ny * ra)}L${f(b[0] + nx * rb)} ${f(b[1] + ny * rb)}L${f(b[0] - nx * rb)} ${f(b[1] - ny * rb)}L${f(a[0] - nx * ra)} ${f(a[1] - ny * ra)}z`;
  }
  return line.length > 1 ? d + dot(line[line.length - 1]) : d;
}

/** Whether a stroke's width follows the pen's pressure (a highlighter's never does). */
export const isPressed = (s: Stroke) => s.kind === 'pen' && s.pts[0]?.[2] !== undefined;

/** Whether the eraser at `p` touches the stroke. */
export function touchesStroke(s: Stroke, p: Pt, reach = ERASE_REACH): boolean {
  const r = s.w / 2 + reach;
  for (let i = 0; i < s.pts.length; i++) {
    const q = s.pts[i];
    const n = s.pts[i + 1];
    if (!n) return Math.hypot(q[0] - p[0], q[1] - p[1]) < r;
    const dx = n[0] - q[0];
    const dy = n[1] - q[1];
    const t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(q[0] + t * dx - p[0], q[1] + t * dy - p[1]) < r) return true;
  }
  return false;
}

// ---------- moving, turning and sizing things ----------

export type Pose = { x: number; y: number; w: number; rot: number };
const SNAPS = [-180, -90, 0, 90, 180];
/** A gentle snap to straight (within 3°), and the angle kept within -180..180. */
export function snapAngle(rot: number): number {
  let a = ((((rot + 180) % 360) + 360) % 360) - 180;
  for (const s of SNAPS) if (Math.abs(a - s) < 3) a = s;
  return Math.round(a * 10) / 10;
}
/** Keep a thing a sensible size, and its centre on the page, or within `span` (on a two-page
 *  spread, over the facing page too: `reachSpan`; never past the server's -1000..2000). */
export function clampPose(kind: Item['kind'], p: Pose, span: Span = PAGE): Pose {
  const s = SIZES[kind];
  const lo = Math.max(LIMITS.itemMinX, span[0]);
  const hi = Math.min(LIMITS.itemMaxX, span[1]);
  return { x: r1(Math.max(lo, Math.min(hi, p.x))), y: r1(Math.max(0, Math.min(LIMITS.maxY, p.y))), w: r1(Math.max(s.min, Math.min(s.max, p.w))), rot: snapAngle(p.rot) };
}
/** What shows of a page, in its own units: `top`..`bottom` (the scroll to the foot of what is on screen). */
export type Window = { top: number; bottom: number };
/**
 * Nudge a thing back so it lies wholly on the page where the layer clips it: the top, the foot of
 * what shows and the outer edge (`side`: the page's side; `facing`: whether a page lies against its
 * gutter, which lets things hang over it, so that side is left alone; with one page the gutter side
 * clips too). `h`: the thing's height before it is turned. It moves as little as it can, and a
 * thing too big for the room keeps its top-left in.
 */
export function tuckIn(it: Pose, h: number, side: Side, facing: boolean, win: Window): Pose {
  const a = (it.rot * Math.PI) / 180;
  const hx = (Math.abs(it.w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2;
  const hy = (Math.abs(it.w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
  const fit = (v: number, lo: number, hi: number) => (lo > hi ? lo : Math.max(lo, Math.min(hi, v)));
  const lo = facing && side === 'r' ? -Infinity : hx;
  const hi = facing && side === 'l' ? Infinity : UNITS - hx;
  return { ...it, x: r1(fit(it.x, lo, hi)), y: r1(fit(it.y, win.top + hy, win.bottom - hy)) };
}
/** Two fingers: the thing moves with their midpoint, grows as they spread and turns as they twist.
 *  `a1`, `a2`: where the fingers started; `b1`, `b2`: where they are now (all in page units). */
export function twoFinger(start: Pose, a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pose {
  const ma: Pt = [(a1[0] + a2[0]) / 2, (a1[1] + a2[1]) / 2];
  const mb: Pt = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
  const k = Math.hypot(b2[0] - b1[0], b2[1] - b1[1]) / (Math.hypot(a2[0] - a1[0], a2[1] - a1[1]) || 1);
  const turn = Math.atan2(b2[1] - b1[1], b2[0] - b1[0]) - Math.atan2(a2[1] - a1[1], a2[0] - a1[0]);
  const vx = start.x - ma[0];
  const vy = start.y - ma[1];
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return { x: mb[0] + k * (vx * c - vy * s), y: mb[1] + k * (vx * s + vy * c), w: start.w * k, rot: start.rot + (turn * 180) / Math.PI };
}
/** The round handle: dragging it away from the centre grows the thing, round it turns it. */
export function handleTurn(start: Pose, from: Pt, to: Pt): Pose {
  const d0 = Math.hypot(from[0] - start.x, from[1] - start.y) || 1;
  const d = Math.hypot(to[0] - start.x, to[1] - start.y);
  const a0 = Math.atan2(from[1] - start.y, from[0] - start.x);
  const a = Math.atan2(to[1] - start.y, to[0] - start.x);
  return { ...start, w: (start.w * d) / d0, rot: start.rot + ((a - a0) * 180) / Math.PI };
}
/** Whether a point is on a thing of the given height (page units), taking its turn into account. */
export function onItem(it: Pose, h: number, p: Pt, slack = 0): boolean {
  const a = (-it.rot * Math.PI) / 180;
  const dx = p[0] - it.x;
  const dy = p[1] - it.y;
  const lx = dx * Math.cos(a) - dy * Math.sin(a);
  const ly = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(lx) <= it.w / 2 + slack && Math.abs(ly) <= h / 2 + slack;
}
// ---------- across the gutter: two pages side by side ----------
// A thing belongs to one page, the one its centre is over, and may hang over the gutter onto the
// facing page; a stroke is split where it crosses, one stroke a page. Each page has its own units
// (x 0..1000 across it, y from the top of its content, which may have scrolled), so going over to
// the facing page shifts x by a page width and y by the difference in their scrolls.

export type Side = 'l' | 'r';
export type Span = readonly [number, number];
const PAGE: Span = [0, UNITS];
/** Where x may go on a page of this side: the page, and the facing page too when there is one. */
export const reachSpan = (side: Side, facing: boolean): Span => (!facing ? PAGE : side === 'r' ? [-UNITS, UNITS] : [0, 2 * UNITS]);
/** The gutter, in the page's own x. */
const gutterX = (side: Side) => (side === 'r' ? 0 : UNITS);
/** Whether x (in the page's own units) lies over the facing page. */
export const overFacing = (x: number, side: Side) => (side === 'r' ? x < 0 : x > UNITS);
/** A point of a page of this side, in the facing page's units. `from`, `to`: the two pages' scrolls. */
export function toFacing(p: Pt, side: Side, from = 0, to = 0): Pt {
  const at: Pt = [p[0] + (side === 'r' ? UNITS : -UNITS), p[1] - from + to];
  if (p[2] !== undefined) at[2] = p[2];
  return at;
}
/** A thing whose centre is over the facing page, moved over to it (its pose in that page's units). */
export function rehome<T extends { x: number; y: number }>(it: T, side: Side, from = 0, to = 0): T {
  const [x, y] = toFacing([it.x, it.y], side, from, to);
  return { ...it, x: r1(x), y: r1(Math.max(0, Math.min(LIMITS.maxY, y))) };
}

/**
 * A stroke drawn on a page of this side (its points may pass the gutter, onto the facing page),
 * split where it crosses into one stroke per stretch: those on its own page, and those on the
 * facing page in that page's units. The point where it crosses ends one stretch and starts the
 * next, so the two meet at the gutter. The first stretch keeps the stroke's id; `newId` names the rest.
 */
export function splitStroke(st: Stroke, side: Side, newId: () => string, from = 0, to = 0): { own: Stroke[]; facing: Stroke[] } {
  const g = gutterX(side);
  const own: Stroke[] = [];
  const facing: Stroke[] = [];
  let part: Pt[] = [];
  let over = false;
  let first = true;
  const finish = () => {
    if (!part.length) return;
    const pts = over ? part.map((p) => toFacing(p, side, from, to)).map((p): Pt => [r1(p[0]), r1(Math.max(0, Math.min(LIMITS.maxY, p[1]))), ...p.slice(2)] as Pt) : part;
    (over ? facing : own).push({ ...st, id: first ? st.id : newId(), pts });
    first = false;
  };
  st.pts.forEach((p, i) => {
    const o = overFacing(p[0], side);
    if (i === 0) over = o;
    else if (o !== over) {
      const q = st.pts[i - 1];
      const t = (g - q[0]) / (p[0] - q[0]);
      const cross: Pt = [g, r1(q[1] + t * (p[1] - q[1]))];
      if (p[2] !== undefined && q[2] !== undefined) cross[2] = r2(q[2] + t * (p[2] - q[2]));
      part.push(cross);
      finish();
      part = [cross];
      over = o;
    }
    part.push(p);
  });
  finish();
  return { own, facing };
}

/** A thing moved from one page to the other in one change (both pages are saved). */
export type Move = { item: Item; from: string; to: string };
/**
 * A page saved elsewhere since (a 409) comes back as the server has it; mend it so a move from or
 * to it still holds: the thing is put on the page it went to, and taken off the page it left.
 * True when it changed the layer (it then has to be saved again).
 */
export function mendMoves(l: Layer, key: string, moves: Move[]): boolean {
  let changed = false;
  for (const m of moves) {
    if (m.to === key && !l.items.some((i) => i.id === m.item.id)) {
      l.items.push({ ...m.item, z: topZ(l.items) + 1 });
      changed = true;
    } else if (m.from === key && l.items.some((i) => i.id === m.item.id)) {
      l.items = l.items.filter((i) => i.id !== m.item.id);
      changed = true;
    }
  }
  return changed;
}

/** The things in drawing order: by z, then as listed. */
export const stacked = (items: Item[]) => items.map((it, i) => ({ it, i })).sort((a, b) => (a.it.z ?? 0) - (b.it.z ?? 0) || a.i - b.i).map((x) => x.it);
export const topZ = (items: Item[]) => items.reduce((m, it) => Math.max(m, it.z ?? 0), 0);

/** A small random tilt, so things look put down by hand. */
export const tilt = (n: number) => Math.round((Math.random() * 2 * n - n) * 10) / 10;

/** The notebook's pictures, for the pocket: each once, newest first. */
export function clippings(layers: Iterable<Layer>): string[] {
  const seen = new Map<string, string>();
  for (const l of layers) for (const it of l.items) if (it.kind === 'img' && it.src && (seen.get(it.src) ?? '') < it.id) seen.set(it.src, it.id);
  return [...seen].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).map(([src]) => src);
}

// ---------- pictures: shrunk in the browser before they are kept ----------

export const IMG_SIDE = 1600;
export const IMG_QUALITY = 0.8;
/** A picture's data: address, in characters (the server's limit for one photo). */
export const IMG_CHARS = LIMITS.photoChars;
/** The size to draw a picture at: its long side at most `max`. */
export function fitSide(w: number, h: number, max = IMG_SIDE): { w: number; h: number } {
  const s = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}
/** The tries, in order, until a picture is small enough: lower quality first, then smaller. */
export function shrinkTries(w: number, h: number): { w: number; h: number; q: number }[] {
  const out: { w: number; h: number; q: number }[] = [];
  let side = Math.max(...Object.values(fitSide(w, h)));
  out.push({ ...fitSide(w, h, side), q: IMG_QUALITY }, { ...fitSide(w, h, side), q: 0.65 });
  while (side > 240) {
    side = Math.round(side * 0.75);
    out.push({ ...fitSide(w, h, side), q: 0.65 });
  }
  return out;
}
/** Why a thing cannot go on this page (the server's limits), or null when it can. */
export function roomFor(l: Layer, it: { kind: Item['kind']; src?: string }): string | null {
  if (l.items.length >= LIMITS.items) return `A page holds at most ${LIMITS.items} sticky notes and pictures.`;
  if (it.kind !== 'img') return null;
  if (l.items.filter((i) => i.kind === 'img').length >= LIMITS.photos) return `A page holds at most ${LIMITS.photos} pictures.`;
  if (layerBytes(l) + (it.src?.length ?? 0) + 200 > LIMITS.layerBytes) return 'This page is full: put the picture on another page.';
  return null;
}
/** About how big a layer is when kept (pictures are most of it). */
export const layerBytes = (l: Layer) => JSON.stringify(l).length;
