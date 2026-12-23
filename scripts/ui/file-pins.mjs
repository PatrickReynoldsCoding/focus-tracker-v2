// Browser check for pinned files (D101): Pin and Unpin in a file's ⋯ menu, the Pinned section at the
// top level (every pinned file, with its folder) and in the file's own folder, a pinned file not
// shown twice, renaming one, a type filter putting pinned files first, Undo; grid and list.
// Light and dark at 1280 px, light and E-ink at 390 px. Needs a seeded server (seed.mjs); it
// removes what it makes. Usage: FT_URL=http://localhost:8787 node scripts/ui/file-pins.mjs
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const errors = [];
const ok = (cond, msg) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`ok - ${msg}`);
};
const folder = await api.post('/folders', { name: 'PIN folder' });
const deep = await api.post('/lists', { name: 'PIN zebra note', kind: 'note', folder_id: folder.id });
await api.put(`/notes/of/list/${deep.id}`, { body: 'A few words to show in the preview.' });
const loose = await api.post('/lists', { name: 'PIN loose list', kind: 'list' });

const PINNED = '.files-pinned .files-name';
const names = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
const waitNames = (page, sel, want) => page.waitForFunction(([s, w]) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()).join() === w, [sel, want.join()]);
const menu = async (page, name, item) => {
  await page.click(`.files-more[aria-label="Options for ${name}"]`);
  await page.locator('.files-menu-item', { hasText: new RegExp(`${item}$`) }).click();
};

try {
  for (const [name, viewport, theme, view, touch] of [
    ['light-1280', { width: 1280, height: 860 }, 'light', 'grid', false],
    ['dark-1280', { width: 1280, height: 860 }, 'dark', 'list', false],
    ['light-390', { width: 390, height: 844 }, 'light', 'list', true],
    ['eink-390', { width: 390, height: 844 }, 'eink', 'grid', true],
  ]) {
    const { page, ctx } = await open(browser, viewport, errors, { name, touch, init: `localStorage.setItem('ft.theme', '${theme}'); localStorage.setItem('ft.files.view', '${view}'); localStorage.setItem('ft.files.sort', 'name')` });
    await page.goto(`${B}/#/files`);
    await page.waitForSelector('.files-more[aria-label="Options for PIN loose list"]');
    ok(!(await page.$('.files-pinned')), `${name}: no Pinned section with nothing pinned`);

    await menu(page, 'PIN loose list', 'Pin');
    await waitNames(page, PINNED, ['PIN loose list']);
    ok((await names(page, '.files-name')).filter((n) => n === 'PIN loose list').length === 1, `${name}: a pinned file is in Pinned and not below too`);

    await page.goto(`${B}/#/files/${folder.id}`);
    await page.waitForSelector('.files-more[aria-label="Options for PIN zebra note"]');
    await menu(page, 'PIN zebra note', 'Pin');
    await waitNames(page, PINNED, ['PIN zebra note']);
    ok(true, `${name}: a folder shows its own pinned file, not the others`);
    await page.goto(`${B}/#/files`);
    await waitNames(page, PINNED, ['PIN loose list', 'PIN zebra note']);
    ok((await names(page, '.files-pinned .files-sub'))[1].startsWith('PIN folder'), `${name}: the top level shows every pinned file, with its folder`);
    ok((await page.$eval('.files-pinned', (e) => e.getBoundingClientRect().bottom)) <= (await page.$eval('.folder-grid, .file-list:not(.files-pinned *)', (e) => e.getBoundingClientRect().top)), `${name}: Pinned is above everything else`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: no sideways scroll`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/pins-${name}.png` });

    await menu(page, 'PIN zebra note', 'Rename');
    await page.fill('dialog input', 'PIN zebra two');
    await page.click('dialog button.primary');
    await waitNames(page, PINNED, ['PIN loose list', 'PIN zebra two']);
    ok(true, `${name}: a pinned file can be renamed there`);
    await api.call('PATCH', `/lists/${deep.id}`, { name: 'PIN zebra note' });

    await page.click('.files-chips .chip:has-text("Notes")');
    await page.waitForFunction(() => !document.querySelector('.files-pinned') && document.querySelector('.file-card .files-name, .file-row .files-name')?.textContent === 'PIN zebra note');
    ok(!!(await page.$('.files-name .pin-icon')), `${name}: a type filter puts pinned files first, with a pin`);
    await page.click('.files-chips .chip:has-text("All")');

    await waitNames(page, PINNED, ['PIN loose list', 'PIN zebra note']);
    await menu(page, 'PIN loose list', 'Unpin');
    await waitNames(page, PINNED, ['PIN zebra note']);
    await page.locator('button', { hasText: /^Undo$/ }).click();
    await waitNames(page, PINNED, ['PIN loose list', 'PIN zebra note']);
    ok(true, `${name}: Unpin, and Undo puts the pin back`);
    await menu(page, 'PIN loose list', 'Unpin');
    await waitNames(page, PINNED, ['PIN zebra note']);
    await menu(page, 'PIN zebra note', 'Unpin');
    await page.waitForFunction(() => !document.querySelector('.files-pinned'));
    ok((await names(page, '.files-name')).includes('PIN loose list'), `${name}: unpinned files are back in their place`);
    await ctx.close();
  }
  ok(!errors.length, `no console errors ${errors.join(' | ')}`);
} finally {
  await api.call('DELETE', `/lists/${loose.id}`);
  await api.call('DELETE', `/folders/${folder.id}?contents=delete`);
  await browser.close();
}
