// The pills of Today (V1-GAPS 40, flag `today-pills`) and of project pages (D92, flag `project-pills`).
// On a computer they are sections one under the other (sections.tsx, flag `desktop-sections`); with
// that off, one page of panels, or (flag `desktop-pills`) the row of pills as on a phone. Project
// pages use the Standard layout, kept under the page 'project', or a named or ready-made one ('projects-<id>', D93, D94,
// layouts.tsx); a project with its own keeps it under
// 'project-<id>' (`page` below; `place` stays 'project', the kind of page its panels are registered for).
// The row of pills: the focus card pinned at the
// top, a row of pills (tabs), and the chosen pill's panels. A pill is a name, an optional icon and
// any Today panels (also notes, lists and whiteboards not on Today). On a wide screen the panels
// are the grid (grid.tsx), each pill with its own layout; on a phone they stack, and a swipe on
// them changes pill (a swipe anywhere else still changes tab). "All" shows every panel on Today
// with the page's own grid. Pills and their switches are saved per mode on the server
// (layout.today.pills / .grids / .view); with none saved, the usual pills group the panels.

import { Fragment, type VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { localStorageSet, mode, post, say, undo } from '../../core/api';
import { useFlags } from '../../core/features';
import { useMenuPress, type MenuSpot } from '../../core/item-menu';
import { Menu, MenuItem } from '../../core/menu';
import { lookupPanel, standIn, usePanelAdder, type PanelAdderTarget, type PanelDef, type PanelLayoutProps } from '../../core/registry';
import { useSignal } from '../../core/signal';
import { isEink } from '../../core/theme';
import { isFilePanel, pageTarget, pillTarget, removeFilePanel } from './adding';
import { pageStore, removeFromPage } from './grid';
import { isProject, looseIds, memberIds, REST, startGrid, usualProjectPills, usualTodayPills } from './members';
import { LayoutButton, LayoutDialog, type LayoutChoice } from './layouts';
import { GridScope, type GridStore } from './scope';
import { Sections } from './sections';
import { PillSheet, TodaySettings } from './TodaySettings';
import { deletePill, layoutNow, MAX_PILLS, newPill, layoutOf, PHONE, PINNED, placeOf, resetPillGrid, saveLayout, savePillGrid, savePills, STANDARD, titleOf, useLayout, useMedia, type Pill } from './store';

/** The id of the built-in "All" pill (every panel on Today, the page's own grid). Never saved. */
export const ALL = '_all';
/** With no pills saved on Today (members.ts). */
export const usualPills = usualTodayPills;

/** The pill chosen in this page load, per mode (kept even when "open on the pill I used last" is off). */
const chosenNow = new Map<string, string>();
const lastKey = (m: string) => `ft.pills.${m}`;
const readLast = (m: string) => {
  try {
    return localStorage.getItem(lastKey(m));
  } catch {
    return null;
  }
};

export function PillsLayout({ place, props, panels, next }: PanelLayoutProps) {
  return <Pills place={place} props={props} panels={panels} next={next} />;
}

/** Where a swipe means something else (the same places the tab swipe leaves alone). */
const BLOCKED = '.lg-arranging, .fr-arranging, .board, .ed, .ProseMirror, dialog, [popover], .wb-full, input, textarea, select, [contenteditable], .sortable-chosen, .sortable-drag';
function blockedAt(el: Element | null, stop: Element): boolean {
  for (let e = el; e && e !== stop; e = e.parentElement) {
    if (e.matches(BLOCKED)) return true;
    const cs = getComputedStyle(e);
    if (/(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1) return true;
  }
  return false;
}
const calm = () => isEink() || matchMedia('(prefers-reduced-motion: reduce)').matches;

function Pills({ place, props, panels, next }: PanelLayoutProps) {
  const m = useSignal(mode);
  const flags = useFlags();
  const phone = useMedia(PHONE);
  const sections = !phone && !!flags['desktop-sections'];
  // Without sections a computer shows the All pill's page alone, unless the flag desktop-pills (off) gives it the row.
  const plain = !phone && !sections && !flags['desktop-pills'];
  const onProject = isProject(place);
  const project = onProject ? (props.project as { id: string; name: string }) : null;
  const shared = useLayout(place);
  const layout = project ? layoutOf(shared, project.id) : STANDARD;
  const page = project ? placeOf(layout, project.id) : place;
  const data = useLayout(page);
  const noun = sections ? 'section' : 'pill';
  const [settings, setSettings] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sheet, setSheet] = useState<{ pill: Pill; isNew: boolean } | null>(null);
  const Adder = usePanelAdder();
  const [adding, setAdding] = useState<PanelAdderTarget | null>(null);
  /** A pill's menu: a right click or a hold on it (D95). */
  const [pillMenu, setPillMenu] = useState<{ at: MenuSpot; pill: Pill } | null>(null);
  const press = useMenuPress();
  const view = shared?.view ?? {};
  const removed = data?.grid?.removed ?? [];
  const pills = data?.pills ?? (onProject ? usualProjectPills : usualTodayPills)(panels, removed);
  const pillsNow = useRef(pills);
  pillsNow.current = pills;
  const byId = new Map(panels.map((p) => [p.id, p]));
  const movable = panels.filter((p) => !p.fixed && p.id !== PINNED);

  /** A pill's panels: Today's own (or the panel that replaced an old id), else drawn on their own
   *  (a list not on Today). A panel named twice (an old id and its replacement) is drawn once. */
  const panelsOf = (pill: Pill) =>
    memberIds(pill, pills, panels, removed)
      // On a project's page a list of another project's is not looked up: that project's page shows it.
      .map((id) => standIn(panels, id) ?? (onProject ? null : lookupPanel(place, id, flags)))
      .filter((p, i, all): p is PanelDef<any> => !!p && !p.fixed && p.id !== PINNED && all.findIndex((q) => q?.id === p.id) === i);
  const entries = pills.map((pill) => ({ pill, list: panelsOf(pill) }));
  if (sections) {
    const list = looseIds(pills, panels, removed).map((id) => byId.get(id)!);
    if (list.some((p) => p.render(props))) entries.push({ pill: { id: REST, name: 'Everything else', icon: null, panels: list.map((p) => p.id) }, list });
  } else if (view.pillAll !== false || plain) entries.push({ pill: { id: ALL, name: 'All', icon: null, panels: movable.map((p) => p.id) }, list: movable });
  // A pill whose panels have nothing to show now is left out of the row (an empty pill stays: it says so).
  const shown = plain ? entries.filter((x) => x.pill.id === ALL) : entries.filter((x) => x.pill.id === ALL || !x.pill.panels.length || x.list.some((p) => p.render(props)));

  // Each project opens on its first pill; Today on the one used last.
  const chosenKey = project ? `${m}|${project.id}` : m;
  const start = () => chosenNow.get(chosenKey) ?? (!project && view.pillLast !== false ? readLast(m) : null);
  const [chosen, setChosenState] = useState<string | null>(start);
  useEffect(() => setChosenState(start()), [chosenKey]);
  const at = Math.max(0, shown.findIndex((x) => x.pill.id === chosen));
  const current = shown[at];
  const choose = (id: string) => {
    // A field being typed in is left first, so it saves.
    (document.activeElement as HTMLElement | null)?.blur?.();
    chosenNow.set(chosenKey, id);
    if (!project) localStorageSet(lastKey(m), id);
    setChosenState(id);
  };

  // The chosen pill stays in view in its row (the row scrolls, the page never moves sideways).
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const r = row.current;
    const b = r?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!r || !b) return;
    if (b.offsetLeft < r.scrollLeft) r.scrollLeft = b.offsetLeft - 8;
    else if (b.offsetLeft + b.offsetWidth > r.scrollLeft + r.clientWidth) r.scrollLeft = b.offsetLeft + b.offsetWidth - r.clientWidth + 8;
  }, [current?.pill.id]);

  // ---------- swipe on the panels: the pill before or after ----------
  const area = useRef<HTMLDivElement>(null);
  const swipeOn = phone && view.pillSwipe !== false;
  const now = useRef({ at, n: shown.length, ids: shown.map((x) => x.pill.id) });
  now.current = { at, n: shown.length, ids: shown.map((x) => x.pill.id) };
  useEffect(() => {
    const el = area.current;
    if (!el || !swipeOn) return;
    let s: { x: number; y: number; t: number; mode: 'pending' | 'swiping' | 'ignore' } | null = null;
    const reset = () => {
      el.style.transition = '';
      el.style.transform = '';
    };
    const start = (e: TouchEvent) => {
      s = null;
      if (e.touches.length !== 1 || document.querySelector('dialog[open]')) return;
      const t = e.touches[0];
      s = { x: t.clientX, y: t.clientY, t: Date.now(), mode: blockedAt(e.target as Element, el) ? 'ignore' : 'pending' };
    };
    const move = (e: TouchEvent) => {
      if (!s || s.mode === 'ignore') return;
      const dx = e.touches[0].clientX - s.x;
      const dy = e.touches[0].clientY - s.y;
      if (s.mode === 'pending') {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (s.mode = 'ignore');
        if (Math.abs(dx) < 12 || Math.abs(dx) < 1.6 * Math.abs(dy)) return;
        s.mode = 'swiping';
      }
      if (e.cancelable) e.preventDefault();
      if (calm()) return;
      const { at: i, n } = now.current;
      const has = dx < 0 ? i < n - 1 : i > 0;
      el.style.transition = 'none';
      el.style.transform = `translateX(${has ? dx : dx * 0.25}px)`; // heavy at the first and last pill
    };
    const end = (e: TouchEvent) => {
      const cur = s;
      s = null;
      if (!cur || cur.mode !== 'swiping') return;
      const dx = (e.changedTouches[0]?.clientX ?? cur.x) - cur.x;
      const { at: i, n, ids } = now.current;
      const j = i + (dx < 0 ? 1 : -1);
      const fast = Math.abs(dx) / Math.max(1, Date.now() - cur.t) > 0.5 && Math.abs(dx) > 40;
      const go = j >= 0 && j < n && e.type !== 'touchcancel' && (Math.abs(dx) > el.clientWidth * 0.25 || fast);
      if (calm()) {
        reset();
        if (go) choose(ids[j]);
        return;
      }
      el.style.transition = 'transform 0.16s ease-out';
      if (!go) {
        el.style.transform = 'translateX(0)';
        setTimeout(reset, 180);
        return;
      }
      el.style.transform = `translateX(${dx < 0 ? -40 : 40}px)`;
      setTimeout(() => {
        choose(ids[j]);
        el.style.transition = 'none';
        el.style.transform = `translateX(${dx < 0 ? 40 : -40}px)`;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          el.style.transition = 'transform 0.16s ease-out';
          el.style.transform = 'translateX(0)';
          setTimeout(reset, 180);
        }));
      }, 120);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
      reset();
    };
  }, [swipeOn]);

  const keys = (e: KeyboardEvent) => {
    const i = shown.findIndex((x) => x.pill.id === current?.pill.id);
    const j = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : -2;
    if (j === -2 || j < 0 || j >= shown.length) return;
    e.preventDefault();
    choose(shown[j].pill.id);
    requestAnimationFrame(() => row.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  };

  const focus = byId.get(PINNED);
  const card = view.focusCard ?? 'compact';
  const countOf = (list: PanelDef<any>[]) =>
    list
      .map((p) => p.count?.(props))
      .filter((c) => c !== null && c !== undefined && c !== '')
      .join(' · ');

  const targetOf = (pill: Pill) => pillTarget(page, pill, panels, () => pillsNow.current, !!data?.pills, { noun, props });
  /** Take a panel out of a pill. In sections and on project pages it leaves the page with it, unless another
   *  pill names it; in Today's row of pills the All pill keeps it. */
  const takeOut = async (pill: Pill, p: PanelDef<any>) => {
    const list = pillsNow.current.map((x) => (x.id === pill.id ? { ...x, panels: x.panels.filter((id) => id !== p.id) } : x));
    if (!sections && !onProject) {
      if (await savePills(page, list)) say(`${titleOf(p)} is out of “${pill.name}”. All still has it if it is on Today.`, 'info', { label: 'Undo', run: undo });
      return;
    }
    if (pill.id === REST || !Adder) return removeFromPage(page, p);
    const elsewhere = list.find((x) => x.panels.includes(p.id));
    const g = layoutNow(page).grid ?? { items: {}, removed: [] };
    const change = { ...(data?.pills ? { pills: list } : {}), ...(elsewhere && data?.pills ? {} : { grid: { ...g, removed: [...g.removed.filter((x) => x !== p.id), p.id] } }) };
    if (await saveLayout(page, change, () => post(`/layout/${page}/remove`, { panel: p.id, pill: pill.id, off: true })))
      say(elsewhere ? `${titleOf(p)} is out of “${pill.name}”. It is still in “${elsewhere.name}”.` : `${titleOf(p)} removed. Add panel brings it back.`, 'info', { label: 'Undo', run: undo });
  };
  /** Inside a pill the grid (or the phone's stack) keeps the pill's own layout; Remove takes a panel out of the pill. */
  const scopeFor = (pill: Pill): GridStore => {
    // Not arranged yet: the places the panels had on the page. A phone's Today had pills before, so it starts afresh.
    const ids = pill.id === REST ? pill.panels : memberIds(pill, pills, panels, removed);
    const read = () => (sections || onProject ? startGrid(ids, layoutNow(page).grids[pill.id] ?? null, layoutNow(page).grid, onProject) : (layoutNow(page).grids[pill.id] ?? null));
    return {
      key: `pill-${pill.id}`,
      label: `the ${noun} “${pill.name}”`,
      saved: read(),
      read,
      save: (g) => savePillGrid(page, pill.id, g),
      remove: (p) => {
        if (Adder && !onProject && isFilePanel(p)) return void removeFilePanel(page, p);
        void takeOut(pill, p);
      },
      removeLabel: sections ? 'Remove from the page' : 'Remove from this pill',
      // Without Add panel (flag add-panel off) the pill's sheet puts panels in it.
      add: () => (Adder ? setAdding(targetOf(pill)) : setSheet({ pill, isNew: false })),
      addLabel: Adder ? 'Add panel…' : 'Add panels…',
      target: Adder ? targetOf(pill) : undefined,
      reset: () => resetPillGrid(page, pill.id, noun),
      resetLabel: `Reset this ${noun}’s layout`,
    };
  };
  const remove = (pill: Pill) => deletePill(page, pillsNow.current, pill, (id) => !!standIn(panels, id)).then((ok) => ok && say(`${noun === 'pill' ? 'Pill' : 'Section'} “${pill.name}” deleted. Its panels are in “${sections ? 'Everything else' : 'All'}”.`, 'info', { label: 'Undo', run: undo }));
  /** The All pill of a project not on the Standard layout keeps its own page. */
  const all = (list: PanelDef<any>[]) =>
    page !== place ? <GridScope.Provider value={pageStore(page, panels, props, data?.grid ?? null, !!Adder)}>{next(list.filter((p) => p.alwaysShown || !removed.includes(p.id)))}</GridScope.Provider> : next(list);
  const choice: LayoutChoice | undefined = project ? { project, now: layout, layouts: shared?.layouts ?? [], pills: () => pillsNow.current, panels, props } : undefined;
  const addTo = (pill: Pill) => setAdding(pill.id === ALL ? pageTarget(page, panels, props) : targetOf(pill));
  const settingsName = onProject ? 'Project page settings' : 'Today settings';
  const editable = current && current.pill.id !== ALL ? current.pill : null;

  return (
    <div class="pl-page">
      {panels
        .filter((p) => p.fixed === 'top')
        .map((p) => (
          <Slot key={p.id} node={p.render(props)} />
        ))}
      {focus && card !== 'hidden' && <Slot key={`focus-${card}`} node={(card === 'compact' && focus.compact ? focus.compact(props) : focus.render(props)) as VNode | null} />}
      {sections ? (
        data && (
          <Sections
            key={page}
            page={page}
            props={props}
            entries={shown}
            pills={pills}
            saved={!!data.pills}
            tools={
              <>
                {choice && <LayoutButton choice={choice} onOpen={() => setPicking(true)} />}
                <button class="pl-gear icon" aria-label={settingsName} title={settingsName} onClick={() => setSettings(true)}>
                  ⚙
                </button>
              </>
            }
            scopeFor={scopeFor}
            next={next}
            onAdd={(pill) => (Adder ? setAdding(targetOf(pill)) : setSheet({ pill, isNew: false }))}
            onEdit={(pill) => setSheet({ pill, isNew: false })}
            onNew={() => setSheet({ pill: newPill(), isNew: true })}
            onReset={(pill) => void resetPillGrid(page, pill.id, noun)}
            onDelete={(pill) => void remove(pill)}
          />
        )
      ) : (
        <>
          <div class={`pl-bar ${plain ? 'plain' : ''}`}>
            {!plain && (
            <div class="pl-row" role="tablist" aria-label={onProject ? 'The project’s pills' : 'Today’s pills'} ref={row} onKeyDown={(e) => keys(e as unknown as KeyboardEvent)}>
              {shown.map(({ pill }, i) => {
                const on = i === at;
                const c = view.pillCounts !== false && pill.id !== ALL ? countOf(shown[i].list) : '';
                return (
                  <button
                    key={pill.id}
                    role="tab"
                    class={`pl-pill ${on ? 'on' : ''}`}
                    aria-selected={on}
                    tabIndex={on ? 0 : -1}
                    aria-controls="pl-panels"
                    title={pill.id === ALL ? onProject ? 'Every panel of the project' : 'Every panel on Today' : undefined}
                    onClick={() => choose(pill.id)}
                    {...press((at) => setPillMenu({ at, pill }))}
                    onDblClick={() => pill.id !== ALL && setSheet({ pill, isNew: false })}
                  >
                    {pill.icon && <span aria-hidden="true">{pill.icon}</span>}
                    <span>{pill.name}</span>
                    {c && <span class="pl-count">{c}</span>}
                  </button>
                );
              })}
            </div>
            )}
            {plain && <div class="pl-row" />}
            {!phone && Adder && current && (
              <button class="ghost small pl-tool pl-add" title={`Put a panel or a file in “${current.pill.name}”`} onClick={() => addTo(current.pill)}>
                + Add panel
              </button>
            )}
            {!phone && !plain && editable && (
              <button class="ghost small pl-tool" title={`Rename “${editable.name}” or choose its panels`} onClick={() => setSheet({ pill: editable, isNew: false })}>
                ✎ Edit pill
              </button>
            )}
            {!phone && !plain && (
              <button class="ghost small pl-tool" disabled={pills.length >= MAX_PILLS} title={pills.length >= MAX_PILLS ? `At most ${MAX_PILLS} pills` : 'Make a new pill'} onClick={() => setSheet({ pill: newPill(), isNew: true })}>
                + New pill
              </button>
            )}
            <button class="pl-gear icon" aria-label={settingsName} title={settingsName} onClick={() => setSettings(true)}>
              ⚙
            </button>
          </div>
          <div id="pl-panels" class="pl-panels" role="tabpanel" aria-label={current?.pill.name ?? (onProject ? 'Project' : 'Today')} ref={area} data-no-swipe={swipeOn ? '' : undefined}>
            {!current ? (
              <p class="empty">No pills yet. The settings (⚙) make them.</p>
            ) : current.pill.id === ALL ? (
              <Fragment key={ALL}>{all(current.list)}</Fragment>
            ) : current.list.length ? (
              <GridScope.Provider key={current.pill.id} value={scopeFor(current.pill)}>
                {next(current.list)}
              </GridScope.Provider>
            ) : (
              <div class="card pl-empty">
                <p class="muted">This pill has no panels yet.</p>
                <button class="primary" onClick={() => (Adder ? setAdding(targetOf(current.pill)) : setSheet({ pill: current.pill, isNew: false }))}>
                  {Adder ? '+ Add panel' : 'Add panels'}
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {panels
        .filter((p) => p.fixed === 'bottom')
        .map((p) => (
          <Slot key={p.id} node={p.render(props)} />
        ))}
      {pillMenu && (
        <Menu anchor={pillMenu.at.el} at={pillMenu.at} label={pillMenu.pill.name} onClose={() => setPillMenu(null)}>
          {pillMenu.pill.id !== ALL && (
            <MenuItem icon="✎" onClick={() => setSheet({ pill: pillMenu.pill, isNew: false })}>
              Edit pill
            </MenuItem>
          )}
          {Adder && (
            <MenuItem icon="+" onClick={() => addTo(pillMenu.pill)}>
              Add panel
            </MenuItem>
          )}
          {pills.length < MAX_PILLS && (
            <MenuItem icon="＋" onClick={() => setSheet({ pill: newPill(), isNew: true })}>
              New pill
            </MenuItem>
          )}
          <MenuItem icon="⚙" onClick={() => setSettings(true)}>
            {settingsName}
          </MenuItem>
          {pillMenu.pill.id !== ALL && (
            <MenuItem icon="✕" danger onClick={() => void remove(pillMenu.pill)}>
              Delete pill, keep its panels
            </MenuItem>
          )}
        </Menu>
      )}
      {adding && Adder && <Adder.component place={place} {...adding} onClose={() => setAdding(null)} />}
      {picking && choice && <LayoutDialog choice={choice} onClose={() => setPicking(false)} />}
      {settings && <TodaySettings place={place} page={page} noun={noun} choice={choice} panels={panels} pills={pills} plain={plain} saved={!!data?.pills} view={view} onClose={() => setSettings(false)} />}
      {sheet && (
        <PillSheet
          place={place}
          page={page}
          noun={noun}
          panels={panels}
          pills={pills}
          start={sheet.pill}
          isNew={sheet.isNew}
          onClose={() => setSheet(null)}
          onDone={(msg, made) => {
            setSheet(null);
            if (made) choose(made);
            if (msg) say(msg, 'info', { label: 'Undo', run: undo });
          }}
        />
      )}
    </div>
  );
}

function Slot({ node }: { node: VNode | null }) {
  return node;
}
