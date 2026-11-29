// Drawn copies of the Android widgets for the Panel gallery (D72). The phone draws the real ones
// (android/app/src/main/res/layout/widget_*.xml, TodayRows.kt, TodayText.kt, WidgetSizes.kt); these
// copy their layout in HTML and CSS and fill it from the same example answers (/status and the
// Files widget feeds). Adding a copy is one entry in WIDGET_COPIES.

import type { ComponentType } from 'preact';
import { useState } from 'preact/hooks';
import type { CopyInfo } from './catalogue';
import { shiftDates, shiftFor, type Fixtures } from './fixtures';

/** WidgetSizes.kt: below 200 dp NARROW, below 230 dp COMPACT, else WIDE. Drawn at about these widths (1 dp ≈ 1 px). */
const WIDTH = { NARROW: 150, COMPACT: 215, WIDE: 270 } as const;
type Width = keyof typeof WIDTH;

export interface WidgetVersion {
  label: string;
  width: Width;
  /** Other choices of the version (the Today widget's to-dos above; which file). */
  opts?: Record<string, string | boolean>;
}
export interface WidgetCopy extends CopyInfo {
  /** Its source, shown on the card. */
  source: string;
  sizes: WidgetVersion[];
  Draw: ComponentType<{ f: Fixtures; v: WidgetVersion }>;
}

/** An answer of the example data with its dates moved to today, as the gallery's sandbox gives it. */
function answer<T>(f: Fixtures, path: string): T | null {
  const a = f.answers[path];
  if (a === undefined) return null;
  return shiftDates(a, shiftFor(f.made, new Date().toLocaleDateString('en-CA'), Date.now())) as T;
}
function answerLike<T>(f: Fixtures, prefix: string): T | null {
  const k = Object.keys(f.answers).find((p) => p.startsWith(prefix));
  return k ? answer<T>(f, k) : null;
}

// ---------- Today widget (TodayWidget.kt, TodayRows.kt, widget_today*.xml, widget_tiles*.xml, D71) ----------

type Item = { kind: string; id: string; title: string; progress?: string | null; done?: boolean; state?: string };
type Status = {
  habit_groups?: { id: string; label: string; habit_ids: string[] }[];
  today_list?: { items: Item[] };
};
type Row = { t: 'head'; id: string; label: string; left: number; folded: boolean } | { t: 'tiles'; items: Item[] } | { t: 'entry'; item: Item } | { t: 'line'; label: string };

/** TodayRows.TILES_PER_ROW: two at every width (smaller tiles at 2 cells wide). */
const TILES_PER_ROW = 2;

/** TodayRows.of: habits under their headings (as tiles, or one row each in the List look), then the
 *  to-dos, a line between (or the to-dos first). */
export function todayRows(items: Item[], groups: NonNullable<Status['habit_groups']>, folded: Set<string>, todosFirst: boolean, habitTiles: boolean): Row[] {
  const habits = items.filter((i) => i.kind === 'habit');
  const todos: Row[] = items.filter((i) => i.kind !== 'habit').map((item) => ({ t: 'entry', item }));
  const tiles = (list: Item[]): Row[] => {
    if (!habitTiles) return list.map((item) => ({ t: 'entry', item }));
    const out: Row[] = [];
    for (let i = 0; i < list.length; i += TILES_PER_ROW) out.push({ t: 'tiles', items: list.slice(i, i + TILES_PER_ROW) });
    return out;
  };
  let habitRows: Row[];
  if (!groups.length) habitRows = tiles(habits);
  else {
    habitRows = groups.flatMap((g): Row[] => {
      const mine = habits.filter((h) => g.habit_ids.includes(h.id));
      if (!mine.length) return [];
      const isFolded = folded.has(g.id);
      return [{ t: 'head', id: g.id, label: g.label, left: mine.filter((h) => !h.done).length, folded: isFolded }, ...(isFolded ? [] : tiles(mine))];
    });
    habitRows.push(...tiles(habits.filter((h) => !groups.some((g) => g.habit_ids.includes(h.id)))));
  }
  const blocks: [string, Row[]][] = todosFirst ? [['To-dos', todos], ['Habits', habitRows]] : [['Habits', habitRows], ['To-dos', todos]];
  const shown = blocks.filter((b) => b[1].length);
  if (shown.length < 2) return shown.flatMap((b) => b[1]);
  return [...shown[0][1], { t: 'line', label: shown[1][0] }, ...shown[1][1]];
}

/** TodayRows.detail: a habit's progress; none for a to-do or card (no "From <date>"). */
const detailOf = (i: Item) => (i.kind === 'habit' && i.progress ? i.progress : null);
/** TodayText.mark: + counts a habit's session, ☐ ticks a to-do or card; ✓ once done. */
const markOf = (i: Item) => (i.done ? '✓' : i.kind === 'habit' ? '+' : '☐');

