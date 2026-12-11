// The Habits page's tiles (D75, D76): Daily and Weekly sections; a tap on a tile logs a session and
// the toast's Undo takes it off; − n today + on the tile (+ past the target, − takes one off), a tap
// on a met tile logs nothing; Not today and Undo on the tile, a tap on a skipped tile;
// ⋯ and a right click open the habit: a side panel beside the tiles on a computer (D77: the tiles
// still work, Log today and Undo last, the icon button's pop-up picker with search, Escape closing
// only the picker, Save keeping the icon), the dialog on a phone; the grouping picker (Category, Both) is kept after
// a reload; two tiles a row and no sideways scroll on a 390 px phone; 44 px ⋯ and 40 px tile
// buttons on a phone. Light, dark and E-ink at 390 and 1280 px. Needs a seeded server (seed.mjs); puts the
// habits back as they were.
import { B, OUT, launch, apiCtx, open } from './lib.mjs';

const browser = await launch();
const api = await apiCtx(browser);
const errors = [];
let failed = 0;
const ok = (c, m) => {
  if (c) console.log('ok   ' + m);
  else {
    failed++;
    console.log('FAIL ' + m);
  }
};
const habits = await api.get('/habits');
const stretch = habits.find((h) => h.name === 'Stretch'); // 2 a day
const run = habits.find((h) => h.name === 'Run'); // 3 a week
const reset = async () => {
  for (const h of [stretch, run]) {
    await api.post(`/habits/${h.id}/check`, { count: 0 });
    await api.post(`/habits/${h.id}/not-today`, { on: false });
    await api.call('PATCH', `/habits/${h.id}`, { icon: null });
  }
};
const progressOf = async (id) => (await api.get('/habits/progress')).find((h) => h.id === id);
const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
};
const tile = (page, name) => page.locator(`.ht-tile:has(.ht-name:text-is("${name}"))`);

