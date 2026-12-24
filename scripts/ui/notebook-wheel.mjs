// Browser check for the pen wheel (D107): the pen's side button opens it where the pen is, with
// nothing written; a pen, a colour of the bar, a hue, a strength and a width taken from it; the next
// stroke in that colour closes it; the button again, Esc, and a finger beside it close it with no
// mark; it stays on the screen at a corner; the side button already held as the tip lands opens it;
// a mouse's right button opens it while a drawing tool is in hand.
// The pen is Chrome's own simulated input (CDP), not a real stylus. Needs a server (no seed); it
// removes the notebooks it makes and leaves the usual pens. The sizes run at the same time.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-wheel.mjs  (FT_ONLY=light-1280 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const errors = [];
const PENS = JSON.stringify({ v: 1, pens: [{ kind: 'pen', c: 'ink', w: 4.5 }, { kind: 'hl', c: 'yellow', w: 30 }, { kind: 'marker', c: 'red', w: 9 }, { kind: 'pencil', c: 'black', w: 5 }], bar: ['ink', 'black', 'red', 'green', 'yellow', 'pink', 'mint'], barName: 'Notebook', saved: [] });

async function check(name, viewport, eink) {
  const ok = (cond, msg) => {
    if (!cond) throw new Error(`FAILED: ${name}: ${msg}`);
    console.log(`ok - ${name}: ${msg}`);
  };
  const book = await api.post('/notebooks', { name: `Wheel ${name}` });
  try {
    for (let i = 0; i < 4; i++) await api.post(`/notebooks/${book.id}/pages`, { type: 'note' });
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: true, init: () => localStorage.setItem('ft.nb.fingers', '0') }); // no toast over the wheel
    // The sizes run side by side: one's pens are not to reach the others.
    await page.route('**/api/settings/notebooks.pens', (r) => r.fulfill({ json: {} }));
    const cdp = await ctx.newCDPSession(page);
    await page.goto(`${B}/#/nb/${book.id}/1`);
    await page.reload();
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(2000);
    if (eink) await page.evaluate(() => (document.documentElement.dataset.theme = 'eink'));
    const pen = (type, x, y, buttons, button = 'none') => cdp.send('Input.dispatchMouseEvent', { type, x, y, buttons, button, force: buttons & 1 ? 0.5 : 0, pointerType: 'pen', clickCount: type === 'mouseMoved' ? 0 : 1 });
    const settle = (ms = 200) => page.waitForTimeout(ms);
    const wheel = page.locator('.nb-penwheel');
    const shown = () => wheel.count();
    const strokes = () => page.locator('.nb-over .nb-ink:not(.nb-live) path').count();
    const pane = page.locator('.nb-over .nb-pane[data-key]').last();
    const box = await pane.boundingBox();
    const key = await pane.getAttribute('data-key');
    const last = async () => (await settle(1800), (await api.get(`/layers/${key.replace(':', '/')}`)).data.strokes.at(-1));
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const squeeze = async (x, y) => {
      await pen('mouseMoved', x, y, 0);
      await pen('mousePressed', x, y, 2, 'right');
      await pen('mouseReleased', x, y, 0, 'right');
      await settle();
    };
    const drag = async (pts) => {
      await pen('mouseMoved', ...pts[0], 0);
      await pen('mousePressed', ...pts[0], 1, 'left');
      for (const p of pts.slice(1)) await pen('mouseMoved', ...p, 1);
      await pen('mouseReleased', ...pts.at(-1), 0, 'left');
      await settle();
    };
    const tap = (x, y) => drag([[x, y]]);
    const mid = async (sel) => {
      const b = await page.locator(sel).first().boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2, b.width / 2];
    };
    /** A short line down the page's inner edge, clear of the wheel and the tray. */
    const line = (fy) => Array.from({ length: 11 }, (_, i) => [at(0, 0)[0] + 12, at(0, fy)[1] + i]);
    const now = () => page.evaluate(() => getComputedStyle(document.querySelector('.nb-pw-now')).backgroundColor);

    await squeeze(...at(0.5, 0.45));
    ok((await shown()) === 1, 'the side button opens the wheel');
    ok((await strokes()) === 0, 'and writes nothing');
    const [cx, cy] = await mid('.nb-pw-round');
    if (viewport.width > 900) ok(Math.hypot(cx - at(0.5, 0.45)[0], cy - at(0.5, 0.45)[1]) < 3, 'with its middle where the pen is');
    await page.screenshot({ path: `${OUT}/notebook-wheel-${name}.png` });
    const sizes = await page.$$eval('.nb-penwheel button', (bs) => bs.map((b) => Math.round(b.getBoundingClientRect().width)));
    ok(sizes.length === 13, `six tools and seven colours (${sizes.join(' ')} px)`);
    const clash = await page.$$eval('.nb-penwheel button', (bs) => {
      const r = bs.map((b) => b.getBoundingClientRect());
      return r.some((a, i) => r.some((b, j) => i < j && Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < (a.width + b.width) / 2 - 1));
    });
    ok(!clash, 'none over another');

    await tap(...(await mid('.nb-penwheel [aria-label="Pen 3: marker"]')));
    ok((await shown()) === 0, 'a pen taken closes it');
    ok((await page.locator('.nb-tray button[aria-label^="Pen 3"][aria-pressed="true"]').count()) === 1, 'and is in hand');

    await squeeze(...at(0.5, 0.45));
    await tap(...(await mid('.nb-penwheel [aria-label="Green ink"]')));
    ok((await shown()) === 1, 'a colour leaves it open');
    await drag(line(0.2));
    ok((await shown()) === 0 && (await strokes()) === 1, 'writing beside it closes it and keeps the line');
    ok((await last()).c === 'green', 'in the colour taken');

    await squeeze(...at(0.5, 0.45));
    const [px, py, pr] = await mid('.nb-pw-pick');
    if (!eink) {
      await drag([[px, py - pr * 0.9], [px + pr * 0.6, py - pr * 0.67], [px + pr * 0.9, py]]);
      await drag([[px, py], [px - pr * 0.4, py], [px - pr * 1.3, py]]);
      ok((await now()) === 'rgb(0, 255, 255)', `the ring's right and the triangle's left are pure cyan (${await now()})`);
      ok((await shown()) === 1, 'dragging off the triangle leaves it open');
    }
    const [wx, wy, wr] = await mid('.nb-pw-width input');
    await drag(Array.from({ length: 9 }, (_, i) => [wx + ((wr - 3) * i) / 8, wy]));
    await page.screenshot({ path: `${OUT}/notebook-wheel-${name}-2.png` });
    await drag(line(0.3));
    const st = await last();
    ok(st.w >= 28 && (eink || st.c === '#00ffff'), `the next line has that colour and width (${st.c}, ${st.w})`);

    const n = await strokes();
    await squeeze(...at(0.5, 0.45));
    await squeeze(...at(0.5, 0.46));
    ok((await shown()) === 0, 'the button again closes it');
    await squeeze(...at(0.5, 0.45));
    await page.keyboard.press('Escape');
    await settle();
    ok((await shown()) === 0 && (await page.locator('.nb-tray').count()) === 1, 'Esc closes it and not the book');
    await squeeze(...at(0.5, 0.45));
    await settle(1800);
    const [fx, fy] = [at(0, 0)[0] + 12, at(0, 0.25)[1]];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fx, y: fy, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
    ok((await shown()) === 0, 'a finger beside it closes it');
    ok((await strokes()) === n, 'none of that left a mark');

    for (const spot of [[0.01, 0.01], [0.99, 0.99]]) {
      await squeeze(...at(...spot));
      const b = await wheel.boundingBox();
      ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width && b.y + b.height <= viewport.height, `at a corner all of it is on the screen (${[b.x, b.y, b.width, b.height].map(Math.round)})`);
      await page.keyboard.press('Escape');
      await settle();
    }

    const [hx, hy] = at(0.5, 0.45);
    await pen('mouseMoved', hx, hy, 0);
    await pen('mousePressed', hx, hy, 3, 'left');
    await pen('mouseMoved', hx + 3, hy, 3);
    await pen('mouseReleased', hx + 3, hy, 0, 'left');
    await settle();
    ok((await shown()) === 1 && (await strokes()) === n, 'the button held as the tip lands opens it and writes nothing');
    await tap(...(await mid('.nb-penwheel [aria-label="Eraser"]')));
    ok((await page.locator('.nb-tray button[aria-label="Eraser"][aria-pressed="true"]').count()) === 1, 'the eraser can be taken');

    if (viewport.width > 900) {
      await settle(900);
      await page.mouse.click(hx, hy, { button: 'right' });
      await settle();
      ok((await shown()) === 1, 'a mouse’s right button opens it too, with a drawing tool in hand');
      await page.keyboard.press('Escape');
      await settle();
    }
    // The pencil (D108), and no mouse cursor while the pen is at the page.
    await squeeze(hx, hy);
    await tap(...(await mid('.nb-penwheel [aria-label="Pen 4: pencil"]')));
    const cursor = () => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [hx, hy]);
    for (let k = 0; k < 4; k++) await drag(Array.from({ length: 60 }, (_, i) => [at(0.2, 0)[0] + i * 2, at(0, 0.45 + k * 0.05)[1] + 14 * Math.sin(i / (1.2 + k))]));
    ok((await cursor()) === 'none', 'no cursor over the page while the pen is used');
    const grey = await last();
    ok(grey.kind === 'pencil' && grey.pts[0].length === 3, 'the pencil writes, with its pressure');
    const fill = await page.locator('.nb-over .nb-ink:not(.nb-live) path.pencil').last().evaluate((p) => getComputedStyle(p).fill);
    ok(/nb-grain-black/.test(fill) && (await page.locator('#nb-grain-black').count()) === 1, `with a grain (${fill})`);
    await page.screenshot({ path: `${OUT}/notebook-pencil-${name}.png` });
    if (viewport.width > 900) {
      await settle(700);
      await page.mouse.move(hx, hy);
      await page.mouse.move(hx + 5, hy);
      ok((await cursor()) === 'crosshair', 'the mouse moving brings the cursor back');
    }
    await squeeze(hx, hy);
    await tap(...(await mid('.nb-penwheel [aria-label="Hand"]')));
    ok((await page.locator('.nb-tray button[aria-label^="Hand"][aria-pressed="true"]').count()) === 1, 'and the hand');
    await ctx.close();
  } finally {
    await api.call('DELETE', `/folders/${book.id}`).catch((e) => console.log(e.message));
  }
}

try {
  await api.put('/settings/notebooks.pens', { value: PENS });
  const sizes = [['light-1280', { width: 1280, height: 800 }], ['light-390', { width: 390, height: 844 }], ['light-740x360', { width: 740, height: 360 }], ['eink-1280', { width: 1280, height: 800 }, true]];
  const done = await Promise.allSettled(sizes.filter(([name]) => !process.env.FT_ONLY || process.env.FT_ONLY === name).map((one) => check(...one)));
  const failed = done.filter((d) => d.status === 'rejected');
  if (failed.length) throw new Error(failed.map((d) => d.reason.message).join('\n'));
  if (errors.length) throw new Error(`console errors: ${errors.join('\n')}`);
} finally {
  await browser.close();
}
