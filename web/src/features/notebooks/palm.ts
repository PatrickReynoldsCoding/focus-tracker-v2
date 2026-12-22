// Palm detection for a pen on a touch screen (D95). A hand resting on the glass while the pen
// writes is a touch like any other, so: touches that begin while the pen is at the screen are
// ignored until they lift, and once a pen has drawn on this device fingers no longer draw (the
// palm often lands before the pen comes near). The tray's finger button lets them draw again.
// Nothing from the browser here, so the tests can use it (Scrapbook.tsx feeds it).
/** A pen hovering or writing reports all the time; this long after its last word it has gone away. */
export const PEN_GONE = 1000;
/** A pen held still on the glass may say nothing; past this, its lifting must have been missed. */
export const PEN_LOST = 5000;

export class Palm {
  private seen = -Infinity;
  private seenDown = false;
  private ignored = new Set<number>();

  /** The pen moved, touched the screen or left it. */
  pen(type: string, now: number) {
    this.seen = now;
    if (type === 'pointerdown') this.seenDown = true;
    if (type === 'pointerup' || type === 'pointercancel') this.seenDown = false;
  }
  penDown(now: number) {
    return this.seenDown && now - this.seen < PEN_LOST;
  }
  penNear(now: number) {
    return this.penDown(now) || now - this.seen < PEN_GONE;
  }
  ignore(id: number) {
    this.ignored.add(id);
  }
  ignores(id: number) {
    return this.ignored.has(id);
  }
  forget(id: number) {
    this.ignored.delete(id);
  }
}
