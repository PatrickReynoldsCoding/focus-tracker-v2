// Browser check for groups of resources (D90): the Resources panel as an outline. A project of its
// own is made and deleted again. At 1280 px with a mouse and 390 px with touch: + Group and a group
// inside a group, fold (kept after a reload) and Close all / Open all, dragging a resource into a
// group, between two rows and out to the top, a group into a group, above a resource, out of an inner
// group (straight up, and by moving left), from the end of a long list to the top, a rest on a
// folded group opening it, Escape cancelling, rename, Move to…, Remove group keeping its contents
// with Undo, Add with a new group, and no sideways scroll. The category's shared resources too.
// Usage (FT_SIZE=phone or desktop for one of them): FT_URL=http://localhost:8787 node scripts/ui/resource-groups.mjs
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const ok = (cond, msg) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`ok - ${msg}`);
};

async function check(name, viewport, opts) {
  const errors = [];
  const cat = await api.post('/categories', { label: `Groups ${name}` });
  const project = await api.post('/projects', { name: `Groups ${name}`, category_id: cat.id });
  const add = (kind, fields) => api.post(`/${kind}`, { project_id: project.id, ...fields });
  const design = await add('resource_groups', { name: 'Design' });
  const old = await add('resource_groups', { name: 'Old links' });
  await add('resources', { title: 'Plan', value: 'https://example.com/plan' });
  await add('resources', { title: 'Colours', value: 'https://example.com/colours', group_id: design.id });
  await add('resources', { title: 'First version', value: 'https://example.com/first', group_id: old.id });
  await api.post('/resources', { category_id: cat.id, title: 'Shared sheet', value: 'https://example.com/shared' });

  const { page, ctx } = await open(browser, viewport, errors, { name, ...opts });
  page.setDefaultTimeout(6000);
  const cdp = opts.touch ? await ctx.newCDPSession(page) : null;
  await page.goto(`${B}/#/p/${project.id}`);
  const panel = page.locator('.resources-card').first();
  const mine = panel.locator('.res-block').first();
  const item = (title) => mine.locator('.res-row', { hasText: title });
  const head = (title) => mine.locator('.res-ghead', { hasText: title });
  const settle = () => page.waitForTimeout(350);
  await item('Plan').waitFor();

  // "Design/Colours" for every row, as drawn.
  const shape = () =>
    mine.evaluate((root) =>
      [...root.querySelectorAll('[data-res], [data-res-group]')].map((el) => {
        const own = (x) => x.querySelector('.res-gname, .res-title')?.textContent;
        const path = [own(el)];
        for (let g = (el.matches('.res-row') ? el : el.parentElement).parentElement.closest('.res-group'); g; g = g.parentElement.closest('.res-group')) path.unshift(own(g));
        return path.join('/');
      }),
    );
  const same = async (want, msg) => {
    await settle();
    let got = await shape();
    // A reload under way may still bring the rows as they were a moment before.
    for (let i = 0; i < 10 && JSON.stringify(got) !== JSON.stringify(want); i++) (await settle(), (got = await shape()));
    ok(JSON.stringify(got) === JSON.stringify(want), `${name}: ${msg}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (got ${got.join(', ')})`}`);
  };

  const pointer = opts.touch
    ? {
        down: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
        move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
        up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
      }
    : { down: async (x, y) => (await page.mouse.move(x, y), page.mouse.down()), move: (x, y) => page.mouse.move(x, y), up: () => page.mouse.up() };
  /** Drag a row straight up or down to `at` (0 top, 1 bottom) of another row, or `left` levels further left. */
  async function drag(row, over, at, { rest = 120, left = 0, grip = '.res-drag', before = pointer.up } = {}) {
    await mine.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const h = await row.locator(grip).boundingBox();
    const from = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
    const aim = async () => {
      const t = await over.boundingBox();
      return { x: from.x - left * 24, y: t.y + t.height * at };
    };
    await pointer.down(from.x, from.y);
    await pointer.move(from.x + 3, from.y + 6);
    const to = await aim();
    for (let i = 1; i <= 6; i++) await pointer.move(from.x + ((to.x - from.x) * i) / 6, from.y + ((to.y - from.y) * i) / 6);
    // Something above may have loaded meanwhile and pushed the row down.
    const now = await aim();
    await pointer.move(now.x, now.y);
    await page.waitForTimeout(rest);
    if (left) await page.screenshot({ path: `${OUT}/resource-groups-${name}-drag.png` });
    await before();
  }
  const menu = async (row, line) => {
    await row.locator('.res-more').click();
    await page.locator('.files-menu .files-menu-item', { hasText: line }).click();
  };
  const typeName = async (text) => {
    await page.locator('.res-name-input').fill(text);
    await page.keyboard.press('Enter');
  };

  await same(['Plan', 'Design', 'Design/Colours', 'Old links', 'Old links/First version'], 'new groups come after the resources');
  const handle = await item('Plan').locator('.res-more').boundingBox();
  ok(handle.width >= 40 && handle.height >= 40, `${name}: the ⋯ button is big enough to tap`);

  await menu(head('Design'), 'New group inside');
  await typeName('Icons');
  await mine.locator('.res-buttons button', { hasText: '+ Group' }).click();
  await typeName('Suppliers');
  await same(['Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Old links', 'Old links/First version', 'Suppliers'], '+ Group and a group inside a group');
  await mine.locator('.res-buttons button', { hasText: '+ Group' }).click();
  await page.keyboard.press('Escape');
  ok((await mine.locator('.res-name-input').count()) === 0 && (await shape()).length === 7, `${name}: Escape makes no group`);
  await page.screenshot({ path: `${OUT}/resource-groups-${name}.png`, fullPage: true });

  await drag(item('Plan'), head('Icons'), 0.6);
  await same(['Design', 'Design/Colours', 'Design/Icons', 'Design/Icons/Plan', 'Old links', 'Old links/First version', 'Suppliers'], 'a resource dragged into an inner group');
  await drag(item('Plan'), item('Colours'), 0.2);
  await same(['Design', 'Design/Plan', 'Design/Colours', 'Design/Icons', 'Old links', 'Old links/First version', 'Suppliers'], 'and before another resource');
  await drag(item('Plan'), item('Colours'), 0.8);
  await same(['Design', 'Design/Colours', 'Design/Plan', 'Design/Icons', 'Old links', 'Old links/First version', 'Suppliers'], 'and after it');
  await drag(item('Plan'), head('Design'), 0.1);
  await same(['Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Old links', 'Old links/First version', 'Suppliers'], 'and out to the top level');
  await drag(item('Plan'), head('Suppliers'), 0.6, { before: async () => (await page.keyboard.press('Escape'), pointer.up()) });
  await same(['Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Old links', 'Old links/First version', 'Suppliers'], 'Escape cancels a drag');

  const nested = ['Design', 'Design/Colours', 'Design/Icons', 'Design/Icons/Old links', 'Design/Icons/Old links/First version'];
  await drag(head('Suppliers'), item('Plan'), 0.1);
  await same(['Suppliers', 'Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Old links', 'Old links/First version'], 'a group dragged to the top, above a resource');
  await drag(head('Old links'), head('Icons'), 0.5);
  await same(['Suppliers', 'Plan', ...nested], 'a group dragged into an inner group, with what is in it');
  await drag(head('Design'), head('Old links'), 0.5);
  await same(['Suppliers', 'Plan', ...nested], 'a group does not go inside itself');

  await drag(head('Old links'), head('Design'), 0.1);
  await same(['Suppliers', 'Plan', 'Old links', 'Old links/First version', 'Design', 'Design/Colours', 'Design/Icons'], 'a group dragged from an inner group out to the top level');
  await drag(head('Old links'), head('Icons'), 0.5);
  await same(['Suppliers', 'Plan', ...nested], 'and in again');
  await drag(head('Old links'), head('Old links'), 0.5, { left: 1 });
  await same(['Suppliers', 'Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Design/Old links', 'Design/Old links/First version'], 'moved one step left where it is: one level out');
  await drag(item('First version'), item('First version'), 0.5, { left: 2 });
  await same(['Suppliers', 'Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Design/Old links', 'First version'], 'two steps left: two levels out');
  await drag(item('First version'), head('Old links'), 0.5);
  await drag(head('Old links'), head('Icons'), 0.5);
  await same(['Suppliers', 'Plan', ...nested], 'and back');
  if (!opts.touch) {
    await drag(item('Plan'), head('Suppliers'), 0.1, { grip: '.res-title' });
    await same(['Plan', 'Suppliers', ...nested], 'a mouse can drag a row by its title');
    ok(ctx.pages().length === 1, `${name}: and that does not open the link`);
    await drag(head('Suppliers'), item('Plan'), 0.1, { grip: '.res-gname' });
    await same(['Suppliers', 'Plan', ...nested], 'and a group by its name, without folding it');
  }
  await drag(head('Suppliers'), item('Plan'), 0.8);
  await same(['Plan', 'Suppliers', ...nested], 'a group dragged down below a resource');

  await head('Design').locator('.res-fold').click();
  await same(['Plan', 'Suppliers', 'Design'], 'a tap folds a group');
  ok((await head('Design').locator('.tag').textContent()) === '2', `${name}: a folded group counts what is in it and its groups`);
  await page.reload();
  await item('Plan').waitFor();
  await same(['Plan', 'Suppliers', 'Design'], 'the fold is kept after a reload');
  await drag(item('Plan'), head('Design'), 0.6, { rest: 1000 });
  await same(['Suppliers', 'Design', 'Design/Colours', 'Design/Plan', 'Design/Icons', 'Design/Icons/Old links', 'Design/Icons/Old links/First version'], 'resting on a folded group opens it, and the drop goes in');
  await mine.locator('.res-buttons button', { hasText: 'Close all' }).click();
  await same(['Suppliers', 'Design'], 'Close all');
  await mine.locator('.res-buttons button', { hasText: 'Open all' }).click();

  await menu(head('Suppliers'), 'Rename');
  await typeName('Shops');
  await menu(item('Plan'), 'Move to');
  await page.locator('dialog[open] .res-place', { hasText: 'Shops' }).click();
  await same(['Shops', 'Shops/Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Design/Icons/Old links', 'Design/Icons/Old links/First version'], 'Rename and Move to…');
  await menu(head('Icons'), 'Remove group');
  await same(['Shops', 'Shops/Plan', 'Design', 'Design/Colours', 'Design/Old links', 'Design/Old links/First version'], 'Remove group keeps its contents');
  await page.locator('.toast button', { hasText: 'Undo' }).click();
  await page.waitForTimeout(400);
  await same(['Shops', 'Shops/Plan', 'Design', 'Design/Colours', 'Design/Icons', 'Design/Icons/Old links', 'Design/Icons/Old links/First version'], 'Undo brings the group back');

  await mine.locator('.res-buttons button', { hasText: '+ Add' }).click();
  const form = page.locator('dialog[open] .res-form');
  await form.locator('input').first().fill('https://example.com/new');
  await form.getByLabel('Title').fill('Brand new');
  await form.locator('.res-group-pick').selectOption({ label: '+ New group…' });
  await form.getByLabel('Name of the new group').fill('Fresh');
  await form.locator('button.primary').click();
  await settle();
  ok((await shape()).includes('Fresh/Brand new'), `${name}: Add with a new group`);
  await page.reload();
  await item('Brand new').waitFor();
  await settle();
  const saved = await api.get(`/projects/${project.id}/full`);
  const fresh = saved.resource_groups.find((g) => g.name === 'Fresh');
  ok(saved.resources.find((r) => r.title === 'Brand new').group_id === fresh.id && (await shape()).includes('Fresh/Brand new'), `${name}: saved on the server`);

  const shared = panel.locator('.res-shared .res-block');
  await shared.locator('.res-buttons button', { hasText: '+ Group' }).click();
  await typeName('Common');
  await shared.locator('.res-row .res-more').first().click();
  await page.locator('.files-menu .files-menu-item', { hasText: 'Move to' }).click();
  await page.locator('dialog[open] .res-place', { hasText: 'Common' }).click();
  await settle();
  ok((await shared.locator('.res-group .res-row').count()) === 1, `${name}: groups in the resources a category shares`);

  // A long list: hold a row near the edge and the page scrolls to the top.
  for (let i = 1; i <= 24; i++) await add('resources', { title: `Long ${i}`, value: `https://example.com/long/${i}` });
  const bottom = await add('resource_groups', { name: 'Bottom' });
  await page.reload();
  await head('Bottom').waitFor();
  await settle();
  await head('Bottom').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const grip = await head('Bottom').locator('.res-drag').boundingBox();
  const x = grip.x + grip.width / 2;
  await pointer.down(x, grip.y + 20);
  await pointer.move(x, grip.y);
  for (const y of [300, 90]) await pointer.move(x, y);
  const firstRow = mine.locator('[data-res], [data-res-group]').first();
  let top = await firstRow.boundingBox();
  for (let i = 0; i < 80 && top.y < 80; i++) (await page.waitForTimeout(100), (top = await firstRow.boundingBox()));
  await pointer.move(x, top.y + 60);
  top = await firstRow.boundingBox();
  await pointer.move(x, Math.max(top.y + 4, 70));
  await page.waitForTimeout(80);
  await pointer.up();
  await settle();
  ok((await shape())[0] === 'Bottom', `${name}: from the end of a long list to the top, scrolling on the way`);
  ok((await api.get(`/resource_groups/${bottom.id}`)).parent_id === null, `${name}: and saved`);

  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scroll`);
  await panel.screenshot({ path: `${OUT}/resource-groups-${name}-end.png` });
  await api.call('DELETE', `/projects/${project.id}`);
  await api.post(`/categories/${cat.id}/delete`);
  ok(errors.length === 0, `${name}: no console errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  await ctx.close();
}

// One after the other: Undo is one history for the whole profile.
try {
  if (process.env.FT_SIZE !== 'phone') await check('desktop', { width: 1280, height: 900 }, {});
  if (process.env.FT_SIZE !== 'desktop') await check('phone', { width: 390, height: 844 }, { touch: true, colorScheme: 'dark' });
} catch (e) {
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${OUT}/resource-groups-failed.png` });
  throw e;
} finally {
  await browser.close();
}
