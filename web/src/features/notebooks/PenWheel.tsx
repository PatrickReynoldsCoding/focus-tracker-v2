// The pen wheel (D107): what the pen's side button opens where the pen is, after Krita's pop-up
// palette. The tools along the top of the ring, the colour bar's colours along its bottom, a hue
// ring with a triangle of strengths in the middle, and the pen's width below. Scrapbook.tsx opens
// and closes it.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Sample } from './InkBar';
import { colorName, hexToHsv, hsvToHex, inkCss, mixAt, setPen, toHex, triangleAt, trianglePoint, WIDTHS, type Pen } from './pens';
import { Icon, ICON, PEN_NAME, type Scrap } from './Scrapbook';
import './pen-wheel.css';

/** Parts of the hue ring's radius: its inner edge, and the circle the triangle's corners lie on. */
const RING_IN = 0.8;
const TRI = 0.76;
const TRI_PX = 220;
const EDGE = 8;
/** The width slider's thumb (px): its middle goes this much less than the slider's length. */
const THUMB = 16;
const TOOL_STEP = 32;
/** The colours take this much of the ring's bottom, at most so far apart (degrees). */
const DOTS_ARC = 150;
const DOT_STEP = 18;

/** Follow the pointer to its end, even off the element. */
function capture(el: HTMLElement, id: number) {
  try {
    el.setPointerCapture(id);
  } catch {
    /* the pen has left already */
  }
}
/** With the side button still held, the tip touching the glass comes as a move. */
const penLands = (e: PointerEvent) => e.pointerType === 'pen' && e.button === 0 && (e.buttons & 1) !== 0;

/** Where on the outer ring, in degrees clockwise from the top. */
const onRing = (deg: number) => `--rx: ${Math.sin((deg * Math.PI) / 180).toFixed(4)}; --ry: ${(-Math.cos((deg * Math.PI) / 180)).toFixed(4)}`;

