// Browser check for drawings (D99): the New page menus make one, plain and across both sides; it
// is blank but for ＋: no name (D102; its sheet in All pages has none either), type, page number, "Tap to write" or ↗; a tap with the hand does
// nothing; it takes ink; two fingers turn it round (D100) and the pen still draws where it is, ‹ and
// the button put it straight, a note does not turn; Files lists it and opens it in its notebook at its page; moved out of the
// notebook it is still shown. 1680 x 930 and 390 px, light and E-ink.
// Needs a server (no seed); it removes what it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-drawing.mjs  (FT_ONLY=light-1680 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT, liveInk } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const RUNS = [
  ['light-1680', { width: 1680, height: 930 }, null],
  ['light-390', { width: 390, height: 844 }, null],
  ['eink-1680', { width: 1680, height: 930 }, 'eink'],
];
/** A page turn takes up to 0.8 s, and its live page comes just after. */
const TURNED = 1500;

async function check(browser, api, name, viewport, theme) {
  const errors = [];
  const ok = (cond, msg) => {
    if (!cond) throw new Error(`FAILED: ${name}: ${msg}`);
    console.log(`ok - ${name}: ${msg}`);
  };
  const wide = viewport.width > 900;
  const notebook = await api.post('/notebooks', { name: `Drawings ${name}` });
  const loose = [];
  try {
    await api.post(`/notebooks/${notebook.id}/pages`, { type: 'note' });
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: true, init: theme ? `localStorage.setItem('ft.theme', '${theme}')` : undefined });
    page.setDefaultTimeout(8000);
    const shot = (n) => page.screenshot({ path: `${OUT}/notebook-drawing-${name}-${n}.png` });
    const pages = async () => (await api.get(`/notebooks/${notebook.id}`)).pages;
    const openPage = page.locator(wide ? '.nb-face.nb-live' : '.nb-face.nb-on');

    const cdp = await ctx.newCDPSession(page);
    /** Two fingers about the middle of the window, `from` to `to` apart, twisting by `degrees`. */
    const twist = async (degrees, from, to) => {
      const middle = [viewport.width / 2, viewport.height / 2];
      const fingers = (part) => [0, 180].map((side, id) => {
        const angle = ((side + degrees * part) * Math.PI) / 180;
        const reach = (from + (to - from) * part) / 2;
        return { x: middle[0] + Math.cos(angle) * reach, y: middle[1] + Math.sin(angle) * reach, id };
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0).slice(0, 1) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
      for (let i = 1; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(i / 12) });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(500); // for 0.4 s after a gesture the book takes no click
    };
    const bookTransform = () => page.locator('.nb-wrap').evaluate((e) => e.style.transform);
    const turnOf = async () => Number(/rotate\((-?[\d.]+)deg\)/.exec(await bookTransform())?.[1] ?? 0);
    const pill = page.locator('.nb-zoom');
    const inkBoxes = () => page.$$eval('.nb-over .nb-ink:not(.nb-live) path', (paths) => paths.map((p) => (({ x, y, width, height }) => ({ x, y, width, height }))(p.getBoundingClientRect())));
    /** The pen is in hand. Draws a level line and checks that it lands under the pointer. */
    const drawsWhereItIs = async (what) => {
      const before = (await inkBoxes()).length;
      const [x0, x1, y0] = [viewport.width * 0.35, viewport.width * 0.65, viewport.height * 0.6];
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 10, y0);
      await page.waitForTimeout(50);
      const { box } = await liveInk(page);
      ok(box && Math.abs(box[0] - x0) < 6 && Math.abs(box[2] - x1) < 6 && Math.abs((box[1] + box[3]) / 2 - y0) < 3 && box[3] - box[1] < 25, `${what}, and shows there as it is drawn (${box?.map(Math.round)})`);
      await page.mouse.up();
      await page.waitForTimeout(150);
      const boxes = await inkBoxes();
      const line = boxes[boxes.length - 1];
      // The box of a slanting path is that of its corners, so only its middle and length are exact.
      const middle = [line.x + line.width / 2, line.y + line.height / 2];
      ok(boxes.length === before + 1 && Math.abs(middle[0] - (x0 + x1) / 2) < 6 && Math.abs(middle[1] - y0) < 6 && line.width >= x1 - x0 - 6, `${what} (${middle.map(Math.round)} for ${Math.round((x0 + x1) / 2)},${Math.round(y0)})`);
    };
    const checkTurning = async () => {
      await twist(46, 120, 200);
      ok(Math.abs((await turnOf()) - 40) < 2, `two fingers turn the drawing (${await turnOf()}°)`);
      ok(/%.*40°/.test(await pill.innerText()), `the button says so (${await pill.innerText()})`);
      ok((await inkBoxes()).length === 1, 'and draw nothing');
      await drawsWhereItIs('the pen draws where it is, turned');
      await shot('turned');
      await page.locator('.nb-tray button[aria-label^="Hand"]').click();
      await page.getByRole('button', { name: 'Sticky note', exact: true }).click();
      await page.waitForTimeout(900);
      await page.keyboard.press('Escape'); // it opens for writing
      const sticky = page.locator('.nb-over .nb-sticky');
      const middleOf = async () => (({ x, y, width, height }) => [x + width / 2, y + height / 2])(await sticky.boundingBox());
      const from = await middleOf();
      await page.mouse.move(...from);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(from[0] - i * 5, from[1] - i * 10);
      await page.mouse.up();
      await page.waitForTimeout(200);
      const to = await middleOf();
      ok(Math.abs(to[0] - from[0] + 40) < 4 && Math.abs(to[1] - from[1] + 80) < 4, `a sticky note follows the pointer, turned (${to.map((n, i) => Math.round(n - from[i]))})`);
      await page.keyboard.press('Delete');
      const before = await bookTransform();
      await page.touchscreen.tap(viewport.width / 2, viewport.height * 0.3);
      await page.waitForTimeout(500);
      ok((await bookTransform()) === before && page.url().includes('/nb/'), 'a tap does nothing');
      await pill.click();
      ok((await bookTransform()) === '', 'the button puts it straight');
      await twist(94, 200, 90);
      ok((await turnOf()) === 90, 'near a quarter turn it goes to it');
      const box = await page.locator('.nb-wrap').boundingBox();
      ok(box.height <= viewport.height + 1 && box.width <= viewport.width + 1, `pinched, the whole drawing shows on its side (${Math.round(box.width)} x ${Math.round(box.height)})`);
      await shot('on-its-side');
      const pageBefore = page.url();
      await page.getByRole('button', { name: 'Previous page' }).click();
      await page.waitForTimeout(TURNED);
      ok((await turnOf()) === 0 && page.url() !== pageBefore, 'another page is upright');
      await twist(46, 120, 200);
      ok((await turnOf()) === 0 && (await bookTransform()) !== '', 'a note zooms and does not turn');
      await pill.click();
    };

    await page.goto(`${B}/#/nb/${notebook.id}/1`);
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(TURNED);
    await page.locator('.nb-face.nb-on .nb-add-page').last().click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Plain' }).click();
    await dialog.getByRole('button', { name: 'Drawing' }).click();
    ok((await dialog.getByRole('button', { name: 'Whole spread' }).getAttribute('aria-pressed')) === 'true', 'a whole spread is the usual size');
    await shot('new-page');
    await dialog.getByRole('button', { name: 'Add page' }).click();
    await page.waitForTimeout(TURNED);
    const drawing = (await pages()).find((p) => p.type === 'drawing');
    ok(drawing?.spread && drawing.paper === 'plain', 'Drawing makes a plain full spread');
    ok((await openPage.locator('.nb-rp').count()) === 1 && (await openPage.innerText()).trim() === '＋', 'the book turns to it, a blank page with no name');
    for (const [what, selector] of [['type', '.nb-kind'], ['page number', '.nb-pn'], ['Tap to write', '.nb-hint'], ['↗', '[aria-label^="Open "]']]) ok((await openPage.locator(selector).count()) === 0, `no ${what}`);
    ok((await openPage.locator('.nb-add-page').count()) === 1, '＋ is still there');
    await shot('empty');
    await page.locator('.nb-contents-btn[title^="All pages"]').click();
    const sheet = page.locator('.nb-ov-item.spread');
    await sheet.waitFor();
    ok((await sheet.locator('.nb-ov-title').count()) === 0 && (await sheet.locator('.nb-ov-cap').innerText()).includes(drawing.name), `in All pages its sheet is blank, with its name below (${drawing.name})`);
    await shot('all-pages');
    await page.locator('.nb-ov-x').click();
    await page.waitForTimeout(600);

    const [x, y] = [viewport.width * 0.5, viewport.height * 0.5];
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(700);
    ok(page.url().includes('/nb/') && (await page.locator('.nb-wrap textarea').count()) === 0, 'a tap with the hand opens and writes nothing');
    await page.locator('.nb-tray button[aria-label^="Pen 1"]').click();
    await page.mouse.move(x - 100, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x - 100 + i * 20, y + Math.sin(i) * 20);
    await page.mouse.up();
    ok((await page.locator('.nb-over .nb-ink:not(.nb-live) path').count()) === 1, 'the pen draws on it');
    await page.waitForTimeout(1500);
    await shot('ink');

    await checkTurning();

    await page.goto(`${B}/#/files?type=drawings`);
    await page.getByText(drawing.name, { exact: true }).first().waitFor();
    await shot('files');
    await page.goto(`${B}/#/drawing/${drawing.id}`);
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(TURNED * 2);
    ok((await page.locator('.nb-over .nb-ink:not(.nb-live) path').count()) === 2, 'its file opens the notebook at its page, ink and all');

    // The book is left first: leaving it saves the page it was open at, which has to be in it still.
    await page.goto(`${B}/#/today`);
    await page.waitForTimeout(600);
    await api.post('/files/move', { items: [{ type: 'drawing', id: drawing.id }], folder_id: null });
    loose.push(drawing.id);
    await page.goto(`${B}/#/drawing/${drawing.id}`);
    await page.locator('.nb-loose-drawing .nb-ink path').first().waitFor({ state: 'attached' });
    ok(true, 'moved out of the notebook, it is still shown');
    await shot('loose');
    ok(!errors.length, `no console errors ${errors.join('\n')}`);
    await ctx.close();
  } finally {
    for (const id of loose) await api.call('DELETE', `/drawings/${id}`);
    await api.call('DELETE', `/folders/${notebook.id}?contents=delete`);
  }
}

const browser = await launch();
try {
  const api = await apiCtx(browser);
  const results = await Promise.allSettled(RUNS.filter(([name]) => !process.env.FT_ONLY || process.env.FT_ONLY === name).map((run) => check(browser, api, ...run)));
  const failed = results.filter((r) => r.status === 'rejected');
  for (const f of failed) console.log(f.reason.message);
  process.exitCode = failed.length ? 1 : 0;
} finally {
  await browser.close();
}
