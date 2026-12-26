// Browser check for D112: a file made outside a notebook is added to one, from its own page (the button
// beside its linked project) and from the notebook (＋ on a page, and the last page). The project's notebooks
// come first, a new notebook can be made on the way, and Undo takes it out again. 1280 and 390 px,
// light and E-ink. Needs a server (no seed); each run has its own profile, which it removes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-add.mjs  (FT_ONLY=light-1280 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const RUNS = [
  ['light-1280', { width: 1280, height: 800 }, null],
  ['light-390', { width: 390, height: 844 }, null],
  ['dark-390', { width: 390, height: 844 }, 'dark'],
  ['eink-1280', { width: 1280, height: 800 }, 'eink'],
];

async function check(browser, shared, name, viewport, theme) {
  // Undo takes back a profile's latest change, so each run has its own.
  const { id: mode } = await shared.post('/modes', { label: `Add ${name} ${Date.now() % 100000}` });
  const call = (method, path, body) => shared.call(method, `${path}${path.includes('?') ? '&' : '?'}mode=${mode}`, body);
  const api = { get: (p) => call('GET', p), post: (p, d) => call('POST', p, d) };
  const errors = [];
  const ok = (cond, msg) => {
    if (!cond) throw new Error(`FAILED: ${name}: ${msg}`);
    console.log(`ok - ${name}: ${msg}`);
  };
  try {
    const project = await api.post('/projects', { name: 'Cabin' });
    const own = await api.post('/notebooks', { name: 'Cabin log', project_id: project.id, color: 'red' });
    const other = await api.post('/notebooks', { name: 'Recipes', color: 'blue' });
    await api.post(`/notebooks/${own.id}/pages`, { type: 'note' });
    await api.post(`/notebooks/${own.id}/pages`, { type: 'note' });
    const note = await api.post('/lists', { name: 'Roof beams', kind: 'note', project_id: project.id });
    const todo = await api.post('/lists', { name: 'Buy nails', kind: 'todo' });
    const list = await api.post('/lists', { name: 'Tools', kind: 'list' });
    const board = await api.post('/whiteboards', { name: 'Floor plan', project_id: project.id });
    const names = async (id) => (await api.get(`/notebooks/${id}`)).pages.map((p) => p.name).join(', ');
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: viewport.width < 700, colorScheme: theme === 'dark' ? 'dark' : 'light', init: `localStorage.setItem('ft.mode', '${mode}');${theme === 'eink' ? "localStorage.setItem('ft.theme', 'eink')" : ''}` });
    page.setDefaultTimeout(6000);
    const shot = (n) => page.screenshot({ path: `${OUT}/notebook-add-${name}-${n}.png` });
    const dialog = page.locator('dialog[open]').last();
    const closed = () => page.waitForFunction(() => !document.querySelector('dialog[open]'));
    const noSideways = async (what) => ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${what}: no sideways scroll`);

    // From a note in a project.
    await page.goto(`${B}/#/n/${note.id}`);
    const button = page.locator('.tp-linked .nb-in-none');
    await button.waitFor();
    ok((await page.locator('.nb-in-none').count()) === 1, 'the button is beside Linked project, and only there');
    await shot('page');
    await button.click();
    await dialog.locator('.nb-pick-row').first().waitFor();
    ok((await dialog.locator('.nb-pick-row b').allTextContents()).join() === 'Cabin log,Recipes', 'the project’s notebooks come first');
    ok(await dialog.getByText('leaves its project').isVisible(), 'it says that in another notebook the note leaves its project');
    await noSideways('notebook list');
    await shot('choose-notebook');
    await dialog.locator('.nb-pick-row', { hasText: 'Cabin log' }).click();
    await closed();
    await page.locator('.tp-linked .nb-in', { hasText: 'Cabin log' }).waitFor();
    await page.locator('.page-head .nb-in', { hasText: 'Cabin log' }).waitFor();
    await shot('in-notebook');
    ok((await names(own.id)) === 'Page 1, Page 2, Roof beams', 'the note is the last page, and its page shows the notebook');
    ok(await page.locator('.page-head .project-label').isVisible(), 'it keeps its project');
    await page.locator('.toast button', { hasText: 'Undo' }).click();
    await button.waitFor();
    ok((await names(own.id)) === 'Page 1, Page 2', 'Undo takes it out again');

    // From a to-do, into a notebook made on the way.
    await page.goto(`${B}/#/n/${todo.id}`);
    await page.locator('h1', { hasText: 'Buy nails' }).waitFor();
    await shot('todo');
    await page.locator('.page-head .nb-in-none').click();
    await dialog.getByRole('button', { name: 'New notebook' }).click();
    await dialog.locator('input').first().fill('Shopping');
    await dialog.getByRole('button', { name: 'Make notebook' }).click();
    await page.locator('.page-head .nb-in', { hasText: 'Shopping' }).waitFor();
    await closed();
    ok(true, 'a to-do goes in a notebook made on the way');

    // From a whiteboard: its project label follows, and the board stays open.
    await page.goto(`${B}/#/w/${board.id}`);
    await page.locator('.wb-bar .nb-in-none').waitFor();
    await page.locator('.wb-bar .project-label').waitFor();
    const tidy = await page.evaluate(() => {
      const box = (sel) => document.querySelector(`.wb-bar ${sel}`).getBoundingClientRect();
      const [bar, back, chip, discard] = [document.querySelector('.wb-bar').getBoundingClientRect(), box('.wb-back'), box('.nb-in'), box('.wb-discard')];
      return { ok: bar.height < 100 && (chip.top > back.top + 10 || chip.left > back.right) && chip.right <= discard.left, height: bar.height };
    });
    ok(tidy.ok, `the board's bar keeps its rows, with the button beside the project (${Math.round(tidy.height)} px)`);
    await shot('board');
    await page.locator('.wb-bar .nb-in-none').click();
    await dialog.locator('.nb-pick-row', { hasText: 'Recipes' }).click();
    await page.locator('.wb-bar .nb-in', { hasText: 'Recipes' }).waitFor();
    await page.locator('.wb-bar .project-label').waitFor({ state: 'detached' });
    ok((await names(other.id)) === 'Floor plan', 'a whiteboard goes in a notebook from its own bar');
    await closed();
    await shot('whiteboard');

    // From the notebook: after a page, with ＋ on it.
    await page.goto(`${B}/#/nb/${own.id}/1`);
    await page.locator('.nb-tray').waitFor();
    await page.waitForTimeout(900);
    // The ＋ that can be pressed on the page to the right (other leaves lie under the open ones).
    const at = await page.evaluate(() => {
      const spots = [...document.querySelectorAll('.nb-add-page')].map((b) => ({ b, r: b.getBoundingClientRect() })).map(({ b, r }) => ({ b, x: r.x + r.width / 2, y: r.y + r.height / 2 }));
      const free = spots.filter(({ b, x, y }) => b.contains(document.elementFromPoint(x, y))).sort((a, z) => z.x - a.x);
      return free.length ? [free[0].x, free[0].y] : null;
    });
    ok(at, '＋ on the page can be pressed');
    await page.mouse.click(...at);
    const where = await dialog.locator('.nb-np-where').textContent();
    await dialog.getByRole('button', { name: 'Add from Files' }).click();
    await dialog.locator('.nb-pick-row', { hasText: 'Tools' }).waitFor();
    ok((await dialog.locator('.nb-pick-row b').allTextContents()).sort().join() === 'Roof beams,Tools', 'only files in no notebook are offered');
    ok((await dialog.locator('.nb-np-where').textContent()) === where, `it says where the page goes (${where})`);
    await noSideways('file list');
    await shot('choose-file');
    await dialog.locator('input[type=search]').fill('tool');
    await page.waitForFunction(() => document.querySelectorAll('dialog[open] .nb-pick-row').length === 1);
    ok(true, 'the search narrows the list');
    await dialog.locator('.nb-pick-row').click();
    await closed();
    ok((await names(own.id)) === 'Page 1, Tools, Page 2', `the list is the page after Page 1 (${await names(own.id)})`);

    // From the last page.
    await page.waitForTimeout(1200);
    await page.keyboard.press('End');
    await page.waitForTimeout(1500);
    const last = page.locator('.nb-newpage-kinds button:visible', { hasText: 'Add from Files' }).first();
    await last.waitFor();
    await shot('last-page');
    await last.click();
    await dialog.locator('.nb-pick-row', { hasText: 'Roof beams' }).click();
    await closed();
    ok((await names(own.id)) === 'Page 1, Tools, Page 2, Roof beams', 'the last page adds one at the end');
    await page.waitForFunction((k) => location.hash.startsWith(`#/nb/${k}/`), own.id);
    await page.waitForTimeout(1500);
    ok(await page.locator('.nb-roll:visible, .nb-face:visible', { hasText: 'Roof beams' }).first().isVisible(), 'the book turns to it');
    await shot('added');
    const real = errors.filter((e) => !/unload is not allowed/.test(e)); // the whiteboard's own library
    ok(!real.length, `no console errors ${real.join('; ')}`);
    await ctx.close();
  } finally {
    await shared.call('DELETE', `/modes/${mode}`).catch(() => {});
  }
}

const browser = await launch();
try {
  const shared = await apiCtx(browser);
  for (const [name, viewport, theme] of RUNS) if (!process.env.FT_ONLY || process.env.FT_ONLY === name) await check(browser, shared, name, viewport, theme);
  console.log('all notebook-add checks passed');
} finally {
  await browser.close();
}
