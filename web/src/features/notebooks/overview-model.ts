// The All pages screen's order and drop maths. Pure (test/notebook-overview.test.ts). The order is
// the server's: a key "<type>:<id>" for each page and a marker "section:<id>" where each divider lies.

type PageRef = { type: string; id: string };
type SectionRef = { id: string; first: number };

const MARK = 'section:';
const keyOf = (p: PageRef) => `${p.type}:${p.id}`;

/** Every page key and section marker in book order: a divider goes before the page at its `first`,
 *  empty sections at the end go last. */
export function bookOrder(pages: PageRef[], sections: SectionRef[]): string[] {
  const out: string[] = [];
  let si = 0;
  const dividers = (i: number) => {
    while (si < sections.length && sections[si].first <= i) out.push(MARK + sections[si++].id);
  };
  pages.forEach((p, i) => (dividers(i), out.push(keyOf(p))));
  dividers(Infinity);
  return out;
}

/** Where moved pages go: before or after a page or marker (after a marker: first in that section). */
export type Target = { before: string } | { after: string } | 'end';

/** The order with `keys` moved to `to`, keeping the order they had. The same array when nothing
 *  changes (also when the target is one of the moved keys). */
export function moveKeys(order: string[], keys: Iterable<string>, to: Target): string[] {
  const set = new Set(keys);
  const moving = order.filter((k) => set.has(k));
  const rest = order.filter((k) => !set.has(k));
  let at = rest.length;
  if (to !== 'end') {
    const i = rest.indexOf('before' in to ? to.before : to.after);
    if (i < 0) return order;
    at = 'before' in to ? i : i + 1;
  }
  const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  return next.every((k, i) => k === order[i]) ? order : next;
}

/** One place back (-1) or on (1), past a page or a divider. */
export function step(order: string[], key: string, dir: -1 | 1): string[] {
  const i = order.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export type Entry<P, S> = { kind: 'section'; key: string; section: S; count: number } | { kind: 'page'; key: string; file: P; num: number };

/** The rows to draw, pages numbered. Unknown keys are ignored; pages and then dividers missing
 *  from the order come last. */
export function entriesOf<P extends PageRef, S extends SectionRef>(order: string[], pages: P[], sections: S[]): Entry<P, S>[] {
  const files = new Map(pages.map((p) => [keyOf(p), p]));
  const marks = new Map(sections.map((s) => [MARK + s.id, s]));
  const out: Entry<P, S>[] = [];
  let num = 0;
  let head: (Entry<P, S> & { kind: 'section' }) | null = null;
  for (const key of [...order, ...files.keys(), ...marks.keys()]) {
    const file = files.get(key);
    const section = marks.get(key);
    if (file) {
      files.delete(key);
      out.push({ kind: 'page', key, file, num: ++num });
      if (head) head.count++;
    } else if (section) {
      marks.delete(key);
      out.push((head = { kind: 'section', key, section, count: 0 }));
    }
  }
  return out;
}

export type Box = { key: string; section?: boolean; left: number; top: number; right: number; bottom: number };
/** Where a drop at a point lands, and where the insertion bar goes (a side of `box`). */
export type Drop = { to: Target; box: Box | null; side: 'left' | 'right' | 'under' };

/** `boxes` are the rows on screen in order: by which half of the page under (or nearest) the point;
 *  a heading: first in its section; below everything: last. */
export function dropAt(boxes: Box[], x: number, y: number): Drop {
  const last = boxes[boxes.length - 1];
  if (!last || y > last.bottom) return { to: 'end', box: last ?? null, side: last?.section ? 'under' : 'right' };
  const off = (v: number, a: number, b: number) => Math.max(a - v, 0, v - b);
  const far = (b: Box) => off(y, b.top, b.bottom) * 10000 + off(x, b.left, b.right);
  const box = boxes.reduce((best, b) => (far(b) < far(best) ? b : best));
  if (box.section) return { to: { after: box.key }, box, side: 'under' };
  return x < (box.left + box.right) / 2 ? { to: { before: box.key }, box, side: 'left' } : { to: { after: box.key }, box, side: 'right' };
}
