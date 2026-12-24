// The stroke being drawn (D104, D109). A pen's and a marker's go on a canvas over the book, which
// costs the browser far less than drawing the page again; a pencil's and a highlighter's, which mix
// with what lies under them, go straight in the page. Either way the line runs on a little to where
// the pen is about to be (`guess`), until the next move puts it right.
//
// Not `desynchronized`: measured on the owner's laptop it was 4 ms slower (scripts/ui/notebook-lag.mjs).
import { pathD, pressedD, pressedWidth } from './ink';
import { isPressed, UNITS, type Pt, type Stroke } from './layer-model';
import { paintOf } from './grain';

const SVG = 'http://www.w3.org/2000/svg';
/** Points in each piece of a long line that is drawn once and then left alone. */
const PIECE = 40;
/** A guess not made good by now (ms) is taken back: the pen has stopped. */
const GUESS_LASTS = 40;

export interface LiveStroke {
  readonly stroke: Stroke;
  /** Draw what is new, and on to where the pen is likely to be. */
  draw(guess?: Pt[]): void;
  remove(): void;
  /** Take it away once the kept stroke is on the page, so nothing blinks. */
  handOver(): void;
}

/** `page`: the page's empty <svg> for live ink. */
export function liveStroke(stroke: Stroke, page: SVGSVGElement | null): LiveStroke {
  const canvas = page?.closest('.nb-scene')?.querySelector<HTMLCanvasElement>('.nb-live-canvas');
  const sheet = stroke.kind === 'pen' && page && canvas ? sheetOf(canvas) : null;
  return sheet ? new CanvasStroke(stroke, page!, sheet) : new PageStroke(stroke, page);
}

const shape = (s: Stroke, pts: Pt[], from: number, to: number) => (isPressed(s) ? pressedD(pts, s.w, from, to) : pathD(pts, from, to));
const twoFrames = (then: () => void) => requestAnimationFrame(() => requestAnimationFrame(then));

// ---------- on the canvas ----------

/** An upright box in the canvas's own pixels: left, top, right, bottom. */
type Box = [number, number, number, number];
const around = (a: Box | null, b: Box | null): Box | null => (a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : (a ?? b));

/** The canvas and the strokes on it: the one being drawn, and any just finished. */
class Sheet {
  readonly strokes = new Set<CanvasStroke>();
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly g: CanvasRenderingContext2D,
  ) {}
  /** As many pixels as the screen has there. Changing its size wipes a canvas, so only between strokes. */
  fit() {
    if (this.strokes.size) return;
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight].map((n) => Math.round(n * devicePixelRatio));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }
  /** Page units to the canvas's pixels, whatever the zoom and turn of the book. */
  mapFrom(page: SVGSVGElement): DOMMatrix {
    const box = this.canvas.getBoundingClientRect();
    const k = this.canvas.width / (box.width || 1);
    return new DOMMatrix().scale(k).translate(-box.left, -box.top).multiply(page.getScreenCTM() ?? new DOMMatrix());
  }
  /** Draw one part of the canvas again. */
  paint(box: Box | null) {
    if (!box) return;
    const { g } = this;
    const [x, y] = [Math.floor(box[0]), Math.floor(box[1])];
    g.save();
    g.beginPath();
    g.rect(x, y, Math.ceil(box[2]) - x, Math.ceil(box[3]) - y);
    g.clip();
    g.clearRect(x, y, Math.ceil(box[2]) - x, Math.ceil(box[3]) - y);
    for (const s of this.strokes) s.paint(g);
    g.restore();
  }
  put(s: CanvasStroke, on: boolean) {
    if (on) this.strokes.add(s);
    else this.strokes.delete(s);
    this.canvas.dataset.strokes = String(this.strokes.size);
  }
}

const sheets = new WeakMap<HTMLCanvasElement, Sheet | null>();
function sheetOf(canvas: HTMLCanvasElement): Sheet | null {
  let sheet = sheets.get(canvas);
  if (sheet === undefined) {
    const g = canvas.getContext('2d');
    sheets.set(canvas, (sheet = g && new Sheet(canvas, g)));
  }
  sheet?.fit();
  return sheet;
}

class CanvasStroke implements LiveStroke {
  private done: Path2D[] = [];
  private from = 0;
  private end = new Path2D();
  /** Where the end was last drawn: it is wiped before it is drawn again. */
  private was: Box | null = null;
  private all: Box | null = null;
  private map = new DOMMatrix();
  private paper = new Path2D();
  private color: string;
  private timer = 0;

