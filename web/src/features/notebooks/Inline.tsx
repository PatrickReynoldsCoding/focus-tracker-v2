// Writing on a notebook page itself (D79, step 5): a note's text in a plain Markdown box styled as
// the page, a list's or to-do's item in a one-line box. Notes save through /notes/of/list/:id with
// its conflict check (409: Keep mine or Use theirs), items through the card routes (PATCH with
// base_updated_at, POST /tasks, tick).
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { api, HttpError, say, version } from '../../core/api';
import { isQueued } from '../../core/offline';

const SAVE_PAUSE = 1200;
type Clash = { body: string; updated_at: string | null };

/** A note's text as it is saved: the version it is based on, saved a moment after typing stops. */
class NoteSaver {
  base: string | null | undefined = undefined;
  saved: string;
  text: string;
  timer = 0;
  sending: Promise<void> | null = null;
  clash: Clash | null = null;
  constructor(
    readonly id: string,
    text: string,
    readonly onClash: (c: Clash | null) => void,
  ) {
    this.saved = this.text = text;
  }
  private get path() {
    return `/notes/of/list/${this.id}`;
  }
  /** Read the note's version; its text when it changed since it was shown. */
  async start(): Promise<string | null> {
    try {
      const r = await api<{ body?: string; updated_at?: string | null }>('GET', this.path);
      this.base = r.updated_at ?? null;
      const body = String(r.body ?? '');
      if (body !== this.saved && this.text === this.saved) {
        this.saved = this.text = body;
        return body;
      }
    } catch {
      /* offline: saved without a check */
    }
    return null;
  }
  change(text: string) {
    this.text = text;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), SAVE_PAUSE);
  }
  get dirty() {
    return this.text !== this.saved;
  }
  async flush(keepalive = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.clash || !this.dirty) return;
    if (this.sending) {
      await this.sending;
      return this.flush(keepalive);
    }
    const body = this.text;
    this.sending = (async () => {
      try {
        const r = await api<{ updated_at?: string }>('PUT', this.path, this.base === undefined ? { body } : { body, base: this.base }, { keepalive });
        if (!isQueued(r)) this.base = r?.updated_at ?? this.base;
        this.saved = body;
      } catch (e) {
        if (e instanceof HttpError && e.status === 409) {
          const c = (e.data?.current ?? {}) as { body?: string; updated_at?: string | null };
          this.clash = { body: String(c.body ?? ''), updated_at: c.updated_at ?? null };
          this.onClash(this.clash);
        } else if (!(e instanceof HttpError && e.status === 401)) say(`Not saved: ${(e as Error).message}`, 'error');
      } finally {
        this.sending = null;
      }
    })();
    return this.sending;
  }
  keepMine() {
    if (!this.clash) return;
    this.base = this.clash.updated_at;
    this.clash = null;
    this.onClash(null);
    void this.flush();
  }
  useTheirs(): string {
    const c = this.clash!;
    this.base = c.updated_at;
    this.saved = this.text = c.body;
    this.clash = null;
    this.onClash(null);
    return c.body;
  }
}

