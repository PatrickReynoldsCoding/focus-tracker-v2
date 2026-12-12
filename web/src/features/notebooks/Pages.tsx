// What a notebook's pages show (D79), drawn on paper: a note's text, a list's or to-do's items, a
// whiteboard's picture, the Contents and a last page to add one. A page's file is loaded only while
// the page is near the open spread; further away it is blank paper with its title.
import { useState } from 'preact/hooks';
import { useFileTypes, type FileItem, type FileTypeDef } from '../../core/registry';
import { Markdown, useData } from '../../core/ui';
import { PAGE_KINDS } from './layer-model';

export type Face = { kind: 'contents' } | { kind: 'page'; file: FileItem; num: number } | { kind: 'new' } | { kind: 'blank' };

type Card = { id: string; title?: string; done?: boolean | string | null };
type Full = { body?: string; columns?: { is_done?: boolean; cards?: Card[] }[] };

const LISTED = new Set(['note', 'list', 'todo']);

/** The paper a face is drawn on. */
export const paperOf = (f: Face) => (f.kind === 'page' && f.file.type === 'whiteboard' ? 'nb-dots' : f.kind === 'blank' || f.kind === 'new' ? 'nb-plain' : 'nb-lined');

function ListedBody({ file }: { file: FileItem }) {
  const { data } = useData<Full>(`/lists/${file.id}/full`);
  if (!data) return file.preview ? <p class="nb-pre">{file.preview}</p> : null;
  if (file.type === 'note') return <Markdown text={data.body ?? ''} class="nb-md" blankLines />;
  const items = (data.columns ?? []).flatMap((c) => (c.cards ?? []).map((t) => ({ id: t.id, title: t.title ?? '', done: !!t.done || !!c.is_done })));
  if (!items.length) return <p class="nb-faint">Nothing on it yet.</p>;
  return (
    <ul class={`nb-items ${file.type === 'todo' ? 'nb-ticks' : ''}`}>
      {items.map((t) => (
        <li key={t.id} class={t.done && file.type === 'todo' ? 'done' : ''}>
          <span>{t.title}</span>
        </li>
      ))}
    </ul>
  );
}

function PageBody({ file, type }: { file: FileItem; type?: FileTypeDef }) {
  if (LISTED.has(file.type)) return <ListedBody file={file} />;
  if (file.type === 'whiteboard') return file.thumbnail ? <img class="nb-wb" src={`/api/whiteboards/${file.id}/thumbnail`} alt="" draggable={false} /> : <p class="nb-faint">An empty whiteboard.</p>;
  return type?.preview?.(file) ?? (file.url ? <p class="nb-pre">{file.url}</p> : null);
}

/** One face's content. `near`: load and draw the file; otherwise only its title. */
export function FaceContent({ face, near, side, notebookName, pages, onJump, onNew }: {
  face: Face;
  near: boolean;
  side: 'l' | 'r';
  notebookName: string;
  pages: FileItem[];
  onJump: (index: number) => void;
  onNew: (type: string) => Promise<void>;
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
            <li key={`${p.type}:${p.id}`}>
              <button type="button" class="nb-toc" data-nb-ui onClick={() => onJump(i)}>
                <span>{p.name}</span>
                <i aria-hidden="true" />
                <span>{i + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    );
  if (face.kind === 'new') return <NewPage onNew={onNew} side={side} />;
  const type = types.find((t) => t.type === face.file.type);
  return (
    <>
      <span class="nb-kind">{type?.label ?? face.file.type}</span>
      <h3>{face.file.name}</h3>
      <div class="nb-body">{near ? <PageBody file={face.file} type={type} /> : null}</div>
      <span class="nb-pn">{face.num}</span>
      <span class="nb-curl" aria-hidden="true" />
    </>
  );
}

/** The last page: one tap makes a page of that kind and turns to it (no name, no dialog). */
function NewPage({ onNew, side }: { onNew: (type: string) => Promise<void>; side: 'l' | 'r' }) {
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
      </div>
      {side === 'r' && <span class="nb-curl" aria-hidden="true" />}
    </div>
  );
}
