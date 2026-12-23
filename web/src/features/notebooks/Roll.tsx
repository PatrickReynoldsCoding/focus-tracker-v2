// A note's, list's or to-do's page (D79, step 5): drawn as today while it fits; when its content is
// taller than the page it becomes a strip of paper rolled at both ends (roll-model.ts). The last
// stretch at each end curls over its roll; the rolls turn as the paper moves and have turned wooden
// knobs; past an end the paper gives like a rubber band and springs back. Both rolls always show.
// The page can also be written on in place (Inline.tsx): tap a note's text, tick or edit an item,
// add one at the end; ↗ opens the file's own page. A drawing (D99) is a blank page for ink: it is
// not written on, and has no name (D102), type, page number or ↗.
//
// The paper moves by hand (transforms set on the elements in requestAnimationFrame), not by
// re-rendering. The curls are copies of the sheet, made again when its content changes.
//
// The rolls are drawn twice, as the layers are: in the page (they turn with it) and, while the
// book is at rest, in an overlay above the gutter (RollsOver), so the inner knob
// lies over the middle of the book.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { newId, optimistic, post, patch } from '../../core/api';
import { Markdown, useData } from '../../core/ui';
import { ItemText, NoteText } from './Inline';
import { DRAWING, footOf, layerKey } from './layer-model';
import { useLayers, type LayerStore } from './layer-store';
import { reducedMotion, type PageFile } from './model';
import './roll.css';
import { band, caretIndex, curlStrips, keepInView, rollGeometry, rollTurn, scrollRange, unband, stepRoll, type RollGeo } from './roll-model';

/** What Book.tsx asks of a page that can roll (or be written on). */
export type PageCtl = {
  el: () => HTMLElement | null;
  long: () => boolean;
  /** A finger came down to scroll (stop any glide). */
  grab: () => void;
  /** The finger has moved `dy` px up since `grab` (the paper follows it). */
  drag: (dy: number) => void;
  /** Let go at `v` px a frame (up is positive). */
  release: (v: number) => void;
  wheel: (dy: number) => void;
  /** A tap on the page: true when the page took it (writing, ticking...). */
  tap: (target: HTMLElement, x: number, y: number) => boolean;
  paintRolls: () => void;
};

/** The open book's long pages: their controls, where each was scrolled to (while the book is
 *  open), which are rolled, and the overlay's rolls. */
export class RollHub {
  private ctls = new Map<string, PageCtl>();
  private subs = new Set<() => void>();
  /** Scroll positions in page units (px × 1000 / page width), so a resize keeps them. */
  pos = new Map<string, number>();
  rolled = new Set<string>();
  /** What a full spread shows, for the still copies of it in the leaves (`share`). */
  private shared = new Map<string, Full>();
  share(key: string, data: Full) {
    if (this.shared.get(key) === data) return;
    this.shared.set(key, data);
    for (const f of [...this.subs]) f();
  }
  sharedOf(key: string) {
    return this.shared.get(key);
  }
  /** The still copies, told to scroll to where the live page is before they are seen turning. */
  copies = new Set<() => void>();
  syncCopies() {
    for (const f of this.copies) f();
  }
  over = new Map<string, HTMLElement>();
  /** Book.tsx: when a selected sticky note or photo was last put down (that tap does nothing more). */
  putDownAt = { current: 0 };
  register(key: string, c: PageCtl) {
    this.ctls.set(key, c);
    return () => {
      if (this.ctls.get(key) === c) this.ctls.delete(key);
    };
  }
  get(key: string | null | undefined) {
    return key ? this.ctls.get(key) : undefined;
  }
  setRolled(key: string, on: boolean) {
    if (this.rolled.has(key) === on) return;
    if (on) this.rolled.add(key);
    else this.rolled.delete(key);
    for (const f of [...this.subs]) f();
  }
  setOver(key: string, el: HTMLElement | null) {
    if (el) this.over.set(key, el);
    else this.over.delete(key);
    if (el) this.ctls.get(key)?.paintRolls();
  }
  subscribe(f: () => void) {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }
}

export function useRolled(hub: RollHub): Set<string> {
  const [, bump] = useState(0);
  useEffect(() => hub.subscribe(() => bump((n) => n + 1)), [hub]);
  return hub.rolled;
}

// ---------- the rolls ----------

