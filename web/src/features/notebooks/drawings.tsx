// Drawings (DECISIONS D99): the notebook page to draw on, as a file on the Files tab. It opens in its
// notebook, at its page. One moved out of its notebook is only shown, as the pens are the notebook's.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { del, get, patch } from '../../core/api';
import { FileHeaderAddons, registerFileType, registerRoute } from '../../core/registry';
import { FileGlyph, Loading, replaceRoute, useData } from '../../core/ui';
import { DRAWING, footOf, layerKey, normalize } from './layer-model';
import { LayerView } from './Layer';
import { LayerStore } from './layer-store';
import { FLAG, forgetFace, keepRibbon } from './model';

type Drawing = { id: string; name: string };

registerFileType({
  type: DRAWING,
  group: { id: 'drawings', label: 'Drawings', order: 35 },
  label: 'Drawing',
  order: 35,
  feature: FLAG,
  icon: (_f, size) => (
    <FileGlyph tint="orange" size={size}>
      <svg viewBox="0 0 24 24" width="68%" height="68%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
        <path d="M3 15c2-7 5-10 6.5-8.5S6 17 8.5 18s4-9 6.5-8.5-1.5 7 1 7.5 3.5-2 5-4" />
      </svg>
    </FileGlyph>
  ),
  href: (f) => `#/drawing/${f.id}`,
  rename: (f, name) => patch(`/drawings/${f.id}`, { name }),
  remove: (f) => del(`/drawings/${f.id}`),
});

function DrawingPage({ id }: { id: string }) {
  const { data: drawing, error } = useData<Drawing>(`/drawings/${id}`);
  const [inNoNotebook, setInNoNotebook] = useState(false);
  // Asked afresh, not with useData: its saved copy could open the notebook the drawing has left.
  useEffect(() => {
    let live = true;
    get<{ notebooks: { id: string }[] }>(`/notebooks/of/${DRAWING}/${id}`)
      .then(({ notebooks: [notebook] }) => {
        if (!live) return;
        if (!notebook) return setInNoNotebook(true);
        forgetFace(notebook.id); // or it would open at the page it was last left at
        keepRibbon(notebook.id, layerKey(DRAWING, id));
        replaceRoute(`/nb/${notebook.id}`);
      })
      .catch(() => live && setInNoNotebook(true));
    return () => void (live = false);
  }, [id]);
  if (!drawing || !inNoNotebook) return <Loading error={error} />;
  return <LooseDrawing drawing={drawing} />;
}

function LooseDrawing({ drawing }: { drawing: Drawing }) {
  const { data } = useData<{ data: unknown }>(`/layers/${DRAWING}/${drawing.id}`);
  const layer = useMemo(() => normalize(data?.data), [data]);
  const stillStore = useMemo(() => new LayerStore(''), []);
  return (
    <div class="stack">
      <div class="page-head">
        <a href="#/files" class="muted back">
          ← Files
        </a>
        <h1>{drawing.name}</h1>
        <div class="meta">
          <FileHeaderAddons file={{ type: DRAWING, id: drawing.id, name: drawing.name }} />
        </div>
      </div>
      <p class="muted">Move it into a notebook to draw on it.</p>
      {/* As tall as what is drawn: a drawing for one side of the book is taller than a full spread. */}
      <div class="nb-loose-drawing" style={`aspect-ratio: 1000 / ${Math.max(625, Math.ceil(footOf(layer)) + 24)}`}>
        <LayerView layer={layer} store={stillStore} k={layerKey(DRAWING, drawing.id)} />
      </div>
    </div>
  );
}

registerRoute({ id: 'drawing', prefix: '/drawing', tab: 'files', feature: FLAG, render: ({ params }) => <DrawingPage key={params[0]} id={params[0]} /> });
