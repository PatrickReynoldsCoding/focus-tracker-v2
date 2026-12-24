// The drawing tray's four pens and the colour bar's palettes. Pure helpers only, no DOM
// (tested in test/notebook-pens.test.ts).

/** pen: width follows pressure; pencil: so does its, with paper's grain; marker: one even width; hl: see-through highlighter. */
export type PenKind = 'pen' | 'pencil' | 'marker' | 'hl';
/** `c` is a named ink or '#rrggbb' in lower case. */
export type Pen = { kind: PenKind; c: string; w: number };
export type Palette = { id: string; name: string; colors: string[] };
export type PenBox = {
  v: 1;
  pens: [Pen, Pen, Pen, Pen];
  /** The colours in the colour bar now. */
  bar: string[];
  /** The palette they came from; '' once a colour was changed. */
  barName: string;
  /** The owner's own palettes. */
  saved: Palette[];
};

export const NAMED_HEX: Record<string, string> = { ink: '#1f3a7a', black: '#222222', red: '#b3261e', green: '#2e6b3a', yellow: '#f5d33f', pink: '#f59ab5', mint: '#9fe07f' };
export const COLOR_NAMES: Record<string, string> = { ink: 'Blue ink', black: 'Black ink', red: 'Red ink', green: 'Green ink', yellow: 'Yellow', pink: 'Pink', mint: 'Green' };
export const WIDTHS: Record<PenKind, { min: number; max: number }> = { pen: { min: 1.5, max: 14 }, pencil: { min: 1.5, max: 20 }, marker: { min: 3, max: 30 }, hl: { min: 12, max: 60 } };
export const KIND_W: Record<PenKind, number> = { pen: 4.5, pencil: 5, marker: 9, hl: 30 };
export const MAX_SAVED = 30;
export const MAX_COLORS = 10;
export const MAX_NAME = 40;

const builtIn = (name: string, colors: string): Palette => ({ id: name.toLowerCase(), name, colors: colors.split(' ').map((c) => (NAMED_HEX[c] ? c : `#${c}`)) });
/** The notebook's inks, then Shutterstock's "10 Gorgeous Color Schemes for Websites". */
export const PALETTES: Palette[] = [
  builtIn('Notebook', 'ink black red green yellow pink mint'),
  builtIn('Scholar', '333d51 d3ac2b cbd0d8 f4f3ea'),
  builtIn('Harbor', '354649 6c7a89 a3c6c4 e0e7e9'),
  builtIn('Gecko', '9f4298 cfdb31 d1afd3 e6e7e8'),
  builtIn('Brisk', '4c4556 872642 f6c026 a0d3f9'),
  builtIn('Pebble', '433e49 928490 dbc1ad f3e8eb'),
  builtIn('Harvest', '8e7c68 ed7458 ffdc9f ddc9bc'),
  builtIn('Uncorked', '7f056e c09247 cab387 f2ebe0'),
  builtIn('Scuba', '0c4a60 ef6c33 abdff1 e1dddb'),
  builtIn('Mauve', '934a5f 57648c c2b4d6 e5e5e5'),
];

export const DEFAULT_BOX: PenBox = {
  v: 1,
  pens: [
    { kind: 'pen', c: 'ink', w: 4.5 },
    { kind: 'hl', c: 'yellow', w: 30 },
    { kind: 'marker', c: 'red', w: 9 },
    // Last, so the three pens kept before there was a pencil (D108) stay as they were.
    { kind: 'pencil', c: 'black', w: 5 },
  ],
  bar: [...PALETTES[0].colors],
  barName: PALETTES[0].name,
  saved: [],
};

// ---------- colours ----------

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const isNamed = (v: unknown): boolean => typeof v === 'string' && Object.hasOwn(NAMED_HEX, v);
/** A colour as it is kept (a named ink, or lower-case hex), or null. */
const colorOf = (v: unknown): string | null => (isNamed(v) ? (v as string) : isHex(v) ? v.toLowerCase() : null);
export const toHex = (c: string): string => (isNamed(c) ? NAMED_HEX[c] : c.toLowerCase());
/** For a style: a named ink follows the theme's token, hex is as it is. */
export const inkCss = (c: string): string => (isNamed(c) ? `var(--nb-c-${c})` : c);
export const colorName = (c: string): string => (isNamed(c) ? COLOR_NAMES[c] : c);

/** h 0..360, s and v 0..1. */
export function hsvToHex(h: number, s: number, v: number): string {
  const part = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 60) % 6;
    const x = v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(x * 255).toString(16).padStart(2, '0');
  };
  return `#${part(5)}${part(3)}${part(1)}`;
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v ? d / v : 0, v };
}

// The pen wheel's triangle (D107), in a circle of radius 1 about 0,0 with y going down: the pure
// colour at the left, white at the top right, black at the bottom right.
const HALF = Math.sqrt(3) / 2;
const CORNERS = [[-1, 0], [0.5, -HALF], [0.5, HALF]] as const;