/** A pair of rolls (top and bottom) with their wooden knobs. */
export function Rolls({ side, elRef }: { side: 'l' | 'r'; elRef?: (el: HTMLDivElement | null) => void }) {
  return (
    <div class={`nb-rolls ${side}`} ref={elRef} aria-hidden="true">
      {(['t', 'b'] as const).map((e) => (
        <div key={e} class={`nb-rollbar ${e}`}>
          <i class="nb-roll-lines">
            <i />
          </i>
          <b class="nb-knob in">
            <i />
          </b>
          <b class="nb-knob out">
            <i />
          </b>
        </div>
      ))}
    </div>
  );
}

type RollParts = { t: HTMLElement; b: HTMLElement; lines: HTMLElement[]; grooves: HTMLElement[]; tg: HTMLElement[]; bg: HTMLElement[] };
const parts = new WeakMap<HTMLElement, RollParts>();
const LINE_PERIOD = 4;
const GROOVE_PERIOD = 6;
/** Turn the rolls to `p`; `over` past an end (negative: the top) stretches that end's roll a little. */
function paintRolls(el: HTMLElement, p: number, over: number) {
  let r = parts.get(el);
  if (!r) {
    const t = el.querySelector<HTMLElement>('.nb-rollbar.t')!;
    const b = el.querySelector<HTMLElement>('.nb-rollbar.b')!;
    if (!t || !b) return;
    r = {
      t,
      b,
      lines: [t, b].map((x) => x.querySelector<HTMLElement>('.nb-roll-lines > i')!),
      grooves: [],
      tg: [...t.querySelectorAll<HTMLElement>('.nb-knob > i')],
      bg: [...b.querySelectorAll<HTMLElement>('.nb-knob > i')],
    };
    parts.set(el, r);
  }
  const lt = rollTurn(p, LINE_PERIOD);
  const gt = rollTurn(p, GROOVE_PERIOD);
  for (const l of r.lines) l.style.transform = `translate3d(0, ${(-lt).toFixed(2)}px, 0)`;
  for (const g of [...r.tg, ...r.bg]) g.style.transform = `translate3d(0, ${(-gt).toFixed(2)}px, 0)`;
  r.t.style.transform = over < 0 ? `scaleY(${(1 - over / 280).toFixed(3)})` : '';
  r.b.style.transform = over > 0 ? `scaleY(${(1 + over / 280).toFixed(3)})` : '';
}

/** The rolls of the open long pages, above the gutter while the book is at rest. */
export function RollsOver({ hub, panes }: { hub: RollHub; panes: { key: string | null; side: 'l' | 'r'; full?: boolean }[] }) {
  const rolled = useRolled(hub);
  return (
    <div class="nb-rollover" aria-hidden="true">
      {panes.map((p) =>
        p.key && rolled.has(p.key) ? (
          <div key={p.key} class={`nb-rollpane ${p.side} ${p.full ? 'full' : ''}`}>
            <Rolls side={p.side} elRef={(el) => hub.setOver(p.key!, el)} />
          </div>
        ) : null,
      )}
    </div>
  );
}

// ---------- a page that can roll ----------

type Card = { id: string; title?: string; done?: boolean | string | null; updated_at?: string; column_id?: string };
type Column = { id: string; is_done?: boolean; cards?: Card[] };
type Full = { body?: string; columns?: Column[] };
type Edit = { kind: 'note'; caret: number } | { kind: 'item'; id: string } | { kind: 'add' } | null;

/** A drawing has nothing to load: only its ink. */
const NOTHING_WRITTEN: Full = {};
const PAD_LINE = 1.65; // em: a ruled line, at the usual spacing
/** A drawing this little (px) below the page's foot does not roll it. */
const INK_SLACK = 24;

