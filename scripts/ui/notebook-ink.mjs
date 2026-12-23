// Browser check for the pen's ink (D104): in a book just opened, with the hand in use, the pen
// writes at once and opens nothing; it writes at the page's outer edge and turns nothing; a side
// button held before or during a stroke changes nothing, and its eraser end rubs out; tiny letters
// are kept where the pen went, in far fewer points; a page that a palm
// began to drag stays; a full page still draws quickly; all of it is the same after a reload.
// The pen is Chrome's own simulated input (CDP), its eraser end a made-up event, not a real stylus.
// Needs a server (no seed); it removes the notebook it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-ink.mjs  (FT_ONLY=light-1280 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const errors = [];

async function check(name, viewport) {
  const ok = (cond, msg) => {
    if (!cond) throw new Error(`FAILED: ${name}: ${msg}`);
    console.log(`ok - ${name}: ${msg}`);
  };
  const book = await api.post('/notebooks', { name: `Ink ${name}` });
  try {
    for (let i = 0; i < 4; i++) await api.post(`/notebooks/${book.id}/pages`, { type: 'note' });
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: true });
    const cdp = await ctx.newCDPSession(page);
    const goTo = async () => {
      await page.goto(`${B}/#/nb/${book.id}/1`);
      await page.reload();
      await page.waitForSelector('.nb-tray');
      await page.waitForTimeout(2000);
    };
    await goTo();
    const pen = (type, x, y, buttons, button = 'none') => cdp.send('Input.dispatchMouseEvent', { type, x, y, buttons, button, force: buttons & 1 ? 0.5 : 0, pointerType: 'pen', clickCount: type === 'mouseMoved' ? 0 : 1 });
    const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const strokes = () => page.locator('.nb-over .nb-ink:not(.nb-live) path').count();
    const settle = () => page.waitForTimeout(150);
    const pane = page.locator('.nb-over .nb-pane[data-key]').last();
    const box = await pane.boundingBox();
    const key = await pane.getAttribute('data-key');
    const layer = async () => (await api.get(`/layers/${key.replace(':', '/')}`)).data;
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const write = async (pts) => {
      await pen('mouseMoved', ...pts[0], 0);
      await pen('mousePressed', ...pts[0], 1, 'left');
      for (const p of pts.slice(1)) await pen('mouseMoved', ...p, 1);
      await pen('mouseReleased', ...pts[pts.length - 1], 0, 'left');
      await settle();
    };
    const dash = (fx, fy, dx = 40) => Array.from({ length: 11 }, (_, i) => [at(fx, fy)[0] + (dx * i) / 10, at(fx, fy)[1]]);
    const address = await page.evaluate(() => location.hash);
    const still = async (msg) => ok((await page.evaluate(() => location.hash)) === address, msg);

    ok((await page.locator('.nb-tray button[aria-label^="Hand"][aria-pressed="true"]').count()) === 1, 'the book opens with the hand');
    await write(dash(0.4, 0.3));
    ok((await strokes()) === 1, 'the pen writes at once');
    ok((await page.locator('.nb-write').count()) === 0, 'and opens no text box');
    ok((await page.locator('.nb-tray button[aria-label^="Pen 1"][aria-pressed="true"]').count()) === 1, 'the tray shows the pen in hand');

    const edge = [box.x + box.width - 25, at(0, 0.4)[1]];
    await write(Array.from({ length: 11 }, (_, i) => [edge[0] + i * 1.5, edge[1] + i]));
    await page.waitForTimeout(900);
    ok((await strokes()) === 2, 'the page’s outer edge takes ink');
    await still('and does not turn the page');

    const [first, ...rest] = dash(0.4, 0.45);
    await pen('mouseMoved', ...first, 0);
    await pen('mousePressed', ...first, 2, 'right');
    await settle();
    ok((await page.locator('.nb-live path').count()) === 0, 'a side button on its own writes nothing');
    await pen('mousePressed', ...first, 3, 'left');
    for (const p of rest) await pen('mouseMoved', ...p, 3);
    await pen('mouseReleased', ...rest.at(-1), 2, 'left');
    await settle();
    ok((await strokes()) === 3, 'a side button held still lets the tip write, to where it lifts');
    await pen('mouseReleased', ...rest.at(-1), 0, 'right');

    // Letters about 6 px high.
    const [lx, ly] = at(0.3, 0.55);
    const letters = Array.from({ length: 160 }, (_, i) => [lx + i * 0.35 + 2.5 * Math.cos(i / 3), ly + 3 * Math.sin(i / 3)]);
    await write(letters);
    await page.waitForTimeout(1800);
    const tiny = (await layer()).strokes.at(-1).pts;
    const off = await page.evaluate((drawn) => {
      const line = [...document.querySelectorAll('.nb-over .nb-ink:not(.nb-live) path')].at(-1);
      const toLine = line.getScreenCTM().inverse();
      const inked = (x, y) => line.isPointInFill(new DOMPoint(x, y).matrixTransform(toLine));
      // A tenth of a pixel either way: a point exactly on the join of two pieces counts as in neither.
      return drawn.filter(([x, y]) => ![[0, 0], [0.1, 0], [0, 0.1], [-0.1, 0], [0, -0.1]].some(([dx, dy]) => inked(x + dx, y + dy))).length;
    }, letters);
    ok(off === 0, `every point of 6 px letters is under the kept line (${off} are not)`);
    ok(tiny.length < letters.length * 0.8, `kept in fewer points (${tiny.length} of ${letters.length})`);

    const before = await strokes();
    const [ex, ey] = at(0.4, 0.3);
    await page.evaluate(([x, y]) => {
      const say = (type, button, buttons, dx) => (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 77, pointerType: 'pen', clientX: x + dx, clientY: y, button, buttons, pressure: buttons ? 0.5 : 0 }));
      say('pointerdown', 5, 32, 10);
      say('pointermove', -1, 32, 14);
      say('pointerup', 5, 0, 14);
    }, [ex, ey]);
    await settle();
    ok((await strokes()) === before - 1, 'the eraser end rubs a line out');
    ok((await page.locator('.nb-tray button[aria-label^="Pen 1"][aria-pressed="true"]').count()) === 1, 'and the pen is still in hand');

    await page.waitForTimeout(700);
    await touch('touchStart', at(0.8, 0.8));
    for (let i = 1; i <= 5; i++) await touch('touchMove', at(0.8 - i * 0.03, 0.8));
    await write(dash(0.3, 0.65));
    await touch('touchMove', at(0.2, 0.8));
    await touch('touchEnd');
    await page.waitForTimeout(1200);
    ok((await strokes()) === before, 'the pen writes though a palm had begun to drag the page');
    await still('and the page falls back');

    // A page with a great deal of ink on it.
    await page.waitForTimeout(1500);
    const full = await layer();
    const word = (n) => ({ id: `w${n}`, kind: 'pen', c: 'ink', w: 3, pts: Array.from({ length: 24 }, (_, i) => [60 + (n % 40) * 22 + i * 0.7, 40 + Math.floor(n / 40) * 26 + 6 * Math.sin(i), 0.5]) });
    await api.put(`/layers/${key.replace(':', '/')}`, { data: { ...full, strokes: [...full.strokes, ...Array.from({ length: 1500 }, (_, n) => word(n))] } });
    await goTo();
    await page.evaluate(() => {
      window.__slow = [];
      new PerformanceObserver((l) => window.__slow.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ type: 'longtask' });
    });
    const n = await strokes();
    const t0 = Date.now();
    await write(Array.from({ length: 400 }, (_, i) => [at(0.1, 0.75)[0] + (i % 200) * 1.2, at(0.1, 0.75)[1] + 8 * Math.sin(i / 4) + Math.floor(i / 200) * 20]));
    const slow = await page.evaluate(() => window.__slow);
    ok((await strokes()) === n + 1, `a long line on a page of ${n} takes ${Date.now() - t0} ms for 400 points; tasks over 50 ms: ${JSON.stringify(slow)}`);

    await page.waitForTimeout(1800);
    const lines = () => page.$$eval('.nb-over .nb-ink:not(.nb-live) path', (ps) => ps.map((p) => p.getAttribute('d')).join());
    const was = await lines();
    await page.screenshot({ path: `${OUT}/notebook-ink-${name}.png` });
    await goTo();
    ok((await lines()) === was, 'the same lines after a reload');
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
} finally {
  await browser.close();
}
