// Add panel's "Browse panel types" (D72): every type of panel that can go on this page, grouped by
// concept, each a card with a live preview; a click adds it to the page as the Add panel list would
// (a type that shows a file opens the file picker for its kinds first).
//
// Two halves, never in one page:
// - `BrowseTypes` is the tab in the real app's Add panel sheet. It works out, with the real data, which
//   types can go on the page and how each is added, puts that in the address of an <iframe> of this
//   app, and does the adding when the frame says a card was clicked (browse-link.ts checks the
//   message's origin and that it came from that frame).
// - `BrowseEmbed` is the frame's page (#/panels?embed&…). The frame runs in gallery mode, so its
//   previews are the panels' own code with the example data and nothing in it is ever saved; the
//   previews are inert, and the frame only ever sends which card was clicked.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useFlags } from '../../core/features';
import { useFileTypes, usePanels, type AddPanelViewProps, type PanelSourceDef as RegistrySource } from '../../core/registry';
import { CONCEPTS, fileTypesOf, placeTypes, useLabel, type Entry, type PanelType } from './catalogue';
import { embedHash, howToAdd, pickedKey, PICK, usableOn, type EmbedParams, type HowToAdd } from './browse-link';
import { galleryTypes } from './entries';
import type { Fixtures } from './fixtures';
import { fixtures } from './sandbox';
import { Guard, usePlaceProps } from './Specimen';
import { useSignal } from '../../core/signal';

/** The catalogue place for an Add panel place: the Desktop page and Today's pills draw Today's panels. */
export const catalogueFor = (place: string) => (place === 'project' ? 'project' : 'today');

// ---------- in the real app: the tab of the Add panel sheet ----------

export function BrowseTypes({ place, panels, addPanel, files, onClose, pickFile }: AddPanelViewProps) {
  const at = catalogueFor(place);
  const flags = useFlags();
  const shown = usePanels<any>(at);
  const fileTypes = useFileTypes();
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);

  const { types, how, accepted } = useMemo(() => {
    const visible = new Set(shown.map((p) => p.id));
    const accepted = new Set(files ? fileTypes.filter(files.accepts).map((t) => t.type) : []);
    const types = placeTypes(galleryTypes(), at, usableOn({ panels: visible, files: accepted, flags }));
    const how = new Map<string, HowToAdd>(types.map((t) => [t.key, howToAdd(t, panels.map((p) => p.id), accepted)]));
    return { types, how, accepted };
  }, [at, shown, fileTypes, files, flags, panels]);

  const act = (t: PanelType) => {
    const h = how.get(t.key);
    if (h === 'add') {
      const p = panels.find((x) => t.uses.some((u) => u.what === 'panel' && u.id === x.id));
      if (!p) return;
      onClose();
      void addPanel(p);
    } else if (h === 'file' && files) {
      const want = fileTypesOf(t).filter((x) => accepted.has(x));
      pickFile((ft) => want.includes(ft.type), `For “${t.title}”. ${files.hint}`);
    }
  };
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      const key = pickedKey(e, { origin: location.origin, frame: frame.current?.contentWindow }, types.map((t) => t.key));
      const t = key ? types.find((x) => x.key === key) : null;
      if (t) actRef.current(t);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [types]);

  const src = useMemo(
    () =>
      `${location.pathname}${location.search}${embedHash({
        place: at,
        uses: types.flatMap((t) => t.uses.map((u) => u.key)),
        file: types.filter((t) => how.get(t.key) === 'file').map((t) => t.key),
        on: types.filter((t) => how.get(t.key) === 'on').map((t) => t.key),
      })}`,
    [at, types, how],
  );

  return (
    <div class="pb">
      <p class="muted small pb-note">Previews use made-up example data. Click a type to add it{files ? '; a note, list or whiteboard asks which file' : ''}.</p>
      <div class="pb-frame">
        {!loaded && <p class="muted pb-loading">Loading the previews…</p>}
        <iframe ref={frame} src={src} title="Panel types you can add" sandbox="allow-scripts allow-same-origin" onLoad={() => setLoaded(true)} />
      </div>
    </div>
  );
}

