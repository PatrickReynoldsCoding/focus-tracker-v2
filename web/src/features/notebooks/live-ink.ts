// The stroke being drawn (D104), straight in the page. Only its newest end is drawn again as the pen
// moves; the rest is left as it is, so a long stroke stays as quick as a short one.
import { pathD, pressedD } from './ink';
import { isPressed, type Stroke } from './layer-model';
import { paintOf } from './grain';

const SVG = 'http://www.w3.org/2000/svg';
/** Points in each piece that is left alone. */
const PIECE = 40;

export class LiveStroke {
  private g = document.createElementNS(SVG, 'g');
  private end: SVGPathElement;
  private from = 0;

  constructor(readonly stroke: Stroke, into: Element | null) {
    this.end = this.path();
    into?.append(this.g);
    this.draw();
  }
  private path() {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('class', isPressed(this.stroke) ? `${this.stroke.kind} pressed` : this.stroke.kind);
    p.style.setProperty('--c', paintOf(this.stroke.kind, this.stroke.c));
    p.setAttribute('stroke-width', String(this.stroke.w));
    this.g.append(p);
    return p;
  }
  private shape(to: number) {
    const { pts, w } = this.stroke;
    return isPressed(this.stroke) ? pressedD(pts, w, this.from, to) : pathD(pts, this.from, to);
  }
  draw() {
    const { pts, kind } = this.stroke;
    // A highlighter and a pencil are see-through: pieces would show where they meet, so they stay in one.
    while (kind === 'pen' && pts.length - this.from > PIECE + 2) {
      this.end.setAttribute('d', this.shape(this.from + PIECE));
      this.from += PIECE;
      this.end = this.path();
    }
    this.end.setAttribute('d', this.shape(pts.length - 1));
  }
  remove() {
    this.g.remove();
  }
  /** Take it away once the kept stroke is on the page, so nothing blinks. */
  handOver() {
    requestAnimationFrame(() => requestAnimationFrame(() => this.remove()));
  }
}
