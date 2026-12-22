// The colour wheel: a hue and strength disc, a brightness slider and a hex field. It floats above
// the colour bar in the same block; Esc is handled by the block (InkBar.tsx).
import { useEffect, useRef, useState } from 'preact/hooks';
import { hexToHsv, hsvToHex, inkCss, isHex, toHex } from './pens';

export function ColorWheel({ value, onPick, onClose }: { value: string; onPick: (c: string) => void; onClose: () => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(toHex(value)));
  const [typed, setTyped] = useState<string | null>(null);
  const disc = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const hex = hsvToHex(hsv.h, hsv.s, hsv.v);
  useEffect(() => disc.current?.focus({ preventScroll: true }), []);

  // Hue 0 is at the top, going clockwise, as conic-gradient draws it.
  const at = (e: PointerEvent) => {
    const r = disc.current!.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2;
    const y = e.clientY - r.top - r.height / 2;
    const h = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
    setHsv((o) => ({ h, s: Math.min(1, Math.hypot(x, y) / (r.width / 2)), v: o.v || 1 }));
    setTyped(null);
  };
  const keys = (e: KeyboardEvent) => {
    const dh = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
    const ds = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0;
    if (!dh && !ds) return;
    e.preventDefault();
    e.stopPropagation(); // the arrows would turn the book's pages
    setHsv((o) => ({ h: (o.h + dh + 360) % 360, s: Math.min(1, Math.max(0, o.s + ds)), v: o.v }));
    setTyped(null);
  };
  // A colour left as it was stays a named ink.
  const use = () => onPick(hex === toHex(value) ? value : hex);
  const angle = (hsv.h * Math.PI) / 180;

  return (
    <div class="nb-ib-pop nb-wheel" role="group" aria-label="Choose a colour">
      <div
        ref={disc}
        class="nb-wheel-disc"
        role="slider"
        tabIndex={0}
        aria-label="Hue and strength"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        aria-valuetext={`Hue ${Math.round(hsv.h)}, strength ${Math.round(hsv.s * 100)}%, ${hex}`}
        style={`--dim: ${1 - hsv.v}`}
        onKeyDown={keys}
        onPointerDown={(e) => {
          if (e.button > 0) return;
          e.preventDefault();
          disc.current!.focus({ preventScroll: true });
          disc.current!.setPointerCapture(e.pointerId);
          dragging.current = e.pointerId;
          at(e);
        }}
        onPointerMove={(e) => dragging.current === e.pointerId && at(e)}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
      >
        <span class="nb-wheel-thumb" style={`--c: ${hex}; left: ${50 + 50 * hsv.s * Math.sin(angle)}%; top: ${50 - 50 * hsv.s * Math.cos(angle)}%`} />
      </div>
      <input
        class="nb-wheel-bright"
        type="range"
        min={0}
        max={100}
        value={Math.round(hsv.v * 100)}
        aria-label="Brightness"
        style={`--c: ${hsvToHex(hsv.h, hsv.s, 1)}`}
        onInput={(e) => {
          const v = Number((e.target as HTMLInputElement).value) / 100;
          setHsv((o) => ({ ...o, v }));
          setTyped(null);
        }}
      />
      <div class="nb-wheel-row">
        <span class="nb-wheel-swatch" aria-hidden="true">
          <span style={`--c: ${inkCss(value)}`} />
          <span style={`--c: ${hex}`} />
        </span>
        <input
          class="nb-ib-text"
          type="text"
          aria-label="Hex colour"
          maxLength={7}
          spellcheck={false}
          autocomplete="off"
          value={typed ?? hex}
          onInput={(e) => {
            const text = (e.target as HTMLInputElement).value;
            setTyped(text);
            const full = `#${text.trim().replace(/^#/, '')}`;
            if (isHex(full)) setHsv(hexToHsv(full.toLowerCase()));
          }}
          onBlur={() => setTyped(null)}
          onKeyDown={(e) => e.key === 'Enter' && use()}
        />
      </div>
      <div class="nb-wheel-row end">
        <button type="button" class="nb-ib-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" class="nb-ib-btn main" onClick={use}>
          Use this colour
        </button>
      </div>
    </div>
  );
}
