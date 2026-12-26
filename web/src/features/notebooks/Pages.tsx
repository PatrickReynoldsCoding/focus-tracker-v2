// What a notebook's pages show (D79), drawn on paper: a note's text, a list's or to-do's items, a
// whiteboard's picture, the Contents and a last page to add one. A page's file is loaded only while
// the page is near the open spread; further away it is blank paper with its title.
import { Fragment, type ComponentChildren } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import { useFileTypes, type FileTypeDef } from '../../core/registry';
import { newPageIcon, usePageKinds } from './kinds';
import { DRAWING, layerKey } from './layer-model';
import type { LayerStore } from './layer-store';
import { pagesLabel, paperIdOf, PAPERS, patternOf, type PageFile, type Section } from './model';
import { OpenButton, RollPage, type RollHub } from './Roll';

export type Face =
  | { kind: 'contents' }
  /** `half`: the side of a full spread this face is, when the book lies open at two pages (D97). */
  | { kind: 'page'; file: PageFile; num: number; half?: 'l' | 'r' }
  | { kind: 'divider'; section: Section }
  | { kind: 'new' }
  | { kind: 'blank' };

/** The faces of a book: Contents, the pages with each section's divider before its first page, and
 *  the New page last. `pageFace[i]` is the face of page i. Dividers are not numbered. With two
 *  pages side by side (`double`) a full spread is two faces, the first on the left (an even index):
 *  a blank page comes before it where it would fall on the right. */
export function bookFaces(pages: PageFile[], sections: Section[], double = false): { faces: Face[]; pageFace: number[]; dividerFace: number[] } {
  const faces: Face[] = [{ kind: 'contents' }];
  const pageFace: number[] = [];
  const dividerFace: number[] = [];
  let si = 0;
  const dividers = (i: number) => {
    while (si < sections.length && sections[si].first === i) {
      dividerFace.push(faces.length);
      faces.push({ kind: 'divider', section: sections[si++] });
    }
  };
  pages.forEach((file, i) => {
    dividers(i);
    const halves = double && file.spread;
    if (halves && faces.length % 2) faces.push({ kind: 'blank' });
    pageFace.push(faces.length);
    if (halves) faces.push({ kind: 'page', file, num: i + 1, half: 'l' }, { kind: 'page', file, num: i + 1, half: 'r' });
    else faces.push({ kind: 'page', file, num: i + 1 });
  });
  dividers(pages.length);
  faces.push({ kind: 'new' });
  return { faces, pageFace, dividerFace };
}

/** The pages that roll up when what is on them passes the foot (Roll.tsx). */
const ROLLS = new Set(['note', 'list', 'todo', DRAWING]);

/** The paper a face is drawn on. */
export function paperOf(f: Face): string {
  if (f.kind === 'divider') return 'nb-card';
  if (f.kind === 'blank' || f.kind === 'new') return 'nb-plain';
  if (f.kind !== 'page') return 'nb-lined';
  // A whiteboard on no chosen paper keeps its own, finer dots.
  if (f.file.type === 'whiteboard' && !f.file.paper) return 'nb-dots';
  return PAPERS.find((p) => p.id === paperIdOf(f.file))?.cls ?? 'nb-lined';
}

function PageBody({ file, type }: { file: PageFile; type?: FileTypeDef }) {
  if (file.type === 'whiteboard') return file.thumbnail ? <img class="nb-wb" src={`/api/whiteboards/${file.id}/thumbnail`} alt="" draggable={false} /> : <p class="nb-faint">An empty whiteboard.</p>;
  return type?.preview?.(file) ?? (file.url ? <p class="nb-pre">{file.url}</p> : null);
}

/** One face's content. `near`: load and draw the file; otherwise only its title. */
export function FaceContent({ face, near, side, notebookName, pages, sections, onJump, onJumpSection, onSection, onNew, onNewSection, onExisting, hub, store, top, pw, onOpen, onAdd, copy }: {
  face: Face;
  hub: RollHub;
  store: LayerStore;
  /** The content starts this far below the page's top (px), clear of the floating bar; the page is `pw` px wide. */
  top: number;
  pw: number;
  /** ↗: lift the page into the file's own page. */
  onOpen: (face: HTMLElement) => void;
  /** ＋: a new page after this one, on the paper chosen. */
  onAdd: () => void;
  /** A still copy of a page that is drawn live elsewhere (the halves of a full spread, in the leaves). */
  copy?: boolean;
  near: boolean;
  side: 'l' | 'r';
  notebookName: string;
  pages: PageFile[];
  sections: Section[];
  onJump: (index: number) => void;
  /** A section's heading on Contents: turn to it. */
  onJumpSection: (s: Section) => void;
  /** A divider's ⋯: the section's menu. */
  onSection: (s: Section) => void;
  onNew: (type: string) => Promise<void>;
  onNewSection: () => void;
  /** The last page's Add from Files: a file made outside a notebook (D112). */
  onExisting: () => void;
}) {
  const types = useFileTypes();
  const add = <AddButton onAdd={onAdd} />;
  if (face.kind === 'blank') return add;
  if (face.kind === 'contents')
    return (
      <div class="nb-contents">
        <h3>{notebookName}</h3>
        <p class="nb-hand nb-faint">Contents</p>
        {pages.length === 0 && <p class="nb-faint">No pages yet. Turn the page to add one.</p>}
        <ol>
          {pages.map((p, i) => (
            <Fragment key={`${p.type}:${p.id}`}>
              {sections.filter((s) => s.first === i).map((s) => <ContentsHeading key={s.id} s={s} onJump={onJumpSection} />)}
              <li class={sections.length && sections[0].first <= i ? 'nb-toc-in' : undefined}>
                <button type="button" class="nb-toc" data-nb-ui onClick={() => onJump(i)}>
                  <span>{p.name}</span>
                  <i aria-hidden="true" />
                  <span>{i + 1}</span>
                </button>
              </li>
            </Fragment>
          ))}
          {sections.filter((s) => s.first >= pages.length).map((s) => <ContentsHeading key={s.id} s={s} onJump={onJumpSection} />)}
        </ol>
        {add}
      </div>
    );
  if (face.kind === 'new') return <NewPage onNew={onNew} onNewSection={onNewSection} onExisting={onExisting} onAdd={onAdd} side={side} />;
  if (face.kind === 'divider') return <Divider s={face.section} pages={pages} side={side} onJump={onJump} onMenu={onSection} add={add} />;
  const type = types.find((t) => t.type === face.file.type);
  // Notes, lists and to-dos are written on in place; a drawing only takes ink. All roll up when they are longer than the page (Roll.tsx).
  if (ROLLS.has(face.file.type)) return <RollPage hub={hub} store={store} top={top} file={face.file} near={near} label={type?.label ?? face.file.type} num={face.num} side={side} onOpen={onOpen} paper={paperOf(face)} copy={copy} add={add} />;
  return (
    <>
      <span class="nb-kind">{type?.label ?? face.file.type}</span>
      <h3>{face.file.name}</h3>
      <div class="nb-body">{near ? <PageBody file={face.file} type={type} /> : null}</div>
      <span class="nb-pn">{face.num}</span>
      <span class="nb-curl" aria-hidden="true" />
      <OpenButton name={face.file.name} onOpen={onOpen} />
      {add}
      <LayerTop store={store} k={layerKey(face.file.type, face.file.id)} units={(top * 1000) / pw} />
    </>
  );
}

