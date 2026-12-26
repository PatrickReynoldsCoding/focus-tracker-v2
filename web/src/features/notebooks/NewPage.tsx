// The ＋ on every page (D97): a new page straight after it, on the paper chosen, of any kind. A
// drawing (D99) is a full spread, one big page across both sides of the open book with no crease, or
// a page on one side of it (D105). Or something made outside a notebook, moved in as the page (D112).
import { useState } from 'preact/hooks';
import { localStorageGet, localStorageSet } from '../../core/api';
import { Dialog } from '../../core/ui';
import { ExistingFiles } from './AddToNotebook';
import { newPageIcon, usePageKinds } from './kinds';
import { DRAWING, PAGE_KINDS } from './layer-model';
import { PAPERS, type Notebook, type Paper } from './model';

export type NewPageWish = { type: string; paper: Paper; half: boolean };
const LAST_KEY = 'ft.nb.newpage';

const SIZES = [
  { half: false, label: 'Whole spread', hint: 'One big page across both sides of the open book.' },
  { half: true, label: 'Half spread', hint: 'A page on one side of the open book.' },
];

/** The kind, paper and size chosen last time on this device. */
function lastWish(): NewPageWish {
  const [type, paper, size] = (localStorageGet(LAST_KEY) ?? '').split(' ');
  return { type: (PAGE_KINDS as readonly string[]).includes(type) ? type : 'note', paper: PAPERS.some((p) => p.id === paper) ? (paper as Paper) : 'lined', half: size === 'half' };
}

export function NewPageDialog({ notebook, where, after, existing, onClose, onMake, onAdded }: {
  notebook: Notebook;
  where: string;
  after?: string;
  /** Open at the list of files made elsewhere. */
  existing?: boolean;
  onClose: () => void;
  onMake: (w: NewPageWish) => void;
  /** A file made elsewhere is now a page: its key. */
  onAdded: (key: string) => void;
}) {
  const kinds = usePageKinds();
  const [choosing, setChoosing] = useState(!!existing);
  const [wish, setWish] = useState(lastWish);
  const make = () => {
    localStorageSet(LAST_KEY, `${wish.type} ${wish.paper} ${wish.half ? 'half' : 'whole'}`);
    onClose();
    onMake(wish);
  };
  if (choosing)
    return (
      <Dialog title="Add from Files" onClose={onClose}>
        <p class="muted nb-np-where">{where}</p>
        <ExistingFiles
          notebook={notebook}
          after={after}
          onAdded={(key) => {
            onClose();
            onAdded(key);
          }}
        />
      </Dialog>
    );
  return (
    <Dialog title="New page" onClose={onClose}>
      <p class="muted nb-np-where">{where}</p>
      <fieldset class="nb-np-set">
        <legend>Paper</legend>
        <div class="nb-np-papers">
          {PAPERS.map((p) => (
            <button key={p.id} type="button" class={`nb-np-paper ${wish.paper === p.id ? 'on' : ''}`} aria-pressed={wish.paper === p.id} onClick={() => setWish({ ...wish, paper: p.id })}>
              <span class={`nb-np-sheet ${p.cls}`} aria-hidden="true" />
              {p.label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="nb-np-set">
        <legend>Kind</legend>
        <div class="chips">
          {kinds.map((t) => (
            <button key={t.type} type="button" class={`chip ${wish.type === t.type ? 'on' : ''}`} aria-pressed={wish.type === t.type} onClick={() => setWish({ ...wish, type: t.type })}>
              {newPageIcon(t)} {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      {wish.type === DRAWING && (
        <fieldset class="nb-np-set">
          <legend>Size</legend>
          <div class="chips">
            {SIZES.map((size) => (
              <button key={size.label} type="button" class={`chip ${wish.half === size.half ? 'on' : ''}`} aria-pressed={wish.half === size.half} onClick={() => setWish({ ...wish, half: size.half })}>
                {size.label}
              </button>
            ))}
          </div>
          <p class="muted small nb-np-hint">{SIZES.find((size) => size.half === wish.half)!.hint}</p>
        </fieldset>
      )}
      <button type="button" class="primary" onClick={make}>
        Add page
      </button>
      <button type="button" class="nb-np-existing" onClick={() => setChoosing(true)}>
        Add from Files…
      </button>
    </Dialog>
  );
}
