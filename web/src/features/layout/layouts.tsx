// The layouts project pages pick from (DECISIONS D93, D94): Standard, the ready-made ones, the ones made
// here, or a project's own, each with a small picture of the page (picture.tsx). On a computer the
// "Layout: …" button on the page opens the picker; everywhere it is also in the page's settings. A
// layout is a set of pills with their places, shared by the projects using it.

import { useState } from 'preact/hooks';
import { READY_LAYOUTS } from '../../../../src/core/ready-layouts';
import { say, undo } from '../../core/api';
import type { PanelDef } from '../../core/registry';
import { Dialog } from '../../core/ui';
import { LayoutPicture } from './picture';
import { chooseLayout, createLayout, deleteLayout, OWN, placeOf, renameLayout, STANDARD, useLayout, type NamedLayout, type Pill } from './store';

const NAME_MAX = 40;
const LAYOUTS_MAX = 12;

/** What the page knows about its project's layout. */
export interface LayoutChoice {
  project: { id: string; name: string };
  /** The one in use: STANDARD, OWN or a layout's id. */
  now: string;
  /** The ones made here. */
  layouts: NamedLayout[];
  /** The pills on screen. */
  pills: () => Pill[];
  /** What the pictures draw: the project's panels and their props. */
  panels: PanelDef<any>[];
  props: any;
}

type Option = { id: string; name: string; hint: string; mine?: NamedLayout };
const optionsOf = (c: LayoutChoice): Option[] => [
  { id: STANDARD, name: 'Standard', hint: 'Used until you pick another' },
  ...READY_LAYOUTS,
  ...c.layouts.map((l) => ({ id: l.id, name: l.name, hint: 'Made by you', mine: l })),
  { id: OWN, name: 'Only this project', hint: c.now === OWN ? 'Changes stay on this project' : 'A copy of this page to change' },
];
const nameOf = (c: LayoutChoice, id = c.now) => optionsOf(c).find((o) => o.id === id)?.name ?? 'Standard';

async function choose(c: LayoutChoice, id: string) {
  if (id === c.now) return;
  if (await chooseLayout(c.project.id, id, c.pills())) say(id === OWN ? `${c.project.name} now has a layout of its own.` : `${c.project.name} uses the layout “${nameOf(c, id)}”.`, 'info', { label: 'Undo', run: undo });
}

/** The button on a project's page (a computer). */
export function LayoutButton({ choice, onOpen }: { choice: LayoutChoice; onOpen: () => void }) {
  return (
    <button class="ghost small secs-layout" aria-haspopup="dialog" title="Choose this page’s layout" onClick={onOpen}>
      Layout: {nameOf(choice)} ▾
    </button>
  );
}

/** What it opens. Kept by the page, not by its sections: those are drawn afresh when the layout changes. */
export function LayoutDialog({ choice, onClose }: { choice: LayoutChoice; onClose: () => void }) {
  return (
    <Dialog title="Layout" onClose={onClose} wide>
      <div class="pl-settings">
        <section>
          <LayoutPicker choice={choice} onDone={onClose} />
        </section>
      </div>
    </Dialog>
  );
}

/** The part of the page's settings. */
export function LayoutSettings({ choice }: { choice: LayoutChoice }) {
  return (
    <section>
      <h3>Layout</h3>
      <LayoutPicker choice={choice} />
    </section>
  );
}

function LayoutPicker({ choice, onDone }: { choice: LayoutChoice; onDone?: () => void }) {
  const [dialog, setDialog] = useState<'new' | NamedLayout | null>(null);
  // Messages of the page are behind the dialog, so what can be undone is said here.
  const [notice, setNotice] = useState<string | null>(null);
  const remove = async (l: NamedLayout) => setNotice((await deleteLayout(l.id)) ? `“${l.name}” deleted. Its projects use Standard.` : null);
  return (
    <>
      <p class="muted small">{choice.now === OWN ? 'Changes to this page stay on this project.' : 'Changes to a layout show on every project that uses it.'} The headings are sections on a computer and pills on a phone.</p>
      <div class="ly-tiles" role="radiogroup" aria-label="Layout">
        {optionsOf(choice).map((o) => (
          <Tile
            key={o.id}
            option={o}
            choice={choice}
            onPick={() => {
              onDone?.();
              void choose(choice, o.id);
            }}
            onRename={() => o.mine && setDialog(o.mine)}
            onDelete={() => o.mine && void remove(o.mine)}
          />
        ))}
      </div>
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
        + New layout from this page
      </button>
      {dialog === 'new' && <NewLayout choice={choice} onClose={() => setDialog(null)} onMade={onDone} />}
      {dialog && dialog !== 'new' && <RenameLayout layout={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

function Tile({ option: o, choice, onPick, onRename, onDelete }: { option: Option; choice: LayoutChoice; onPick: () => void; onRename: () => void; onDelete: () => void }) {
  const on = o.id === choice.now;
  // A project's own starts as a copy of the page, so until it has one the picture is the page's.
  const data = useLayout(placeOf(o.id === OWN ? choice.now : o.id, choice.project.id));
  return (
    <div class={`ly-tile ${on ? 'on' : ''} ${o.mine ? 'mine' : ''}`}>
      <button class="ly-pick" role="radio" aria-checked={on} aria-label={`${o.name}: ${o.hint}`} onClick={onPick}>
        <LayoutPicture data={data} panels={choice.panels} props={choice.props} />
        <span class="ly-name">
          {on && <span aria-hidden="true">✓ </span>}
          {o.name}
        </span>
        <span class="muted small">{o.hint}</span>
      </button>
      {o.mine && (
        <span class="ly-acts">
          <button class="icon" aria-label={`Rename ${o.name}`} title="Rename" onClick={onRename}>
            ✎
          </button>
          <button class="icon" aria-label={`Delete ${o.name}`} title="Delete" onClick={onDelete}>
            ✕
          </button>
        </span>
      )}
    </div>
  );
}

function NewLayout({ choice, onClose, onMade }: { choice: LayoutChoice; onClose: () => void; onMade?: () => void }) {
  const [name, setName] = useState('');
  const make = async () => {
    const title = name.trim();
    if (!title) return;
    onClose();
    onMade?.();
    if (await createLayout(choice.project.id, title, choice.pills())) say(`${choice.project.name} uses the new layout “${title}”. Other projects can pick it too.`, 'info', { label: 'Undo', run: undo });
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
          <input value={name} maxLength={NAME_MAX} placeholder="Building, Study…" required onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <p class="muted small">It starts as a copy of this page. To start from another layout, pick that one first.</p>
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