function TodayWidget({ f, v }: { f: Fixtures; v: WidgetVersion }) {
  const st = answer<Status>(f, '/status');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Set<string>>(new Set());
  if (!st) return <p class="pg-none">No example data yet (GET /status)</p>;
  const narrow = v.width === 'NARROW';
  const items = (st.today_list?.items ?? []).filter((i) => !gone.has(i.id)).map((i) => ({ ...i, done: !!i.done || i.state === 'done' || done.has(i.id) }));
  const rows = todayRows(items, st.habit_groups ?? [], folded, !!v.opts?.todosFirst, !v.opts?.habitList);
  const skip = (id: string) => setGone(new Set([...gone, id]));
  const tick = (id: string) => setDone(new Set([...done, id]));
  return (
    <div class={`aw aw-today aw-${v.width.toLowerCase()}`} style={{ width: `${WIDTH[v.width]}px` }}>
      <div class="aw-frame">
        <div class="aw-list">
          {!rows.length && <p class="aw-empty">{narrow ? 'Nothing left today' : 'Nothing left for today'}</p>}
          {rows.map((r, i) => {
            // The first row shares its line with the corner icons: its end is padded to clear them.
            const first = i === 0 ? ' aw-first' : '';
            if (r.t === 'head')
              return (
                <button key={r.id} class={`aw-group${first}`} onClick={() => setFolded((s) => (s.has(r.id) ? new Set([...s].filter((x) => x !== r.id)) : new Set([...s, r.id])))}>
                  <span>
                    {r.folded ? '▸' : '▾'} {r.label}
                  </span>
                  <span>{r.left} left</span>
                </button>
              );
            if (r.t === 'line')
              return (
                <div key={`line-${i}`} class={`aw-line${first}`}>
                  {r.label}
                </div>
              );
            if (r.t === 'tiles')
              return (
                <div key={`t-${r.items[0].id}`} class={`aw-tiles${first}`}>
                  {r.items.map((h) => (
                    <div key={h.id} class={`aw-tile${h.done ? ' done' : ''}`} onClick={() => !h.done && tick(h.id)}>
                      <div>
                        <b>{h.done ? `✓ ${h.title}` : h.title}</b>
                        {detailOf(h) && <small>{detailOf(h)}</small>}
                      </div>
                      <button class="aw-x" title="Not today" onClick={(e) => (e.stopPropagation(), skip(h.id))}>
                        ✕
                      </button>
                    </div>
                  ))}
                  {r.items.length === 1 && <div class="aw-tile aw-hidden" aria-hidden="true" />}
                </div>
              );
            const d = detailOf(r.item);
            return (
              <div key={r.item.id} class={`aw-row${r.item.done ? ' done' : ''}${first}`}>
                <button class="aw-mark" onClick={() => !r.item.done && tick(r.item.id)} title={r.item.kind === 'habit' ? 'Count a session' : 'Tick'}>
                  {markOf(r.item)}
                </button>
                <span class="aw-text">
                  <span>{r.item.title}</span>
                  {d && <small>{d}</small>}
                </span>
                <button class="aw-x" title="Not today" onClick={() => skip(r.item.id)}>
                  ✕
                </button>
              </div>
            );
          })}
        </div>
        <div class="aw-corner">
          <span title="Open the app">↗</span>
          <span title="Widget settings">⚙</span>
          <span class="aw-plus" title="Add a to-do">
            +
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------- Files widget and Single file widget (FilesWidget.kt, SingleFileWidget.kt, D44) ----------

type WFile = { kind: string; id: string; title: string; project?: string | null; text?: string; items?: { id: string; title: string; done: boolean }[]; more?: boolean };
const KIND_LABELS: Record<string, string> = { note: 'Note', list: 'List', todo: 'To-do', 'project-note': 'Project notes', whiteboard: 'Whiteboard', link: 'Link' };

function Ticks({ items, max }: { items: NonNullable<WFile['items']>; max: number }) {
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  return (
    <>
      {items.slice(0, max).map((i) => {
        const on = i.done || ticked.has(i.id);
        return (
          <button key={i.id} class={`aw-tick${on ? ' done' : ''}`} onClick={() => setTicked(new Set([...ticked, i.id]))}>
            <span class="aw-mark">{on ? '☑' : '☐'}</span>
            <span>{i.title}</span>
          </button>
        );
      })}
      {items.length > max && <small class="aw-more">More in the app…</small>}
    </>
  );
}

function FilesWidget({ f, v }: { f: Fixtures; v: WidgetVersion }) {
  const feed = answerLike<{ source?: { name?: string }; files: WFile[] }>(f, '/widget/files');
  if (!feed) return <p class="pg-none">No example data yet (GET /widget/files)</p>;
  const narrow = v.width === 'NARROW';
  return (
    <div class={`aw aw-files aw-${v.width.toLowerCase()}`} style={{ width: `${WIDTH[v.width]}px` }}>
      <div class="aw-head">
        <div class="aw-title">
          <b>{feed.source?.name ?? 'Files'}</b>
        </div>
        <span class="aw-icon">⚙</span>
      </div>
      <div class="aw-list">
        {feed.files.map((file) => (
          <div key={file.id} class="aw-card">
            <b>{file.title}</b>
            {!narrow && <small>{[KIND_LABELS[file.kind] ?? file.kind, file.project].filter(Boolean).join(' · ')}</small>}
            {file.kind === 'todo' && file.items ? <Ticks items={file.items} max={narrow ? 2 : 3} /> : file.text && <p class={narrow ? 'clip2' : 'clip4'}>{file.text}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function SingleFileWidget({ f, v }: { f: Fixtures; v: WidgetVersion }) {
  const kind = String(v.opts?.kind ?? 'list');
  const id = kind === 'note' ? f.refs.note : kind === 'todo' ? f.refs.todo : f.refs.list;
  const one = answer<{ file: WFile }>(f, `/widget/file/${kind}/${id}`);
  if (!one) return <p class="pg-none">No example data yet (GET /widget/file/{kind}/…)</p>;
  const file = one.file;
  return (
    <div class={`aw aw-files aw-${v.width.toLowerCase()}`} style={{ width: `${WIDTH[v.width]}px` }}>
      <div class="aw-head">
        <div class="aw-title">
          <b>{file.title}</b>
        </div>
        <span class="aw-icon">⚙</span>
      </div>
      <div class="aw-list">
        {file.items ? (
          kind === 'todo' ? (
            <Ticks items={file.items} max={8} />
          ) : (
            file.items.map((i) => (
              <div key={i.id} class="aw-row">
                <span class="aw-dot">•</span>
                <span class="aw-text">{i.title}</span>
              </div>
            ))
          )
        ) : (
          (file.text ?? '').split(/\n{2,}/).map((p, i) => (
            <p key={i} class="aw-para">
              {p}
            </p>
          ))
        )}
      </div>
    </div>
  );
}

/** Every drawn copy, in order. A new one is one entry here. */
export const WIDGET_COPIES: WidgetCopy[] = [
  {
    id: 'today-widget',
    place: 'android',
    title: 'Today widget',
    description: 'No top bar: the list starts at the top, with ↗ (open the app), ⚙ and + in the top-right corner on its first row’s line. Habits as tiles two to a row at every width (or one row each in the List look) under category headings that fold, a line, then the to-dos and cards with no “From” dates; ✕ is Not today. From /api/status.',
    source: 'TodayWidget, TodayRows (D71)',
    drawnBy: 'panel-gallery/widgets.tsx#TodayWidget',
    versions: ['Wide · tiles · to-dos below', 'Wide · list · to-dos above', 'Compact · tiles · to-dos above', 'Narrow (2 icons wide) · tiles', 'Narrow (2 icons wide) · list'],
    sizes: [
      { label: 'Wide · tiles · to-dos below', width: 'WIDE' },
      { label: 'Wide · list · to-dos above', width: 'WIDE', opts: { habitList: true, todosFirst: true } },
      { label: 'Compact · tiles · to-dos above', width: 'COMPACT', opts: { todosFirst: true } },
      { label: 'Narrow (2 icons wide) · tiles', width: 'NARROW' },
      { label: 'Narrow (2 icons wide) · list', width: 'NARROW', opts: { habitList: true } },
    ],
    Draw: TodayWidget,
  },
  {
    id: 'files-widget',
    place: 'android',
    title: 'Files widget',
    description: 'A folder’s, a tag’s or every file as Keep-like cards with the start of each; a to-do’s items tick from the widget. From /api/widget/files.',
    source: 'FilesWidget (D44)',
    drawnBy: 'panel-gallery/widgets.tsx#FilesWidget',
    versions: ['Wide', 'Compact', 'Narrow'],
    sizes: [
      { label: 'Wide', width: 'WIDE' },
      { label: 'Compact', width: 'COMPACT' },
      { label: 'Narrow', width: 'NARROW' },
    ],
    Draw: FilesWidget,
  },
  {
    id: 'single-file-widget',
    place: 'android',
    title: 'Single file widget',
    description: 'One note’s text, or one list’s or to-do’s items (a to-do ticks). From /api/widget/file/<kind>/<id>.',
    source: 'SingleFileWidget (D44)',
    drawnBy: 'panel-gallery/widgets.tsx#SingleFileWidget',
    versions: ['A list', 'A note', 'A to-do · narrow'],
    sizes: [
      { label: 'A list', width: 'COMPACT', opts: { kind: 'list' } },
      { label: 'A note', width: 'WIDE', opts: { kind: 'note' } },
      { label: 'A to-do · narrow', width: 'NARROW', opts: { kind: 'todo' } },
    ],
    Draw: SingleFileWidget,
  },
];
