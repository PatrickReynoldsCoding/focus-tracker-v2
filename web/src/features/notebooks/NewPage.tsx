// The ＋ on every page (D96): a new page straight after it, on the paper chosen, of any kind, or a
// full spread: one big page across both sides of the open book, with no crease.
import { useState } from 'preact/hooks';
import { localStorageGet, localStorageSet } from '../../core/api';
import { useFileTypes, type FileTypeDef } from '../../core/registry';
import { Dialog } from '../../core/ui';
import { PAGE_KINDS } from './layer-model';
import { PAPERS, type Paper } from './model';

export type NewPageWish = { type: string; paper: Paper; spread: boolean };
const LAST_KEY = 'ft.nb.newpage';

/** The kind and paper chosen last time on this device (a spread is asked for each time). */
function lastWish(): NewPageWish {
  const [type, paper] = (localStorageGet(LAST_KEY) ?? '').split(' ');
  return { type: (PAGE_KINDS as readonly string[]).includes(type) ? type : 'note', paper: PAPERS.some((p) => p.id === paper) ? (paper as Paper) : 'lined', spread: false };
}

export function NewPageDialog({ where, onClose, onMake }: { where: string; onClose: () => void; onMake: (w: NewPageWish) => void }) {
  const types = useFileTypes();
  const kinds = PAGE_KINDS.map((k) => types.find((t) => t.type === k)).filter((t): t is FileTypeDef => !!t);
  const [wish, setWish] = useState(lastWish);
  const make = () => {
    localStorageSet(LAST_KEY, `${wish.type} ${wish.paper}`);
    onClose();
    onMake(wish);
  };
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
        <legend>Size</legend>
        <div class="nb-np-papers">
          {[false, true].map((s) => (
            <button key={String(s)} type="button" class={`nb-np-paper ${wish.spread === s ? 'on' : ''}`} aria-pressed={wish.spread === s} onClick={() => setWish({ ...wish, spread: s })}>
              <span class={`nb-np-size ${s ? 'both' : ''}`} aria-hidden="true" />
              {s ? 'Full spread' : 'One page'}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset class="nb-np-set">
        <legend>Kind</legend>
        <div class="chips">
          {kinds.map((t) => (
            <button key={t.type} type="button" class={`chip ${wish.type === t.type ? 'on' : ''}`} aria-pressed={wish.type === t.type} onClick={() => setWish({ ...wish, type: t.type })}>
              {t.create?.[0]?.icon} {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      <button type="button" class="primary" onClick={make}>
        Add page
      </button>
    </Dialog>
  );
}
