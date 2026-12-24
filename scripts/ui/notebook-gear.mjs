// Browser check for D105: Select all and Delete in All pages (one Undo brings every page back), a
// drawing on one side of the book, and the gear's spacing of the lines, squares and dots, which the
// text keeps to and which is saved for that page alone. 1680 x 930 and 390 px, light and E-ink.
// Needs a server (no seed); it removes what it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-gear.mjs  (FT_ONLY=light-1680 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const RUNS = [
  ['light-1680', { width: 1680, height: 930 }, null],
  ['light-390', { width: 390, height: 844 }, null],
  ['light-320', { width: 320, height: 640 }, null],
  ['eink-1680', { width: 1680, height: 930 }, 'eink'],
];
/** A page turn takes up to 0.8 s, and its live page comes just after. */
const TURNED = 1500;
/** More than the server deletes in one request (MAX_DELETE), so that it takes several. */
const PAGES = 23;

async function check(browser, shared, name, viewport, theme) {
  // Undo takes back a profile's latest change, so each run has its own.
  const { id: mode } = await shared.post('/modes', { label: `Gear ${name} ${Date.now() % 100000}` });
  const call = (method, path, body) => shared.call(method, `${path}${path.includes('?') ? '&' : '?'}mode=${mode}`, body);
  const api = { call, get: (p) => call('GET', p), post: (p, d) => call('POST', p, d), put: (p, d) => call('PUT', p, d) };
  const errors = [];
  const ok = (cond, msg) => {
    if (!cond) throw new Error(`FAILED: ${name}: ${msg}`);
    console.log(`ok - ${name}: ${msg}`);
  };
  const wide = viewport.width > 900;
  const notebook = await api.post('/notebooks', { name: `Gear ${name}` });
  try {
    const text = Array.from({ length: 6 }, (_, i) => `Line ${i + 1}`).join('\n\n');
    const { file: note } = await api.post(`/notebooks/${notebook.id}/pages`, { type: 'note' });
    await api.call('PATCH', `/lists/${note.id}`, { body: text }).catch(() => api.put(`/notes/of/list/${note.id}`, { body: text }));
    for (let i = 1; i < PAGES; i++) await api.post(`/notebooks/${notebook.id}/pages`, { type: i % 2 ? 'list' : 'note', paper: ['lined', 'grid', 'dots', 'plain'][i % 4] });
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: !wide, init: `localStorage.setItem('ft.mode', '${mode}');${theme ? `localStorage.setItem('ft.theme', '${theme}')` : ''}` });
    page.setDefaultTimeout(5000);
    const shot = (n) => page.screenshot({ path: `${OUT}/notebook-gear-${name}-${n}.png` });
    const book = () => api.get(`/notebooks/${notebook.id}`);
    const until = async (what, test) => {
      for (let i = 0; i < 40; i++) {
        if (await test()) return ok(true, what);
        await page.waitForTimeout(150);
      }
      ok(false, what);
    };
    await page.goto(`${B}/#/nb/${notebook.id}/1`);
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(TURNED);

    // ---- the gear ----
    const inView = async (selector) => {
      const b = await page.locator(selector).boundingBox();
      return b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width + 0.5 && b.y + b.height <= viewport.height + 0.5;
    };
    ok(await inView('.nb-tray'), 'the bar fits the window with the gear in it');
    const gear = page.getByRole('button', { name: 'Notebook settings' });
    await gear.click();
    ok(await inView('.nb-settings'), 'the gear opens the settings');
    const lines = page.getByRole('slider', { name: /^Spacing, / });
    const lineOf = () => page.locator('.nb-face.nb-on.nb-lined').last().evaluate((e) => parseFloat(getComputedStyle(e).backgroundSize.split(',').pop().trim().split(' ').pop()));
    ok((await lines.count()) === 1, 'with a slider for the open page');
    const spacingOf = async (i) => (await book()).pages[i].spacing;
    const usual = await lineOf();
    await lines.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    ok(Math.abs((await lineOf()) / usual - 1.5) < 0.02, `the lines move apart at once (${usual.toFixed(1)} to ${(await lineOf()).toFixed(1)} px)`);
    const textLine = await page.locator('.nb-face.nb-on .nb-sheet-body .nb-md p').first().evaluate((e) => parseFloat(getComputedStyle(e).lineHeight));
    ok(Math.abs(textLine - (await lineOf())) < 0.1, `what is written keeps to them (${textLine.toFixed(1)} px)`);
    await shot('wide-lines');
    await until('the spacing is saved for the page', async () => (await spacingOf(0)) === 1.5);
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
    await until('and closer than usual', async () => (await spacingOf(0)) === 0.7);
    await shot('close-lines');
    ok((await page.locator('.nb-settings output').first().innerText()) === '70%', 'and the slider stays there');
    await page.keyboard.press('Escape');
    ok((await page.locator('.nb-settings').count()) === 0 && page.url().includes('/nb/'), 'Esc closes the settings, not the book');
    await page.reload();
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(TURNED);
    ok(Math.abs((await lineOf()) / usual - 0.7) < 0.02, 'opened again, the lines are as set');

    // ---- each page its own ----
    if (wide) ok(Math.abs((await page.locator('.nb-face.nb-on.nb-lined').first().evaluate((e) => parseFloat(getComputedStyle(e).backgroundSize.split(' ').pop()))) - usual) < 0.1, 'the page beside it keeps its lines');
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.waitForTimeout(TURNED);
    await gear.click();
    ok((await lines.count()) === (wide ? 2 : 1), `the next pages have their own sliders (${(await page.locator('.nb-spacing').allInnerTexts()).join(', ').replace(/\n/g, ' ')})`);
    await lines.last().focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    const changed = wide ? 2 : 1;
    await until('and are spaced apart from the first', async () => (await spacingOf(changed)) === 1.4 && (await spacingOf(0)) === 0.7 && (await book()).pages.filter((p) => p.spacing).length === 2);
    await shot('own-spacing');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.waitForTimeout(TURNED);

    // ---- a drawing on one side ----
    await page.locator('.nb-face.nb-on .nb-add-page').last().click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('button', { name: 'Squared' }).click();
    ok((await dialog.getByText('Half spread').count()) === 0, 'a note has no size');
    await dialog.getByRole('button', { name: 'Drawing' }).click();
    await dialog.getByRole('button', { name: 'Half spread' }).click();
    await shot('new-page');
    await dialog.getByRole('button', { name: 'Add page' }).click();
    await page.waitForTimeout(TURNED);
    const drawing = (await book()).pages.find((p) => p.type === 'drawing');
    ok(drawing && !drawing.spread && drawing.half, 'Half spread makes a drawing for one side');
    ok((await page.locator('.nb-face.nb-live').count()) === 0 && (await page.locator('.nb-face.nb-on .nb-rp').count()) >= 1, 'it is a page like the others');
    await page.locator('.nb-tray button[aria-label^="Pen 1"]').click();
    const pane = await page.locator(`.nb-pane[data-key="drawing:${drawing.id}"]`).boundingBox();
    ok(!wide || pane.width < viewport.width / 2, `on one side of the book (${Math.round(pane.width)} px wide)`);
    const [x, y] = [pane.x + pane.width / 2, pane.y + pane.height / 2];
    await page.mouse.move(x - 60, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x - 60 + i * 12, y + Math.sin(i) * 15);
    await page.mouse.up();
    ok((await page.locator('.nb-over .nb-ink:not(.nb-live) path').count()) === 1, 'the pen draws on it');
    await shot('half-drawing');

    // ---- select all and delete ----
    await page.locator('.nb-contents-btn[title^="All pages"]').click();
    await page.locator('.nb-ov-item').first().waitFor();
    await page.getByRole('button', { name: 'Select all' }).click();
    ok((await page.locator('.nb-ov-foot').innerText()).includes(`${PAGES + 1} selected`), 'Select all takes every page');
    await shot('all-selected');
    await page.getByRole('button', { name: 'Select none' }).click();
    ok((await page.locator('.nb-ov-foot').count()) === 0, 'and Select none lets go of them');
    await page.getByRole('button', { name: 'Select all' }).click();
    ok(!errors.length, `no console errors ${errors.join('\n')}`);
    const asked = [];
    page.once('dialog', (d) => (asked.push(d.message()), d.dismiss()));
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    ok(asked[0]?.startsWith(`Delete these ${PAGES + 1} pages`) && (await book()).pages.length === PAGES + 1, `Delete asks first (${asked[0]})`);
    const before = (await book()).pages.map((p) => p.id);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await until('every page is deleted', async () => (await book()).pages.length === 0);
    await page.getByText('No pages yet.').first().waitFor();
    await shot('deleted');
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await until('one Undo brings them all back, in order', async () => (await book()).pages.map((p) => p.id).join() === before.join());
    ok((await api.get(`/layers/drawing/${drawing.id}`)).data?.strokes.length === 1, 'with the ink drawn just before');
    // The book underneath asks once more for the pages that have just gone.
    const wrong = errors.filter((e) => !/status of 40[04]/.test(e));
    ok(!wrong.length, `no other console errors ${wrong.join('\n')}`);
    await ctx.close();
  } finally {
    await api.call('DELETE', `/folders/${notebook.id}?contents=delete`);
    await shared.call('DELETE', `/modes/${mode}`);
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
