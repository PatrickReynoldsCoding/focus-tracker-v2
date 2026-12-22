// Browser check: habits grouped by category with headings that fold (features/habits/Groups.tsx):
// on Today, Plan my week and Insights (the Habits tab has tiles with its own grouping, D75: habit-tiles.mjs), at 390 and 1280 px, light, dark and E-ink;
// a heading is 44 px tall, folds and unfolds, the fold is kept after a reload and only for its screen.
// A hold or right click on a heading moves its group (D98), also after a reload and in /api/status.
// Needs a seeded server (seed.mjs); removes the category it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/habit-groups.mjs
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

await api.put('/features/habits', { enabled: true });
await api.put('/features/today-panel', { enabled: true });
const habits = (await api.get('/habits')).filter((h) => h.status === 'active');
if (habits.length < 2) throw new Error('Run seed.mjs first');
const category = await api.post('/categories', { label: 'Health', color: 'green' });
await api.call('PATCH', `/habits/${habits[0].id}`, { category_id: category.id });
const madeCategories = [category.id];

const screens = [
  ['today', '#/today', '.today-list'],
  ['plan', '#/plan', '.plan-picker'],
  ['insights', '#/insights', 'main'],
];

try {
  for (const [name, viewport, touch, colorScheme, theme] of [
    ['phone', { width: 390, height: 844 }, true, 'light'],
    ['desk-dark', { width: 1280, height: 900 }, false, 'dark'],
    ['eink', { width: 1280, height: 900 }, false, 'light', 'eink'],
  ]) {
    const init = theme ? `localStorage.setItem('ft.theme', '${theme}')` : undefined;
    const { page, ctx } = await open(browser, viewport, errors, { name, touch, colorScheme, init });
    for (const [screen, hash, ready] of screens) {
      await page.goto(`${B}/${hash}`);
      await page.waitForSelector(`${ready} .hg-head`);
      const group = page.locator(`${ready} .hg-group`).filter({ hasText: 'Health' }).first();
      const head = group.locator('.hg-head');
      ok((await head.boundingBox()).height >= 43.5, `${name} ${screen}: the heading is 44 px tall`);
      ok((await page.locator(`${ready} .hg-head`).allTextContents()).at(-1).includes('No category'), `${name} ${screen}: No category is last`);
      const open_ = await group.textContent();
      ok(open_.includes(habits[0].name), `${name} ${screen}: open at first`);
      await page.screenshot({ path: `${OUT}/habit-groups-${name}-${screen}.png`, fullPage: true });
      await head.click();
      ok((await head.getAttribute('aria-expanded')) === 'false' && !(await group.textContent()).includes(habits[0].name), `${name} ${screen}: a tap folds it`);
      await page.reload();
      await page.waitForSelector(`${ready} .hg-head`);
      ok((await head.getAttribute('aria-expanded')) === 'false', `${name} ${screen}: still folded after a reload`);
      await head.click();
      ok((await group.textContent()).includes(habits[0].name), `${name} ${screen}: a tap opens it again`);
      ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= viewport.width + 1, `${name} ${screen}: no sideways scroll`);
    }
    await ctx.close();
  }
  // A hold (a right click) on a heading moves its group (D98): on the screen, on the server and on the other screens.
  const daily = await api.post('/categories', { label: 'Daily' });
  madeCategories.push(daily.id);
  await api.call('PATCH', `/habits/${habits[1].id}`, { category_id: daily.id });
  for (const [name, viewport, touch] of [
    ['phone', { width: 390, height: 844 }, true],
    ['desk', { width: 1280, height: 900 }, false],
  ]) {
    await api.put('/categories/habit-order', { ids: [] });
    const { page, ctx } = await open(browser, viewport, errors, { name: `order-${name}`, touch });
    const cdp = await ctx.newCDPSession(page);
    const named = async () => (await page.locator('.today-list .hg-label').allTextContents()).filter((x) => x === 'Health' || x === 'Daily').join();
    const menuOf = async (label) => {
      const head = page.locator('.today-list .hg-head').filter({ hasText: label });
      await head.scrollIntoViewIfNeeded();
      const r = await head.boundingBox();
      const at = { x: r.x + 100, y: r.y + r.height / 2 };
      if (!touch) return page.mouse.click(at.x, at.y, { button: 'right' });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      await page.waitForTimeout(700);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(200);
    };
    const line = (text) => page.locator('.files-menu [role="menuitem"]').filter({ hasText: text });
    await page.goto(`${B}/#/today`);
    await page.waitForSelector('.today-list .hg-head');
    ok((await named()) === 'Health,Daily', `${name} order: the categories' own order at first`);
    await menuOf('Daily');
    await page.screenshot({ path: `${OUT}/habit-groups-order-${name}.png` });
    ok((await line('Move up').count()) === 1 && (await line('Move to the top').count()) === 1, `${name} order: a ${touch ? 'hold' : 'right click'} on a heading offers to move it`);
    await line('Move to the top')[touch ? 'tap' : 'click']();
    await page.waitForTimeout(500);
    ok((await named()) === 'Daily,Health', `${name} order: Move to the top puts it first`);
    ok((await page.locator('.today-list .hg-head').filter({ hasText: 'Daily' }).getAttribute('aria-expanded')) === 'true', `${name} order: the hold did not fold it`);
    ok((await api.get('/status')).habit_groups[0].label === 'Daily', `${name} order: the widget's feed has it first`);
    await page.reload();
    await page.waitForSelector('.today-list .hg-head');
    ok((await named()) === 'Daily,Health', `${name} order: kept after a reload`);
    await menuOf('Daily');
    ok((await line('Move up').count()) === 0 && (await line('Move down').count()) === 1, `${name} order: at the top it can only go down`);
    await line('Move down')[touch ? 'tap' : 'click']();
    await page.waitForTimeout(500);
    ok((await named()) === 'Health,Daily', `${name} order: Move down`);
    await page.goto(`${B}/#/plan`);
    await page.waitForSelector('.plan-picker .hg-head');
    const plan = (await page.locator('.plan-picker .hg-label').allTextContents()).filter((x) => x === 'Health' || x === 'Daily').join();
    ok(plan === 'Health,Daily', `${name} order: Plan my week has the same order`);
    await ctx.close();
  }
  // "+ New category…" in a habit's settings and in + New: Enter makes the category and picks it, without saving the habit.
  const { page, ctx } = await open(browser, { width: 390, height: 844 }, errors, { name: 'new-category', touch: true });
  await page.goto(`${B}/#/habits`);
  for (const [where, opener, label] of [
    ['a habit’s settings', `.ht-more[aria-label="Open ${habits[1].name}"]`, 'Made in settings'],
    ['a new habit', '.habits-page .page-head button', 'Made in new habit'],
  ]) {
    await page.waitForSelector('.habits-page');
    await page.locator(opener).first().click();
    const dialog = page.locator('dialog[open]').last();
    if (where === 'a new habit') await dialog.locator('input[required]').fill('Not saved');
    const select = dialog.locator('select[aria-label="Category"]');
    await select.selectOption('__new');
    await dialog.locator('input[aria-label="New category name"]').fill(label);
    await dialog.locator('input[aria-label="New category name"]').press('Enter');
    await page.waitForTimeout(1200);
    const made = (await api.get('/categories')).find((c) => c.label === label);
    ok(!!made, `${where}: Enter makes the category`);
    madeCategories.push(made.id);
    ok((await page.locator('dialog[open]').count()) >= 1 && (await select.inputValue()) === made.id, `${where}: the dialog stays open with it chosen`);
    await page.screenshot({ path: `${OUT}/habit-groups-new-category-${madeCategories.length}.png` });
    if (where === 'a habit’s settings') {
      await dialog.locator('.habit-settings button[type="submit"], .habit-settings button.primary').first().click();
      await page.waitForTimeout(1200);
      ok((await api.get('/habits')).find((h) => h.id === habits[1].id).category_id === made.id, `${where}: Save keeps it on the habit`);
    } else {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
    }
  }
  await ctx.close();
} finally {
  for (const id of madeCategories) await api.post(`/categories/${id}/delete`, {});
  await browser.close();
}
if (errors.length) {
  console.log('ERRORS:', errors.join('\n'));
  process.exit(1);
}
