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

// ---------- Today widget (TodayWidget.kt, TodayRows.kt, D71) ----------

type Item = { kind: string; id: string; title: string; progress?: string | null; late?: string | null; done?: boolean };
type Status = {
  focus?: { name: string } | null;
  session?: { started?: string; paused?: boolean; pomodoro?: unknown } | null;
  pomodoro?: { phase?: string; phase_ends_at?: string } | null;
  habit_groups?: { id: string; label: string; habit_ids: string[] }[];
  today_list?: { items: Item[] };
};
type Row = { t: 'head'; id: string; label: string; left: number; folded: boolean } | { t: 'tiles'; items: Item[] } | { t: 'entry'; item: Item } | { t: 'line'; label: string };

/** TodayRows.of: habits under their headings, then the to-dos, a line between (or the to-dos first). */
export function todayRows(items: Item[], groups: NonNullable<Status['habit_groups']>, folded: Set<string>, perRow: number, todosFirst: boolean): Row[] {
  const habits = items.filter((i) => i.kind === 'habit');
  const todos: Row[] = items.filter((i) => i.kind !== 'habit').map((item) => ({ t: 'entry', item }));
  const tiles = (list: Item[]): Row[] => {
    const out: Row[] = [];
    for (let i = 0; i < list.length; i += perRow) out.push({ t: 'tiles', items: list.slice(i, i + perRow) });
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

const minutes = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
/** TodayText.sessionLine. */
function sessionLine(st: Status, narrow: boolean): string | null {
  const s = st.session;
  if (!s?.started) return null;
  const time = minutes(Math.max(0, (Date.now() - Date.parse(s.started)) / 1000));
  if (s.paused) return `Paused · ${time}`;
  const p = st.pomodoro;
  if (p?.phase && p.phase_ends_at) {
    const left = Math.max(0, Math.round((Date.parse(p.phase_ends_at) - Date.now()) / 60000));
    return `${narrow ? '' : 'Session '}${time} · ${p.phase === 'break' ? 'Break' : 'Work'} ${left} min${narrow ? '' : ' left'}`;
  }
  return `Session ${time}`;
}

function TodayWidget({ f, v }: { f: Fixtures; v: WidgetVersion }) {
  const st = answer<Status>(f, '/status');
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Set<string>>(new Set());
  if (!st) return <p class="pg-none">No example data yet (GET /status)</p>;
  const narrow = v.width === 'NARROW';
  const items = (st.today_list?.items ?? []).filter((i) => !gone.has(i.id)).map((i) => (done.has(i.id) ? { ...i, done: true } : i));
  const rows = todayRows(items, st.habit_groups ?? [], folded, narrow ? 1 : 2, !!v.opts?.todosFirst);
  const line = sessionLine(st, narrow);
  const skip = (id: string) => setGone(new Set([...gone, id]));
  return (
    <div class={`aw aw-${v.width.toLowerCase()}`} style={{ width: `${WIDTH[v.width]}px` }}>
      <div class="aw-head">
        <div class="aw-title">
          <b>{st.focus?.name ?? 'Focus Tracker'}</b>
          {line && <small>{line}</small>}
        </div>
        <span class="aw-icon" title="Widget settings">⚙</span>
        <span class="aw-add" title="Add a to-do">+</span>
      </div>
      <div class="aw-list">
        {!rows.length && <p class="aw-empty">Nothing left for today</p>}
        {rows.map((r, i) => {
          if (r.t === 'head')
            return (
              <button key={r.id} class="aw-group" onClick={() => setFolded((s) => (s.has(r.id) ? new Set([...s].filter((x) => x !== r.id)) : new Set([...s, r.id])))}>
                <span>
                  {r.folded ? '▸' : '▾'} {r.label}
                </span>
                <span>{r.left} left</span>
              </button>
            );
          if (r.t === 'line')
            return (
              <div key={`line-${i}`} class="aw-line">
                {r.label}
              </div>
            );
          if (r.t === 'tiles')
            return (
              <div key={`t-${r.items[0].id}`} class={`aw-tiles${narrow ? ' one' : ''}`}>
                {r.items.map((h) => (
                  <div key={h.id} class={`aw-tile${h.done ? ' done' : ''}`} onClick={() => !h.done && setDone(new Set([...done, h.id]))}>
                    <div>
                      <b>{h.done ? `✓ ${h.title}` : h.title}</b>
                      {h.progress && <small>{h.progress}</small>}
                    </div>
                    {!h.done && (
                      <button class="aw-x" title="Not today" onClick={(e) => (e.stopPropagation(), skip(h.id))}>
                        ✕
                      </button>
                    )}
                  </div>
                ))}
                {!narrow && r.items.length === 1 && <div class="aw-tile aw-hidden" aria-hidden="true" />}
              </div>
            );
          return (
            <div key={r.item.id} class="aw-row">
              <button class="aw-mark" onClick={() => skip(r.item.id)} title="Tick">
                ☐
              </button>
              <span class="aw-text">{r.item.title}</span>
              {r.item.late && <small>From {r.item.late}</small>}
              <button class="aw-x" title="Not today" onClick={() => skip(r.item.id)}>
                ✕
              </button>
            </div>
          );
        })}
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
    description: 'Habit tiles two to a row (one at 2 icons wide) under category headings that fold, a line, then the to-dos and cards; ✕ is Not today. From /api/status.',
    source: 'TodayWidget, TodayRows (D71)',
    versions: ['Wide · to-dos below', 'Compact · to-dos above', 'Narrow (2 icons wide)'],
    sizes: [
      { label: 'Wide · to-dos below', width: 'WIDE' },
      { label: 'Compact · to-dos above', width: 'COMPACT', opts: { todosFirst: true } },
      { label: 'Narrow (2 icons wide)', width: 'NARROW' },
    ],
    Draw: TodayWidget,
  },
  {
    id: 'files-widget',
    place: 'android',
    title: 'Files widget',
    description: 'A folder’s, a tag’s or every file as Keep-like cards with the start of each; a to-do’s items tick from the widget. From /api/widget/files.',
    source: 'FilesWidget (D44)',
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
    versions: ['A list', 'A note', 'A to-do · narrow'],
    sizes: [
      { label: 'A list', width: 'COMPACT', opts: { kind: 'list' } },
      { label: 'A note', width: 'WIDE', opts: { kind: 'note' } },
      { label: 'A to-do · narrow', width: 'NARROW', opts: { kind: 'todo' } },
    ],
    Draw: SingleFileWidget,
  },
];
