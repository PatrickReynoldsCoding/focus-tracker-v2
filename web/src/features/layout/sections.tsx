// A computer's sections (DECISIONS D92, flag `desktop-sections`): the pills of Today and of project
// pages one under the other, each with a heading that folds it (remembered on this device), its own
// board of panels and, on hover, + Panel, ✎ Edit, ⋯ and ⠿ Move. The last one, "Everything else", is
// the panels in no pill. The boards are arranged together, and a panel dragged onto another section
// goes in that pill (`SectionLink` in scope.ts, used by free.tsx). pills.tsx decides what is in each.

import { Fragment, type VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { localStorageSet, mode, post, say, undo } from '../../core/api';
import { useMenuPress, type MenuSpot } from '../../core/item-menu';
import { Menu, MenuItem } from '../../core/menu';
import type { PanelDef } from '../../core/registry';
import { useSignal } from '../../core/signal';
import { LINKED, REST } from './members';
import { GridScope, type Carried, type GridStore, type SectionLink } from './scope';
import { layoutNow, MAX_PILLS, saveLayout, savePills, titleOf, type Grid, type Pill } from './store';

export type SectionEntry = { pill: Pill; list: PanelDef<any>[] };

const foldKey = (m: string, page: string) => `ft.sections.${m}.${page}`;
function readFolds(m: string, page: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(foldKey(m, page)) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Which sections are folded here, on this device. */
function useFolds(page: string) {
  const m = useSignal(mode);
  const key = foldKey(m, page);
  const [state, setState] = useState(() => ({ key, ids: readFolds(m, page) }));
  const ids = state.key === key ? state.ids : readFolds(m, page);
  const save = (next: string[]) => {
    localStorageSet(key, JSON.stringify(next));
    setState({ key, ids: next });
  };
  return { ids, save };
}

/** Near the top or bottom of the window, scroll the page while something is dragged. */
const EDGE = 70;
const edgeSpeed = (y: number) => (y < EDGE ? -(EDGE - y) / 4 : y > innerHeight - EDGE ? (y - (innerHeight - EDGE)) / 4 : 0);

export function Sections({
  page,
  props,
  entries,
  pills,
  saved,
  tools,
  scopeFor,
  next,
  onAdd,
  onEdit,
  onNew,
  onReset,
  onDelete,
}: {
  page: string;
  props: any;
  /** The sections that show, in order; REST last. */
  entries: SectionEntry[];
  /** Every pill, also those with nothing to show now. */
  pills: Pill[];
  saved: boolean;
  /** The page's own buttons, beside Fold all. */
  tools: VNode;
  scopeFor: (pill: Pill) => GridStore;
  next: (panels: PanelDef<any>[]) => VNode;
  onAdd: (pill: Pill) => void;
  onEdit: (pill: Pill) => void;
  onNew: () => void;
  onReset: (pill: Pill) => void;
  onDelete: (pill: Pill) => void;
}) {
  const folds = useFolds(page);
  const [arranging, setArranging] = useState(false);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; pill: Pill; at?: MenuSpot } | null>(null);
  const press = useMenuPress();
  const box = useRef<HTMLDivElement>(null);
  const receivers = useRef(new Map<string, SectionLink['receiver']>());
  const receiverOf = (id: string) => receivers.current.get(id) ?? (receivers.current.set(id, { current: null }), receivers.current.get(id)!);
  const isFolded = (id: string) => folds.ids.includes(id);
  const fold = (id: string, shut: boolean) => folds.save(shut ? [...folds.ids.filter((x) => x !== id), id] : folds.ids.filter((x) => x !== id));
  const allFolded = entries.length > 0 && entries.every((x) => isFolded(x.pill.id));
  const add = (pill: Pill) => {
    fold(pill.id, false); // the new panel is scrolled to
    onAdd(pill);
  };

  // ---------- a panel dragged to another section ----------

  const sectionAt = (cy: number) => {
    const els = Array.from(box.current?.querySelectorAll<HTMLElement>(':scope > .sec') ?? []);
    return els.find((el) => {
      const r = el.getBoundingClientRect();
      return cy >= r.top && cy < r.bottom;
    });
  };
  const holds = (pillId: string, panel: string) => entries.find((x) => x.pill.id === pillId)?.list.some((p) => p.id === panel) ?? false;
  /** The section under the pointer when it can take the panel. */
  const takerAt = (from: string, panel: string, cy: number): string | null => {
    const to = sectionAt(cy)?.dataset.sec;
    if (!to || to === from || holds(to, panel)) return null;
    // A project's list in no pill goes back to the section that has the linked lists, not to the last one.
    if (to === REST && panel.startsWith('list-') && pills.some((p) => p.panels.includes(LINKED))) return null;
    return to;
  };
  const mark = (id: string | null) => box.current?.querySelectorAll<HTMLElement>(':scope > .sec').forEach((el) => el.classList.toggle('sec-drop', el.dataset.sec === id));

  const move = async (from: string, to: string, p: Carried) => {
    const name = entries.find((x) => x.pill.id === to)?.pill.name ?? '';
    const panel = entries.find((x) => x.pill.id === from)?.list.find((x) => x.id === p.id);
    const before = layoutNow(page);
    const grids: Record<string, Grid> = {};
    const landed = receiverOf(to).current?.(p);
    if (landed) grids[to] = landed;
    const left = before.grids[from];
    if (left) {
      const without = <T,>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([id]) => id !== p.id));
      grids[from] = { ...left, items: without(left.items), ...(left.cells ? { cells: without(left.cells) } : {}), ...(left.phone ? { phone: without(left.phone) } : {}) };
    }
    const next = pills.map((x) => {
      if (x.id === to) return x.panels.includes(p.id) ? x : { ...x, panels: [...x.panels, p.id] };
      return x.id === from || to === REST ? { ...x, panels: x.panels.filter((id) => id !== p.id) } : x;
    });
    fold(to, false);
    const ok = await saveLayout(page, { pills: next, grids: { ...before.grids, ...grids } }, () => post(`/layout/${page}/move`, { panel: p.id, from, to, pills: saved ? undefined : pills, grids }));
    if (ok) say(`${panel ? titleOf(panel) : 'The panel'} is in “${name}”.`, 'info', { label: 'Undo', run: undo });
  };

  const linkFor = (from: string): SectionLink => ({
    arranging,
    setArranging,
    over: (at) => {
      const to = at && takerAt(from, at.id, at.cy);
      mark(to);
      return !!to;
    },
    drop: (p) => {
      const to = takerAt(from, p.id, p.cy);
      mark(null);
      if (!to) return false;
      void move(from, to, p);
      return true;
    },
    receiver: receiverOf(from),
  });

  // ---------- the order of the sections ----------

  /** Move a pill before another one (null: to the end). */
  const reorder = (id: string, before: string | null) => {
    const me = pills.find((x) => x.id === id);
    if (!me || before === id) return;
    const list = pills.filter((x) => x.id !== id);
    const at = before === null ? list.length : list.findIndex((x) => x.id === before);
    list.splice(at, 0, me);
    if (list.some((x, i) => x.id !== pills[i].id)) void savePills(page, list);
  };
  /** One place up or down among the sections on screen. */
  const step = (id: string, d: -1 | 1) => {
    const shown = entries.map((x) => x.pill.id).filter((x) => x !== REST);
    const i = shown.indexOf(id);
    if (i + d < 0 || i + d >= shown.length) return;
    reorder(id, d < 0 ? shown[i - 1] : (shown[i + 2] ?? null));
  };

  const [sorting, setSorting] = useState<{ id: string; pointer: number } | null>(null);
  const lands = useRef<string | null | undefined>(undefined);
  const now = useRef({ reorder });
  now.current = { reorder };
  useEffect(() => {
    if (!sorting) return;
    let y = -1;
    let raf = 0;
    const line = () => {
      const els = Array.from(box.current?.querySelectorAll<HTMLElement>(':scope > .sec') ?? []).filter((el) => el.dataset.sec !== REST);
      // Before the first section whose middle is below the pointer.
      const at = els.find((el) => {
        const r = el.getBoundingClientRect();
        return y < r.top + r.height / 2;
      });
      lands.current = at?.dataset.sec ?? null;
      els.forEach((el, i) => {
        el.classList.toggle('sec-before', el === at);
        el.classList.toggle('sec-after', !at && i === els.length - 1);
      });
    };
    const clear = () => box.current?.querySelectorAll('.sec-before, .sec-after').forEach((el) => el.classList.remove('sec-before', 'sec-after'));
    const moved = (e: PointerEvent) => {
      if (e.pointerId !== sorting.pointer) return;
      y = e.clientY;
      line();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== sorting.pointer) return;
      if (e.type === 'pointerup' && lands.current !== undefined) now.current.reorder(sorting.id, lands.current);
      setSorting(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSorting(null);
    const tick = () => {
      const v = y < 0 ? 0 : edgeSpeed(y);
      if (v) {
        scrollBy(0, v);
        line();
      }
      raf = requestAnimationFrame(tick);
    };
    lands.current = undefined;
    raf = requestAnimationFrame(tick);
    addEventListener('pointermove', moved);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    addEventListener('keydown', esc);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', moved);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      removeEventListener('keydown', esc);
      clear();
    };
  }, [sorting]);

  const order = entries.map((x) => x.pill.id).filter((x) => x !== REST);
  const isRest = menu?.pill.id === REST;
  /** Notes being edited on the page: one copy each, in the first open section that has it. */
  const editing = new Map<string, string>();

  return (
    <div class={`secs ${sorting ? 'secs-sorting' : ''}`} ref={box}>
      <div class="secs-bar">
        {tools}
        {entries.length > 1 && (
          <button class="ghost small" onClick={() => folds.save(allFolded ? [] : entries.map((x) => x.pill.id))}>
            {allFolded ? 'Open all' : 'Fold all'}
          </button>
        )}
      </div>
      {entries.map(({ pill, list }) => {
        const rest = pill.id === REST;
        const shut = isFolded(pill.id);
        const has = list.filter((p) => p.render(props)).length;
        const drawn = shut
          ? []
          : list.map((p) => {
              const one = p.oneCopy?.(props) ?? null;
              if (!one) return p;
              const at = editing.get(one);
              if (at === undefined) {
                editing.set(one, pill.name);
                return p;
              }
              return { ...p, oneCopy: undefined, render: () => <div class="card"><p class="muted sec-same">{`${titleOf(p)} is open in “${at}”.`}</p></div> };
            });
        return (
          <section key={pill.id} class={`sec ${shut ? 'sec-shut' : ''} ${rest ? 'sec-rest' : ''} ${sorting?.id === pill.id ? 'sec-moving' : ''}`} data-sec={pill.id} aria-label={pill.name}>
            <div class="sec-head" {...press((at) => setMenu({ anchor: at.el, pill, at }))}>
              <h2>
                <button class="sec-fold" aria-expanded={!shut} onClick={() => fold(pill.id, !shut)}>
                  <span class="sec-chev" aria-hidden="true">
                    ▾
                  </span>
                  {pill.icon && <span aria-hidden="true">{pill.icon}</span>}
                  <span>{pill.name}</span>
                </button>
              </h2>
              {shut && <span class="sec-count muted small">{`${has} ${has === 1 ? 'panel' : 'panels'}`}</span>}
              <span class="sec-rule" />
              {!rest && (
                <span class={`sec-tools ${menu?.pill.id === pill.id && !menu.at ? 'open' : ''}`}>
                  <button class="ghost small" aria-label={`Add a panel to ${pill.name}`} onClick={() => add(pill)}>
                    + Panel
                  </button>
                  <button class="ghost small" aria-label={`Edit ${pill.name}`} title="Rename it, choose its icon and panels" onClick={() => onEdit(pill)}>
                    ✎ Edit
                  </button>
                  <button class="ghost small" aria-label={`More for ${pill.name}`} aria-haspopup="menu" onClick={(e) => setMenu({ anchor: e.currentTarget as HTMLElement, pill })}>
                    ⋯
                  </button>
                  {order.length > 1 && (
                    <span
                      class="sec-grip small"
                      title="Drag to move the section"
                      aria-hidden="true"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        setSorting({ id: pill.id, pointer: e.pointerId });
                      }}
                    >
                      ⠿ Move
                    </span>
                  )}
                </span>
              )}
            </div>
            {!shut &&
              (has ? (
                <GridScope.Provider key={pill.id} value={{ ...scopeFor(pill), section: linkFor(pill.id) }}>
                  <Fragment key={pill.id}>{next(drawn)}</Fragment>
                </GridScope.Provider>
              ) : (
                <div class="sec-empty muted">
                  <span>Drag a panel here, or</span>
                  <button class="ghost small" onClick={() => add(pill)}>
                    + Add panel
                  </button>
                </div>
              ))}
          </section>
        );
      })}
      <button class="ghost sec-new" disabled={pills.length >= MAX_PILLS} title={pills.length >= MAX_PILLS ? `At most ${MAX_PILLS} sections` : undefined} onClick={onNew}>
        + New section
      </button>
      {menu && (
        <Menu anchor={menu.anchor} at={menu.at} label={menu.pill.name} onClose={() => setMenu(null)}>
          {(
            [
              // On the heading itself (a right click or a hold) the menu has its buttons too.
              [isFolded(menu.pill.id) ? '▾' : '▸', isFolded(menu.pill.id) ? 'Unfold' : 'Fold', () => fold(menu.pill.id, !isFolded(menu.pill.id)), !!menu.at],
              ['+', 'Add panel', () => add(menu.pill), !!menu.at && !isRest],
              ['✎', 'Edit', () => onEdit(menu.pill), !!menu.at && !isRest],
              ['▲', 'Move up', () => step(menu.pill.id, -1), !isRest && order[0] !== menu.pill.id],
              ['▼', 'Move down', () => step(menu.pill.id, 1), !isRest && order[order.length - 1] !== menu.pill.id],
              ['↺', 'Reset its layout', () => onReset(menu.pill), !isRest],
            ] as const
          )
            .filter(([, , , can]) => can)
            .map(([icon, label, run]) => (
              <MenuItem
                key={label}
                icon={icon}
                onClick={() => {
                  setMenu(null);
                  run();
                }}
              >
                {label}
              </MenuItem>
            ))}
          {!isRest && (
            <MenuItem
              icon="✕"
              danger
              onClick={() => {
                setMenu(null);
                onDelete(menu.pill);
              }}
            >
              Delete section, keep its panels
            </MenuItem>
          )}
        </Menu>
      )}
      {arranging && (
        <div class="fr-bar" role="toolbar" aria-label="Arranging panels">
          <span class="fr-bar-text muted small">Drag a panel anywhere, also into another section; drag a side to size it.</span>
          <button class="primary small fr-done" onClick={() => setArranging(false)}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
