// One card of the Panel gallery (D72): a type of panel (every panel drawn by one piece of code: a
// panel, kinds of panel a source makes, or a drawn copy) with where it can go, the code that draws it,
// where it is used, and its first use's versions side by side, drawn by the panel's own code with the
// example data.

import { Component, type ComponentChildren, type VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useFlags } from '../../core/features';
import { placeDef, type PanelDef, type PanelSourceDef as RegistrySource } from '../../core/registry';
import { cardId, drawnByLabel, hasViews, tagsOf, useLabel, whereOf, type Entry, type PanelType, type VersionKind } from './catalogue';
import type { Fixtures } from './fixtures';
import type { WidgetCopy } from './widgets';

/** Full and small boxes: a full one is wider than SMALL_PANEL_PX (core/adaptive.tsx), a small one narrower. */
const FULL_PX = 520;
const WIDE_PX = 860;
const SMALL_PX = 360;

/** A version that failed to draw says so, instead of taking the gallery down. */
export class Guard extends Component<{ children: ComponentChildren }, { error: string | null }> {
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

/** The props a place's panels get, loaded by the place's own `useProps` from the example data. */
export function usePlaceProps(place: string, f: Fixtures): { props: any; error?: string | null } {
  const def = placeDef(place);
  // The same hooks every time for one card (its place does not change).
  const loaded = def ? def.useProps(place === 'project' ? f.refs.project : '') : null;
  return loaded ?? { props: {} };
}

type Variant = { label: string; props: any; prep?: () => void };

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

/** A source's panel drawn on its own, as the Desktop page and a pop-out window draw it (`resolve`: it loads its own data). */
function Alone({ e, p, props }: { e: Entry; p: PanelDef<any>; props: any }) {
  const alone = (e.source as RegistrySource<any> | undefined)?.resolve?.(p.id);
  return alone ? alone.render(props) : <p class="pg-none">This source cannot draw it on its own.</p>;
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
        <Frame key={v.label} label={v.label} width={width}>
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
  if (e.versions.includes('small') && want('small'))
    out.push(
      <Frame key="small" label="Small (under 420 px)" width={SMALL_PX}>
        {p.render(props)}
      </Frame>,
    );
  if (p.compact && want('compact'))
    out.push(
      <Frame key="compact" label="Compact" width={SMALL_PX}>
        {p.compact(props)}
      </Frame>,
    );
  if (e.versions.includes('pill') && want('pill'))
    out.push(
      <Frame key="pill" label="Pill">
        <Pill p={p} props={props} />
      </Frame>,
    );
  if (e.versions.includes('alone') && want('alone'))
    out.push(
      <Frame key="alone" label="On the Desktop / in a window" width={width}>
        <Alone e={e} p={p} props={props} />
      </Frame>,
    );
  return <>{out}</>;
}

function PanelBody({ e, f, only }: { e: Entry; f: Fixtures; only: VersionKind | 'all' }) {
  const { props, error } = usePlaceProps(e.place, f);
  const p = e.panel!;
  if (!props) return <p class="pg-none">{error ?? 'Loading the example data…'}</p>;
  return <Versions e={e} p={p} props={props} only={only} />;
}

/** A panel source's card: the first panel of its kind (`variant`) the source makes from the example
 *  data, with its versions; for a source that names no kinds, every panel it makes. */
function SourceBody({ e, f, only }: { e: Entry; f: Fixtures; only: VersionKind | 'all' }) {
  const { props, error } = usePlaceProps(e.place, f);
  const S = e.source as RegistrySource<any>;
  if (!props) return <p class="pg-none">{error ?? 'Loading the example data…'}</p>;
  return (
    <S.Provide props={props}>
      {(all) => {
        const panels = e.variant ? all.filter((p) => p.variant === e.variant!.id).slice(0, 1) : all;
        return panels.length ? (
          <div class="pg-subs">
            {panels.map((p) => (
              <div key={p.id} class="pg-sub">
                <div class="pg-subhead">
                  <b>{e.variant ? `Example: ${p.title ?? p.id}` : (p.title ?? p.id)}</b>
                  <span class="pg-id">{[p.kind, p.id].filter(Boolean).join(' · ')}</span>
                </div>
                <div class="pg-vars">
                  <Versions e={{ ...e, id: p.id }} p={p} props={props} only={only} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p class="pg-none">No example data yet: the example story has no {e.variant ? `“${e.variant.id}” ` : ''}file for this source on this page.</p>
        );
      }}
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

export function Specimen({ t, f, only }: { t: PanelType; f: Fixtures; only: VersionKind | 'all' }) {
  const flags = useFlags();
  const e = t.uses[0];
  const wide = e.what === 'copy' || !!e.panel?.wide || (e.what === 'source' && !e.variant);
  const drawn = drawnByLabel(e.drawnBy);
  return (
    <article class={`pg-spec${wide ? ' wide' : ''}`} data-key={t.key} id={cardId(t)}>
      <header class="pg-sh">
        <b>{t.title}</b>
        <span class="pg-id">
          {e.place} · {e.what === 'source' ? `source ${e.id}${e.variant ? ` · ${e.variant.id}` : ''}` : e.what === 'copy' ? (e.copy as WidgetCopy).source : e.id}
        </span>
        <span class="pg-where" aria-label="Where it lives">
          {whereOf(t.places).map((w) => (
            <span key={w} class="pg-w">
              {w}
            </span>
          ))}
        </span>
        {drawn && (
          <code class="pg-drawn" title={`Drawn by web/src/features/${e.drawnBy!.replace('#', ' → ')}`}>
            {drawn}
          </code>
        )}
        <span class="pg-tags">
          {tagsOf(e, flags).map((t) => (
            <span key={t.text} class={`pg-t${t.kind ? ` ${t.kind}` : ''}`}>
              {t.text}
            </span>
          ))}
        </span>
      </header>
      {t.uses.length > 1 && (
        <p class="pg-uses">
          <span class="pg-vl">Used as</span> {t.uses.map(useLabel).join(' · ')}
        </p>
      )}
      {e.description && <p class="pg-about">{e.description}</p>}
      {e.what === 'source' ? (
        <SourceBody e={e} f={f} only={only} />
      ) : (
        <div class="pg-vars">{e.what === 'copy' ? <CopyBody e={e} f={f} only={only} /> : <PanelBody e={e} f={f} only={only} />}</div>
      )}
    </article>
  );
}
