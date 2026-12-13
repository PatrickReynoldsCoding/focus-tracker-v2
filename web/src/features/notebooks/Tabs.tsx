// A notebook's section tabs (D79): a coloured index tab for each section sticking out of the book's
// outer edge, like a ring-binder divider's, staggered down the edge (tabs-model.ts). The tabs of
// sections already turned past sit on the left, the others on the right. A tap turns straight to
// the section's divider. Pressing shows the name in a bubble, and sliding up or down along the tabs
// picks another (the only way to read a name when the tabs are too small for it); a sideways swipe
// that starts on a tab still turns the page.
import { useRef, useState } from 'preact/hooks';
import { patternOf, type Section } from './model';
import type { TabSlot } from './tabs-model';

type Swipe = { onPointerDown: (e: PointerEvent) => void; onPointerMove: (e: PointerEvent) => void; onPointerUp: (e: PointerEvent) => void; onPointerCancel: (e: PointerEvent) => void; onClickCapture: (e: MouseEvent) => void };
type Pointer = PointerEvent & { currentTarget: HTMLElement };

export function SectionTabs({ sections, slots, compact, pastOf, onJump, swipe }: {
  sections: Section[];
  /** Each section's place on the edge (px from the top of the book). */
  slots: TabSlot[];
  /** Too small for names: only the colours show. */
  compact: boolean;
  /** Whether a section has been turned past (its tab is on the left). */
  pastOf: (i: number) => boolean;
  onJump: (s: Section) => void;
  /** The page-turning handlers (as the ‹ › buttons have). */
  swipe: Swipe;
}) {
  const [peek, setPeek] = useState<number | null>(null);
  const picked = useRef<number | null>(null);
  const chosen = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** The tab on this side nearest the pointer's height. */
  const tabAt = (y: number, side: string) => {
    let best: number | null = null;
    let gap = Infinity;
    box.current?.querySelectorAll<HTMLElement>(`.nb-tab.${side}`).forEach((el) => {
      const r = el.getBoundingClientRect();
      const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      if (d < gap) (gap = d), (best = Number(el.dataset.i));
    });
    return best;
  };
  const handlers = (i: number) => ({
    onPointerDown: (e: Pointer) => {
      swipe.onPointerDown(e);
      if (e.button > 0) return;
      picked.current = i;
      chosen.current = null;
      setPeek(i);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: Pointer) => {
      swipe.onPointerMove(e);
      if (picked.current === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const at = tabAt(e.clientY, pastOf(i) ? 'l' : 'r');
      if (at !== null && at !== picked.current) setPeek((picked.current = at));
    },
    onPointerUp: (e: Pointer) => {
      swipe.onPointerUp(e);
      chosen.current = picked.current;
      picked.current = null;
      setPeek(null);
    },
    onPointerCancel: (e: Pointer) => {
      swipe.onPointerCancel(e);
      picked.current = null;
      setPeek(null);
    },
    // A swipe that turned the page took the pointer to the book.
    onLostPointerCapture: () => {
      picked.current = null;
      setPeek(null);
    },
    onPointerEnter: (e: Pointer) => e.pointerType === 'mouse' && compact && picked.current === null && setPeek(i),
    onPointerLeave: (e: Pointer) => e.pointerType === 'mouse' && picked.current === null && setPeek(null),
    onClickCapture: swipe.onClickCapture,
    onClick: () => {
      const to = chosen.current ?? i;
      chosen.current = null;
      onJump(sections[to]);
    },
  });
  const shown = peek !== null ? sections[peek] : null;
  return (
    <div class={`nb-tabs ${compact ? 'compact' : ''}`} ref={box} role="navigation" aria-label="Sections">
      {sections.map((s, i) => {
        const slot = slots[i];
        if (!slot) return null;
        const side = pastOf(i) ? 'l' : 'r';
        return (
          <button
            key={`${s.id}:${side}`}
            type="button"
            class={`nb-tab ${side} ${peek === i ? 'on' : ''}`}
            data-i={i}
            data-nb-ui
            data-pat={patternOf(s.color)}
            style={`top: ${slot.top}px; height: ${slot.height}px; --sec: var(--nb-${s.color})`}
            aria-label={`Section ${s.name}`}
            title={s.name}
            {...handlers(i)}
          >
            {!compact && <span>{s.name}</span>}
          </button>
        );
      })}
      {shown && peek !== null && slots[peek] && (
        <span class={`nb-tab-peek ${pastOf(peek) ? 'l' : 'r'}`} style={`top: ${slots[peek].top + slots[peek].height / 2}px; --sec: var(--nb-${shown.color})`} aria-hidden="true">
          {shown.name}
        </span>
      )}
    </div>
  );
}
