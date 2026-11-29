// One card of the Panel gallery (D72): a panel (or a panel source's panels, or a drawn copy) with its
// versions side by side, each drawn by the panel's own code with the example data.

import { Component, type ComponentChildren, type VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { change, patch } from '../../core/api';
import { useFlags } from '../../core/features';
import { placeDef, type PanelDef, type PanelSourceDef as RegistrySource } from '../../core/registry';
import { useData } from '../../core/ui';
import { hasViews, tagsOf, type Entry, type VersionKind } from './catalogue';
import type { Fixtures } from './fixtures';
import type { WidgetCopy } from './widgets';

/** Full and small boxes: a full one is wider than SMALL_PANEL_PX (core/adaptive.tsx), a small one narrower. */
const FULL_PX = 520;
const WIDE_PX = 860;
const SMALL_PX = 360;

/** A version that failed to draw says so, instead of taking the gallery down. */
class Guard extends Component<{ children: ComponentChildren }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error) {
    return { error: e?.message ?? String(e) };
  }
  componentDidCatch() {}
  render() {
    return this.state.error ? <p class="pg-none pg-error">This version failed to draw: {this.state.error}</p> : this.props.children;
  }
}

/** A box of a given width; says so when the panel drew nothing in it. */
function Frame({ label, width, children }: { label: string; width?: number; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => {
      setEmpty(!el.textContent?.trim() && !el.querySelector('img, svg, canvas, input, button, textarea, select'));
      // A layer drawn over the page (the sticky notes) is placed absolutely, as big as the page: give it a page's room.
      const layer = [...el.children].some((c) => getComputedStyle(c).position === 'absolute');
      if (layer && el.offsetHeight < 80) el.style.minHeight = '300px';
    };
    const t = window.setTimeout(check, 1500);
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => (clearTimeout(t), mo.disconnect());
  }, []);
  return (
    <div class="pg-var">
      <span class="pg-vl">{label}</span>
      <div class="pg-box" style={width ? { width: `${width}px` } : undefined}>
        <div ref={box} class="pg-draw">
          <Guard>{children}</Guard>
        </div>
        {empty && <p class="pg-none">Draws nothing with the example data (or while its switch is off).</p>}
      </div>
    </div>
  );
}

// ---------- the props each place's panels get ----------

/** Places whose props come from another place's (the focus card is Today's; a card is the project's). */
const FROM: Record<string, string> = { focus: 'today', 'focus-head': 'today', card: 'project', 'card-tile': 'project', 'card-extra': 'project' };

function usePlaceProps(place: string, f: Fixtures): { props: any; error?: string | null } {
  const base = FROM[place] ?? place;
  const def = placeDef(base);
  // The same hooks every time for one card (its place does not change).
  const loaded = def ? def.useProps(base === 'project' ? f.refs.project : '') : null;
  const list = useData<any>(place === 'list' ? `/lists/${f.refs.list}/full` : null);
  if (place === 'list') return { props: list.data ? { list: list.data, setList: list.setData } : null, error: list.error };
  if (place === 'projects') return { props: { category: '' } };
  if (loaded) return loaded;
  return { props: {} };
}

type Variant = { label: string; props: any; prep?: () => void };

/** The open cards of the example project's board. */
const cardsOf = (project: any): any[] => (project?.columns ?? []).flatMap((c: any) => c.cards ?? []);
function exampleCard(project: any, f: Fixtures) {
  const all = cardsOf(project);
  return all.find((c) => c.id === f.refs.card) ?? all[0];
}

/** The card dialog's sections get a card they can change on screen (and nothing is saved). */
function CardHost({ project, f, children }: { project: any; f: Fixtures; children: (p: any) => VNode }) {
  const [card, setCard] = useState(() => exampleCard(project, f));
  if (!card) return <p class="pg-none">No example card.</p>;
  const columns = project.columns.map((c: any) => ({ id: c.id, name: c.name, is_done: c.is_done }));
  return children({
    card,
    columns,
    save: (fields: Record<string, unknown>) => {
      setCard((c: any) => ({ ...c, ...fields }));
      change(() => patch(`/tasks/${card.id}`, fields));
    },
    update: (fields: Record<string, unknown> | null) => fields && setCard((c: any) => ({ ...c, ...fields })),
    close: () => {},
  });
}

/** A board's context (features/board/actions.ts BoardCtx) over the example columns, kept on screen. */
function BoardHost({ project, children }: { project: any; children: (b: any, cols: any[]) => VNode }) {
  const [cols, setCols] = useState<any[]>(project.columns);
  const ref = useRef(cols);
  ref.current = cols;
  const b = { get: () => ref.current, set: (fn: (c: any[]) => any[]) => setCols(fn), kind: 'project', owner: { project_id: project.id }, done: cols.find((c) => c.is_done) };
  return children(b, cols);
}

