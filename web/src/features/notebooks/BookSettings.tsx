// The open notebook's settings (D105), over the tool tray while its gear is on: how far apart the
// lines, squares or dots of each open page are. The page follows its slider as it moves; it is
// saved, for that page on every device, when the slider is let go.
import { useEffect, useRef, useState } from 'preact/hooks';
import { change, patch } from '../../core/api';
import { layerKey } from './layer-model';
import { paperIdOf, PAPERS, SPACING, type Book, type PageFile } from './model';

/** Spacings by page ("<type>:<id>"). */
type Spacings = Record<string, number>;
const keyOf = (f: PageFile) => layerKey(f.type, f.id);
const without = (all: Spacings, drop: (key: string, value: number) => boolean): Spacings => Object.fromEntries(Object.entries(all).filter(([k, v]) => !drop(k, v)));

/** The spacing of the book's pages, as a slider moves it and before the book, loaded again, has it. */
export function useSpacing({ notebook, pages }: Book) {
  const [moved, setMoved] = useState<Spacings>({});
  const waiting = useRef<Spacings>({});
  const sending = useRef(false);
  useEffect(() => {
    const kept = new Map(pages.map((p) => [keyOf(p), p.spacing ?? 1]));
    setMoved((all) => without(all, (key, value) => kept.get(key) === value));
  }, [pages]);
  const of = (f: PageFile) => moved[keyOf(f)] ?? f.spacing ?? 1;
  const move = (f: PageFile, value: number) => setMoved((all) => ({ ...all, [keyOf(f)]: value }));
  /** One request at a time, the last one with the last values. */
  const save = async (f: PageFile, value: number) => {
    move(f, value);
    waiting.current[keyOf(f)] = value;
    if (sending.current) return;
    sending.current = true;
    while (Object.keys(waiting.current).length) {
      const spacing = waiting.current;
      waiting.current = {};
      const saved = await change(() => patch(`/notebooks/${notebook.id}`, { spacing }));
      if (!saved) setMoved((all) => without(all, (key, value) => spacing[key] === value));
    }
    sending.current = false;
  };
  return { of, move, save };
}

const RULED: Partial<Record<string, string>> = { lined: 'Lines', grid: 'Squares', dots: 'Dots' };

/** `pages`: the open ones, the left one first. */
export function BookSettings({ spacing, pages, onClose }: { spacing: ReturnType<typeof useSpacing>; pages: { file: PageFile; side: 'l' | 'r' | null }[]; onClose: () => void }) {
  const valueOf = (e: Event) => Number((e.target as HTMLInputElement).value);
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation(); // the book closes on Esc too
    onClose();
  };
  const ruled = pages.filter(({ file }) => RULED[paperIdOf(file)]);
  return (
    // The wheel event stops here: over the book it turns pages.
    <div class="nb-inkbar" onWheel={(e) => e.stopPropagation()} onKeyDown={closeOnEscape}>
      <div class="nb-ib-pop nb-settings" role="group" aria-label="Notebook settings">
        <h4>Spacing</h4>
        {ruled.length === 0 && <p class="nb-spacing-none">No lines, squares or dots here. Turn to a page that has them.</p>}
        {ruled.map(({ file, side }) => {
          const paper = paperIdOf(file);
          const label = `${side ? `${side === 'l' ? 'Left' : 'Right'} page: ` : ''}${side ? RULED[paper]!.toLowerCase() : RULED[paper]}`;
          return (
            <label key={keyOf(file)} class="nb-spacing">
              <span class={`nb-np-sheet ${PAPERS.find((p) => p.id === paper)!.cls}`} style={`--nb-space: ${spacing.of(file)}`} aria-hidden="true" />
              <span>{label}</span>
              <output>{Math.round(spacing.of(file) * 100)}%</output>
              <input
                class="nb-pen-width"
                type="range"
                aria-label={`Spacing, ${label}`}
                min={SPACING.min}
                max={SPACING.max}
                step={SPACING.step}
                value={spacing.of(file)}
                onInput={(e) => spacing.move(file, valueOf(e))}
                onChange={(e) => void spacing.save(file, valueOf(e))}
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}
