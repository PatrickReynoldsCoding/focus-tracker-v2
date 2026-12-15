// A panel's ⚙ Panel settings (D84), the same for every panel on a page that is arranged freely: its
// name here, whether it grows to fit what it shows (the usual) or keeps its height and scrolls, the
// panel's own settings (a list's display, colour and project), and its actions (Pop out, Remove).

import { useState } from 'preact/hooks';
import type { OwnSettings, PanelAction } from '../../core/registry';
import { useSignal, type Signal } from '../../core/signal';
import { Dialog } from '../../core/ui';
import type { PanelPrefs } from './store';

const TITLE_MAX = 60;

export function PanelSettings({
  name,
  ownName,
  where,
  prefs,
  own,
  actions,
  onPrefs,
  onRemove,
  removeLabel,
  onClose,
}: {
  /** The panel's name as shown now; `ownName` its name before any rename (null: it has no title to rename). */
  name: string;
  ownName: string | null;
  /** Where these settings apply, for people ('Today', 'the pill “Home”'). */
  where: string;
  prefs: PanelPrefs;
  own: Signal<OwnSettings | null>;
  actions: PanelAction[];
  onPrefs: (next: PanelPrefs) => void;
  onRemove?: () => void;
  removeLabel: string;
  onClose: () => void;
}) {
  const ownSettings = useSignal(own);
  const [title, setTitle] = useState(prefs.title ?? '');
  const grow = prefs.grow !== false;
  const saveTitle = () => {
    const next = title.trim().slice(0, TITLE_MAX);
    if (next !== (prefs.title ?? '')) onPrefs({ ...prefs, title: next || undefined });
  };
  const run = (a: PanelAction) => {
    saveTitle();
    onClose();
    a.run();
  };
  return (
    <Dialog title={`${name}: panel settings`} onClose={() => (saveTitle(), onClose())} cls="panel-settings">
      <div class="stack">
        <p class="muted small">For this panel on {where}.</p>
        {ownName !== null && (
          <label>
            Name
            <span class="row tight">
              <input
                type="text"
                maxLength={TITLE_MAX}
                value={title}
                placeholder={ownName}
                onInput={(e) => setTitle((e.target as HTMLInputElement).value)}
                onBlur={saveTitle}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              {prefs.title && (
                <button
                  type="button"
                  class="ghost small"
                  onClick={() => {
                    setTitle('');
                    onPrefs({ ...prefs, title: undefined });
                  }}
                >
                  Use its own name
                </button>
              )}
            </span>
          </label>
        )}
        <div class="seg-radio" role="radiogroup" aria-label="Height">
          <strong>Height</strong>
          <label class={grow ? 'on' : ''}>
            <input type="radio" name="panel-grow" checked={grow} onChange={() => onPrefs({ ...prefs, grow: undefined })} /> Grow to fit
            <small class="muted">As tall as what it shows, with no scroll bar; the panels below move down.</small>
          </label>
          <label class={grow ? '' : 'on'}>
            <input type="radio" name="panel-grow" checked={!grow} onChange={() => onPrefs({ ...prefs, grow: false })} /> Keep its height
            <small class="muted">At most the height you give it (drag its bottom edge while arranging); more scrolls inside.</small>
          </label>
        </div>
        {ownSettings && (
          <section class="panel-own-settings">
            <strong>{ownName ?? name}</strong>
            {ownSettings.render()}
          </section>
        )}
        <div class="row">
          {actions.map((a) => (
            <button key={a.label} type="button" class="ghost" onClick={() => run(a)}>
              {a.icon ? `${a.icon} ` : ''}
              {a.label}
            </button>
          ))}
          {onRemove && (
            <button type="button" class="ghost danger" onClick={() => (onClose(), onRemove())}>
              ✕ {removeLabel}
            </button>
          )}
          <button type="button" class="primary" onClick={() => (saveTitle(), onClose())}>
            Done
          </button>
        </div>
      </div>
    </Dialog>
  );
}