/** A board card as the board draws it (features/board/BoardView.tsx), with something inside. */
function MiniCard({ card, children }: { card: any; children: ComponentChildren }) {
  return (
    <ul class="cards pg-cards">
      <li class={`kcard c-${card.color || 'none'}`}>
        <span class="kcard-body">
          <span class="kcard-title">{card.title}</span>
        </span>
        {children}
      </li>
    </ul>
  );
}

function setLocal(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* none */
  }
}

/** The views a panel is drawn in, when it has some. */
function viewsOf(e: Entry, props: any): Variant[] | null {
  if (!hasViews(e.place, e.id)) return null;
  if (e.place === 'focus' || e.place === 'focus-head')
    return [
      { label: 'Computer', props: { ...props, compact: false } },
      { label: 'Phone (short)', props: { ...props, compact: true } },
    ];
  if (e.place === 'project' && e.id === 'board') {
    // Each copy is a board of its own (the view is remembered per board, in this page's memory only).
    const id = props.project.id;
    return [
      { label: 'Board view', props, prep: () => setLocal(`ft.view.p:${id}`, 'board') },
      { label: 'List view', props: { ...props, project: { ...props.project, id: `${id}~list` } }, prep: () => setLocal(`ft.view.p:${id}~list`, 'list') },
    ];
  }
  return null;
}

/** A Settings section as a phone lists it (features/settings: icon, name, one line). `summary` may use hooks. */
function SummaryLine({ p }: { p: PanelDef<any> }) {
  const line = p.summary?.();
  return (
    <div class="pg-line">
      <span aria-hidden="true">{p.icon}</span>
      <span>
        <b>{p.title ?? p.id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())}</b>
        <small class="muted">{line || p.description || ''}</small>
      </span>
      <span class="muted">›</span>
    </div>
  );
}

function Pill({ p, props }: { p: PanelDef<any>; props: any }) {
  const c = p.count?.(props);
  return (
    <div class="pl-row pg-pill">
      <button class="pl-pill on" role="tab" aria-selected>
        {p.icon && <span aria-hidden="true">{p.icon}</span>}
        <span>{p.title ?? p.id}</span>
        {c !== null && c !== undefined && c !== '' && <span class="pl-count">{c}</span>}
      </button>
    </div>
  );
}

/** The versions of one panel, given its props. */
function Versions({ e, p, props, only }: { e: Entry; p: PanelDef<any>; props: any; only: VersionKind | 'all' }) {
  const want = (k: VersionKind) => only === 'all' || only === k || (only === 'view' && k === 'full');
  const width = p.wide ? WIDE_PX : FULL_PX;
  const views = viewsOf(e, props);
  const out: VNode[] = [];
  if (views && (want('full') || want('view'))) {
    for (const v of views) {
      v.prep?.();
      out.push(
        <Frame key={v.label} label={v.label} width={e.place === 'focus-head' ? undefined : v.props.compact ? SMALL_PX : width}>
          {p.render(v.props)}
        </Frame>,
      );
    }
  } else if (want('full')) {
    out.push(
      <Frame key="full" label="Full" width={width}>
        {p.render(props)}
      </Frame>,
    );
  }
  if (p.small && want('small'))
    out.push(
      <Frame key="small" label="Small (under 420 px)" width={SMALL_PX}>
        {p.render(props)}
      </Frame>,
    );
  if (p.summary && want('small'))
    out.push(
      <Frame key="line" label="Phone list line" width={SMALL_PX}>
        <SummaryLine p={p} />
      </Frame>,
    );
  if (p.compact && want('compact'))
    out.push(
      <Frame key="compact" label="Compact" width={SMALL_PX}>
        {p.compact(props)}
      </Frame>,
    );
  if (p.count && want('pill'))
    out.push(
      <Frame key="pill" label="Pill">
        <Pill p={p} props={props} />
      </Frame>,
    );
  return <>{out}</>;
}