  constructor(
    readonly stroke: Stroke,
    private page: SVGSVGElement,
    private sheet: Sheet,
  ) {
    // A canvas needs the colour itself, not the theme's name for it.
    page.style.color = paintOf(stroke.kind, stroke.c);
    this.color = getComputedStyle(page).color;
    page.style.color = '';
    sheet.put(this, true);
    this.draw();
  }
  draw(guess: Pt[] = []) {
    clearTimeout(this.timer);
    this.follow();
    const { stroke } = this;
    // The last pieces bend with the point after them, so from a little before.
    const at = Math.max(0, this.from - 2);
    while (stroke.pts.length - this.from > PIECE + 2) {
      this.done.push(new Path2D(shape(stroke, stroke.pts, this.from, this.from + PIECE)));
      this.from += PIECE;
    }
    const pts = guess.length ? [...stroke.pts, ...guess] : stroke.pts;
    this.end = new Path2D(shape(stroke, pts, this.from, pts.length - 1));
    const box = this.boxOf(pts.slice(at));
    this.sheet.paint(around(this.was, box));
    this.was = box;
    this.all = around(this.all, box);
    if (guess.length) this.timer = window.setTimeout(() => this.draw(), GUESS_LASTS);
  }
  /** Where the page is now: the wheel can still zoom or roll it under the pen. */
  private follow() {
    const map = this.sheet.mapFrom(this.page);
    if (this.all && String(map) === String(this.map)) return;
    this.map = map;
    // No ink past the page's top and foot; sideways it may cross to the facing page.
    const layer = this.page.closest<HTMLElement>('.nb-layer')!;
    this.paper = new Path2D();
    this.paper.rect(-UNITS, Number(layer.style.getPropertyValue('--sy')) || 0, 3 * UNITS, (layer.offsetHeight / (layer.offsetWidth || 1)) * UNITS);
    const old = this.all;
    this.all = old && this.boxOf(this.stroke.pts);
    this.sheet.paint(around(old, this.all));
  }
  /** The box round points, with room for the line's width. */
  private boxOf(pts: Pt[]): Box {
    const { a, b, c, d, e, f } = this.map;
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    let wide = this.stroke.w;
    for (const [x, y, p] of pts) {
      const [px, py] = [a * x + c * y + e, b * x + d * y + f];
      box[0] = Math.min(box[0], px);
      box[1] = Math.min(box[1], py);
      box[2] = Math.max(box[2], px);
      box[3] = Math.max(box[3], py);
      if (p !== undefined) wide = Math.max(wide, pressedWidth(this.stroke.w, p));
    }
    // A curve bows out a little past its points.
    const room = wide * Math.hypot(a, b) + 0.2 * Math.max(box[2] - box[0], box[3] - box[1]) + 2;
    return [box[0] - room, box[1] - room, box[2] + room, box[3] + room];
  }
  paint(g: CanvasRenderingContext2D) {
    g.save();
    g.setTransform(this.map);
    g.clip(this.paper);
    g.fillStyle = g.strokeStyle = this.color;
    g.lineWidth = this.stroke.w;
    g.lineCap = g.lineJoin = 'round';
    for (const path of [...this.done, this.end]) {
      if (isPressed(this.stroke)) g.fill(path);
      else g.stroke(path);
    }
    g.restore();
  }
  remove() {
    clearTimeout(this.timer);
    this.sheet.put(this, false);
    this.sheet.paint(this.all);
  }
  handOver() {
    this.draw();
    twoFrames(() => this.remove());
  }
}

// ---------- in the page ----------

class PageStroke implements LiveStroke {
  private line = document.createElementNS(SVG, 'path');
  private timer = 0;

  constructor(
    readonly stroke: Stroke,
    page: SVGSVGElement | null,
  ) {
    this.line.setAttribute('class', isPressed(stroke) ? `${stroke.kind} pressed` : stroke.kind);
    this.line.style.setProperty('--c', paintOf(stroke.kind, stroke.c));
    this.line.setAttribute('stroke-width', String(stroke.w));
    page?.append(this.line);
    this.draw();
  }
  draw(guess: Pt[] = []) {
    clearTimeout(this.timer);
    const pts = [...this.stroke.pts, ...guess];
    this.line.setAttribute('d', shape(this.stroke, pts, 0, pts.length - 1));
    if (guess.length) this.timer = window.setTimeout(() => this.draw(), GUESS_LASTS);
  }
  remove() {
    clearTimeout(this.timer);
    this.line.remove();
  }
  handOver() {
    this.draw();
    twoFrames(() => this.remove());
  }
}