export function RollPage({ hub, store, top: sheetTop, file, near, label, num, side, onOpen, paper, copy = false, add: addButton }: {
  hub: RollHub;
  store: LayerStore;
  /** While it fits, the sheet starts this far below the page's top (px), clear of the floating bar. */
  top: number;
  file: PageFile;
  near: boolean;
  /** The paper's class: a rolled sheet carries its own. */
  paper: string;
  /** A still copy (half of a full spread in a leaf): it is not written on and tells the hub nothing. */
  copy?: boolean;
  add?: preact.ComponentChildren;
  label: string;
  num: number;
  side: 'l' | 'r';
  onOpen: (face: HTMLElement) => void;
}) {
  const key = layerKey(file.type, file.id);
  const shared = copy ? hub.sharedOf(key) : undefined;
  const drawing = file.type === DRAWING;
  const { data: loaded, setData } = useData<Full>(near && !shared && !drawing ? `/lists/${file.id}/full` : null);
  const data = drawing ? NOTHING_WRITTEN : (shared ?? loaded);
  useEffect(() => {
    if (file.spread && !copy && loaded) hub.share(key, loaded);
  }, [loaded]);
  const [, bump] = useState(0);
  useEffect(() => (copy ? hub.subscribe(() => bump((n) => n + 1)) : undefined), [hub, copy]);
  // What is drawn below the foot of this window's page rolls it, so that it can be reached.
  useLayers(store, key);
  const drawn = store.has(key) ? footOf(store.layer(key)) : 0;
  const [long, setLong] = useState(false);
  const [edit, setEdit] = useState<Edit>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stripBox = useRef<HTMLDivElement>(null);
  const leafRolls = useRef<HTMLDivElement | null>(null);
  const m = useRef({
    long: false,
    p: 0,
    v: 0,
    raw: 0,
    lo: 0,
    hi: 0,
    pw: 0,
    ph: 0,
    g: null as RollGeo | null,
    froms: [] as number[],
    clones: [] as HTMLElement[],
    raf: 0,
    want: 0,
    clone: 0,
    placed: false,
    stripsFor: '',
  }).current;
  m.long = long;

  // ---- drawing the paper where it is ----
  const paint = () => {
    const g = m.g;
    if (!m.long || !g) return;
    const p = m.p;
    sheet.current!.style.transform = `translate3d(0, ${(g.top - p).toFixed(2)}px, 0)`;
    for (let i = 0; i < m.clones.length; i++) m.clones[i].style.transform = `translate3d(0, ${(-(p + m.froms[i])).toFixed(2)}px, 0)`;
    paintRollsNow();
    if (copy) return;
    store.setScroll(key, ((p - g.top) * 1000) / m.pw, [g.top, g.bottom]);
    hub.pos.set(key, (p * 1000) / m.pw);
  };
  const paintRollsNow = () => {
    if (!m.long) return;
    const over = m.p < m.lo ? m.p - m.lo : m.p > m.hi ? m.p - m.hi : 0;
    if (leafRolls.current) paintRolls(leafRolls.current, m.p, over);
    const o = copy ? null : hub.over.get(key);
    if (o) paintRolls(o, m.p, over);
  };
  const soon = () => {
    if (!m.want) m.want = requestAnimationFrame(() => ((m.want = 0), paint()));
  };
  const stop = () => {
    cancelAnimationFrame(m.raf);
    m.raf = 0;
  };
  const glide = () => {
    if (m.raf) return;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(3, (now - last) / 16.67);
      last = now;
      const r = stepRoll(m, m.lo, m.hi, dt);
      m.p = r.p;
      m.v = r.v;
      paint();
      m.raf = r.done ? 0 : requestAnimationFrame(step);
    };
    m.raf = requestAnimationFrame(step);
  };
  const clampP = (p: number) => Math.max(m.lo, Math.min(m.hi, p));

  // ---- the curls: copies of the sheet, each showing a slice of it ----
  const buildStrips = () => {
    const box = stripBox.current;
    const g = m.g;
    if (!box || !g) return;
    const sig = `${g.curl}:${g.top}:${g.bottom}`;
    if (m.stripsFor !== sig) {
      m.stripsFor = sig;
      const { top, bottom } = curlStrips(g);
      box.replaceChildren();
      m.froms = [];
      for (const [s, up] of [...top.map((x) => [x, true] as const), ...bottom.map((x) => [x, false] as const)]) {
        const d = document.createElement('div');
        d.className = `nb-strip ${up ? 'up' : 'down'}`;
        d.style.height = `${g.len}px`;
        d.style.transform = `translate3d(0, ${s.y.toFixed(2)}px, 0) scaleY(${s.scale.toFixed(4)})`;
        d.style.setProperty('--sh', s.shade.toFixed(3));
        box.append(d);
        m.froms.push(s.from);
      }
    }
    reclone();
  };
  const reclone = () => {
    const box = stripBox.current;
    const src = sheet.current;
    if (!box || !src) return;
    m.clones = [...box.children].map((d) => {
      const c = src.cloneNode(true) as HTMLElement;
      c.classList.add('nb-clone');
      c.removeAttribute('data-sheet');
      for (const x of c.querySelectorAll('[data-nb-ui]')) x.removeAttribute('data-nb-ui');
      d.replaceChildren(c);
      return c;
    });
    paint();
  };
  const recloneSoon = (ms = 0) => {
    clearTimeout(m.clone);
    m.clone = window.setTimeout(() => requestAnimationFrame(reclone), ms);
  };

  // ---- fitting: short (as before) or rolled ----
  const measure = () => {
    const w = wrap.current;
    const sh = sheet.current;
    const bd = body.current;
    if (!w || !sh || !bd) return;
    const pw = w.clientWidth;
    const ph = w.clientHeight;
    if (!pw || !ph) return;
    const foot = (drawn * pw) / 1000;
    const below = foot > ph - sheetTop + INK_SLACK;
    if (!m.long) {
      // The drawings start where the sheet does.
      if (!copy) store.setScroll(key, -(sheetTop * 1000) / pw, null);
      if (near && data && (below || bd.scrollHeight > bd.clientHeight + 2)) setLong(true);
      return;
    }
    const style = getComputedStyle(sh);
    const line = PAD_LINE * (parseFloat(style.fontSize) || 16) * (parseFloat(style.getPropertyValue('--nb-space')) || 1);
    const h3 = sh.querySelector('h3')?.offsetHeight ?? 0;
    const room = ph - sheetTop - line - 0.09 * pw - h3;
    if (!below && bd.offsetHeight < room - 4) return setLong(false);
    sh.style.minHeight = below ? `${Math.ceil(foot + line)}px` : '';
    const g = rollGeometry(pw, ph, !reducedMotion());
    m.pw = pw;
    m.ph = ph;
    m.g = g;
    w.style.setProperty('--flat-t', `${g.top}px`);
    w.style.setProperty('--flat-b', `${ph - g.bottom}px`);
    const r = scrollRange(sh.offsetHeight, line, g);
    m.lo = r.lo;
    m.hi = r.hi;
    if (!m.placed) {
      m.placed = true;
      const kept = hub.pos.get(key);
      m.p = kept === undefined ? r.lo : clampP((kept * pw) / 1000);
    } else if (!m.raf) m.p = clampP(m.p);
    buildStrips();
    paint();
  };

  useLayoutEffect(() => {
    if (!copy) hub.setRolled(key, long);
    if (!long) {
      stop();
      if (sheet.current) sheet.current.style.transform = sheet.current.style.minHeight = '';
      m.g = null;
      m.stripsFor = '';
      m.clones = [];
    }
    measure();
    const ro = new ResizeObserver(() => measure());
    for (const el of [wrap.current, sheet.current, body.current]) if (el) ro.observe(el);
    let mo: MutationObserver | null = null;
    if (long && sheet.current) {
      mo = new MutationObserver(() => recloneSoon());
      mo.observe(sheet.current, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'src', 'aria-checked', 'value'] });
    }
    return () => {
      ro.disconnect();
      mo?.disconnect();
    };
  }, [long, near, !!data, sheetTop, drawn]);
  useEffect(
    () => () => {
      stop();
      cancelAnimationFrame(m.want);
      clearTimeout(m.clone);
      if (!copy) hub.setRolled(key, false);
    },
    [],
  );

  // ---- writing on the page ----
  const items = (data?.columns ?? []).flatMap((c) => (c.cards ?? []).map((t) => ({ card: t, col: c, done: !!t.done || !!c.is_done })));
  const todo = file.type === 'todo';
  const reveal = (y0: number, y1: number) => {
    if (!m.long || !m.g) return;
    const g = m.g;
    const vv = window.visualViewport;
    const rect = wrap.current!.getBoundingClientRect();
    // The page may be zoomed: from window px to the page's own.
    const zoom = rect.width / (wrap.current!.clientWidth || rect.width);
    const seen = vv ? Math.min(g.bottom, (vv.offsetTop + vv.height - rect.top) / zoom) : g.bottom;
    const to = Math.max(40, seen - g.top);
    const p = clampP(keepInView(m.p, y0, y1, 0, to));
    if (Math.abs(p - m.p) < 0.5) return;
    stop();
    m.p = p;
    paint();
  };
  const top = (el: HTMLElement) => {
    let y = 0;
    for (let e: HTMLElement | null = el; e && e !== sheet.current; e = e.offsetParent as HTMLElement | null) y += e.offsetTop;
    return y;
  };
  const revealBox = (box: HTMLElement, a = 0, b = box.offsetHeight) => {
    const y = top(box);
    reveal(y + a, y + b);
  };
  const setCard = (id: string, fn: (c: Card) => Card) => setData((d) => ({ ...d, columns: (d.columns ?? []).map((c) => ({ ...c, cards: (c.cards ?? []).map((t) => (t.id === id ? fn(t) : t)) })) }));
  const tick = (card: Card, done: boolean) => {
    const before = data;
    void optimistic(
      () => (setCard(card.id, (t) => ({ ...t, done })), () => before && setData(() => before)),
      () => post(`/tasks/${card.id}/tick`, { done }),
    );
  };
  const rename = (card: Card, title: string) => {
    const before = data;
    void optimistic(
      () => (setCard(card.id, (t) => ({ ...t, title })), () => before && setData(() => before)),
      () => patch(`/tasks/${card.id}`, card.updated_at ? { title, base_updated_at: card.updated_at } : { title }),
    );
  };
  const add = (title: string) => {
    const cols = data?.columns ?? [];
    const open = cols.filter((c) => !c.is_done);
    const col = open[open.length - 1] ?? cols[0];
    const id = newId();
    const before = data;
    void optimistic(
      () => (setData((d) => ({ ...d, columns: (d.columns ?? []).map((c) => (c.id === col?.id ? { ...c, cards: [...(c.cards ?? []), { id, title }] } : c)) })), () => before && setData(() => before)),
      () => post('/tasks', col ? { id, title, column_id: col.id } : { id, title, list_id: file.id }),
    );
  };

  const tapAt = (target: HTMLElement, x: number, y: number): boolean => {
    if (!near || !data || drawing) return false;
    if (edit) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      return true;
    }
    if (target.closest('a')) return true;
    if (file.type === 'note') {
      setEdit({ kind: 'note', caret: caretAt(data.body ?? '', x, y) });
      return true;
    }
    const li = target.closest<HTMLElement>('li[data-id]');
    if (li) setEdit({ kind: 'item', id: li.dataset.id! });
    else if (!target.closest('h3, .nb-kind')) setEdit({ kind: 'add' });
    return true;
  };

  // The controls Book.tsx uses (always the latest closures).
  const ctl = useRef<PageCtl>(null as unknown as PageCtl);
  ctl.current = {
    el: () => wrap.current,
    long: () => m.long && !!m.g,
    grab: () => {
      stop();
      m.v = 0;
      m.raw = unband(m.p, m.lo, m.hi);
    },
    drag: (dy) => {
      const raw = m.raw + dy;
      m.p = reducedMotion() ? clampP(raw) : band(raw, m.lo, m.hi);
      soon();
    },
    release: (v) => {
      if (reducedMotion()) {
        m.p = clampP(m.p);
        m.v = 0;
        return soon();
      }
      m.v = Math.max(-80, Math.min(80, v));
      glide();
    },
    wheel: (dy) => {
      stop();
      m.p = clampP(m.p + dy);
      soon();
    },
    tap: tapAt,
    paintRolls: paintRollsNow,
  };
  useEffect(() => {
    if (!copy) return;
    const sync = () => {
      const kept = hub.pos.get(key);
      if (!m.long || !m.g || kept === undefined) return;
      m.p = clampP((kept * m.pw) / 1000);
      paint();
    };
    hub.copies.add(sync);
    return () => void hub.copies.delete(sync);
  }, [hub, key, copy]);
  useEffect(() => (copy ? undefined : hub.register(key, { el: () => ctl.current.el(), long: () => ctl.current.long(), grab: () => ctl.current.grab(), drag: (d) => ctl.current.drag(d), release: (v) => ctl.current.release(v), wheel: (d) => ctl.current.wheel(d), tap: (t, x, y) => ctl.current.tap(t, x, y), paintRolls: () => ctl.current.paintRolls() })), [hub, key]);

  // ---- what is on the page ----
  let content: preact.ComponentChildren = null;
  if (drawing) content = null;
  else if (!near || !data) content = file.preview ? <p class="nb-pre">{file.preview}</p> : null;
  else if (file.type === 'note')
    content =
      edit?.kind === 'note' ? (
        <NoteText
          id={file.id}
          text={data.body ?? ''}
          caret={edit.caret}
          onInput={() => recloneSoon(250)}
          onReveal={(box, a, b) => revealBox(box, a, b)}
          onDone={(text) => {
            setData((d) => ({ ...d, body: text }));
            setEdit(null);
          }}
        />
      ) : data.body ? (
        <Markdown text={data.body} class="nb-md" blankLines />
      ) : (
        <p class="nb-faint nb-hint">Tap to write.</p>
      );
  else
    content = (
      <ul class={`nb-items ${todo ? 'nb-ticks' : ''}`}>
        {items.map(({ card, done }) => (
          <li key={card.id} data-id={card.id} class={done && todo ? 'done' : ''}>
            {todo && (
              <button type="button" class="nb-tick" data-nb-ui role="checkbox" aria-checked={done} aria-label={card.title ?? ''} onClick={() => tick(card, !done)} />
            )}
            {edit?.kind === 'item' && edit.id === card.id ? (
              <ItemText text={card.title ?? ''} onReveal={(b) => revealBox(b)} onCommit={(t) => rename(card, t)} onCancel={() => setEdit(null)} />
            ) : (
              <span>{card.title}</span>
            )}
          </li>
        ))}
        <li class="nb-add">
          {edit?.kind === 'add' ? (
            <ItemText text="" placeholder={todo ? 'Add a to-do' : 'Add an item'} keepOpen onReveal={(b) => revealBox(b)} onCommit={add} onCancel={() => setEdit(null)} />
          ) : (
            <span class="nb-faint">+ {items.length ? 'Add' : todo ? 'Add a to-do' : 'Add an item'}</span>
          )}
        </li>
      </ul>
    );

  return (
    <div ref={wrap} class={`nb-rp ${long ? 'long' : ''} ${edit ? 'writing' : ''}`}>
      <div class="nb-win">
        <div ref={sheet} class={`nb-sheet ${long ? paper : ''}`} data-sheet>
          {!drawing && <span class="nb-kind">{label}</span>}
          {!drawing && <h3>{file.name}</h3>}
          <div ref={body} class="nb-sheet-body">
            {content}
          </div>
        </div>
      </div>
      {!drawing && <span class="nb-pn">{num}</span>}
      {long && <div ref={stripBox} class="nb-strips" inert aria-hidden="true" />}
      {long && <i class="nb-flat-shade" aria-hidden="true" />}
      {long && <Rolls side={side} elRef={(el) => (leafRolls.current = el)} />}
      {!long && <span class="nb-curl" aria-hidden="true" />}
      {!drawing && <OpenButton name={file.name} onOpen={onOpen} />}
      {addButton}
    </div>
  );
}