/** The panels of a place drawn on board cards: each example card with the mark in it. */
function MarkVersions({ e, p, project, only }: { e: Entry; p: PanelDef<any>; project: any; only: VersionKind | 'all' }) {
  if (e.place === 'card-tile') {
    if (only !== 'all' && only !== 'full') return null;
    return (
      <Frame label="On board cards">
        <div class="pg-marks">
          {cardsOf(project)
            .filter((c) => !c.done)
            .slice(0, 5)
            .map((card) => (
              <MiniCard key={card.id} card={card}>
                {p.render({ card })}
              </MiniCard>
            ))}
        </div>
      </Frame>
    );
  }
  // card-extra: inside a card, in Board view and in List view.
  if (only !== 'all' && only !== 'view' && only !== 'full') return null;
  return (
    <BoardHost project={project}>
      {(b, cols) => {
        const cards = cols.flatMap((c: any) => c.cards).filter((c: any) => !c.done);
        const card = cards.find((c: any) => c.subtasks?.length) ?? cards[0];
        if (!card) return <p class="pg-none">No example card.</p>;
        return (
          <>
            {(['board', 'list'] as const).map((view) => (
              <Frame key={view} label={view === 'board' ? 'Board view' : 'List view'} width={view === 'board' ? 260 : FULL_PX}>
                <MiniCard card={card}>{p.render({ card, b, view })}</MiniCard>
              </Frame>
            ))}
          </>
        );
      }}
    </BoardHost>
  );
}

function PanelBody({ e, f, only }: { e: Entry; f: Fixtures; only: VersionKind | 'all' }) {
  const { props, error } = usePlaceProps(e.place, f);
  const p = e.panel!;
  if (!props) return <p class="pg-none">{error ?? 'Loading the example data…'}</p>;
  if (e.place === 'card') return <CardHost project={props.project} f={f}>{(cp) => <Versions e={e} p={p} props={cp} only={only} />}</CardHost>;
  if (e.place === 'card-tile' || e.place === 'card-extra') return <MarkVersions e={e} p={p} project={props.project} only={only} />;
  if (FROM[e.place] === 'today') return <Versions e={e} p={p} props={{ today: props.today, setToday: props.setToday, compact: false }} only={only} />;
  return <Versions e={e} p={p} props={props} only={only} />;
}

/** A panel source: every panel it makes from the example data, each with its versions. */
function SourceBody({ e, f, only }: { e: Entry; f: Fixtures; only: VersionKind | 'all' }) {
  const { props, error } = usePlaceProps(e.place, f);
  const S = e.source as RegistrySource<any>;
  if (!props) return <p class="pg-none">{error ?? 'Loading the example data…'}</p>;
  return (
    <S.Provide props={props}>
      {(panels) =>
        panels.length ? (
          <div class="pg-subs">
            {panels.map((p) => (
              <div key={p.id} class="pg-sub">
                <div class="pg-subhead">
                  <b>{p.title ?? p.id}</b>
                  <span class="pg-id">{[p.kind, p.id].filter(Boolean).join(' · ')}</span>
                </div>
                <div class="pg-vars">
                  <Versions e={{ ...e, id: p.id }} p={p} props={props} only={only} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p class="pg-none">No example data yet: the example story has no file for this source on this page.</p>
        )
      }
    </S.Provide>
  );
}

function CopyBody({ e, f, only }: { e: Entry; f: Fixtures; only: VersionKind | 'all' }) {
  const c = e.copy as WidgetCopy;
  if (only !== 'all' && only !== 'android') return null;
  return (
    <>
      {c.sizes.map((v) => (
        <Frame key={v.label} label={v.label}>
          <c.Draw f={f} v={v} />
        </Frame>
      ))}
    </>
  );
}

export function Specimen({ e, f, only }: { e: Entry; f: Fixtures; only: VersionKind | 'all' }) {
  const flags = useFlags();
  const wide = e.what === 'source' || e.what === 'copy' || !!e.panel?.wide || e.place === 'card-extra';
  return (
    <article class={`pg-spec${wide ? ' wide' : ''}`} data-key={e.key} id={`pg-${e.key.replace(/[^\w-]/g, '_')}`}>
      <header class="pg-sh">
        <b>{e.title}</b>
        <span class="pg-id">
          {e.place} · {e.what === 'source' ? `source ${e.id}` : e.what === 'copy' ? (e.copy as WidgetCopy).source : e.id}
        </span>
        <span class="pg-tags">
          {tagsOf(e, flags).map((t) => (
            <span key={t.text} class={`pg-t${t.kind ? ` ${t.kind}` : ''}`}>
              {t.text}
            </span>
          ))}
        </span>
      </header>
      {e.description && <p class="pg-about">{e.description}</p>}
      {e.what === 'source' ? (
        <SourceBody e={e} f={f} only={only} />
      ) : (
        <div class="pg-vars">{e.what === 'copy' ? <CopyBody e={e} f={f} only={only} /> : <PanelBody e={e} f={f} only={only} />}</div>
      )}
    </article>
  );
}
