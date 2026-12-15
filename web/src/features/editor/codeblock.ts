// A code block in the editor (D86): a Wrap button in its top corner, and a handle on its right edge to
// drag it wider than the text column, up to the edge of the note's box (dragged back to the column or
// less, it follows the column again). Both are kept with the block in the note (markdown.ts, codeInfo).
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView, ViewMutationRecord } from 'prosemirror-view';

/** Narrower than this is not worth a width of its own (px). */
const MIN_WIDTH = 120;

export class CodeBlockView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private wrapButton: HTMLButtonElement;
  private room = new ResizeObserver(() => this.fitRoom());

  constructor(
    private node: PMNode,
    private view: EditorView,
    private getPos: () => number | undefined,
  ) {
    this.dom = document.createElement('div');
    this.dom.className = 'ed-code';
    const pre = document.createElement('pre');
    this.contentDOM = pre.appendChild(document.createElement('code'));
    this.wrapButton = document.createElement('button');
    this.wrapButton.type = 'button';
    this.wrapButton.className = 'ed-code-wrap';
    this.wrapButton.contentEditable = 'false';
    this.wrapButton.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the text
    this.wrapButton.addEventListener('click', () => this.setAttrs({ wrap: !this.node.attrs.wrap }));
    const handle = document.createElement('span');
    handle.className = 'ed-code-size';
    handle.contentEditable = 'false';
    handle.title = 'Drag to make the code wider or narrower';
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('pointerdown', (e) => this.drag(e, handle));
    this.dom.append(this.wrapButton, pre, handle);
    this.show();
    requestAnimationFrame(() => {
      const box = this.box();
      if (box) this.room.observe(box);
      this.fitRoom();
    });
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.show();
    return true;
  }

  stopEvent(e: Event): boolean {
    return e.target instanceof Element && !!e.target.closest('.ed-code-wrap, .ed-code-size');
  }

  ignoreMutation(m: ViewMutationRecord): boolean {
    return m.type !== 'selection' && !this.contentDOM.contains(m.target);
  }

  destroy(): void {
    this.room.disconnect();
  }

  private show() {
    const { wrap, width } = this.node.attrs;
    this.dom.classList.toggle('is-wrap', !!wrap);
    this.dom.classList.toggle('is-wide', !!width);
    this.dom.style.width = width ? `${width}px` : '';
    this.wrapButton.textContent = wrap ? '↩ Wrap' : '→ No wrap';
    this.wrapButton.title = wrap ? 'Long lines wrap. Tap to scroll them sideways instead' : 'Long lines scroll sideways. Tap to wrap them';
    this.wrapButton.setAttribute('aria-pressed', String(!!wrap));
  }

  /** The note's box the block may widen into: the editor's scrolling area. */
  private box(): HTMLElement | null {
    return this.view.dom.closest<HTMLElement>('.ed-scroll') ?? this.view.dom.parentElement;
  }

  /** The most the block can be: from its left edge to the inside of the box's right edge. */
  private roomPx(): number {
    const box = this.box();
    if (!box) return Infinity;
    const r = box.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(box).paddingRight) || 0;
    return Math.max(MIN_WIDTH, Math.floor(r.right - pad - this.dom.getBoundingClientRect().left));
  }

  private fitRoom() {
    this.dom.style.maxWidth = this.node.attrs.width ? `${this.roomPx()}px` : '';
  }

  private setAttrs(change: Record<string, unknown>) {
    const pos = this.getPos();
    if (pos === undefined) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...change }));
  }

  /** Drag the right edge: the block follows the pointer; let go, its width is kept (or cleared at the column's width or less). */
  private drag(e: PointerEvent, handle: HTMLElement) {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const left = this.dom.getBoundingClientRect().left;
    const most = this.roomPx();
    const column = this.view.dom.clientWidth;
    this.dom.classList.add('is-sizing');
    this.dom.style.maxWidth = `${most}px`;
    const widthAt = (x: number) => Math.round(Math.max(MIN_WIDTH, Math.min(most, x - left)));
    const move = (ev: PointerEvent) => {
      this.dom.style.width = `${widthAt(ev.clientX)}px`;
    };
    const up = (ev: PointerEvent) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      this.dom.classList.remove('is-sizing');
      const w = widthAt(ev.clientX);
      this.setAttrs({ width: w > column ? w : null });
      this.show();
      this.fitRoom();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }
}
