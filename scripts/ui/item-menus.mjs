// Browser check for the menus on a right click or a hold (D95, flag `item-menus`): at 1280 px with a mouse and
// 390 px with real touches. A Today to-do, a board card, a list row, a plain list's item, a queued card, a to-do of
// Plan my week, a project, a file, a folder, a resource, a column heading, a pill and a section open their menu; its
// lines do what they say; a tap outside only closes it; a hold that goes on to move drags the card and shows no
// menu; a hold on a panel's header still arranges; a link in an item's text keeps the browser's menu; the menu
// stays inside the window; nothing opens with the switch off. No console errors.
// Usage (seeded server, seed.mjs): FT_URL=http://localhost:8787 node scripts/ui/item-menus.mjs
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const errors = [];
/** Just one of the two (each needs a server of its own when they run at the same time). */
const ONLY = process.env.FT_ONLY;
const failed = [];
const ok = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'NOT OK'} - ${msg}`);
  if (!cond) failed.push(msg);
};
const today = new Date().toLocaleDateString('en-CA');
const made = [];
const make = async (path, body, kind = path.slice(1)) => {
  const row = await api.post(path, body);
  made.push([kind, row.id]);
  return row;
};
const FLAGS = ['item-menus', 'today-panel', 'free-panels', 'movable-panels', 'today-pills', 'desktop-sections', 'desktop-pills', 'project-pills', 'focus-queue'];
const before = Object.fromEntries((await api.get('/features')).map((f) => [f.id, f.enabled]));
const flag = (id, enabled) => api.put(`/features/${id}`, { enabled });

async function run(name, viewport, touch) {
  for (const id of ['item-menus', 'today-panel', 'free-panels', 'movable-panels', 'today-pills', 'focus-queue', 'desktop-pills']) await flag(id, true);
  for (const id of ['desktop-sections', 'project-pills']) await flag(id, false);
  const project = await make('/projects', { name: `Menus ${name}` });
  const columns = await api.get(`/columns?project_id=${project.id}`);
  const card = await make('/tasks', { project_id: project.id, title: `Card ${name}` });
  await make('/tasks', { project_id: project.id, title: `Second ${name}` });
  const linked = await make('/tasks', { project_id: project.id, title: `See https://example.com/${name}` });
  const todo = await make('/todos', { title: `Today ${name}`, day: today }, 'todos');
  const other = await make('/todos', { title: `Gone ${name}`, day: today }, 'todos');
  const res = await make('/resources', { project_id: project.id, title: `Link ${name}`, type: 'link', value: 'https://example.com/' });
  const list = await make('/lists', { name: `List ${name}`, kind: 'list' });
  await api.post('/tasks', { list_id: list.id, title: `Item ${name}` });

  const { page, ctx } = await open(browser, viewport, errors, { name, touch, reducedMotion: 'reduce' });
  page.setDefaultTimeout(6000);
  // The message with Undo may cover the next row to press.
  const noToast = () => page.addStyleTag({ content: '.toast { display: none !important; }' });
  const cdp = await ctx.newCDPSession(page);
  const touchAt = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const settle = (ms = 350) => page.waitForTimeout(ms);
  const centre = async (loc) => {
    await loc.scrollIntoViewIfNeeded();
    await settle(150);
    const r = await loc.boundingBox();
    return { x: r.x + Math.min(r.width / 2, 140), y: r.y + r.height / 2 };
  };
  const press = async (loc) => {
    const { x, y } = await centre(loc);
    if (!touch) return page.mouse.click(x, y, { button: 'right' });
    await touchAt('touchStart', x, y);
    await settle(800);
    await touchAt('touchEnd');
    await settle(150);
  };
  const menu = page.locator('.files-menu');
  const lines = async () => (await menu.locator('.files-menu-item > span:nth-child(2)').allTextContents()).map((t) => t.trim());
  const line = (text) => menu.locator('.files-menu-item', { hasText: text }).first();
  const pick = async (text) => {
    if (touch) await line(text).tap();
    else await line(text).click();
    await settle();
  };
  const close = async () => {
    await page.keyboard.press('Escape');
    await settle(150);
  };
  const go = async (path, wait) => {
    await page.goto(`${B}/#${path}`);
    await page.locator(wait).first().waitFor();
    await settle(700);
  };
  const shot = (what) => page.screenshot({ path: `${OUT}/item-menus-${name}-${what}.png` });
  const has = async (what, wanted) => {
    const got = await lines();
    ok(wanted.every((w) => got.includes(w)), `${name}: ${what}: ${got.join(' | ')}`);
    const box = await menu.boundingBox().catch(() => null);
    ok(!!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height, `${name}: ${what}: the menu is inside the window`);
  };

  await noToast();
  // ---------- the Today list ----------
  await go('/today', '.today-list');
  const row = (t) => page.locator('.tl-row', { hasText: t });
  await press(row(todo.title));
  await has('a to-do on Today', ['Done', 'Edit', 'Open its list', 'Focus on this now', 'Add to queue', 'Day…', 'Tags…', 'Move to…', 'Delete']);
  ok(!(await page.locator('.fr-arranging').count()), `${name}: it does not arrange the panels`);
  await shot('today');
  await pick('Day…');
  await has('Day', ['Today', 'Tomorrow', 'Pick a day', 'No day']);
  ok((await menu.locator('[aria-checked="true"]').textContent()).includes('Today'), `${name}: the day now is ticked`);
  await shot('day');
  await pick('Tomorrow');
  ok((await row(todo.title).count()) === 0 && (await api.get(`/tasks/${todo.id}`)).day > today, `${name}: Tomorrow takes it off Today`);
  await press(row(other.title));
  // A tap outside only closes the menu: here on the row's own title, which would open it.
  const under = await row(other.title).locator('.tl-title').boundingBox();
  const out = { x: under.x + 6, y: under.y + under.height / 2 };
  const was = page.url();
  if (touch) await page.touchscreen.tap(out.x, out.y);
  else await page.mouse.click(out.x, out.y);
  await settle();
  ok((await menu.count()) === 0 && page.url() === was && !(await page.locator('dialog[open]').count()), `${name}: a tap outside only closes the menu`);
  await settle(500);
  await press(row(other.title));
  await pick('Edit');
  ok(await page.locator('dialog[open]').isVisible(), `${name}: Edit opens the card's dialog`);
  await page.keyboard.press('Escape');
  await settle();
  await press(row(other.title));
  await pick('Day…');
  await pick('Pick a day');
  ok(await page.locator('dialog[open] input[type=date]').isVisible(), `${name}: Pick a day asks for a date`);
  await page.keyboard.press('Escape');
  await settle();
  await press(row(other.title));
  await pick('Delete');
  ok((await row(other.title).count()) === 0, `${name}: Delete takes it away`);

  // ---------- the panel's header still arranges ----------
  if (touch) {
    const h = await page.locator('.today-list h2').first().boundingBox();
    await touchAt('touchStart', h.x + 20, h.y + h.height / 2);
    await settle(800);
    await touchAt('touchEnd');
    await settle();
    ok((await page.locator('.fr-arranging').count()) > 0 && (await menu.count()) === 0, `${name}: a hold on a panel's header still arranges the panels`);
    await page.keyboard.press('Escape');
    await settle();
  }

  // ---------- pills ----------
  const pill = page.locator('.pl-pill').first();
  await press(pill);
  await has('a pill', ['Edit pill', 'Add panel', 'Today settings', 'Delete pill, keep its panels']);
  await shot('pill');
  await pick('Edit pill');
  ok(await page.locator('dialog[open]').isVisible(), `${name}: Edit pill opens its sheet`);
  await page.keyboard.press('Escape');
  await settle();

  // ---------- a project's board ----------
  await go(`/p/${project.id}`, '.board, .ub-list');
  const tile = page.locator('.kcard', { hasText: card.title });
  await press(tile);
  await has('a board card', ['Done', 'Edit', 'Focus on this now', 'Add to queue', 'Day…', 'Tags…', 'Delete']);
  ok(!(await page.locator('dialog[open]').count()), `${name}: opening the menu does not open the card`);
  await shot('card');
  await pick('Tags…');
  ok(await page.locator('dialog[open]').isVisible(), `${name}: Tags… opens the tag editor`);
  const inTags = await page.locator('dialog[open] h2').first().boundingBox();
  if (touch) await page.touchscreen.tap(inTags.x + 4, inTags.y + 4);
  else await page.mouse.click(inTags.x + 4, inTags.y + 4);
  await settle();
  ok((await page.locator('dialog[open]').count()) === 1, `${name}: a tap in that dialog is not a tap on the card`);
  await page.keyboard.press('Escape');
  await settle();
  await press(tile);
  const moveTo = columns.filter((c) => !c.is_done)[1];
  if ((await lines()).includes('Move to…')) await pick('Move to…');
  await pick(moveTo.name);
  ok((await api.get(`/tasks/${card.id}`)).column_id === moveTo.id, `${name}: Move to ${moveTo.name} moves the card`);
  await press(tile);
  await pick('Add to queue');
  await settle(600);
  ok((await api.get('/focus-queue')).some((q) => q.task_id === card.id), `${name}: Add to queue queues it`);
  // A link in the text keeps the browser's own menu.
  await press(page.locator('.kcard a[href*="example.com"]').first());
  ok((await menu.count()) === 0, `${name}: a link in a card keeps the browser's menu`);
  await page.keyboard.press('Escape');
  // A hold that goes on to move drags: no menu is left, and the card moved.
  if (touch) {
    const second = page.locator('.kcard', { hasText: `Second ${name}` });
    const from = await centre(second);
    const idsIn = () => page.locator('.column').first().locator('.kcard').evaluateAll((els) => els.map((e) => e.dataset.id));
    const order = await idsIn();
    await touchAt('touchStart', from.x, from.y);
    await settle(800);
    ok((await menu.count()) === 1, `${name}: the menu shows while the finger is still down`);
    for (let i = 1; i <= 8; i++) {
      await touchAt('touchMove', from.x, from.y + i * 14);
      await settle(40);
    }
    ok((await menu.count()) === 0, `${name}: moving on closes the menu`);
    await touchAt('touchEnd');
    await settle(700);
    ok((await idsIn()).join() !== order.join(), `${name}: and the card is dragged`);
    ok(!(await page.locator('dialog[open]').count()), `${name}: the drop does not open the card`);
  }
  // Columns.
  await press(page.locator('.column-head .muted').first());
  await has('a column', ['Rename', 'Collapse', 'Move later', 'Delete']);
  await shot('column');
  await pick('Rename');
  ok(await page.locator('.column-head input').isVisible(), `${name}: Rename edits the column's name in place`);
  await page.locator('.column-head input').fill(`First ${name}`);
  await page.keyboard.press('Enter');
  await settle(600);
  ok((await api.get(`/columns?project_id=${project.id}`)).some((c) => c.name === `First ${name}`), `${name}: and saves it`);
  // Resources.
  const resource = page.locator(`.res-row[data-res="${res.id}"]`);
  await press(resource);
  await has('a resource', ['Open', 'Edit…', 'Move to…', 'Copy']);
  await close();
  // List view.
  await page.locator('.ub-seg button', { hasText: 'List' }).first().click();
  await settle();
  await press(page.locator('.ub-item', { hasText: card.title }));
  await has('a row in List view', ['Done', 'Edit', 'Take off queue', 'Delete']);
  await pick('Done');
  await settle(500);
  ok(!!(await api.get(`/tasks/${card.id}`)).done, `${name}: Done ticks it`);
  await page.locator('.ub-seg button', { hasText: 'Board' }).first().click();

  // ---------- the queue ----------
  await api.post('/focus-queue', { task_id: linked.id, at: 'end' });
  await go('/queue', '.fq-item');
  await press(page.locator('.fq-item').first().locator('.fq-grip'));
  await has('a queued card', ['Done', 'Edit', 'Open its project', 'Take off queue', 'Move to…', 'Delete']);
  await pick('Take off queue');
  await settle(500);
  ok(!(await api.get('/focus-queue')).some((q) => q.task_id === linked.id), `${name}: Take off queue does`);

  // ---------- a plain list ----------
  await go(`/n/${list.id}`, '.ll-item');
  await press(page.locator('.ll-item').first());
  await has('a list item', ['Edit', 'Tags…', 'Delete']);
  ok(!(await lines()).some((l) => ['Done', 'Day…', 'Add to queue'].includes(l)), `${name}: a list item has no Done, day or queue`);
  await close();
  await page.locator('.ll-menu-btn').first().click();
  await has('its ⋯', ['Edit', 'Tags…', 'Delete']);
  await close();

  // ---------- Plan my week ----------
  await go('/plan', '.plan-todo');
  await press(page.locator('.plan-todo').first());
  await has('a to-do in Plan my week', ['Done', 'Edit', 'Day…', 'Delete']);
  await close();

  // ---------- projects ----------
  await go('/projects', 'table.table');
  const line2 = () => page.locator('table.table tbody tr', { hasText: project.name });
  await press(line2());
  await has('a project', ['Open', 'Make today’s focus', 'Rename', 'Status…', 'Category…']);
  await shot('project');
  await pick('Rename');
  await page.locator('dialog[open] input').fill(`${project.name} renamed`);
  await page.keyboard.press('Enter');
  await settle(600);
  ok((await api.get(`/projects/${project.id}`)).name.endsWith('renamed') && !page.url().includes('/p/'), `${name}: Rename renames it`);
  await press(line2());
  await pick('Status…');
  await has('Status', ['active', 'paused', 'done', 'dropped']);
  await pick('paused');
  await settle(500);
  ok((await api.get(`/projects/${project.id}`)).status === 'paused' && (await line2().count()) === 0, `${name}: paused leaves the active list`);

  // ---------- files ----------
  await go('/files', '.files .files-open');
  await press(page.locator('.file-row, .file-card', { hasText: `List ${name}` }).first());
  await has('a file', ['Open', 'Rename', 'Move…', 'Delete']);
  await shot('file');
  await close();
  await press(page.locator('.folder-tile, .file-row', { hasText: 'Projects' }).first());
  await has('a folder', ['Open', 'Projects tab']);
  await close();

  // ---------- sections (a computer) ----------
  if (!touch) {
    await flag('desktop-sections', true);
    await page.reload();
    await noToast();
    await go('/today', '.sec-head');
    await press(page.locator('.sec-head').first());
    await has('a section', ['Fold', 'Add panel', 'Edit', 'Reset its layout', 'Delete section, keep its panels']);
    await shot('section');
    await pick('Fold');
    ok((await page.locator('.sec').first().getAttribute('class')).includes('sec-shut'), `${name}: Fold folds it`);
    await press(page.locator('.sec-head').first());
    await pick('Unfold');
    const rest = page.locator('.sec-rest .sec-head');
    if (await rest.count()) {
      await press(rest);
      ok((await lines()).join() === 'Fold', `${name}: Everything else only folds`);
      await close();
    }
    // The keyboard's menu key.
    await go('/projects', 'table.table');
    await page.locator('table.table tbody a').first().focus();
    await page.keyboard.press('Shift+F10');
    await settle();
    ok((await menu.count()) === 1, `${name}: the keyboard's menu key opens it too`);
    await close();
  }

  // ---------- the switch off ----------
  await flag('item-menus', false);
  await page.reload();
  await go('/projects', 'table.table');
  await press(page.locator('table.table tbody tr').first());
  ok((await menu.count()) === 0, `${name}: nothing opens with the switch off`);
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `${name}: no sideways scroll`);
  await ctx.close();
}

try {
  if (ONLY !== 'phone') await run('desk', { width: 1280, height: 900 }, false);
  if (ONLY !== 'desk') await run('phone', { width: 390, height: 844 }, true);
} finally {
  for (const id of FLAGS) if (before[id] !== undefined) await flag(id, before[id]);
  for (const [kind, id] of made.reverse()) await api.call('DELETE', `/${kind}/${id}`).catch(() => {});
  await browser.close();
}
ok(errors.length === 0, `no console errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
console.log(failed.length ? `\n${failed.length} FAILED:\n${failed.join('\n')}` : '\nAll passed');
process.exit(failed.length ? 1 : 0);
