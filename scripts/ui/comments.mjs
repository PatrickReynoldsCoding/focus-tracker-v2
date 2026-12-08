// Browser check for comments on to-dos (D73, flag `comments`): the to-do dialog's Comments section
// (add with the button and with Ctrl+Enter, oldest first, each with its time, Markdown shown,
// delete), none on a project card, kept after a reload, the flag off hiding it. Light, dark and
// E-ink at 390 and 1280 px. Needs a seeded server (seed.mjs); makes its own list and deletes it.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/comments.mjs
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const ok = (cond, msg) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`ok - ${msg}`);
};
const shot = (page, name) => page.screenshot({ path: `${OUT}/comments-${name}.png`, fullPage: true });
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 860 };

await api.put('/features/comments', { enabled: true });
await api.put('/features/unified-board', { enabled: true });

async function makeList() {
  for (const l of await api.get('/lists')) if (l.name.startsWith('CM ')) await api.call('DELETE', `/lists/${l.id}`);
  const list = await api.post('/lists', { name: 'CM Calls', kind: 'todo' });
  const todo = await api.post('/todos', { title: 'Call the bank', list_id: list.id });
  return { list, todo };
}
const commentsOn = async (id) => (await api.get(`/comments?task_id=${id}`)).map((c) => c.body);

async function openTodoDialog(page, listId, title) {
  await page.goto(`${B}/#/n/${listId}`);
  await page.reload();
  await page.waitForSelector('.shell');
  await page.locator('.ub-seg button', { hasText: 'List' }).click();
  await page.locator(`.ub-item .ub-text:text-is("${title}")`).first().click();
  await page.waitForSelector('dialog[open]');
  return page.locator('dialog[open]');
}

let failed = false;
try {
  for (const [name, viewport, scheme, eink] of [['phone', PHONE, 'light', false], ['desk', DESK, 'dark', false], ['eink', PHONE, 'light', true]]) {
    const { list, todo } = await makeList();
    const errors = [];
    const { page, ctx } = await open(browser, viewport, errors, { name, colorScheme: scheme, touch: viewport === PHONE, init: eink ? "try{localStorage.setItem('ft.theme','eink')}catch(e){}" : undefined });
    let dialog = await openTodoDialog(page, list.id, 'Call the bank');
    const section = dialog.locator('.comment-section');
    await section.waitFor();
    ok((await section.locator('.comment-item').count()) === 0, `${name}: a new to-do has no comments`);
    ok(!(await section.locator('button', { hasText: 'Add comment' }).isEnabled()), `${name}: Add comment is off while the box is empty`);
    await section.locator('textarea').fill('Rang, on hold for **20 minutes**');
    await section.locator('button', { hasText: 'Add comment' }).click();
    await section.locator('textarea').fill('Call back Monday');
    await section.locator('textarea').press('Control+Enter');
    await page.waitForTimeout(600);
    ok((await section.locator('.comment-item').count()) === 2, `${name}: two comments shown`);
    ok((await section.locator('.comment-item').first().locator('strong').textContent()) === '20 minutes', `${name}: Markdown shown`);
    ok((await section.locator('.comment-item time').first().textContent()).trim().length > 5, `${name}: each comment shows its time`);
    ok((await section.locator('textarea').inputValue()) === '', `${name}: the box is empty after adding`);
    ok(JSON.stringify(await commentsOn(todo.id)) === JSON.stringify(['Rang, on hold for **20 minutes**', 'Call back Monday']), `${name}: saved, oldest first`);
    ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= viewport.width + 1, `${name}: no sideways scroll`);
    await shot(page, `${name}-dialog`);

    dialog = await openTodoDialog(page, list.id, 'Call the bank');
    ok((await dialog.locator('.comment-item').count()) === 2, `${name}: kept after a reload`);
    await dialog.locator('.comment-item').first().locator('button[aria-label^="Delete the comment"]').click();
    await page.waitForTimeout(600);
    ok(JSON.stringify(await commentsOn(todo.id)) === JSON.stringify(['Call back Monday']), `${name}: ✕ deletes a comment`);
    ok(errors.length === 0, `${name}: no console errors ${errors.join(' | ')}`);
    await ctx.close();
    await api.call('DELETE', `/lists/${list.id}`);
  }

  // A project card has no Comments section.
  {
    const errors = [];
    const { page, ctx } = await open(browser, DESK, errors, { name: 'project' });
    const project = (await api.get('/projects')).find((p) => p.name === 'Focus Tracker v2');
    await page.goto(`${B}/#/p/${project.id}`);
    await page.reload();
    await page.waitForSelector('.shell');
    await page.locator('.kcard-title', { hasText: 'Design schema' }).first().click();
    await page.waitForSelector('dialog[open]');
    await page.waitForTimeout(400);
    ok((await page.locator('dialog[open] .comment-section').count()) === 0, 'a project card has no Comments section');
    await ctx.close();
  }

  // The flag off hides the section.
  {
    const { list } = await makeList();
    await api.put('/features/comments', { enabled: false });
    const errors = [];
    const { page, ctx } = await open(browser, DESK, errors, { name: 'flag-off' });
    const dialog = await openTodoDialog(page, list.id, 'Call the bank');
    await page.waitForTimeout(400);
    ok((await dialog.locator('.comment-section').count()) === 0, 'flag off: no Comments section');
    await ctx.close();
    await api.put('/features/comments', { enabled: true });
    await api.call('DELETE', `/lists/${list.id}`);
  }
} catch (e) {
  failed = true;
  console.error(e.message);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
