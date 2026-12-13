// What a notebook's pages show (D79), drawn on paper: a note's text, a list's or to-do's items, a
// whiteboard's picture, the Contents and a last page to add one. A page's file is loaded only while
// the page is near the open spread; further away it is blank paper with its title.
import { Fragment } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import { useFileTypes, type FileItem, type FileTypeDef } from '../../core/registry';
import { layerKey, PAGE_KINDS } from './layer-model';
import type { LayerStore } from './layer-store';
import { pagesLabel, patternOf, type Section } from './model';
import { OpenButton, RollPage, type RollHub } from './Roll';

export type Face = { kind: 'contents' } | { kind: 'page'; file: FileItem; num: number } | { kind: 'divider'; section: Section } | { kind: 'new' } | { kind: 'blank' };

/** The faces of a book: Contents, the pages with each section's divider before its first page, and
 *  the New page last. `pageFace[i]` is the face of page i. Dividers are not numbered. */
export function bookFaces(pages: FileItem[], sections: Section[]): { faces: Face[]; pageFace: number[]; dividerFace: number[] } {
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
    pageFace.push(faces.length);
    faces.push({ kind: 'page', file, num: i + 1 });
  });
  dividers(pages.length);
  faces.push({ kind: 'new' });
  return { faces, pageFace, dividerFace };
}

const LISTED = new Set(['note', 'list', 'todo']);

/** The paper a face is drawn on. */
export const paperOf = (f: Face) => (f.kind === 'divider' ? 'nb-card' : f.kind === 'page' && f.file.type === 'whiteboard' ? 'nb-dots' : f.kind === 'blank' || f.kind === 'new' ? 'nb-plain' : 'nb-lined');

function PageBody({ file, type }: { file: FileItem; type?: FileTypeDef }) {
  if (file.type === 'whiteboard') return file.thumbnail ? <img class="nb-wb" src={`/api/whiteboards/${file.id}/thumbnail`} alt="" draggable={false} /> : <p class="nb-faint">An empty whiteboard.</p>;
  return type?.preview?.(file) ?? (file.url ? <p class="nb-pre">{file.url}</p> : null);
}

/** One face's content. `near`: load and draw the file; otherwise only its title. */
export function FaceContent({ face, near, side, notebookName, pages, sections, onJump, onJumpSection, onSection, onNew, onNewSection, hub, store, top, pw, onOpen }: {
  face: Face;
  hub: RollHub;
  store: LayerStore;
  /** The content starts this far below the page's top (px), clear of the floating bar; the page is `pw` px wide. */
  top: number;
  pw: number;
  /** ↗: lift the page into the file's own page. */
  onOpen: (face: HTMLElement) => void;
  near: boolean;
  side: 'l' | 'r';
  notebookName: string;
  pages: FileItem[];
  sections: Section[];
  onJump: (index: number) => void;
  /** A section's heading on Contents: turn to it. */
  onJumpSection: (s: Section) => void;
  /** A divider's ⋯: the section's menu. */
  onSection: (s: Section) => void;
  onNew: (type: string) => Promise<void>;
  onNewSection: () => void;
}) {
  const types = useFileTypes();
  if (face.kind === 'blank') return null;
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
      </div>
    );
  if (face.kind === 'new') return <NewPage onNew={onNew} onNewSection={onNewSection} side={side} />;
  if (face.kind === 'divider') return <Divider s={face.section} pages={pages} side={side} onJump={onJump} onMenu={onSection} />;
  const type = types.find((t) => t.type === face.file.type);
  // Notes, lists and to-dos: written on in place, and rolled up when they are longer than the page (Roll.tsx).
  if (LISTED.has(face.file.type)) return <RollPage hub={hub} store={store} top={top} file={face.file} near={near} label={type?.label ?? face.file.type} num={face.num} side={side} onOpen={onOpen} />;
  return (
    <>
      <span class="nb-kind">{type?.label ?? face.file.type}</span>
      <h3>{face.file.name}</h3>
      <div class="nb-body">{near ? <PageBody file={face.file} type={type} /> : null}</div>
      <span class="nb-pn">{face.num}</span>
      <span class="nb-curl" aria-hidden="true" />
      <OpenButton name={face.file.name} onOpen={onOpen} />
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
function Divider({ s, pages, side, onJump, onMenu }: { s: Section; pages: FileItem[]; side: 'l' | 'r'; onJump: (index: number) => void; onMenu: (s: Section) => void }) {
  const own = pages.slice(s.first, s.first + s.count);
  return (
    <div class="nb-divider">
      <button type="button" class="nb-div-more" data-nb-ui aria-label={`Change the section ${s.name}`} title="Change the section" onClick={() => onMenu(s)}>
        ⋯
      </button>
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

/** A page that does not roll: its drawings start where its content does, `units` below the page's top. */
function LayerTop({ store, k, units }: { store: LayerStore; k: string; units: number }) {
  useLayoutEffect(() => store.setScroll(k, -units, null), [store, k, units]);
  return null;
}

/** The last page: one tap makes a page of that kind and turns to it (no name, no dialog). */
function NewPage({ onNew, onNewSection, side }: { onNew: (type: string) => Promise<void>; onNewSection: () => void; side: 'l' | 'r' }) {
  const types = useFileTypes();
  const kinds = PAGE_KINDS.map((k) => types.find((t) => t.type === k)).filter((t): t is FileTypeDef => !!t);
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
            {t.create?.[0]?.icon} {t.label}
          </button>
        ))}
        <button type="button" class="nb-newpage-sec" disabled={!!busy} onClick={onNewSection}>
          <span aria-hidden="true">▍</span> New section
        </button>
      </div>
      {side === 'r' && <span class="nb-curl" aria-hidden="true" />}
    </div>
  );
}