/** A section's heading on the Contents page, written in its colour. */
function ContentsHeading({ s, onJump }: { s: Section; onJump: (s: Section) => void }) {
  return (
    <li class="nb-toc-secli">
      <button type="button" class="nb-toc nb-toc-sechead" data-nb-ui data-pat={patternOf(s.color)} style={`--sec: var(--nb-${s.color})`} onClick={() => onJump(s)}>
        <span>{s.name}</span>
      </button>
    </li>
  );
}

/** A section's divider: card of the section's colour with its name in large handwriting and its pages. */
function Divider({ s, pages, side, onJump, onMenu, add }: { s: Section; pages: PageFile[]; side: 'l' | 'r'; onJump: (index: number) => void; onMenu: (s: Section) => void; add: ComponentChildren }) {
  const own = pages.slice(s.first, s.first + s.count);
  return (
    <div class="nb-divider">
      <button type="button" class="nb-div-more" data-nb-ui aria-label={`Change the section ${s.name}`} title="Change the section" onClick={() => onMenu(s)}>
        ⋯
      </button>
      {add}
      <h3 class="nb-div-name">{s.name}</h3>
      <p class="nb-div-count">{own.length ? pagesLabel(own.length) : 'No pages yet'}</p>
      {own.length > 0 && (
        <ol class="nb-div-list">
          {own.map((p, i) => (
            <li key={`${p.type}:${p.id}`}>
              <button type="button" class="nb-toc" data-nb-ui onClick={() => onJump(s.first + i)}>
                <span>{p.name}</span>
                <i aria-hidden="true" />
                <span>{s.first + i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {side === 'r' && <span class="nb-curl" aria-hidden="true" />}
    </div>
  );
}

/** ＋ on every page: a new page after it (NewPage.tsx). */
function AddButton({ onAdd }: { onAdd: () => void }) {
  return (
    <button type="button" class="nb-open nb-add-page" data-nb-ui aria-label="New page after this one" title="New page after this one" onClick={onAdd}>
      ＋
    </button>
  );
}

/** A page that does not roll: its drawings start where its content does, `units` below the page's top. */
function LayerTop({ store, k, units }: { store: LayerStore; k: string; units: number }) {
  useLayoutEffect(() => store.setScroll(k, -units, null), [store, k, units]);
  return null;
}

/** The last page: one tap makes a page of that kind and turns to it (no name, no dialog). */
function NewPage({ onNew, onNewSection, onExisting, onAdd, side }: { onNew: (type: string) => Promise<void>; onNewSection: () => void; onExisting: () => void; onAdd: () => void; side: 'l' | 'r' }) {
  const kinds = usePageKinds();
  const [busy, setBusy] = useState<string | null>(null);
  const make = async (type: string) => {
    if (busy) return;
    setBusy(type);
    try {
      await onNew(type);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div class="nb-newpage">
      <div class="nb-newpage-kinds" data-nb-ui>
        <p class="nb-hand nb-faint">New page</p>
        {kinds.map((t) => (
          <button key={t.type} type="button" disabled={!!busy} aria-busy={busy === t.type} onClick={() => make(t.type)}>
            {newPageIcon(t)} {t.label}
          </button>
        ))}
        <button type="button" class="nb-newpage-sec" disabled={!!busy} onClick={onAdd}>
          <span aria-hidden="true">▦</span> Choose the paper…
        </button>
        <button type="button" class="nb-newpage-sec" disabled={!!busy} onClick={onExisting}>
          <span aria-hidden="true">↳</span> Add from Files…
        </button>
        <button type="button" class="nb-newpage-sec" disabled={!!busy} onClick={onNewSection}>
          <span aria-hidden="true">▍</span> New section
        </button>
      </div>
      {side === 'r' && <span class="nb-curl" aria-hidden="true" />}
    </div>
  );
}