/** Grow a text box to its text, so the page (not the box) scrolls. */
export function fitBox(t: HTMLTextAreaElement) {
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight}px`;
}

/** Where the caret is in a text box: px from the box's top (a hidden copy of the text up to it). */
let mirror: HTMLDivElement | null = null;
export function caretTop(t: HTMLTextAreaElement): [number, number] {
  const cs = getComputedStyle(t);
  mirror ??= document.createElement('div');
  const m = mirror;
  m.style.cssText = `position:fixed;left:-9999px;top:0;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;box-sizing:border-box;width:${t.clientWidth}px;font:${cs.font};line-height:${cs.lineHeight};letter-spacing:${cs.letterSpacing};padding:${cs.padding}`;
  m.textContent = t.value.slice(0, t.selectionEnd ?? t.value.length);
  const mark = document.createElement('span');
  mark.textContent = '​';
  m.append(mark);
  document.body.append(m);
  const top = mark.offsetTop;
  const h = mark.offsetHeight || parseFloat(cs.lineHeight) || 20;
  m.remove();
  return [top, top + h];
}

/** A note's text, being written on its page. `onReveal(top, bottom)`: keep the caret (px from the
 *  box's top) in view; `onDone(text)`: editing ended (saved, or kept with a conflict shown). */
export function NoteText({ id, text, caret, onReveal, onDone, onInput }: {
  id: string;
  text: string;
  caret: number;
  onReveal: (box: HTMLTextAreaElement, top: number, bottom: number) => void;
  onDone: (text: string) => void;
  onInput: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [clash, setClash] = useState<Clash | null>(null);
  const saver = useRef<NoteSaver | null>(null);
  saver.current ??= new NoteSaver(id, text, (c) => {
    setClash(c);
    if (c) say('This note was changed somewhere else: choose Keep mine or Use theirs at the top of its page.', 'error');
  });
  const reveal = useRef(0);
  const showCaret = () => {
    cancelAnimationFrame(reveal.current);
    reveal.current = requestAnimationFrame(() => {
      const t = box.current;
      if (!t || document.activeElement !== t) return;
      const [a, b] = caretTop(t);
      onReveal(t, a, b);
    });
  };
  useLayoutEffect(() => {
    const t = box.current!;
    fitBox(t);
    t.focus({ preventScroll: true });
    const at = Math.max(0, Math.min(t.value.length, caret));
    t.setSelectionRange(at, at);
    showCaret();
    void saver.current!.start().then((fresh) => {
      if (fresh === null || !box.current) return;
      box.current.value = fresh;
      fitBox(box.current);
      onInput();
    });
  }, []);
  // Leaving the page (the book closes, the page is turned far away): save at once.
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && void saver.current?.flush(true);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      cancelAnimationFrame(reveal.current);
      const sv = saver.current!;
      if (sv.dirty) void sv.flush(true).then(() => version.value++);
    };
  }, []);
  const finish = async () => {
    const sv = saver.current!;
    if (sv.clash) return;
    await sv.flush();
    if (sv.clash) return;
    onDone(sv.text);
    if (sv.saved !== text) version.value++;
  };
  return (
    <>
      {clash && (
        <div class="nb-clash" data-nb-ui role="alert">
          <span>This note was changed somewhere else.</span>
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => (saver.current!.keepMine(), void finish())}>
            Keep mine
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              const body = saver.current!.useTheirs();
              if (box.current) (box.current.value = body), fitBox(box.current);
              onInput();
              void finish();
            }}
          >
            Use theirs
          </button>
        </div>
      )}
      <textarea
        ref={box}
        class="nb-write"
        data-nb-ui
        defaultValue={text}
        aria-label="Note text (Markdown)"
        spellcheck
        onInput={(e) => {
          const t = e.currentTarget;
          fitBox(t);
          saver.current!.change(t.value);
          onInput();
          showCaret();
        }}
        onKeyUp={showCaret}
        onClick={showCaret}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        onBlur={() => void finish()}
      />
    </>
  );
}

/** One line of a list: its text being written (Enter keeps it, Esc leaves it as it was). */
export function ItemText({ text, placeholder, onCommit, onCancel, onReveal, keepOpen }: {
  text: string;
  placeholder?: string;
  onCommit: (text: string) => void;
  onCancel: () => void;
  onReveal: (box: HTMLTextAreaElement) => void;
  /** Adding: Enter adds the item and clears the box for the next. */
  keepOpen?: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const t = box.current!;
    fitBox(t);
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
    requestAnimationFrame(() => box.current && onReveal(box.current));
  }, []);
  const commit = () => {
    if (done.current) return;
    const v = box.current?.value.replace(/\s+/g, ' ').trim() ?? '';
    if (keepOpen && v) {
      onCommit(v);
      box.current!.value = '';
      fitBox(box.current!);
      return;
    }
    done.current = true;
    if (v && v !== text) onCommit(v);
    else onCancel();
  };
  return (
    <textarea
      ref={box}
      class="nb-write nb-write-line"
      data-nb-ui
      rows={1}
      defaultValue={text}
      placeholder={placeholder}
      aria-label={placeholder ?? 'Item'}
      maxLength={500}
      onInput={(e) => fitBox(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          done.current = true;
          onCancel();
        }
      }}
      onBlur={() => {
        if (keepOpen) {
          const v = box.current?.value.replace(/\s+/g, ' ').trim();
          done.current = true;
          if (v) onCommit(v);
          onCancel();
          return;
        }
        commit();
      }}
    />
  );
}
