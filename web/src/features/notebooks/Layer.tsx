// Drawing a page's layer (D79, step 4): photos and sticky notes, with the ink on top of them (so
// a photo can be circled). Positions are in page units, drawn with container units (1 unit is
// 0.1cqw of the page), so the same layer draws the same on any screen. The layer moves with the
// page's content: `scrollY` page units scrolled. Drawn twice: inside each page (it turns with the
// page) and, while the book is at rest, in the overlay above the ribbon (Scrapbook.tsx).
import { useEffect, useRef } from 'preact/hooks';
import { pathD, stacked, type Item, type Layer } from './layer-model';

export const poseStyle = (it: { x: number; y: number; w: number; rot: number }) => `--x: ${it.x}; --y: ${it.y}; --w: ${it.w}; --rot: ${it.rot}deg`;

export function LayerView({ layer, scrollY, overlay, dropId, editing, onText, live }: {
  layer: Layer;
  scrollY: number;
  /** Drawn in the overlay: things can be pressed. */
  overlay?: boolean;
  dropId?: string | null;
  editing?: string | null;
  onText?: (id: string, text: string) => void;
  /** Add an empty <svg> for the stroke being drawn (Scrapbook.tsx draws into it). */
  live?: boolean;
}) {
  return (
    <div class={`nb-layer ${overlay ? 'nb-layer-over' : ''}`} style={`--sy: ${scrollY}`} aria-hidden={overlay ? undefined : 'true'}>
      <div class="nb-layer-in">
        {stacked(layer.items).map((it) => (
          <ItemView key={it.id} it={it} drop={it.id === dropId} editing={editing === it.id} onText={onText} />
        ))}
        <svg class="nb-ink" viewBox="0 0 1000 1000" aria-hidden="true">
          {layer.strokes.map((s) => (
            <path key={s.id} class={s.kind} data-c={s.c} data-sid={s.id} d={pathD(s.pts)} stroke-width={s.w} />
          ))}
        </svg>
        {live && <svg class="nb-ink nb-live" viewBox="0 0 1000 1000" aria-hidden="true" />}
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
