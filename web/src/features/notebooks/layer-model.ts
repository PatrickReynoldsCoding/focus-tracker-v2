// A page's layer (D79, step 4): ink, sticky notes and photos on a notebook page, kept by the server
// per page (`/api/layers/<type>/<fileId>`). Pure helpers only (tested in test/notebook-layers.test.ts).
//
// Units: x runs 0..1000 across the page's width; y is in the same units from the top of the page's
// content, so 1000 is one page width down. y can pass the foot of the page: a long page will
// scroll, and the layer moves with its content (`scrollY`, in the same units).

export type Ink = 'ink' | 'black' | 'red' | 'green' | 'yellow' | 'pink' | 'mint';
export type Pt = [number, number];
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
export const PENS: Ink[] = ['ink', 'black', 'red', 'green'];
export const HIGHLIGHTS: Ink[] = ['yellow', 'pink', 'mint'];
export const STICKIES: StickyColor[] = ['yellow', 'pink', 'mint', 'blue'];
export const PEN_W = 4.5;
export const HL_W = 30;
/** How close (beyond a stroke's half width) the eraser has to come. */
export const ERASE_REACH = 14;
/** The pages that can be made from a notebook's New page (no links in a notebook). */
export const PAGE_KINDS = ['note', 'list', 'todo', 'whiteboard'] as const;
/** What the server keeps on one page (src/modules/page-layers.ts); more is refused. */
export const LIMITS = { maxY: 20_000, strokes: 3000, points: 2000, items: 60, photos: 12, photoChars: 400 * 1024, layerBytes: 1_800_000 } as const;

const INKS = new Set<string>([...PENS, ...HIGHLIGHTS]);
const SIZES = { img: { min: 150, max: 1100, start: 550 }, sticky: { min: 120, max: 800, start: 360 } } as const;
export const startWidth = (kind: Item['kind']) => SIZES[kind].start;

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

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
/** A layer from the server, checked: anything it cannot draw is dropped. */
export function normalize(raw: unknown): Layer {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { strokes?: unknown; items?: unknown };
  const strokes: Stroke[] = [];
  for (const s of Array.isArray(o.strokes) ? o.strokes : []) {
    if (!s || typeof s !== 'object' || !Array.isArray(s.pts)) continue;
    const pts = (s.pts as unknown[]).filter((p): p is Pt => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [p[0], p[1]] as Pt);
    if (!pts.length) continue;
    const kind = s.kind === 'hl' ? 'hl' : 'pen';
    strokes.push({ id: String(s.id ?? itemId()), kind, c: INKS.has(s.c) ? s.c : kind === 'hl' ? 'yellow' : 'ink', w: num(s.w, kind === 'hl' ? HL_W : PEN_W), pts });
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
/** Add a point to a stroke being drawn, unless it is too close to the last one to matter. */
export function addPoint(pts: Pt[], p: Pt, min = 2.5): boolean {
  const q = pts[pts.length - 1];
  if (q && Math.hypot(p[0] - q[0], p[1] - q[1]) < min) return false;
  pts.push([r1(Math.max(0, Math.min(UNITS, p[0]))), r1(Math.max(0, Math.min(LIMITS.maxY, p[1])))]);
  return true;
}
/** A highlighter keeps close to the line it started on (a quarter of the way to the pointer). */
export const steadyHighlight = (first: Pt, p: Pt): Pt => [p[0], first[1] + (p[1] - first[1]) * 0.25];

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
/** Keep a thing a sensible size, and its centre on the page. */
export function clampPose(kind: Item['kind'], p: Pose): Pose {
  const s = SIZES[kind];
  return { x: r1(Math.max(0, Math.min(UNITS, p.x))), y: r1(Math.max(0, Math.min(LIMITS.maxY, p.y))), w: r1(Math.max(s.min, Math.min(s.max, p.w))), rot: snapAngle(p.rot) };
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