// ---------- in the frame: the cards ----------

const PREVIEW_PX = 480;

export function BrowseEmbed({ p }: { p: EmbedParams }) {
  const f = useSignal(fixtures)!;
  const types = useMemo(() => placeTypes(galleryTypes(), p.place, (e) => p.uses.has(e.key)), [p]);
  useEffect(() => {
    document.documentElement.classList.add('pb-embed');
  }, []);
  const pick = (t: PanelType) => {
    if (p.how.get(t.key) === 'on') return;
    // Only to this app's own origin, and only which card it was.
    if (window.parent !== window) window.parent.postMessage({ type: PICK, key: t.key }, location.origin);
  };
  const groups = CONCEPTS.map((g) => ({ g, types: types.filter((t) => t.concept === g.id) })).filter((x) => x.types.length);
  if (!types.length) return <p class="empty">No panel type can be added here.</p>;
  return (
    <div class="pb-embed-page">
      {groups.map(({ g, types }) => (
        <section key={g.id} class="pb-group">
          <h2>{g.label}</h2>
          <div class="pb-grid">
            {types.map((t) => (
              <Card key={t.key} t={t} how={p.how.get(t.key) ?? 'add'} f={f} place={p.place} onPick={() => pick(t)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const CTA: Record<HowToAdd, string> = { add: 'Add', file: 'Choose a file…', on: 'On this page' };

function Card({ t, how, f, place, onPick }: { t: PanelType; how: HowToAdd; f: Fixtures; place: string; onPick: () => void }) {
  const e = t.uses[0];
  const off = how === 'on';
  // A grid panel's description is written for Add panel; a source's kinds describe their code.
  const about = t.uses.find((u) => u.what === 'panel')?.description;
  return (
    <div
      class={`pb-card${off ? ' on' : ''}`}
      role="button"
      tabIndex={off ? -1 : 0}
      aria-disabled={off}
      aria-label={off ? `${t.title}, on this page` : `${CTA[how] === 'Add' ? 'Add' : 'Choose a file for'} ${t.title}`}
      data-type={t.key}
      onClick={onPick}
      onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), onPick())}
    >
      <header class="pb-head">
        <b>{t.uses.find((u) => u.what === 'panel')?.panel?.icon ?? ''} {t.title}</b>
        <span class={`pb-cta ${how}`}>{CTA[how]}</span>
      </header>
      <p class="pb-uses">{t.uses.map(useLabel).join(' · ')}</p>
      {about && <p class="pb-about">{about}</p>}
      <div class="pb-prev" inert>
        <div class="pb-prev-in" style={{ width: `${PREVIEW_PX}px` }}>
          <Guard>{e.what === 'source' ? <SourcePreview e={e} f={f} place={place} /> : <PanelPreview e={e} f={f} place={place} />}</Guard>
        </div>
      </div>
    </div>
  );
}

function PanelPreview({ e, f, place }: { e: Entry; f: Fixtures; place: string }) {
  const { props, error } = usePlaceProps(place, f);
  if (!props) return <p class="pg-none">{error ?? 'Loading…'}</p>;
  return e.panel!.render(props);
}

function SourcePreview({ e, f, place }: { e: Entry; f: Fixtures; place: string }) {
  const { props, error } = usePlaceProps(place, f);
  const S = e.source as RegistrySource<any>;
  if (!props) return <p class="pg-none">{error ?? 'Loading…'}</p>;
  return (
    <S.Provide props={props}>
      {(all) => {
        const p = all.find((x) => x.variant === e.variant?.id);
        return p ? p.render(props) : <p class="pg-none">No example yet.</p>;
      }}
    </S.Provide>
  );
}
