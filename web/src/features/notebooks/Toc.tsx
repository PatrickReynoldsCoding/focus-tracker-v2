// The Contents button's list of pages (D79): a popup under the button on a wide screen, a sheet
// from the bottom on a phone. Tapping a row turns the book straight to it. Pages are grouped under
// their sections' headings (in the section's colour); a heading's ⋯ changes the section, a page's ⋯
// moves it to another section, and New section ends the list.
import { useEffect, useRef } from 'preact/hooks';
import { useFileTypes, type FileItem } from '../../core/registry';
import type { Section } from './model';
import { SectionChip } from './Sections';

export type TocEntry =
  | { kind: 'contents'; face: number }
  | { kind: 'section'; face: number; section: Section }
  | { kind: 'page'; face: number; file: FileItem; num: number; inSection: boolean };

/** The rows in book order; `face` is the face's index in the book (0 is Contents). A section's
 *  heading goes to the face `faceOf` gives it. */
export function tocEntries(pages: FileItem[], sections: Section[], faceOf: (s: Section) => number): TocEntry[] {
  const out: TocEntry[] = [{ kind: 'contents', face: 0 }];
  let si = 0;
  const headings = (i: number) => {
    while (si < sections.length && sections[si].first === i) out.push({ kind: 'section', face: faceOf(sections[si]), section: sections[si++] });
  };
  pages.forEach((file, i) => {
    headings(i);
    out.push({ kind: 'page', face: i + 1, file, num: i + 1, inSection: si > 0 });
  });
  headings(pages.length);
  return out;
}

export function TocPopup({ name, entries, shown, onPick, onClose, onSection, onMove, onNewSection }: {
  name: string;
  entries: TocEntry[];
  shown: number[];
  onPick: (face: number) => void;
  onClose: () => void;
  /** A heading's ⋯: the section's menu. */
  onSection: (s: Section) => void;
  /** A page's ⋯ (when there are sections): move it to another. */
  onMove: (file: FileItem) => void;
  onNewSection: () => void;
}) {
  const hasSections = entries.some((e) => e.kind === 'section');
  const types = useFileTypes();
  const list = useRef<HTMLUListElement>(null);
  const on = (e: TocEntry) => shown.includes(e.face);
  const items = () => [...(list.current?.querySelectorAll<HTMLButtonElement>('button[data-toc]') ?? [])];
  useEffect(() => {
    const all = items();
    (all.find((b) => b.getAttribute('aria-current')) ?? all[0])?.focus();
  }, []);
  const key = (e: KeyboardEvent) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to !== null) all[Math.max(0, Math.min(all.length - 1, to))]?.focus();
    else if (e.key === 'Tab') onClose();
    else return;
    e.preventDefault();
  };
  return (
    <>
      <div class="nb-toc-scrim" onClick={onClose} />
      <div class="nb-toc-pop nb-glass" role="dialog" aria-label={`Pages in ${name}`} onKeyDown={key}>
        <ul ref={list} class="nb-toc-list" aria-label="Pages">
          {entries.map((e) => (
            <li key={e.kind === 'page' ? `${e.file.type}:${e.file.id}` : e.kind === 'section' ? `s:${e.section.id}` : e.kind} class={e.kind === 'section' ? 'nb-toc-secli' : e.kind === 'page' && e.inSection ? 'nb-toc-in' : undefined}>
              {e.kind === 'section' ? (
                <button type="button" class={`nb-toc-row nb-toc-sec ${on(e) ? 'on' : ''}`} data-toc style={`--sec: var(--nb-${e.section.color})`} aria-current={on(e) ? 'page' : undefined} tabIndex={-1} onClick={() => onPick(e.face)}>
                  <SectionChip color={e.section.color} />
                  <span class="nb-toc-name">{e.section.name}</span>
                  <span class="nb-toc-count">{e.section.count}</span>
                </button>
              ) : (
                <button type="button" class={`nb-toc-row ${on(e) ? 'on' : ''}`} data-toc aria-current={on(e) ? 'page' : undefined} tabIndex={-1} onClick={() => onPick(e.face)}>
                  {e.kind === 'page' ? (
                    <>
                      <span class="nb-toc-icon">{types.find((t) => t.type === e.file.type)?.icon(e.file, 22)}</span>
                      <span class="nb-toc-name">{e.file.name}</span>
                      <span class="nb-toc-num">{e.num}</span>
                    </>
                  ) : (
                    <>
                      <svg class="nb-toc-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
                      </svg>
                      <span class="nb-toc-name">Contents page</span>
                    </>
                  )}
                </button>
              )}
              {e.kind === 'section' && (
                <button type="button" class="nb-toc-more" aria-label={`Change the section ${e.section.name}`} title="Change the section" onClick={() => onSection(e.section)}>
                  ⋯
                </button>
              )}
              {e.kind === 'page' && hasSections && (
                <button type="button" class="nb-toc-more" aria-label={`Move ${e.file.name} to a section`} title="Move to section" onClick={() => onMove(e.file)}>
                  ⋯
                </button>
              )}
            </li>
          ))}
          <li>
            <button type="button" class="nb-toc-row nb-toc-add" data-toc tabIndex={-1} onClick={onNewSection}>
              <span class="nb-toc-icon" aria-hidden="true">＋</span>
              <span class="nb-toc-name">New section</span>
            </button>
          </li>
        </ul>
      </div>
    </>
  );
}