export function PenWheel({ s, at }: { s: Scrap; at: [number, number] }) {
  const root = useRef<HTMLDivElement>(null);
  const mine = s.box.pens[s.pen];
  const close = () => s.setWheel(null);
  // Gone with the page (the book shut on its cover): not open again when a page is.
  useEffect(() => close, []);

  // Its middle where the pen is, or as near as fits.
  useLayoutEffect(() => {
    const el = root.current!;
    const place = () => {
      const scene = el.parentElement!.getBoundingClientRect();
      const fit = (want: number, size: number, room: number) => Math.max(EDGE, Math.min(want, room - size - EDGE));
      el.style.left = `${fit(at[0] - scene.left - el.offsetWidth / 2, el.offsetWidth, scene.width)}px`;
      el.style.top = `${fit(at[1] - scene.top - el.offsetWidth / 2, el.offsetHeight, scene.height)}px`;
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [at]);

  // Esc closes the wheel only: the book closes on Esc too, so catch it first.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  });

  /** A colour or a width is the pen's, so it is taken in hand. */
  const edit = (patch: Partial<Pen>) => {
    s.change((b) => setPen(b, s.pen, patch));
    if (s.tool !== 'pen') s.setTool('pen');
  };
  const takePen = (i: number) => {
    if (s.tool !== 'pen' || s.pen !== i) s.takePen(i);
    close();
  };
  const take = (tool: 'hand' | 'eraser') => (s.setTool(tool), close());

  // Chrome's own slider takes a pen's press but does not follow it, so the wheel's does that itself.
  const slide = (e: PointerEvent) => {
    const el = e.currentTarget as HTMLInputElement;
    const r = el.getBoundingClientRect();
    const { min, max } = WIDTHS[mine.kind];
    const part = Math.min(1, Math.max(0, (e.clientX - r.left - THUMB / 2) / (r.width - THUMB)));
    edit({ w: Math.round((min + part * (max - min)) * 2) / 2 });
  };
  const slideFrom = (e: PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLInputElement;
    el.focus({ preventScroll: true });
    capture(el, e.pointerId);
    slide(e);
  };

  const { bar } = s.box;
  const step = Math.min(DOT_STEP, DOTS_ARC / Math.max(1, bar.length - 1));
  const tool = (which: 'hand' | 'eraser', label: string, slot: number) => (
    <button type="button" class={`nb-pw-tool ${s.tool === which ? 'on' : ''}`} style={onRing(slot * TOOL_STEP)} aria-pressed={s.tool === which} aria-label={label} title={label} onClick={() => take(which)}>
      <Icon d={ICON[which]} />
    </button>
  );

  return (
    <div ref={root} class="nb-penwheel" data-nb-ui role="group" aria-label="Pens and colours" onWheel={(e) => e.stopPropagation()}>
      <div class="nb-pw-round">
        <span class="nb-pw-now" style={`--c: ${inkCss(mine.c)}`} />
        <div class="nb-pw-disc" />
        {tool('hand', 'Hand', -(s.box.pens.length + 1) / 2)}
        {s.box.pens.map((p, i) => {
          const on = s.tool === 'pen' && s.pen === i;
          const label = `Pen ${i + 1}: ${PEN_NAME[p.kind]}`;
          return (
            <button key={i} type="button" class={`nb-pw-tool pen ${on ? 'on' : ''}`} style={`${onRing((i - (s.box.pens.length - 1) / 2) * TOOL_STEP)}; --c: ${inkCss(p.c)}`} aria-pressed={on} aria-label={label} title={label} onClick={() => takePen(i)}>
              <Icon d={ICON[p.kind]} />
              <Sample kind={p.kind} w={Math.min(12, Math.max(2, p.w * 0.5))} len={46} tall={18} c={p.c} />
            </button>
          );
        })}
        {tool('eraser', 'Eraser', (s.box.pens.length + 1) / 2)}
        {bar.map((c, i) => (
          <button key={i} type="button" class={`nb-pw-dot ${c === mine.c ? 'on' : ''}`} style={`${onRing(180 - (i - (bar.length - 1) / 2) * step)}; --c: ${inkCss(c)}`} aria-pressed={c === mine.c} aria-label={colorName(c)} title={colorName(c)} onClick={() => edit({ c })}>
            <span />
          </button>
        ))}
        <HueTriangle value={mine.c} onPick={(c) => edit({ c })} />
      </div>
      <div class="nb-pw-width" style={`--c: ${inkCss(mine.c)}`}>
        <span class="nb-pw-line">
          <Sample kind={mine.kind} w={Math.min(28, mine.w)} len={84} tall={32} c={mine.c} />
        </span>
        <input
          type="range"
          aria-label="Width"
          min={WIDTHS[mine.kind].min}
          max={WIDTHS[mine.kind].max}
          step={0.5}
          value={mine.w}
          onKeyDown={(e) => e.key.startsWith('Arrow') && e.stopPropagation()}
          onPointerDown={(e) => e.button === 0 && slideFrom(e)}
          onPointerMove={(e) => {
            if (!(e.buttons & 1)) return;
            if (penLands(e)) slideFrom(e);
            else if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) slide(e);
          }}
          onInput={(e) => edit({ w: Number((e.target as HTMLInputElement).value) })}
        />
      </div>
    </div>
  );
}

/** The hue ring and its triangle. The colour is given on letting go, not at every move. */
function HueTriangle({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(toHex(value)));
  const now = useRef(hsv);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ pid: number; part: 'hue' | 'mix' } | null>(null);
  const hexOf = ({ h, s, v }: typeof hsv) => hsvToHex(h, s, v);
  const show = (next: typeof hsv) => ((now.current = next), setHsv(next));
  const commit = () => hexOf(now.current) !== toHex(value) && onPick(hexOf(now.current));

  // Another pen or colour taken: follow it. A grey has no hue of its own, so the ring stays.
  useEffect(() => {
    const hex = toHex(value);
    if (hexOf(now.current) === hex) return;
    const next = hexToHsv(hex);
    show(next.s ? next : { ...next, h: now.current.h });
  }, [value]);

  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const pure = hsvToHex(hsv.h, 1, 1);
    const rgb = [1, 3, 5].map((i) => parseInt(pure.slice(i, i + 2), 16));
    const img = ctx.createImageData(TRI_PX, TRI_PX);
    for (let y = 0, n = 0; y < TRI_PX; y++)
      for (let x = 0; x < TRI_PX; x++, n += 4) {
        const [p, w] = mixAt(((x + 0.5) / TRI_PX) * 2 - 1, ((y + 0.5) / TRI_PX) * 2 - 1);
        for (let k = 0; k < 3; k++) img.data[n + k] = p * rgb[k] + w * 255;
        img.data[n + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
  }, [hsv.h]);

  const follow = (e: PointerEvent) => {
    const r = root.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1;
    const y = ((e.clientY - r.top) / r.height) * 2 - 1;
    drag.current ??= { pid: e.pointerId, part: Math.hypot(x, y) > (RING_IN + TRI) / 2 ? 'hue' : 'mix' };
    // Red is at the left, and the hues go round clockwise.
    if (drag.current.part === 'hue') show({ ...now.current, h: ((Math.atan2(y, x) * 180) / Math.PI + 180) % 360 });
    else show({ ...now.current, ...triangleAt(x / TRI, y / TRI) });
  };
  const start = (e: PointerEvent) => {
    if (drag.current) return;
    e.preventDefault();
    capture(root.current!, e.pointerId);
    follow(e);
  };
  const end = (e: PointerEvent) => {
    if (drag.current?.pid !== e.pointerId) return;
    drag.current = null;
    commit();
  };
  const keys = (part: 'hue' | 'mix') => (e: KeyboardEvent) => {
    const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows would turn the book's pages
    const o = now.current;
    const within = (n: number) => Math.min(1, Math.max(0, n));
    if (part === 'hue') show({ ...o, h: (o.h + (dx || dy) * 5 + 360) % 360 });
    else show({ ...o, s: within(o.s - dx * 0.05), v: within(o.v + dy * 0.05) });
    commit();
  };

  const angle = ((hsv.h - 180) * Math.PI) / 180;
  const [tx, ty] = trianglePoint(hsv.s, hsv.v);
  const hex = hexOf(hsv);
  return (
    <div
      ref={root}
      class="nb-pw-pick"
      style={`--in: ${RING_IN * 100}%; --tri: ${TRI * 100}%`}
      onPointerDown={(e) => e.button === 0 && start(e)}
      onPointerMove={(e) => {
        if (drag.current?.pid === e.pointerId) return e.buttons & 1 ? follow(e) : end(e);
        if (penLands(e)) start(e);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div class="nb-pw-hue" role="slider" tabIndex={0} aria-label="Hue" aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)} onKeyDown={keys('hue')} />
      <span class="nb-pw-mark" style={`left: ${50 + 45 * Math.cos(angle)}%; top: ${50 + 45 * Math.sin(angle)}%; --turn: ${hsv.h}deg`} />
      <canvas ref={canvas} class="nb-pw-tri" width={TRI_PX} height={TRI_PX} role="slider" tabIndex={0} aria-label="Strength and brightness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.v * 100)} aria-valuetext={`Strength ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%, ${hex}`} onKeyDown={keys('mix')} />
      <span class="nb-pw-thumb" style={`--c: ${hex}; left: ${50 + 50 * TRI * tx}%; top: ${50 + 50 * TRI * ty}%`} />
    </div>
  );
}
