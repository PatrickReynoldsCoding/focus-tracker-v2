// The layers of an open notebook (D79, step 4): loaded once when the book opens, changed on this
// device and saved about a second after the last change (and at once when the book closes or the
// app is hidden). Undo is local to the open book. A page changed elsewhere since it was loaded is
// refused by the server (409): it is reloaded, and the owner told. A thing moved from one page to
// the other is two saves (each with its page's base); if either is refused, the page that came
// back is mended so the move still holds (the thing is on the page it went to, and only there).
import { useEffect, useState } from 'preact/hooks';
import { api, get, HttpError, say } from '../../core/api';
import { emptyLayer, isEmpty, mendMoves, normalize, sameLayer, snapshot, type Item, type Layer, type Move } from './layer-model';

const SAVE_AFTER = 1000;
const RETRY_AFTER = 15000;
const UNDO_LIMIT = 100;

type Entry = { layer: Layer; base: string | null | undefined; rev: number; saved: number; timer?: number; sending?: boolean };
type Step = { before: Map<string, Layer> };
/** Where a page's content has scrolled to, in page units (long pages rolled up, D79 step 5): the
 *  layer moves with it, and shows only in `clip` (page px from the top: the flat part of the paper). */
type Scroll = { y: number; clip: [number, number] | null };
type ScrollFn = (y: number, clip: [number, number] | null) => void;

export class LayerStore {
  private entries = new Map<string, Entry>();
  private subs = new Set<(key: string | null) => void>();
  private undoSteps: Step[] = [];
  private scrolls = new Map<string, Scroll>();
  private scrollFns = new Map<string, Set<ScrollFn>>();
  private warned = false;
  /** Things moved between pages, until both pages are saved. */
  private moves: Move[] = [];
  loaded = false;

  constructor(readonly notebookId: string) {}

