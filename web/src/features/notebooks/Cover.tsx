// Notebooks drawn as things (D79): a cover with a name label, an elastic band and page edges; a
// small one for the Files listing; a stack that fans out when tapped. Every part works by touch:
// nothing needs a hover (a mouse only adds a lift).
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { pagesLabel, type Notebook, type Stack } from './model';
import './notebooks.css';

type CoverLook = { name: string; color: string; material: string; pages?: number };

export const coverStyle = (c: { color: string }) => `--cover: var(--nb-${c.color}, var(--nb-green))`;

const LABEL_CHARS = 8;
const LABEL_FLOOR = 0.6;
const LABEL_MAX_WORD = 14;

/** A cover label breaks only between words: a long word shrinks the label's writing, and a very long one is cut with an ellipsis. */
export const labelText = (name: string) =>
  name.replace(/\S+/g, (w) => (w.length > LABEL_MAX_WORD ? `${w.slice(0, LABEL_MAX_WORD - 1)}…` : w));
export const labelFit = (name: string) => {
  const longest = Math.min(LABEL_MAX_WORD, Math.max(1, ...name.split(/\s+/).map((w) => w.length)));
  return Math.max(LABEL_FLOOR, Math.min(1, LABEL_CHARS / longest)).toFixed(2);
};

/** A notebook's cover. `size`: s (a phone's shelf), m (shelves and the desk), l (the dialog's preview). */
export function Cover({ nb, size = 'm', onOpen, label, hidden }: { nb: CoverLook; size?: 's' | 'm' | 'l'; onOpen?: (cover: HTMLElement) => void; label?: string; hidden?: boolean }) {
  const inner = (
    <>
      <span class="nb-label" style={`--fit: ${labelFit(nb.name)}`}>
        {labelText(nb.name)}
      </span>
      <span class="nb-band" aria-hidden="true" />
      {nb.pages !== undefined && <span class="nb-count">{pagesLabel(nb.pages)}</span>}
    </>
  );
  const cls = `nb-cover nb-${size} nb-m-${nb.material}${hidden ? ' nb-away' : ''}`;
  return onOpen ? (
    <button type="button" class={cls} style={coverStyle(nb)} onClick={(e) => onOpen(e.currentTarget as HTMLElement)} aria-label={label ?? `Open ${nb.name}`} data-nb-cover>
      {inner}
    </button>
  ) : (
    <span class={cls} style={coverStyle(nb)} aria-hidden="true">
      {inner}
    </span>
  );
}

/** A small cover in place of a folder icon (the Files listing). */
export function MiniCover({ color, material, size = 24 }: { color: string; material: string; size?: number }) {
  return <span class={`nb-mini nb-m-${material}`} style={`${coverStyle({ color })}; --s: ${size}px`} aria-hidden="true" />;
}

/** A stack: a pile that fans out into a row when tapped; its tag folds it back. `render` draws each notebook. */
export function StackPile({ stack, items, render }: { stack: Stack; items: Notebook[]; render: (nb: Notebook, open: boolean) => ComponentChildren }) {
  const [open, setOpen] = useState(false);
  return (
    <div class={`nb-stack ${open ? 'open' : ''}`} style={`--n: ${items.length}`} role="group" aria-label={`Stack ${stack.name}`}>
      <button type="button" class="nb-stag" aria-expanded={open} onClick={() => setOpen(!open)}>
        {stack.name} · {items.length}
      </button>
      {items.map((nb, i) => (
        <div key={nb.id} class="nb-in-stack" style={`--i: ${i}`}>
          {render(nb, open)}
        </div>
      ))}
      {!open && <button type="button" class="nb-stack-hit" aria-label={`Fan out the stack ${stack.name}`} onClick={() => setOpen(true)} />}
    </div>
  );
}
