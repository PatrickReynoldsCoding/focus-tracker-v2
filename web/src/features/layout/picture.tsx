// A small picture of a project page's layout (DECISIONS D94), drawn from what is saved for it and the
// panels the project has: each section's heading, and under it its panels where they sit on a computer,
// each with its name and a sketch of what it holds. Heights are pressed together; what still does not
// fit is cut off at the bottom, as the top of the page tells the layouts apart.

import type { ComponentChildren } from 'preact';
import { standIn, type PanelDef } from '../../core/registry';
import { placesFor } from './free';
import { closeUp, looseIds, memberIds, startGrid, usualProjectPills } from './members';
import { PINNED, titleOf, type Cell, type Grid, type LayoutData, type Pill } from './store';

const W = 200;
const H = 190;
const HEAD = 14;
const GAP = 3;
/** The most rows a panel is drawn, by id: small ones stay small, so the page's main panels stand out. */
const ROWS: Record<string, number> = { board: 9, whiteboards: 10, notebooks: 6, links: 4, habits: 4, sessions: 4 };
const ROWS_OTHER = 12;
const ROWS_LIST = 4;
const mostRows = (id: string) => ROWS[id] ?? (id.startsWith('list-') ? ROWS_LIST : ROWS_OTHER);
/** The rows of a panel with no height of its own. */
const ROWS_USUAL = 7;
const ROW_PX = { min: 3.6, max: 5 };
/** A thin bar on the page: too small to draw. */
const LEFT_OUT = 'session';
/** A panel shorter than this has its name only. */
const SKETCH_FROM = 24;
const LABEL = 11;

type Section = { name: string; panels: { panel: PanelDef<any>; at: Cell }[]; rows: number };

function sectionsOf(data: LayoutData, panels: PanelDef<any>[], props: any): Section[] {
  const removed = data.grid?.removed ?? [];
  const pills = data.pills ?? usualProjectPills(panels, removed);
  const draw = (name: string, ids: string[], saved: Grid | null): Section | null => {
    const list = ids.map((id) => standIn(panels, id)).filter((p, i, all): p is PanelDef<any> => !!p && !p.fixed && p.id !== PINNED && p.id !== LEFT_OUT && all.indexOf(p) === i && !!p.render(props));
    if (!list.length) return null;
    const placed = placesFor(list.map((p) => p.id), list, saved, 'cells', (id) => Math.min(ROWS_USUAL, mostRows(id)));
    const short = Object.fromEntries(Object.entries(placed).map(([id, c]) => [id, { ...c, h: Math.min(mostRows(id), c.h) }]));
    const at = closeUp(short, Object.keys(short)) ?? {};
    return { name, panels: list.map((panel) => ({ panel, at: at[panel.id] })), rows: Math.max(...Object.values(at).map((c) => c.y + c.h)) };
  };
  const grid = (pill: Pill, ids: string[]) => startGrid(ids, data.grids[pill.id] ?? null, data.grid, false);
  const out = pills.map((pill) => {
    const ids = memberIds(pill, pills, panels, removed);
    return draw(`${pill.icon ? `${pill.icon} ` : ''}${pill.name}`, ids, grid(pill, ids));
  });
  const loose = looseIds(pills, panels, removed);
  return [...out, draw('Everything else', loose, null)].filter((s): s is Section => !!s);
}

const lines = (w: number, h: number, each: (y: number, i: number) => ComponentChildren) => Array.from({ length: Math.floor((h - LABEL - 5) / 6) }, (_, i) => each(LABEL + 5 + i * 6, i));

/** What a panel holds, in a few strokes. */
function Sketch({ id, w, h }: { id: string; w: number; h: number }) {
  const room = h - LABEL - 5;
  if (id === 'board') {
    const n = Math.max(2, Math.floor(w / 42));
    const col = (w - 8 - (n - 1) * 4) / n;
    return (
      <>
        {Array.from({ length: n }, (_, i) => (
          <g key={i}>
            <rect class="lp-soft" x={4 + i * (col + 4)} y={LABEL + 2} width={col} height={room} rx="2" />
            {Array.from({ length: Math.min(3 - (i % 3), Math.max(1, Math.floor((room - 2) / 9))) }, (_, k) => (
              <rect key={k} class="lp-ink" x={6 + i * (col + 4)} y={LABEL + 4 + k * 9} width={col - 4} height={Math.min(6, room - 4)} rx="1.5" />
            ))}
          </g>
        ))}
      </>
    );
  }
  if (id === 'whiteboards') {
    const y = LABEL + 3;
    const mid = y + room / 2;
    return (
      <>
        <rect class="lp-soft" x="4" y={y} width={w - 8} height={room} rx="2" />
        <path class="lp-stroke" d={`M ${w * 0.14} ${mid + room * 0.2} C ${w * 0.25} ${mid - room * 0.5}, ${w * 0.35} ${mid + room * 0.5}, ${w * 0.5} ${mid}`} />
        <circle class="lp-stroke" cx={w * 0.72} cy={mid} r={Math.min(room * 0.3, w * 0.12)} />
      </>
    );
  }
  if (id === 'notebooks')
    return (
      <>
        {Array.from({ length: Math.min(6, Math.floor((w - 8) / 13)) }, (_, i) => (
          <rect key={i} class="lp-ink" x={5 + i * 13} y={LABEL + 3} width="10" height={Math.min(16, room - 2)} rx="1" />
        ))}
      </>
    );
  if (id === 'notes') return <>{lines(w, h, (y, i) => <rect key={i} class="lp-ink" x="5" y={y} width={(w - 10) * [0.9, 0.75, 0.95, 0.5][i % 4]} height="2" rx="1" />)}</>;
  // Everything else is rows: a mark and a line.
  return (
    <>
      {lines(w, h, (y, i) => (
        <g key={i}>
          <circle class="lp-ink" cx="7" cy={y + 1} r="1.7" />
          <rect class="lp-ink" x="12" y={y} width={(w - 18) * [0.7, 0.85, 0.55][i % 3]} height="2" rx="1" />
        </g>
      ))}
    </>
  );
}

export function LayoutPicture({ data, panels, props }: { data: LayoutData | undefined; panels: PanelDef<any>[]; props: any }) {
  const sections = data ? sectionsOf(data, panels, props) : [];
  const rows = sections.reduce((n, s) => n + s.rows, 0);
  const row = Math.max(ROW_PX.min, Math.min(ROW_PX.max, (H - 4 - sections.length * HEAD) / Math.max(1, rows)));
  let top = 2;
  return (
    <svg class="lp" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {sections.map((s, i) => {
        const y = top;
        top += HEAD + s.rows * row;
        return (
          <g key={i}>
            <text class="lp-head" x="5" y={y + 10}>
              {s.name}
            </text>
            {s.panels.map(({ panel, at }) => {
              const unit = (W - 8) / 12;
              const w = at.w * unit - GAP;
              const h = at.h * row - GAP;
              return (
                <svg key={panel.id} x={4 + at.x * unit + GAP / 2} y={y + HEAD + at.y * row} width={w} height={h}>
                  <rect class="lp-panel" x="0.5" y="0.5" width={w - 1} height={h - 1} rx="3" />
                  <text class="lp-name" x="5" y={h < LABEL + 2 ? h / 2 + 3 : LABEL - 1}>
                    {titleOf(panel)}
                  </text>
                  {h >= SKETCH_FROM && <Sketch id={panel.id} w={w} h={h} />}
                </svg>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
