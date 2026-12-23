// Browser check for storage (D103): the line under Settings' sections with the size of the database, and
// its pop-out: the total, each profile, what takes the space, the biggest files and projects, and a tap on
// a profile showing only what is in it. Light and dark at 1280 px, light and E-ink at 390 px.
// Needs a seeded server (seed.mjs); it removes what it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/storage.mjs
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
const big = await api.post('/lists', { name: 'STORAGE a very long note', kind: 'note' });
await api.put(`/notes/of/list/${big.id}`, { body: 'Some words. '.repeat(8000) });

try {
  for (const [name, viewport, theme, touch] of [
    ['light-1280', { width: 1280, height: 860 }, 'light', false],
    ['dark-1280', { width: 1280, height: 860 }, 'dark', false],
    ['light-390', { width: 390, height: 844 }, 'light', true],
    ['eink-390', { width: 390, height: 844 }, 'eink', true],
  ]) {
    const { page, ctx } = await open(browser, viewport, errors, { name, touch, init: `localStorage.setItem('ft.theme', '${theme}')` });
    await page.goto(`${B}/#/settings`);
    const line = page.locator('.settings-nav .storage-line');
    await line.waitFor();
    ok(/^[\d.]+ (kB|MB) of storage used$/.test(await line.innerText()), `${name}: the line says "${await line.innerText()}"`);
    const [lineBox, listBox] = [await line.boundingBox(), await page.locator('.settings-nav > ul').boundingBox()];
    ok(lineBox.y >= listBox.y + listBox.height && lineBox.height >= 44, `${name}: it is under the sections and 44 px tall`);
    ok(touch || lineBox.y + lineBox.height <= viewport.height, `${name}: on a computer it is on the screen without scrolling`);
    await line.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/storage-line-${name}.png` });

    await line.click();
    await page.waitForSelector('.storage .st-kinds .st-row');
    const picks = page.locator('.storage .st-pick');
    ok(/Everything/.test(await picks.first().innerText()) && (await picks.count()) >= 3, `${name}: Everything and each profile`);
    ok(/Database upkeep/.test(await page.locator('.st-kinds').innerText()), `${name}: Everything has the database's own upkeep`);
    ok((await page.locator('.st-biggest .st-row').first().innerText()).includes('STORAGE a very long note'), `${name}: the biggest file comes first`);
    ok(await page.evaluate(() => { const d = document.querySelector('dialog.sheet'); return d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth; }), `${name}: no sideways scroll`);
    await page.screenshot({ path: `${OUT}/storage-${name}.png` });

    const personal = page.locator('.storage .st-pick', { hasText: 'Personal' });
    await personal.click();
    await page.waitForFunction(() => /in Personal/.test(document.querySelector('.storage').textContent));
    ok((await personal.getAttribute('aria-pressed')) === 'true' && !/Database upkeep/.test(await page.locator('.st-kinds').innerText()), `${name}: a profile shows only what is in it`);
    await page.locator('.st-biggest').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/storage-personal-${name}.png` });
    await page.click('dialog.sheet [aria-label="Close"]');
    await page.waitForSelector('dialog.sheet', { state: 'detached' });
    ok(await line.isVisible(), `${name}: ✕ goes back to Settings`);
    await ctx.close();
  }
  ok(!errors.length, `no errors in the console ${errors.join('; ')}`);
} finally {
  await api.call('DELETE', `/lists/${big.id}`);
  await browser.close();
}