  async load(): Promise<void> {
    try {
      const r = await get<{ layers?: Record<string, unknown>; versions?: Record<string, string> }>(`/notebooks/${this.notebookId}/layers`);
      for (const [key, raw] of Object.entries(r.layers ?? {})) {
        if (this.entries.get(key)?.rev) continue; // changed here while loading: keep it
        this.entries.set(key, { layer: normalize(raw), base: r.versions?.[key] ?? undefined, rev: 0, saved: 0 });
      }
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 404)) say(`Could not load this notebook’s drawings: ${(e as Error).message}`, 'error');
    }
    this.loaded = true;
    this.notify(null);
  }

  /** The page's layer (an empty one if it has none yet). Change it only between `begin` and `end`. */
  layer(key: string): Layer {
    let e = this.entries.get(key);
    if (!e) this.entries.set(key, (e = { layer: emptyLayer(), base: null, rev: 0, saved: 0 }));
    return e.layer;
  }
  has(key: string): boolean {
    const e = this.entries.get(key);
    return !!e && !isEmpty(e.layer);
  }
  all(): Layer[] {
    return [...this.entries.values()].map((e) => e.layer);
  }

  scrollOf(key: string): number {
    return this.scrolls.get(key)?.y ?? 0;
  }
  clipOf(key: string): [number, number] | null {
    return this.scrolls.get(key)?.clip ?? null;
  }
  /** A long page's content scrolled to `y` (page units), showing only within `clip`. Called every
   *  frame while the paper moves, so the layers drawn for the page are moved straight in the page
   *  (`onScroll`), not re-rendered. */
  setScroll(key: string, y: number, clip: [number, number] | null = null) {
    this.scrolls.set(key, { y, clip });
    for (const fn of this.scrollFns.get(key) ?? []) fn(y, clip);
  }
  onScroll(key: string, fn: ScrollFn): () => void {
    let set = this.scrollFns.get(key);
    if (!set) this.scrollFns.set(key, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  /** Start a change of these pages (more can join with `join`); `end` keeps it as one undo step. */
  begin(...keys: string[]): Step {
    const step: Step = { before: new Map() };
    for (const k of keys) this.join(step, k);
    return step;
  }
  join(step: Step, key: string) {
    if (!step.before.has(key)) step.before.set(key, snapshot(this.layer(key)));
  }
  /** Finish a change: what differs is saved soon and can be undone. False when nothing changed. */
  end(step: Step): boolean {
    const changed = [...step.before].filter(([k, was]) => !sameLayer(this.layer(k), was));
    if (!changed.length) return false;
    this.undoSteps.push({ before: new Map(changed) });
    if (this.undoSteps.length > UNDO_LIMIT) this.undoSteps.shift();
    for (const [k] of changed) this.touched(k);
    return true;
  }
  /** Give up a change: its pages go back to how they were, with nothing to save or undo. */
  cancel(step: Step) {
    this.moves = this.moves.filter((m) => !step.before.has(m.from) && !step.before.has(m.to));
    for (const [k, was] of step.before) {
      this.entries.get(k)!.layer = was;
      this.notify(k);
    }
  }
  /** Change pages in one go. */
  edit(keys: string[], fn: () => void): boolean {
    const step = this.begin(...keys);
    fn();
    return this.end(step);
  }
  /** A thing went from one page to the other (in a change that touches both). */
  noteMove(item: Item, from: string, to: string) {
    const was = this.moves.find((m) => m.item.id === item.id);
    if (!was) return void this.moves.push({ item, from, to });
    was.item = item;
    was.to = to;
    // Back where it started: no move to mend.
    if (was.from === to) this.moves = this.moves.filter((m) => m !== was);
  }
  private settled() {
    const clean = (k: string) => {
      const e = this.entries.get(k);
      return !e || (e.rev === e.saved && !e.sending);
    };
    this.moves = this.moves.filter((m) => !clean(m.from) || !clean(m.to));
  }
  canUndo() {
    return this.undoSteps.length > 0;
  }
  undo(): boolean {
    const step = this.undoSteps.pop();
    if (!step) return false;
    this.moves = this.moves.filter((m) => !step.before.has(m.from) && !step.before.has(m.to));
    for (const [k, was] of step.before) {
      this.layer(k);
      this.entries.get(k)!.layer = was;
      this.touched(k);
    }
    return true;
  }

  private touched(key: string) {
    const e = this.entries.get(key)!;
    e.rev++;
    this.schedule(key, SAVE_AFTER);
    this.notify(key);
  }
  private schedule(key: string, ms: number) {
    const e = this.entries.get(key)!;
    clearTimeout(e.timer);
    e.timer = window.setTimeout(() => void this.save(key), ms);
  }

  /** Save every page changed and not yet saved (closing the book, the app hidden). Done once all are sent. */
  async flush(keepalive = false): Promise<void> {
    const saves: Promise<void>[] = [];
    for (const [k, e] of this.entries) if (e.rev !== e.saved) (clearTimeout(e.timer), saves.push(this.save(k, keepalive)));
    await Promise.all(saves);
  }

  private async save(key: string, keepalive = false) {
    const e = this.entries.get(key);
    if (!e || e.rev === e.saved) return;
    if (e.sending) return this.schedule(key, 300);
    const [type, id] = splitKey(key);
    const rev = e.rev;
    e.sending = true;
    try {
      if (isEmpty(e.layer)) {
        if (e.base !== null) await api('DELETE', `/layers/${type}/${id}`, undefined, { keepalive });
        e.base = null;
      } else {
        const r = await api<{ updated_at?: string }>('PUT', `/layers/${type}/${id}`, e.base === undefined ? { data: e.layer } : { data: e.layer, base: e.base }, { keepalive });
        e.base = r?.updated_at ?? e.base;
      }
      e.saved = rev;
      this.warned = false;
      e.sending = false;
      this.settled();
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 0;
      if (status === 409) return this.conflict(key, (err as HttpError).data?.current);
      if (status === 401) return;
      if (status === 404 || status === 400 || status === 413) {
        // The page is gone, or the server will not keep this: trying again will not help.
        say(`The drawings on this page could not be saved: ${(err as Error).message}`, 'error');
        return;
      }
      if (!this.warned) say('Your drawings are not saved yet: trying again in a moment.', 'error');
      this.warned = true;
      this.schedule(key, RETRY_AFTER);
    } finally {
      e.sending = false;
    }
  }

  private conflict(key: string, current: unknown) {
    const e = this.entries.get(key)!;
    const c = (current && typeof current === 'object' ? current : {}) as { data?: unknown; updated_at?: string };
    e.layer = normalize('data' in c ? c.data : c);
    e.base = c.updated_at ?? null;
    e.saved = e.rev;
    // Undo steps for this page no longer fit what is on it.
    this.undoSteps = this.undoSteps.filter((s) => !s.before.has(key));
    // A thing moved to or from this page stays moved: put it back on (or take it off) and save again.
    const mended = mendMoves(e.layer, key, this.moves);
    say(mended ? 'This page was changed on another device: it now shows that version, with what you moved onto it.' : 'This page was changed on another device, so it now shows that version.');
    if (mended) this.touched(key);
    else this.notify(key);
  }

  subscribe(fn: (key: string | null) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
  private notify(key: string | null) {
    for (const s of [...this.subs]) s(key);
  }
}

export const splitKey = (key: string): [string, string] => {
  const i = key.indexOf(':');
  return [key.slice(0, i), key.slice(i + 1)];
};

/** Re-render when this page's layer changes (or, with no key, when any does). */
export function useLayers(store: LayerStore, key?: string): number {
  const [n, setN] = useState(0);
  useEffect(() => store.subscribe((k) => (!key || !k || k === key) && setN((x) => x + 1)), [store, key]);
  return n;
}
