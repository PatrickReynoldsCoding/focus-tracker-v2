// The sheet "+ Add panel" opens: the panels that are not on this page (or in this pill) yet, each
// with its icon and one line, then one "Add file" entry that opens the file picker. Other features
// can add a tab beside the list (registerAddPanelView: the Panel gallery's Browse panel types), which
// may open the file picker for some file types.

import { useState } from 'preact/hooks';
import { useFlag } from '../../core/features';
import { useAddPanelViews, type FileTypeDef, type PanelAdderProps } from '../../core/registry';
import { Dialog } from '../../core/ui';
import { FilePicker } from './FilePicker';

const titleOf = (p: { id: string; title?: string }) => p.title ?? p.id.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The tab last used on this device (a convenience: the list when it cannot be read). */
const VIEW_KEY = 'ft.addPanel.view';
function lastView(): string {
  try {
    return localStorage.getItem(VIEW_KEY) ?? 'list';
  } catch {
    return 'list';
  }
}
function keepView(v: string) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    /* not kept */
  }
}

type Picking = { accepts?: (t: FileTypeDef) => boolean; hint?: string };

export function AddPanelSheet(props: PanelAdderProps) {
  const { place, where, panels, addPanel, files, onClose } = props;
  const filesTab = useFlag('files-tab');
  const views = useAddPanelViews();
  const [view, setViewState] = useState(() => {
    const v = lastView();
    return views.some((x) => x.id === v) ? v : 'list';
  });
  const setView = (v: string) => (setViewState(v), keepView(v));
  const [picking, setPicking] = useState<Picking | null>(null);
  const canFile = !!files && filesTab;
  const other = views.find((v) => v.id === view);

  if (picking && files) {
    const narrowed = picking.accepts ? { ...files, accepts: (t: FileTypeDef) => files.accepts(t) && picking.accepts!(t), hint: picking.hint ?? files.hint } : files;
    return (
      <Dialog title="Add file" onClose={onClose} wide>
        <FilePicker place={place} files={narrowed} onBack={() => setPicking(null)} onClose={onClose} />
      </Dialog>
    );
  }
  return (
    <Dialog title="Add panel" onClose={onClose} wide cls={other ? 'ap-browsing' : undefined}>
      <div class="ap">
        {views.length > 0 && (
          <div class="ap-views" role="tablist" aria-label="How to choose">
            <button role="tab" aria-selected={!other} onClick={() => setView('list')}>
              Panels
            </button>
            {views.map((v) => (
              <button key={v.id} role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)}>
                {v.label}
              </button>
            ))}
          </div>
        )}
        <p class="muted small ap-where">To {where}.</p>
        {other ? (
          <other.component {...props} files={canFile ? files : null} pickFile={(accepts, hint) => files && setPicking({ accepts, hint })} />
        ) : (
          <>
            <ul class="ap-list" aria-label="Panels">
              {canFile && (
                <li>
                  <button class="ap-row ap-file" onClick={() => setPicking({})}>
                    <span class="ap-icon" aria-hidden="true">
                      ❏
                    </span>
                    <span class="ap-text">
                      <strong>Add file</strong>
                      <span class="muted small">A note, list or whiteboard from Files, or a new one. {files!.hint}</span>
                    </span>
                    <span class="ap-go" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              )}
              {panels.map((p) => (
                <li key={p.id}>
                  <button
                    class="ap-row"
                    onClick={() => {
                      onClose();
                      addPanel(p);
                    }}
                  >
                    <span class="ap-icon" aria-hidden="true">
                      {p.icon ?? '▦'}
                    </span>
                    <span class="ap-text">
                      <strong>{titleOf(p)}</strong>
                      {p.description && <span class="muted small">{p.description}</span>}
                    </span>
                    <span class="ap-go small">Add</span>
                  </button>
                </li>
              ))}
            </ul>
            {!panels.length && (
              <p class="muted small">
                Every panel is here already
                {canFile ? '. Add file puts a note, list or whiteboard here.' : '.'}
              </p>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