/** ↗: lift the page into the file's own page. */
export function OpenButton({ name, onOpen }: { name: string; onOpen: (face: HTMLElement) => void }) {
  return (
    <button
      type="button"
      class="nb-open"
      data-nb-ui
      aria-label={`Open ${name}`}
      title="Open in full"
      onClick={(e) => {
        const face = (e.currentTarget as HTMLElement).closest<HTMLElement>('.nb-face');
        if (face) onOpen(face);
      }}
    >
      ↗
    </button>
  );
}

/** Where in a note's Markdown a tap at (x, y) on its formatted text falls. */
function caretAt(md: string, x: number, y: number): number {
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  let node: Node | null = null;
  let off = 0;
  const cp = doc.caretPositionFromPoint?.(x, y);
  if (cp) (node = cp.offsetNode), (off = cp.offset);
  else {
    const r = document.caretRangeFromPoint?.(x, y);
    if (r) (node = r.startContainer), (off = r.startOffset);
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return md.length;
  const block = (node.parentElement?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td') ?? node.parentElement) as HTMLElement | null;
  if (!block) return md.length;
  const r = document.createRange();
  r.setStart(block, 0);
  r.setEnd(node, off);
  const before = r.toString();
  const after = (block.textContent ?? '').slice(before.length);
  return caretIndex(md, before, after);
}

