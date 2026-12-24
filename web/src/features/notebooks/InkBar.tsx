// The colour bar above the drawing tray, with its palettes panel, the pen menu and the colour
// wheel (one of the three open at a time). Holding a colour opens the wheel on it.
import { useEffect, useRef, useState } from 'preact/hooks';
import { newId, say } from '../../core/api';
import { ColorWheel } from './ColorWheel';
import { grain } from './grain';
import { colorName, inkCss, MAX_NAME, MAX_SAVED, PALETTES, removePalette, savePalette, setBarColor, setPen, usePalette, WIDTHS, type Palette, type PenBox, type PenKind } from './pens';
import './pens.css';

const HOLD_MS = 450;
const HOLD_SLOP = 8;
const KINDS: [PenKind, string][] = [
  ['pen', 'Pen'],
  ['pencil', 'Pencil'],
  ['marker', 'Marker'],
  ['hl', 'Highlighter'],
];

/** Tap or hold (also right-click) for any number of buttons: one press at a time. A hold is not a tap. */
function useHold() {
  const press = useRef<{ x: number; y: number; timer?: number }>({ x: 0, y: 0 });
  const held = useRef(false);
  const stop = () => clearTimeout(press.current.timer);
  useEffect(() => stop, []);
  return (tap: () => void, hold: () => void) => {
    const fire = () => {
      stop();
      held.current = true;
      hold();
    };
    return {
      onPointerDown: (e: PointerEvent) => {
        stop();
        held.current = false;
        if (e.button === 0) press.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(fire, HOLD_MS) };
      },
      onPointerMove: (e: PointerEvent) => {
        if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > HOLD_SLOP) stop();
      },
      onPointerUp: stop,
      onPointerCancel: stop,
      onPointerLeave: stop,
      onContextMenu: (e: MouseEvent) => {
        e.preventDefault();
        if (!held.current) fire();
      },
      onClick: (e: MouseEvent) => {
        e.stopPropagation();
        // detail 0 is the keyboard: never the tail of a hold.
        if (!held.current || e.detail === 0) tap();
        held.current = false;
      },
    };
  };
}

/** A wavy stroke `w` wide across a box `len` by `tall`; a pen's or a pencil's swells and thins
 *  as if pressed. `c`: its colour, for a pencil's grain. */
export function Sample({ kind, w, len, tall, c }: { kind: PenKind; w: number; len: number; tall: number; c?: string }) {
  const pad = w / 2 + 2;
  const pts = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    return [pad + t * (len - 2 * pad), tall / 2 - Math.sin(t * Math.PI * 2) * Math.max(0, Math.min(tall / 5, tall / 2 - pad)), (w / 2) * (0.25 + 0.75 * Math.sin(t * Math.PI))];
  });
  const at = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const swells = kind === 'pen' || kind === 'pencil';
  const d =
    swells
      ? `M${pts.map(([x, y, r]) => at(x, y - r)).join('L')}L${[...pts].reverse().map(([x, y, r]) => at(x, y + r)).join('L')}Z`
      : `M${pts.map(([x, y]) => at(x, y)).join('L')}`;
  return (
    <svg class={`nb-sample ${kind}`} viewBox={`0 0 ${len} ${tall}`} width={len} height={tall} aria-hidden="true">
      <path d={d} stroke-width={swells ? 0 : w} style={kind === 'pencil' && c ? `fill: ${grain(c)}` : undefined} />
    </svg>
  );
}

