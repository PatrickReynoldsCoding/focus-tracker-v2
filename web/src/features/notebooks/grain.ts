// The pencil's grain (D108): an SVG pattern of specks for each colour, fixed to the page as paper's
// own tooth is, so lines crossing each other share it. The patterns live in one hidden <svg>, made as
// colours are first used: a page full of pencil costs no more to draw than one of ink.
import { inkCss } from './pens';

const SVG = 'http://www.w3.org/2000/svg';
/** A speck's side, and specks along the tile's side (page units). */
const SPECK = 1.3;
const ACROSS = 48;
/** How much of the paper takes the pencil. */
const TAKES = 0.7;
/** How dark it is between the specks, so a thin line does not break up. */
const BETWEEN = '0.45';

let specks = '';
/** The same specks every time. */
function tile(): string {
  if (specks) return specks;
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < ACROSS; y++)
    for (let x = 0; x < ACROSS; x++) if (next() < TAKES) specks += `M${(x * SPECK).toFixed(1)} ${(y * SPECK).toFixed(1)}h1.4v1.4h-1.4z`;
  return specks;
}

let defs: SVGSVGElement | null = null;
const made = new Set<string>();

/** A pencil's paint in this colour, for `fill` or `stroke`. */
export function grain(c: string): string {
  const id = `nb-grain-${c.replace('#', '')}`;
  if (!made.has(id)) {
    if (!defs) {
      defs = document.createElementNS(SVG, 'svg');
      defs.setAttribute('aria-hidden', 'true');
      defs.style.cssText = 'position: absolute; width: 0; height: 0; pointer-events: none';
      document.body.append(defs);
    }
    const side = String(SPECK * ACROSS);
    const pattern = document.createElementNS(SVG, 'pattern');
    for (const [k, v] of Object.entries({ id, width: side, height: side, patternUnits: 'userSpaceOnUse' })) pattern.setAttribute(k, v);
    for (const [d, dark] of [[`M0 0h${side}v${side}h-${side}z`, BETWEEN], [tile(), '1']]) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', d);
      path.style.fill = inkCss(c);
      path.style.fillOpacity = dark;
      pattern.append(path);
    }
    defs.append(pattern);
    made.add(id);
  }
  return `url(#${id})`;
}

/** What a stroke of this kind is painted with. */
export const paintOf = (kind: string, c: string) => (kind === 'pencil' ? grain(c) : inkCss(c));
