// A notebook's sections (D79): optional, named, coloured groups of pages, each starting at a
// divider. Making one, changing one (name, colour, a new page in it, delete) and moving a page into
// one. Each change is one undo step on the server; the book reloads with it.
import { useState } from 'preact/hooks';
import { change, del, newId, patch, post } from '../../core/api';
import { useFileTypes, type FileItem, type FileTypeDef } from '../../core/registry';
import { Dialog } from '../../core/ui';
import { layerKey, PAGE_KINDS } from './layer-model';
import { COLORS, patternOf, sectionOfPage, type Book, type Section } from './model';

const NAME_MAX = 60;

/** The first cover colour no section has yet (charcoal last), as the server picks. */
export function freeColor(sections: Section[]): string {
  const used = new Set(sections.map((s) => s.color));
  return COLORS.find((c) => !used.has(c) && c !== 'charcoal') ?? COLORS[sections.length % COLORS.length];
}

/** A small swatch of a section's colour (a pattern on E-ink). */
export const SectionChip = ({ color }: { color: string }) => <span class="nb-sec-chip" data-pat={patternOf(color)} style={`--sec: var(--nb-${color})`} aria-hidden="true" />;

function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <fieldset class="nb-sec-colors">
      <legend>Colour</legend>
      {COLORS.map((c) => (
        <button key={c} type="button" class={`nb-swatch ${value === c ? 'on' : ''}`} data-pat={patternOf(c)} style={`--cover: var(--nb-${c})`} aria-label={c} aria-pressed={value === c} onClick={() => onPick(c)} />
      ))}
    </fieldset>
  );
}

/** New section: a name and a colour; it begins at the end of the book (empty) or before a page. */
export function NewSectionDialog({ book, before: start = '', onClose, onMade }: { book: Book; before?: string; onClose: () => void; onMade?: (s: Section) => void }) {
  const sections = book.sections ?? [];
  const [name, setName] = useState('');
  const [color, setColor] = useState(() => freeColor(sections));
  const [before, setBefore] = useState(start);
  const ok = !!name.trim();
  const save = async () => {
    if (!ok) return;
    onClose();
    const r = await change(() => post<{ section: Section }>(`/notebooks/${book.notebook.id}/sections`, { id: newId(), name: name.trim(), color, before: before || null }), 'Section made');
    if (r?.section) onMade?.(r.section);
  };
  return (
    <Dialog title="New section" onClose={onClose}>
      <form class="stack" onSubmit={(e) => (e.preventDefault(), save())}>
        <label>
          Name
          <input value={name} autoFocus maxLength={NAME_MAX} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <Swatches value={color} onPick={setColor} />
        {book.pages.length > 0 && (
          <label>
            Begins
            <select value={before} onChange={(e) => setBefore((e.target as HTMLSelectElement).value)}>
              <option value="">At the end of the book (no pages yet)</option>
              {book.pages.map((p, i) => (
                <option key={p.id} value={layerKey(p.type, p.id)}>
                  Before page {i + 1}: {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button class="primary" disabled={!ok}>
          Make section
        </button>
      </form>
    </Dialog>
  );
}

/** A section's menu: rename, colour, a new page in it, delete (its pages stay, joining the section before it). */
export function SectionDialog({ book, section, onClose, onNewPage }: { book: Book; section: Section; onClose: () => void; onNewPage: (type: string, section: string) => void }) {
  const types = useFileTypes();
  const kinds = PAGE_KINDS.map((k) => types.find((t) => t.type === k)).filter((t): t is FileTypeDef => !!t);
  const [name, setName] = useState(section.name);
  const [sure, setSure] = useState(false);
  const url = `/notebooks/${book.notebook.id}/sections/${section.id}`;
  const sections = book.sections ?? [];
  const prev = sections[sections.findIndex((s) => s.id === section.id) - 1];
  const rename = () => {
    const n = name.trim();
    if (!n || n === section.name) return;
    onClose();
    void change(() => patch(url, { name: n }), 'Section renamed');
  };
  return (
    <Dialog title={section.name} onClose={onClose}>
      <form class="row nb-sec-rename" onSubmit={(e) => (e.preventDefault(), rename())}>
        <label class="nb-sec-name">
          Name
          <input value={name} maxLength={NAME_MAX} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <button disabled={!name.trim() || name.trim() === section.name}>Rename</button>
      </form>
      <Swatches value={section.color} onPick={(c) => c !== section.color && (onClose(), void change(() => patch(url, { color: c }), 'Section colour changed'))} />
      <fieldset class="nb-sec-new">
        <legend>New page in this section</legend>
        <div class="chips">
          {kinds.map((t) => (
            <button key={t.type} type="button" class="chip" onClick={() => (onClose(), onNewPage(t.type, section.id))}>
              {t.create?.[0]?.icon} {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      {sure ? (
        <div class="nb-sec-sure">
          <p>
            Delete the section “{section.name}”? Its {section.count === 1 ? 'page stays' : `${section.count} pages stay`}
            {section.count ? `, joining ${prev ? `“${prev.name}”` : 'the pages before the first section'}` : ''}.
          </p>
          <div class="row">
            <button type="button" class="danger" onClick={() => (onClose(), void change(() => del(url), 'Section deleted'))}>
              Delete section
            </button>
            <button type="button" onClick={() => setSure(false)}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <button type="button" class="danger nb-sec-del" onClick={() => setSure(true)}>
          Delete section…
        </button>
      )}
    </Dialog>
  );
}

/** Move a page to a section, or out of every section; it goes last in the one chosen. */
export function MoveToSectionDialog({ book, page, onClose }: { book: Book; page: FileItem; onClose: () => void }) {
  const sections = book.sections ?? [];
  const at = book.pages.findIndex((p) => p.id === page.id && p.type === page.type);
  const now = sectionOfPage(sections, at)?.id ?? null;
  const move = (section: string | null) => {
    onClose();
    if (section === now) return;
    void change(() => post(`/notebooks/${book.notebook.id}/move-pages`, { pages: [layerKey(page.type, page.id)], section }), 'Page moved');
  };
  const choice = (id: string | null, label: string, color?: string) => (
    <li key={id ?? ''}>
      <button type="button" class={`nb-sec-pick ${id === now ? 'on' : ''}`} aria-current={id === now ? 'true' : undefined} onClick={() => move(id)}>
        {color ? <SectionChip color={color} /> : <span class="nb-sec-chip none" aria-hidden="true" />}
        <span>{label}</span>
        {id === now && <span class="nb-sec-here">here now</span>}
      </button>
    </li>
  );
  return (
    <Dialog title={`Move “${page.name}” to a section`} onClose={onClose}>
      <ul class="nb-sec-picks">
        {choice(null, 'No section (before the first)')}
        {sections.map((s) => choice(s.id, s.name, s.color))}
      </ul>
    </Dialog>
  );
}
