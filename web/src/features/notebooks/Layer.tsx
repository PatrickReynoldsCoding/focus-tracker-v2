// Drawing a page's layer (D79, step 4): photos and sticky notes, with the ink on top of them (so
// a photo can be circled). Positions are in page units, drawn with container units (1 unit is
// 0.1cqw of the page), so the same layer draws the same on any screen. The layer moves with the
// page's content as a long page scrolls (the store's `setScroll`, D79 step 5). Drawn twice: inside each page (it turns with the
// page) and, while the book is at rest, in the overlay above the pages (Scrapbook.tsx).
//
// On a two-page spread a sticky note or photo may hang over the gutter onto the facing page
// (`reach`: the layer is clipped to its page and, beyond the gutter, the facing page), unless
// either page is rolled up: a long page's layer shows only on its flat part, and nothing hangs
// over a rolled page, whose paper moves under it.
import type { VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { pathD, pressedD } from './ink';
import { isPressed, stacked, type Item, type Layer, type Stroke } from './layer-model';
import type { LayerStore } from './layer-store';
import { paintOf } from './grain';

/** The part of a long page where its layer shows (page px from the top), as a clip-path. */
export const clipCss = (clip: [number, number] | null) => (clip ? `inset(${clip[0].toFixed(1)}px 0 calc(100% - ${clip[1].toFixed(1)}px) 0)` : '');

/** Follow a long page's scrolling straight in the element (every frame, no re-render): `--sy`,
 *  and with `clipped` its clip. */
export function useScrollFollow(el: { current: HTMLElement | null }, store: LayerStore | undefined, k: string | undefined, clipped = true) {
  useLayoutEffect(() => {
    if (!store || !k) return;
    const set = (y: number, clip: [number, number] | null) => {
      const e = el.current;
      if (!e) return;
      e.style.setProperty('--sy', String(y));
      if (clipped) e.style.clipPath = clipCss(clip);
    };
    set(store.scrollOf(k), store.clipOf(k));
    return store.onScroll(k, set);
  }, [store, k]);
}

export const poseStyle = (it: { x: number; y: number; w: number; rot: number }) => `--x: ${it.x}; --y: ${it.y}; --w: ${it.w}; --rot: ${it.rot}deg`;

const paths = new WeakMap<Stroke, { cls: string; d: string }>();
/** How a kept stroke is drawn; worked out once, as a kept stroke never changes. */
function strokePath(s: Stroke) {
  let p = paths.get(s);
  if (!p) paths.set(s, (p = isPressed(s) ? { cls: `${s.kind} pressed`, d: pressedD(s.pts, s.w) } : { cls: s.kind, d: pathD(s.pts) }));
  return p;
}

export function LayerView({ layer, store, k, overlay, dropId, editing, onText, reach }: {
  layer: Layer;
  /** The page's scroll comes from here (long pages roll, D79 step 5). */
  store: LayerStore;
  k: string;
  /** Drawn in the overlay: things can be pressed. */
  overlay?: boolean;
  dropId?: string | null;
  editing?: string | null;
  onText?: (id: string, text: string) => void;
  /** The side of the spread the page is on, when things may hang over the gutter onto the facing page. */
  reach?: 'l' | 'r' | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  useScrollFollow(el, store, k);
  const clip = clipCss(store.clipOf(k));
  // The same element for the same stroke, so a page full of ink is not gone through again for each new one.
  const drawn = useRef(new WeakMap<Stroke, VNode>()).current;
  const ink = (s: Stroke) => {
    let el = drawn.get(s);
    if (!el) {
      const { cls, d } = strokePath(s);
      drawn.set(s, (el = <path key={s.id} class={cls} style={`--c: ${paintOf(s.kind, s.c)}`} data-sid={s.id} d={d} stroke-width={s.w} />));
    }
    return el;
  };
  return (
    <div ref={el} class={`nb-layer ${overlay ? 'nb-layer-over' : ''} ${reach ? `reach-${reach}` : ''}`} style={`--sy: ${store.scrollOf(k)}${clip ? `; clip-path: ${clip}` : ''}`} aria-hidden={overlay ? undefined : 'true'}>
      <div class="nb-layer-in">
        {stacked(layer.items).map((it) => (
          <ItemView key={it.id} it={it} drop={it.id === dropId} editing={editing === it.id} onText={onText} />
        ))}
        <svg class="nb-ink" viewBox="0 0 1000 1000" aria-hidden="true">
          {layer.strokes.map(ink)}
        </svg>
      </div>
    </div>
  );
}

/** An empty <svg> for the stroke being drawn (Scrapbook.tsx draws into it): it moves with the
 *  page's content and is not clipped at the gutter, so a stroke shows as it crosses. */
export function LiveInk({ store, k }: { store: LayerStore; k: string }) {
  const el = useRef<HTMLDivElement>(null);
  useScrollFollow(el, store, k, false);
  return (
    <div ref={el} class="nb-layer nb-live-layer" style={`--sy: ${store.scrollOf(k)}`} aria-hidden="true">
      <div class="nb-layer-in">
        <svg class="nb-ink nb-live" viewBox="0 0 1000 1000" aria-hidden="true" />
      </div>
    </div>
  );
}

function ItemView({ it, drop, editing, onText }: { it: Item; drop: boolean; editing: boolean; onText?: (id: string, text: string) => void }) {
  const cls = `nb-item ${it.kind === 'img' ? 'nb-photo' : 'nb-sticky'} ${drop ? 'drop' : ''}`;
  if (it.kind === 'img')
    return (
      <div class={cls} data-id={it.id} style={poseStyle(it)}>
        <div class="nb-photo-in">
          <img src={it.src} alt="" draggable={false} />
        </div>
        {!!it.tape && <span class="nb-tape" />}
        {it.tape === 2 && <span class="nb-tape t2" />}
      </div>
    );
  return (
    <div class={cls} data-id={it.id} data-color={it.color ?? 'yellow'} style={poseStyle(it)}>
      {editing && onText ? <StickyText it={it} onText={onText} /> : <div class="nb-sticky-txt">{it.text}</div>}
    </div>
  );
}

/** Writing on a sticky note: a plain text box in the note's own hand. */
function StickyText({ it, onText }: { it: Item; onText: (id: string, text: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const t = box.current!;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onText(it.id, box.current?.value ?? '');
  };
  return (
    <textarea
      ref={box}
      class="nb-sticky-txt"
      defaultValue={it.text ?? ''}
      aria-label="Sticky note"
      maxLength={400}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          e.stopPropagation();
          box.current?.blur();
        }
      }}
    />
  );
}
