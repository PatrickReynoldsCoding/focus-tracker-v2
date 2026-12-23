// Browser check for drawings (D99): the New page menus make one, plain and across both sides; it
// shows its name and ＋ but no type, page number, "Tap to write" or ↗; a tap with the hand does
// nothing; it takes ink; Files lists it and opens it in its notebook at its page; moved out of the
// notebook it is still shown. 1680 x 930 and 390 px, light and E-ink.
// Needs a server (no seed); it removes what it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-drawing.mjs  (FT_ONLY=light-1680 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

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
    const openPage = page.locator(wide ? '.nb-live' : '.nb-face.nb-on');

    await page.goto(`${B}/#/nb/${notebook.id}/1`);
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(TURNED);
    await page.locator('.nb-face.nb-on .nb-add-page').last().click();
    const dialog = page.locator('dialog[open]');
    ok((await dialog.getByText('Full spread', { exact: true }).count()) === 0, 'there is no size to pick');
    await dialog.getByRole('button', { name: 'Plain' }).click();
    await dialog.getByRole('button', { name: 'Drawing' }).click();
    await shot('new-page');
    await dialog.getByRole('button', { name: 'Add page' }).click();
    await page.waitForTimeout(TURNED);
    const drawing = (await pages()).find((p) => p.type === 'drawing');
    ok(drawing?.spread && drawing.paper === 'plain', 'Drawing makes a plain full spread');
    ok((await openPage.locator('h3').innerText()) === drawing.name, `the book turns to it, with its name (${drawing.name})`);
    for (const [what, selector] of [['type', '.nb-kind'], ['page number', '.nb-pn'], ['Tap to write', '.nb-hint'], ['↗', '[aria-label^="Open "]']]) ok((await openPage.locator(selector).count()) === 0, `no ${what}`);
    ok((await openPage.locator('.nb-add-page').count()) === 1, '＋ is still there');
    await shot('empty');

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

    await page.goto(`${B}/#/files?type=drawings`);
    await page.getByText(drawing.name, { exact: true }).first().waitFor();
    await shot('files');
    await page.goto(`${B}/#/drawing/${drawing.id}`);
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(TURNED * 2);
    ok((await page.locator('.nb-over .nb-ink:not(.nb-live) path').count()) === 1, 'its file opens the notebook at its page, ink and all');

    await api.post('/files/move', { items: [{ type: 'drawing', id: drawing.id }], folder_id: null });
    loose.push(drawing.id);
    await page.goto(`${B}/#/today`);
    await page.goto(`${B}/#/drawing/${drawing.id}`);
    await page.locator('.nb-loose-drawing .nb-ink path').waitFor({ state: 'attached' });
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