export function InkBar({ box, change, pen, menu, onMenu }: { box: PenBox; change: (fn: (b: PenBox) => PenBox) => void; pen: number; menu: boolean; onMenu: (open: boolean) => void }) {
  const [palettes, setPalettes] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);
  const [name, setName] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const press = useHold();
  const field = useRef<HTMLInputElement>(null);
  const mine = box.pens[pen] ?? box.pens[0];
  const marked = box.bar.indexOf(mine.c);
  const wheel = slot !== null && slot < box.bar.length ? slot : null;

  // The pen menu opening (from the tray) puts the others away.
  useEffect(() => {
    if (!menu) return;
    setPalettes(false);
    setSlot(null);
  }, [menu]);

  // Esc closes what is open here, and only that: the book closes on Esc too, so catch it first.
  useEffect(() => {
    if (wheel === null && !palettes && !menu) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const from = e.target as Node;
      if (from !== document.body && !root.current?.contains(from)) return;
      e.preventDefault();
      e.stopPropagation();
      if (wheel !== null) setSlot(null);
      else if (menu) onMenu(false);
      else if (name !== null) setName(null);
      else setPalettes(false);
      root.current?.focus({ preventScroll: true });
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  });

  const naming = name !== null;
  useEffect(() => field.current?.focus({ preventScroll: true }), [naming]);

  const openWheel = (i: number) => {
    setPalettes(false);
    setName(null);
    onMenu(false);
    setSlot(i);
  };
  const pick = (c: string) => {
    const i = wheel!;
    change((b) => setPen(c === b.bar[i] ? b : setBarColor(b, i, c), pen, { c }));
    setSlot(null);
  };
  const show = (p: Palette) => change((b) => usePalette(b, p));
  const save = () => {
    const n = name?.trim();
    if (!n) return;
    if (box.saved.length >= MAX_SAVED && !box.saved.some((p) => p.name.toLowerCase() === n.toLowerCase())) return say(`You have ${MAX_SAVED} palettes: delete one first.`);
    change((b) => savePalette(b, n, newId()));
    setName(null);
  };
  const remove = (p: Palette) => {
    change((b) => removePalette(b, p.id));
    root.current?.focus({ preventScroll: true });
    say(`Deleted ${p.name}`, 'info', { label: 'Undo', run: () => change((b) => ({ ...b, saved: [...b.saved, p] })) });
  };

  // The first row with the bar's name is the one marked.
  const onId = [...box.saved, ...PALETTES].find((p) => p.name === box.barName)?.id;
  const row = (p: Palette, own: boolean) => (
    <div key={`${own ? 'own' : 'in'}-${p.id}`} class={`nb-pal ${p.id === onId ? 'on' : ''}`} onClick={() => show(p)}>
      <div class="nb-pal-head">
        <button type="button" class="nb-pal-name" aria-pressed={p.id === onId}>
          {p.name}
        </button>
        {own && (
          <button type="button" class="nb-pal-x" aria-label={`Delete palette ${p.name}`} onClick={(e) => (e.stopPropagation(), remove(p))}>
            ×
          </button>
        )}
      </div>
      <div class="nb-pal-colors">
        {p.colors.map((c, i) => (
          <button key={i} type="button" tabIndex={-1} aria-label={colorName(c)} {...press(() => show(p), () => (show(p), openWheel(i)))}>
            <span style={`--c: ${inkCss(c)}`} />
          </button>
        ))}
      </div>
    </div>
  );

  return (
    // The wheel event stops here: over the book it turns pages and would not scroll the list.
    <div ref={root} class="nb-inkbar" tabIndex={-1} onWheel={(e) => e.stopPropagation()}>
      {wheel !== null && <ColorWheel key={wheel} value={box.bar[wheel]} onPick={pick} onClose={() => setSlot(null)} />}
      {wheel === null && menu && (
        <div class="nb-ib-pop nb-penmenu" role="group" aria-label={`Pen ${pen + 1}`}>
          <h4>Pen {pen + 1}</h4>
          <div class="nb-kinds" role="radiogroup" aria-label="Kind of pen">
            {KINDS.map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={mine.kind === k} class={mine.kind === k ? 'on' : ''} onClick={() => mine.kind !== k && change((b) => setPen(b, pen, { kind: k }))}>
                <Sample kind={k} w={k === 'pen' || k === 'pencil' ? 5 : k === 'marker' ? 6 : 12} len={60} tall={24} />
                {label}
              </button>
            ))}
          </div>
          <div class="nb-pen-try" style={`--c: ${inkCss(mine.c)}`}>
            <Sample kind={mine.kind} w={mine.w} len={260} tall={72} c={mine.c} />
          </div>
          <input
            class="nb-pen-width"
            type="range"
            aria-label="Width"
            min={WIDTHS[mine.kind].min}
            max={WIDTHS[mine.kind].max}
            step={0.5}
            value={mine.w}
            onInput={(e) => {
              const w = Number((e.target as HTMLInputElement).value);
              change((b) => setPen(b, pen, { w }));
            }}
          />
        </div>
      )}
      {wheel === null && !menu && palettes && (
        <div class="nb-ib-pop nb-pals" role="group" aria-label="Palettes">
          <div class="nb-pals-list">
            {box.saved.length > 0 && <h4>Your palettes</h4>}
            {box.saved.map((p) => row(p, true))}
            {box.saved.length > 0 && <h4>Ready-made</h4>}
            {PALETTES.map((p) => row(p, false))}
          </div>
          {name === null ? (
            <button type="button" class="nb-ib-btn" onClick={() => setName('')}>
              Save these colours as a palette
            </button>
          ) : (
            <div class="nb-pals-save">
              <input
                class="nb-ib-text"
                type="text"
                aria-label="Palette name"
                placeholder="Palette name"
                maxLength={MAX_NAME}
                ref={field}
                value={name}
                onInput={(e) => setName((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => e.key === 'Enter' && save()}
              />
              <button type="button" class="nb-ib-btn go" disabled={!name.trim()} onClick={save}>
                Save
              </button>
            </div>
          )}
        </div>
      )}
      <div class="nb-ib-bar">
        <div class="nb-ib-colors" role="radiogroup" aria-label="Colour">
          {box.bar.map((c, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={i === marked}
              class={i === marked ? 'on' : ''}
              aria-label={colorName(c)}
              title={`${colorName(c)} (hold to change)`}
              {...press(
                () => change((b) => setPen(b, pen, { c })),
                () => openWheel(i),
              )}
            >
              <span class="nb-ib-dot" style={`--c: ${inkCss(c)}`} />
            </button>
          ))}
        </div>
        <button
          type="button"
          class={`nb-ib-more ${palettes && !menu ? 'on' : ''}`}
          aria-expanded={palettes && !menu && wheel === null}
          aria-label="Palettes"
          title="Palettes"
          onClick={() => {
            const open = !(palettes && !menu && wheel === null);
            setSlot(null);
            setName(null);
            if (open) onMenu(false);
            setPalettes(open);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 15l6-6 6 6" />
          </svg>
        </button>
      </div>
    </div>
  );
}
