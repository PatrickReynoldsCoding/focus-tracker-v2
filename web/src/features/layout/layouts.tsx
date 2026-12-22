// The layouts project pages pick from (DECISIONS D93): Standard, the ones made here, or a project's own.
// On a computer a "Layout: …" button on the page opens a menu; everywhere the page's settings list them
// with rename and delete. A layout is a set of pills with their places, shared by the projects using it.

import { useState } from 'preact/hooks';
import { say, undo } from '../../core/api';
import { Menu, MenuItem } from '../../core/menu';
import { Dialog } from '../../core/ui';
import { LAYOUT_STARTS, startPills, type LayoutStart } from './members';
import { chooseLayout, createLayout, deleteLayout, OWN, renameLayout, STANDARD, type NamedLayout, type Pill } from './store';

const NAME_MAX = 40;
const LAYOUTS_MAX = 12;

/** What the page knows about its project's layout. */
export interface LayoutChoice {
  project: { id: string; name: string };
  /** The one in use: STANDARD, OWN or a layout's id. */
  now: string;
  layouts: NamedLayout[];
  /** The pills on screen, and the usual ones (what a new layout can start from). */
  pills: () => Pill[];
  usual: () => Pill[];
}

const nameOf = (c: LayoutChoice, id = c.now) => (id === OWN ? 'Only this project' : (c.layouts.find((l) => l.id === id)?.name ?? 'Standard'));
const options = (c: LayoutChoice) => [STANDARD, ...c.layouts.map((l) => l.id), OWN];

async function choose(c: LayoutChoice, id: string) {
  if (id === c.now) return;
  if (await chooseLayout(c.project.id, id, c.pills())) say(id === OWN ? `${c.project.name} now has a layout of its own.` : `${c.project.name} uses the layout “${nameOf(c, id)}”.`, 'info', { label: 'Undo', run: undo });
}

/** The button on a project's page (a computer). */
export function LayoutButton({ choice, onManage }: { choice: LayoutChoice; onManage: () => void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [making, setMaking] = useState(false);
  const run = (fn: () => void) => () => {
    setAnchor(null);
    fn();
  };
  return (
    <>
      <button class="ghost small secs-layout" aria-haspopup="menu" title="Choose this page’s layout" onClick={(e) => setAnchor(e.currentTarget as HTMLElement)}>
        Layout: {nameOf(choice)} ▾
      </button>
      {anchor && (
        <Menu anchor={anchor} align="start" label="Layout" onClose={() => setAnchor(null)}>
          {options(choice).map((id) => (
            <MenuItem key={id} icon={id === choice.now ? '✓' : ''} onClick={run(() => void choose(choice, id))}>
              {nameOf(choice, id)}
            </MenuItem>
          ))}
          {choice.layouts.length < LAYOUTS_MAX && (
            <MenuItem icon="+" onClick={run(() => setMaking(true))}>
              New layout…
            </MenuItem>
          )}
          {choice.layouts.length > 0 && (
            <MenuItem icon="✎" onClick={run(onManage)}>
              Rename or delete…
            </MenuItem>
          )}
        </Menu>
      )}
      {making && <NewLayout choice={choice} onClose={() => setMaking(false)} />}
    </>
  );
}

/** The list in the page's settings. */
export function LayoutList({ choice }: { choice: LayoutChoice }) {
  const [dialog, setDialog] = useState<'new' | NamedLayout | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const remove = async (l: NamedLayout) => setNotice((await deleteLayout(l.id)) ? `“${l.name}” deleted. Its projects use Standard.` : null);
  return (
    <section>
      <h3>Layout</h3>
      <p class="muted small">{choice.now === OWN ? 'Changes here stay on this project.' : 'Changes here show on every project that uses this layout.'}</p>
      <ul class="pl-in ly-list" role="radiogroup" aria-label="Layout">
        {options(choice).map((id) => {
          const named = choice.layouts.find((l) => l.id === id);
          return (
            <li key={id}>
              <button class="ly-pick" role="radio" aria-checked={id === choice.now} onClick={() => void choose(choice, id)}>
                <span class="ly-dot" aria-hidden="true" />
                {nameOf(choice, id)}
              </button>
              {named && (
                <span class="row tight">
                  <button class="icon" aria-label={`Rename ${named.name}`} onClick={() => setDialog(named)}>
                    ✎
                  </button>
                  <button class="icon" aria-label={`Delete ${named.name}`} onClick={() => void remove(named)}>
                    ✕
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {notice && (
        <div class="pl-notice" role="status">
          <span>{notice}</span>
          <button
            class="small"
            onClick={() => {
              setNotice(null);
              undo();
            }}
          >
            Undo
          </button>
        </div>
      )}
      <button class="ghost" disabled={choice.layouts.length >= LAYOUTS_MAX} onClick={() => setDialog('new')}>
        + New layout
      </button>
      {dialog === 'new' && <NewLayout choice={choice} onClose={() => setDialog(null)} />}
      {dialog && dialog !== 'new' && <RenameLayout layout={dialog} onClose={() => setDialog(null)} />}
    </section>
  );
}

function NewLayout({ choice, onClose }: { choice: LayoutChoice; onClose: () => void }) {
  const [name, setName] = useState('');
  const [start, setStart] = useState<LayoutStart>('copy');
  const make = async () => {
    const title = name.trim();
    if (!title) return;
    onClose();
    const pills = start === 'copy' ? choice.pills() : startPills(choice.usual(), start);
    if (await createLayout(choice.project.id, title, pills, start === 'copy')) say(`${choice.project.name} uses the new layout “${title}”. Other projects can pick it too.`, 'info', { label: 'Undo', run: undo });
  };
  return (
    <Dialog title="New layout" onClose={onClose}>
      <form
        class="pl-editor"
        onSubmit={(e) => {
          e.preventDefault();
          void make();
        }}
      >
        <label>
          Name
          <input value={name} maxLength={NAME_MAX} placeholder="Writing, Building…" required onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <fieldset class="ly-starts">
          <legend>Start from</legend>
          {LAYOUT_STARTS.map((s) => (
            <label key={s.id} class="inline">
              <input type="radio" name="layout-start" checked={start === s.id} onChange={() => setStart(s.id)} />
              {s.label}
            </label>
          ))}
        </fieldset>
        <div class="row">
          <button class="primary" type="submit" disabled={!name.trim()}>
            Make layout
          </button>
          <button type="button" class="ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function RenameLayout({ layout, onClose }: { layout: NamedLayout; onClose: () => void }) {
  const [name, setName] = useState(layout.name);
  return (
    <Dialog title={`Rename “${layout.name}”`} onClose={onClose}>
      <form
        class="pl-editor"
        onSubmit={(e) => {
          e.preventDefault();
          onClose();
          if (name.trim() && name.trim() !== layout.name) void renameLayout(layout.id, name.trim());
        }}
      >
        <label>
          Name
          <input value={name} maxLength={NAME_MAX} required onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <div class="row">
          <button class="primary" type="submit">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
