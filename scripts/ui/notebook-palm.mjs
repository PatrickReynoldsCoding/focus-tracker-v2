// Browser check for a hand resting on the screen while the pen writes (D106): a palm that came down
// as two touches before the pen does not stop it, with the hand in use too; a stroke the browser
// breaks off goes on where the pen is; a resting palm opens no menu; one that shifts beside the
// writing a moment after the pen lifted turns and zooms nothing, while a finger elsewhere, or a
// little later, still turns the page; a pen that began on a button writes nothing.
// The pen and touches are Chrome's own simulated input (CDP), the broken-off strokes made-up events.
// Needs a server (no seed); it removes the notebooks it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-palm.mjs  (FT_ONLY=light-1280 runs one,
// FT_KEEP_GOING=1 lists every failure)
import { apiCtx, B, launch, open } from './lib.mjs';

const browser = await launch();
const api = await apiCtx(browser);
const errors = [];
let failed = 0;

async function check(name, viewport) {
  const ok = (cond, msg) => {
    if (cond) return console.log(`ok - ${name}: ${msg}`);
    if (!process.env.FT_KEEP_GOING) throw new Error(`FAILED: ${name}: ${msg}`);
    failed++;
    console.log(`FAILED - ${name}: ${msg}`);
  };
  const book = await api.post('/notebooks', { name: `Palm ${name}` });
  try {
    for (let i = 0; i < 8; i++) await api.post(`/notebooks/${book.id}/pages`, { type: 'note' });
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: true, init: `addEventListener('pointerdown', (e) => e.pointerType === 'pen' && (window.__penId = e.pointerId), true)` });
    const cdp = await ctx.newCDPSession(page);
    const fresh = async () => {
      await page.goto(`${B}/#/nb/${book.id}/1`);
      await page.reload();
      await page.waitForSelector('.nb-tray');
      await page.waitForTimeout(2000);
    };
    await fresh();

    const pen = (type, x, y, buttons, button = 'none') => cdp.send('Input.dispatchMouseEvent', { type, x, y, buttons, button, force: buttons & 1 ? 0.5 : 0, pointerType: 'pen', clickCount: type === 'mouseMoved' ? 0 : 1 });
    const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const wait = (ms) => page.waitForTimeout(ms);
    const box = await page.locator('.nb-over .nb-pane[data-key]').last().boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const line = (fx, fy, dx = 0.3) => Array.from({ length: 21 }, (_, i) => at(fx + (dx * i) / 20, fy));
    const strokes = () => page.locator('.nb-over .nb-ink:not(.nb-live) path').count();
    /** How many of the points the pen went over have no ink. */
    const bare = (pts) =>
      page.evaluate((drawn) => {
        const inks = [...document.querySelectorAll('.nb-over .nb-ink:not(.nb-live) path')];
        const near = [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]];
        return drawn.filter(([x, y]) => !inks.some((k) => near.some(([dx, dy]) => k.isPointInFill(new DOMPoint(x + dx, y + dy).matrixTransform(k.getScreenCTM().inverse()))))).length;
      }, pts);
    const address = () => page.evaluate(() => location.hash);
    const zoomed = () => page.locator('.nb-zoom').count();
    const hand = () => page.locator('.nb-tray button[aria-label^="Hand"]').click();
    const down = async (pts) => {
      await pen('mouseMoved', ...pts[0], 0);
      await pen('mousePressed', ...pts[0], 1, 'left');
    };
    const go = async (pts) => {
      for (const p of pts) await pen('mouseMoved', ...p, 1);
    };
    const lift = async (pts) => {
      await pen('mouseReleased', ...pts.at(-1), 0, 'left');
      await wait(150);
    };
    const write = async (pts) => (await down(pts), await go(pts.slice(1)), await lift(pts));
    const home = await address();

    // The palm first, as two touches a moment apart, with the hand in use.
    await touch('touchStart', at(0.6, 0.8));
    await touch('touchStart', at(0.6, 0.8), at(0.75, 0.85));
    await touch('touchMove', at(0.61, 0.8), at(0.77, 0.86));
    const a = line(0.2, 0.2);
    await write(a);
    ok((await strokes()) === 1 && (await bare(a)) === 0, 'the pen writes though the palm came first, as two touches');
    ok((await zoomed()) === 0, 'and that palm leaves no zoom behind');
    // That palm is still down; another part of the hand touches later.
    await wait(1700);
    await touch('touchStart', at(0.61, 0.8), at(0.77, 0.86), at(0.5, 0.75));
    await touch('touchMove', at(0.61, 0.8), at(0.77, 0.86), at(0.4, 0.6));
    ok((await zoomed()) === 0, 'more of a resting hand coming down zooms nothing');
    await touch('touchEnd');
    await wait(700);
    ok((await address()) === home, 'nor turns the page');

    // A stroke broken off by the browser: cancelled, or a move that says nothing is pressed.
    const broken = async (fy, how) => {
      const pts = line(0.2, fy);
      await down(pts);
      await go(pts.slice(1, 10));
      await page.evaluate(
        ([[x, y], how]) => {
          const over = document.querySelector('.nb-over');
          const pointerId = window.__penId;
          const init = { bubbles: true, cancelable: true, composed: true, pointerId, pointerType: 'pen', clientX: x, clientY: y };
          over.dispatchEvent(new PointerEvent(how, { ...init, button: -1, buttons: 0, pressure: 0 }));
        },
        [pts[9], how],
      );
      await go(pts.slice(10));
      await lift(pts);
      return bare(pts);
    };
    ok((await broken(0.3, 'pointercancel')) === 0, 'a stroke the browser cancels goes on with no gap');
    ok((await broken(0.35, 'pointermove')) === 0, 'and so does one with a false lift in it');

    // The palm rests while the pen writes.
    const b = line(0.2, 0.45);
    await down(b);
    await go(b.slice(1, 8));
    await touch('touchStart', at(0.5, 0.65));
    await wait(1300);
    // Chrome's simulated touch asks for no menu on a long press, a real one does.
    const asked = await page.evaluate(([x, y]) => document.elementFromPoint(x, y).dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, pointerId: 99, pointerType: 'touch', clientX: x, clientY: y })), at(0.5, 0.65));
    ok(!asked, 'a palm resting on the page opens no menu');
    await go(b.slice(8));
    await touch('touchEnd');
    await lift(b);
    ok((await bare(b)) === 0, 'and breaks nothing off');

    // The pen lifts; the hand shifts beside the writing.
    const swipe = async (fx, fy) => {
      await touch('touchStart', at(fx, fy));
      for (let i = 1; i <= 8; i++) await touch('touchMove', at(fx - i * 0.06, fy));
      await touch('touchEnd');
      await wait(900);
    };
    await fresh();
    await write(line(0.2, 0.5));
    await wait(600);
    await swipe(0.65, 0.6);
    ok((await address()) === home, 'a hand shifting beside the writing turns nothing');
    await wait(1200);
    await swipe(0.65, 0.6);
    ok((await address()) !== home, 'a finger a little later turns the page');
    await fresh();

    const before = await strokes();
    const button = await page.locator('.nb-tray button[aria-label="Eraser"]').boundingBox();
    const from = [button.x + button.width / 2, button.y + button.height / 2];
    await down([from]);
    await go([at(0.4, 0.8), at(0.5, 0.7), at(0.6, 0.7)]);
    await lift([at(0.6, 0.7)]);
    ok((await strokes()) === before, 'a pen that began on a button writes nothing');
    await hand();
    await ctx.close();
  } finally {
    await api.call('DELETE', `/folders/${book.id}`).catch((e) => console.log(e.message));
  }
}

try {
  for (const [name, viewport] of [['light-1280', { width: 1280, height: 800 }], ['light-390', { width: 390, height: 844 }]]) {
    if (process.env.FT_ONLY && process.env.FT_ONLY !== name) continue;
    await check(name, viewport);
  }
  if (errors.length) throw new Error(`console errors: ${errors.join('\n')}`);
  if (failed) throw new Error(`${failed} failed`);
} finally {
  await browser.close();
}