try {
  for (const [name, viewport, touch, colorScheme, eink] of [
    ['desk-light', { width: 1280, height: 900 }, false, 'light', false],
    ['phone-light', { width: 390, height: 844 }, true, 'light', false],
    ['phone-dark', { width: 390, height: 844 }, true, 'dark', false],
    ['desk-eink', { width: 1280, height: 900 }, false, 'light', true],
  ]) {
    await reset();
    const { page, ctx } = await open(browser, viewport, errors, { touch, colorScheme, name, init: eink ? "localStorage.setItem('ft.theme', 'eink')" : undefined });
    await page.goto(`${B}/#/habits`);
    await page.waitForSelector('.ht-tile');
    const heads = await page.locator('.ht-head').allInnerTexts();
    ok(heads.some((t) => t.startsWith('DAILY') || t.startsWith('Daily')) && heads.some((t) => /weekly/i.test(t)), `${name}: Daily and Weekly sections (${heads.join(' | ')})`);

    // A tap logs one session; Undo takes it off.
    await tile(page, 'Stretch').locator('.ht-log').click();
    ok(await until(async () => (await progressOf(stretch.id)).done_today === 1), `${name}: a tap logs a session`);
    ok((await tile(page, 'Stretch').locator('.ht-status').innerText()) === '1 of 2 today', `${name}: the tile says 1 of 2 today`);
    ok(await page.locator('.toast:has-text("Stretch logged")').isVisible(), `${name}: the toast says it was logged`);
    await page.click('.toast button:has-text("Undo")');
    ok(await until(async () => (await progressOf(stretch.id)).done_today === 0), `${name}: Undo takes the session off`);

    // The tile's own buttons (D76): − n today + once a session is logged.
    const foot = (n) => tile(page, n).locator('.ht-foot');
    await tile(page, 'Stretch').locator('.ht-log').click();
    ok(await until(async () => (await foot('Stretch').innerText()).includes('1 today')), `${name}: after a session the tile shows − 1 today +`);
    await foot('Stretch').locator('button[aria-label="Log another session of Stretch"]').click();
    ok(await until(async () => (await progressOf(stretch.id)).done_today === 2), `${name}: + adds a session`);
    ok(await tile(page, 'Stretch').evaluate((el) => el.classList.contains('met')), `${name}: a met habit's tile is marked met`);
    await tile(page, 'Stretch').locator('.ht-log').click();
    ok(await page.locator('.toast:has-text("Use + on the tile")').isVisible(), `${name}: a tap on a met tile points to +`);
    await page.waitForTimeout(400);
    ok((await progressOf(stretch.id)).done_today === 2, `${name}: and logs nothing`);
    await foot('Stretch').locator('button[aria-label="Log another session of Stretch"]').click();
    ok(await until(async () => (await progressOf(stretch.id)).done_today === 3), `${name}: + adds one past the target`);
    await foot('Stretch').locator('button[aria-label="Take one session of Stretch off"]').click();
    ok(await until(async () => (await progressOf(stretch.id)).done_today === 2), `${name}: − takes one off`);

    // Not today, then Undo on the tile; a tap on a skipped tile also brings it back.
    await foot('Run').locator('button:has-text("Not today")').click();
    ok(await until(async () => (await progressOf(run.id)).skipped_today === true), `${name}: Not today on the tile skips it`);
    ok((await tile(page, 'Run').locator('.ht-status').innerText()) === 'Not today', `${name}: the tile says Not today`);
    await foot('Run').locator('button:has-text("Undo")').click();
    ok(await until(async () => (await progressOf(run.id)).skipped_today === false), `${name}: Undo on the tile puts it back`);
    await foot('Run').locator('button:has-text("Not today")').click();
    ok(await until(async () => (await progressOf(run.id)).skipped_today === true), `${name}: skipped again`);
    await tile(page, 'Run').locator('.ht-log').click();
    ok(await until(async () => (await progressOf(run.id)).skipped_today === false), `${name}: a tap on a skipped tile puts it back`);
    ok((await progressOf(run.id)).done_this_period === 0, `${name}: and logs nothing`);

    // ⋯ opens the habit: a side panel beside the tiles on a computer (D77), the dialog on a phone.
    const runOpen = page.locator(touch ? 'dialog[open]' : 'aside.habit-panel').filter({ hasText: 'Run' });
    const closes = async () => {
      await page.keyboard.press('Escape');
      return runOpen.waitFor({ state: 'detached', timeout: 4000 }).then(() => true, () => false);
    };
    await tile(page, 'Run').locator('.ht-more').click();
    ok(await runOpen.waitFor({ timeout: 4000 }).then(() => true, () => false), `${name}: ⋯ opens Run ${touch ? 'in the dialog' : 'in the side panel'}`);
    if (!touch) {
      ok((await page.locator('dialog[open]').count()) === 0, `${name}: no pop-up dialog on a computer`);
      const panel = await runOpen.boundingBox();
      const grid = await page.locator('.ht-grid').first().boundingBox();
      ok(panel.x >= grid.x + grid.width, `${name}: the panel is beside the tiles, not over them`);
      ok(await tile(page, 'Run').evaluate((el) => el.classList.contains('sel')), `${name}: the open habit's tile is marked`);
      // The tiles still work with the panel open; the panel's own buttons log and undo.
      await tile(page, 'Stretch').locator('.ht-log').click();
      await page.waitForTimeout(300);
      ok(await page.locator('.toast:has-text("Use + on the tile")').isVisible(), `${name}: a tile still answers with the panel open`);
      await runOpen.locator('button:has-text("Log today")').click();
      ok(await until(async () => (await progressOf(run.id)).done_today === 1), `${name}: the panel's Log today logs`);
      await runOpen.locator('button:has-text("Undo last")').click();
      ok(await until(async () => (await progressOf(run.id)).done_today === 0), `${name}: Undo last takes it off`);
      // The icon: a small button that opens the picker in a pop-up, with search.
      await runOpen.locator('.icon-btn').scrollIntoViewIfNeeded();
      await runOpen.locator('.icon-btn').click();
      const pop = runOpen.locator('.icon-pop');
      ok(await pop.isVisible(), `${name}: the icon button opens the picker`);
      const pb = await pop.boundingBox();
      ok(pb.height <= 420, `${name}: the picker is a small pop-up (${Math.round(pb.height)} px tall)`);
      await page.keyboard.press('Escape');
      ok((await pop.count()) === 0 && (await runOpen.count()) === 1, `${name}: Escape closes only the picker`);
      await runOpen.locator('.icon-btn').click();
      await pop.locator('.icon-search').fill('run');
      await pop.locator('button:has-text("Symbols")').click();
      await pop.locator('button[aria-label="directions run"]').click();
      ok((await pop.count()) === 0, `${name}: choosing an icon closes the picker`);
      await runOpen.locator('button.primary:has-text("Save")').click();
      ok(await until(async () => (await api.get(`/habits/${run.id}`)).icon === 's:directions_run'), `${name}: Save keeps the chosen icon`);
      ok(await until(async () => (await tile(page, 'Run').locator('.ht-icon svg').count()) === 1), `${name}: the tile shows the icon`);
      const iconBox = await tile(page, 'Run').locator('.ht-icon svg').boundingBox();
      ok(iconBox && iconBox.width >= 14 && iconBox.height >= 14, `${name}: the symbol icon is drawn at its size, not shrunk to nothing (${iconBox && Math.round(iconBox.width)} px)`);
      await tile(page, 'Run').locator('.ht-more').click();
      await runOpen.waitFor();
    }
    ok(await closes(), `${name}: Escape closes it`);
    ok((await progressOf(run.id)).done_this_period === 0, `${name}: opening logs nothing`);
    if (!touch) {
      await tile(page, 'Run').locator('.ht-log').click({ button: 'right' });
      ok(await runOpen.waitFor({ timeout: 4000 }).then(() => true, () => false), `${name}: a right click opens the habit`);
      ok(await closes(), `${name}: and Escape closes it`);
    }

    if (touch) {
      const cols = await page.locator('.ht-grid').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      ok(cols === 2, `${name}: two tiles a row (${cols})`);
      const more = await tile(page, 'Run').locator('.ht-more').boundingBox();
      ok(more.width >= 44 && more.height >= 44, `${name}: ⋯ is ${Math.round(more.width)}×${Math.round(more.height)}`);
      for (const b of await page.locator('.ht-foot button').all()) {
        const box = await b.boundingBox();
        if (box.height < 39.5 || box.width < 39.5) ok(false, `${name}: a tile button is ${Math.round(box.width)}×${Math.round(box.height)}`);
      }
      const t = await tile(page, 'Stretch').boundingBox();
      const f = await foot('Stretch').boundingBox();
      ok(f.x + f.width <= t.x + t.width, `${name}: the − n today + fits in the tile`);
    }
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: no sideways scroll`);
    // The name is drawn above the tile's tap area (E-ink gives buttons a background).
    // (the tap area is positioned, so the text must be too to paint above it).
    const nameShows = await tile(page, 'Run').locator('.ht-text').evaluate((el) => getComputedStyle(el).position !== 'static');
    ok(nameShows, `${name}: the name shows above the tap area`);
    await page.screenshot({ path: `${OUT}/habit-tiles-${name}.png`, fullPage: true });

    // Grouping, kept after a reload.
    if (name === 'desk-light') {
      await page.selectOption('.ht-grouping', 'both');
      await page.reload();
      await page.waitForSelector('.ht-tile');
      ok((await page.inputValue('.ht-grouping')) === 'both', `${name}: the grouping is kept after a reload`);
      ok((await page.locator('.ht-head').allInnerTexts()).some((t) => /·/.test(t)), `${name}: Both shows "Daily · <category>" headings`);
      await page.selectOption('.ht-grouping', 'category');
      ok(!(await page.locator('.ht-head').allInnerTexts()).some((t) => /^daily/i.test(t)), `${name}: Category has no Daily heading`);
      await page.selectOption('.ht-grouping', 'freq');
    }
    await ctx.close();
  }
} finally {
  await reset();
  await browser.close();
}
ok(!errors.length, `no console errors${errors.length ? ': ' + errors.join(' / ') : ''}`);
if (failed) process.exit(1);
