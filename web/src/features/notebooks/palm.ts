// Palm detection for a pen on a touch screen (D95). A hand resting on the glass while the pen
// writes is a touch like any other, so: touches that begin while the pen is at the screen are
// ignored until they lift, and once a pen has drawn on this device fingers no longer draw (the
// palm often lands before the pen comes near). The tray's finger button lets them draw again.
// Nothing from the browser here, so the tests can use it (Scrapbook.tsx feeds it).
/** A pen hovering or writing reports all the time; this long after its last word it has gone away. */
export const PEN_GONE = 500;
/** A pen held still on the glass may say nothing; past this, its lifting must have been missed. */
export const PEN_LOST = 5000;
/** Between words the hand stays down, and shifts, beside where the pen was: touches that near to it
 *  (px) wait this much longer than the rest of the page. */
export const HAND_RESTS = 1500;
export const HAND_REACH = 400;
/** A stroke the browser broke off goes on from its last point when the pen is back this soon. */
export const PEN_BLINK = 80;

// ---------- a pen whose signal drops out (D110) ----------
// Some Lenovo screens lose the pen for a moment while it writes: nothing is reported, then Linux
// says it lifted, and at once it is down again. A hand takes 60 ms or more between two strokes.

/** A lift shorter than this (ms) was no lift. */
const NO_LIFT = 45;
/** The pen may have been silent this long in all (ms), and have gone this far (px), for the line to
 *  be drawn on over the gap: past that it may have been two strokes. */
const SILENT = 200;
const SILENT_REACH = 25;
export type Lift = { /** The pen's last move on the glass. */ last: number; at: [number, number]; up: number };
/** Whether a pen landing here goes on with the line it seemed to end. */
export const sameLine = (lift: Lift, now: number, x: number, y: number) =>
  now - lift.up < NO_LIFT && now - lift.last < SILENT && Math.hypot(x - lift.at[0], y - lift.at[1]) < SILENT_REACH;

/** Back from such a gap the pen may say it is its eraser end. Nobody turns a pen round, or finds its
 *  button, this soon (ms) after writing. */
const TURN_ROUND = 200;
export const falseEraser = (wrote: number, now: number) => now - wrote < TURN_ROUND;

export class Palm {
  private seen = -Infinity;
  private seenDown = false;
  private spot: [number, number] | null = null;
  private ignored = new Set<number>();
  private side = false;

  /** The pen moved, touched the screen or left it. */
  pen(type: string, now: number, spot?: [number, number]) {
    this.seen = now;
    if (spot) this.spot = spot;
    if (type === 'pointerdown') this.seenDown = true;
    if (type === 'pointerup' || type === 'pointercancel') this.seenDown = false;
  }
  /** Whether a side button has just gone down: once a press, hovering or with the tip. */
  sidePressed(buttons: number) {
    const was = this.side;
    this.side = sideHeld(buttons);
    return this.side && !was;
  }
  penDown(now: number) {
    return this.seenDown && now - this.seen < PEN_LOST;
  }
  penNear(now: number) {
    return this.penDown(now) || now - this.seen < PEN_GONE;
  }
  /** Whether a touch here is likely the hand that holds the pen, resting between words. */
  handRests(x: number, y: number, now: number) {
    return !!this.spot && now - this.seen < HAND_RESTS && Math.hypot(x - this.spot[0], y - this.spot[1]) < HAND_REACH;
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

// ---------- which part of the pen it is ----------
// Browsers give a stylus's tip as button 0 (`buttons` 1) and its eraser end, or the button that
// stands for it, as button 5 (`buttons` 32). Any other button on its side opens the pen wheel (D107);
// which number it has differs from one system to the next.

const TIP = 1;
const ERASER = 32;
/** Whether the pen is on the glass, tip or eraser. */
export const tipDown = (buttons: number) => (buttons & (TIP | ERASER)) !== 0;
/** Whether a side button, not the eraser's, is held. */
export const sideHeld = (buttons: number) => (buttons & ~(TIP | ERASER)) !== 0;
/** What a pen's press does: write, rub out, or nothing (a side button on its own). */
export function penAct({ button, buttons }: { button: number; buttons: number }): 'write' | 'rub' | null {
  if (button === 5 || buttons & ERASER) return 'rub';
  return button === 0 && buttons & TIP ? 'write' : null;
}