/** How much of the pure colour, white and black is at a point (each 0..1 inside the triangle). */
export function mixAt(x: number, y: number): [number, number, number] {
  const pure = (0.5 - x) / 1.5;
  const white = (1 - pure - y / HALF) / 2;
  return [pure, white, 1 - pure - white];
}

/** The strength and brightness at a point; outside the triangle, those of the nearest point in it. */
export function triangleAt(x: number, y: number): { s: number; v: number } {
  let mix = mixAt(x, y);
  if (mix.some((m) => m < 0)) {
    let best = Infinity;
    CORNERS.forEach(([ax, ay], i) => {
      const [bx, by] = CORNERS[(i + 1) % 3];
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / 3));
      const [px, py] = [ax + t * (bx - ax), ay + t * (by - ay)];
      const far = Math.hypot(x - px, y - py);
      if (far < best) [best, mix] = [far, mixAt(px, py)];
    });
  }
  const [pure, white] = mix.map((m) => Math.min(1, Math.max(0, m)));
  const v = Math.min(1, pure + white);
  return { s: v > 0 ? Math.min(1, pure / v) : 0, v };
}
export const trianglePoint = (s: number, v: number): [number, number] => [0.5 - 1.5 * s * v, HALF * (1 - v - v * (1 - s))];

// ---------- reading what was kept ----------

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const clampW = (kind: PenKind, w: unknown): number => (typeof w === 'number' && Number.isFinite(w) ? Math.min(WIDTHS[kind].max, Math.max(WIDTHS[kind].min, w)) : KIND_W[kind]);
const isKind = (v: unknown): v is PenKind => v === 'pen' || v === 'pencil' || v === 'marker' || v === 'hl';
const colorsOf = (v: unknown): string[] | null => {
  const out = arr(v)
    .map(colorOf)
    .filter((c): c is string => c !== null)
    .slice(0, MAX_COLORS);
  return out.length < 2 ? null : out;
};
const cleanName = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, MAX_NAME).trim() : '');

/** Anything at all to a good box: bad parts fall back to the defaults. */
export function parseBox(raw: unknown): PenBox {
  const r = obj(raw);
  const pens = DEFAULT_BOX.pens.map((d, i): Pen => {
    const p = obj(arr(r.pens)[i]);
    const kind = isKind(p.kind) ? p.kind : d.kind;
    return { kind, c: colorOf(p.c) ?? d.c, w: clampW(kind, p.w ?? (kind === d.kind ? d.w : undefined)) };
  }) as PenBox['pens'];
  const bar = colorsOf(r.bar);
  const saved: Palette[] = [];
  for (const item of arr(r.saved)) {
    const p = obj(item);
    const name = cleanName(p.name);
    const colors = colorsOf(p.colors);
    if (typeof p.id === 'string' && p.id && name && colors && saved.length < MAX_SAVED) saved.push({ id: p.id, name, colors });
  }
  return { v: 1, pens, bar: bar ?? [...DEFAULT_BOX.bar], barName: bar ? cleanName(r.barName) : DEFAULT_BOX.barName, saved };
}

// ---------- changes (each returns a new box) ----------

/** Changing the kind gives that kind's own width, unless one is given. */
export function setPen(box: PenBox, i: number, patch: Partial<Pen>): PenBox {
  const pens = box.pens.map((p, n): Pen => {
    if (n !== i) return p;
    const kind = patch.kind ?? p.kind;
    const w = patch.w ?? (kind === p.kind ? p.w : KIND_W[kind]);
    return { kind, c: colorOf(patch.c) ?? p.c, w: clampW(kind, w) };
  }) as PenBox['pens'];
  return { ...box, pens };
}

export const usePalette = (box: PenBox, palette: Palette): PenBox => ({ ...box, bar: [...palette.colors], barName: palette.name });

export function setBarColor(box: PenBox, i: number, color: string): PenBox {
  const c = colorOf(color);
  if (!c || i < 0 || i >= box.bar.length) return box;
  return { ...box, bar: box.bar.map((old, n) => (n === i ? c : old)), barName: '' };
}

/** Keep the bar's colours under a name. The same name (any case) replaces that palette.
 *  No name, or a new one past the limit: the box as it was. */
export function savePalette(box: PenBox, name: string, id: string): PenBox {
  const n = cleanName(name);
  if (!n) return box;
  const at = box.saved.findIndex((p) => p.name.toLowerCase() === n.toLowerCase());
  if (at < 0 && box.saved.length >= MAX_SAVED) return box;
  const palette = { id: at < 0 ? id : box.saved[at].id, name: n, colors: [...box.bar] };
  const saved = at < 0 ? [...box.saved, palette] : box.saved.map((p, i) => (i === at ? palette : p));
  return { ...box, saved, barName: n };
}

export function removePalette(box: PenBox, id: string): PenBox {
  const gone = box.saved.find((p) => p.id === id);
  if (!gone) return box;
  return { ...box, saved: box.saved.filter((p) => p !== gone), barName: box.barName === gone.name ? '' : box.barName };
}
