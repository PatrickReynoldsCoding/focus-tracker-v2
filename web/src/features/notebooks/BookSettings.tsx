// The open notebook's settings (D105), over the tool tray while its gear is on: how far apart the
// lines, squares and dots of its pages are. The book follows a slider as it moves; it is saved, for
// this notebook on every device, when the slider is let go.
import { useEffect, useRef, useState } from 'preact/hooks';
import { change, patch } from '../../core/api';
import { PAPERS, SPACING, spacingVars, type Notebook, type Spacing } from './model';

const same = (a: Spacing, b: Spacing) => JSON.stringify(spacingVars(a)) === JSON.stringify(spacingVars(b));

/** The spacing on show, which a slider moves before it is saved. */
export function useSpacing(notebook: Notebook) {
  const kept = notebook.spacing ?? {};
  const [spacing, setSpacing] = useState<Spacing>(kept);
  const latestKept = useRef(kept);
  latestKept.current = kept;
  /** What was asked for and the book, as loaded, does not have yet: until it does, an older answer is not shown. */
  const wanted = useRef<Spacing | null>(null);
  const sending = useRef(false);
  useEffect(() => {
    if (wanted.current && !same(wanted.current, kept)) return;
    wanted.current = null;
    setSpacing(kept);
  }, [JSON.stringify(kept)]);
  /** One request at a time, the last one with the last value. */
  const save = async (next: Spacing) => {
    wanted.current = next;
    if (sending.current) return;
    sending.current = true;
    for (let sent: Spacing | null = null; wanted.current && wanted.current !== sent; ) {
      const now: Spacing = (sent = wanted.current);
      if (await change(() => patch(`/notebooks/${notebook.id}`, { spacing: now }))) continue;
      wanted.current = null;
      setSpacing(latestKept.current);
    }
    sending.current = false;
  };
  return { spacing, setSpacing, save };
}
type SpacingState = ReturnType<typeof useSpacing>;

const ROWS = [
  { paper: 'lined', label: 'Lines' },
  { paper: 'grid', label: 'Squares' },
  { paper: 'dots', label: 'Dots' },
] as const;

export function BookSettings({ spacing, setSpacing, save, onClose }: SpacingState & { onClose: () => void }) {
  const valueOf = (e: Event) => Number((e.target as HTMLInputElement).value);
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation(); // the book closes on Esc too
    onClose();
  };
  return (
    // The wheel event stops here: over the book it turns pages.
    <div class="nb-inkbar" onWheel={(e) => e.stopPropagation()} onKeyDown={closeOnEscape}>
      <div class="nb-ib-pop nb-settings" role="group" aria-label="Notebook settings">
        <h4>Spacing in this notebook</h4>
        {ROWS.map(({ paper, label }) => (
          <label key={paper} class="nb-spacing">
            <span class={`nb-np-sheet ${PAPERS.find((p) => p.id === paper)!.cls}`} aria-hidden="true" />
            <span>{label}</span>
            <output>{Math.round((spacing[paper] ?? 1) * 100)}%</output>
            <input
              class="nb-pen-width"
              type="range"
              aria-label={`Spacing of ${label.toLowerCase()}`}
              min={SPACING.min}
              max={SPACING.max}
              step={SPACING.step}
              value={spacing[paper] ?? 1}
              onInput={(e) => setSpacing({ ...spacing, [paper]: valueOf(e) })}
              onChange={(e) => void save({ ...spacing, [paper]: valueOf(e) })}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
