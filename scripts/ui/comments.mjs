// Browser check for comments (D73, D74; flags `todo-comments`, `card-comments`): the to-do dialog's
// Comments section (add with the button and with Ctrl+Enter, oldest first, each with its time,
// Markdown shown, delete), kept after a reload; a project card's section; each flag off hiding
// its own kind only. Light, dark and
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

await api.put('/features/todo-comments', { enabled: true });
await api.put('/features/card-comments', { enabled: true });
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

  const project = (await api.get('/projects')).find((p) => p.name === 'Focus Tracker v2');
  async function openProjectCard(page) {
    await page.goto(`${B}/#/today`);
    await page.goto(`${B}/#/p/${project.id}`);
    await page.reload();
    await page.waitForSelector('.shell');
    await page.locator('.kcard-title', { hasText: 'Design schema' }).first().click();
    await page.waitForSelector('dialog[open]');
    await page.waitForTimeout(400);
    return page.locator('dialog[open]');
  }

  // A project card has its own Comments section.
  {
    const errors = [];
    const { page, ctx } = await open(browser, DESK, errors, { name: 'project' });
    const card = (await api.get(`/tasks?project_id=${project.id}`)).find((t) => t.title === 'Design schema');
    const dialog = await openProjectCard(page);
    const section = dialog.locator('.comment-section');
    ok((await section.count()) === 1, 'a project card has a Comments section');
    await section.locator('textarea').fill('Check the indexes');
    await section.locator('button', { hasText: 'Add comment' }).click();
    await page.waitForTimeout(600);
    ok(JSON.stringify(await commentsOn(card.id)) === JSON.stringify(['Check the indexes']), 'a comment on a project card is saved');
    await shot(page, 'project-card');
    for (const c of await api.get(`/comments?task_id=${card.id}`)) await api.call('DELETE', `/comments/${c.id}`);
    ok(errors.length === 0, `project: no console errors ${errors.join(' | ')}`);
    await ctx.close();
  }

  // Each flag off hides its own kind only.
  {
    const { list } = await makeList();
    const errors = [];
    const { page, ctx } = await open(browser, DESK, errors, { name: 'flags-off' });
    await api.put('/features/todo-comments', { enabled: false });
    await page.reload();
    ok((await (await openTodoDialog(page, list.id, 'Call the bank')).locator('.comment-section').count()) === 0, 'todo-comments off: no section on a to-do');
    ok((await (await openProjectCard(page)).locator('.comment-section').count()) === 1, 'todo-comments off: a project card still has it');
    await api.put('/features/todo-comments', { enabled: true });
    await api.put('/features/card-comments', { enabled: false });
    await page.reload();
    ok((await (await openProjectCard(page)).locator('.comment-section').count()) === 0, 'card-comments off: no section on a project card');
    ok((await (await openTodoDialog(page, list.id, 'Call the bank')).locator('.comment-section').count()) === 1, 'card-comments off: a to-do still has it');
    await api.put('/features/card-comments', { enabled: true });
    await ctx.close();
    await api.call('DELETE', `/lists/${list.id}`);
  }
} catch (e) {
  failed = true;
  console.error(e.message);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
