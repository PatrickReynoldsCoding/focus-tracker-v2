// Browser check for tags on items (D88, flag `tags`): chips under an item's text on a computer: a
// plain list's panel on Today (two, then "+n"), a to-do's panel, the Today list, a plain list's
// page, a project's board and the Desktop page; the card dialog's Tags section and its editor (a tag
// added shows under the item at once); Tags… in a plain list item's ⋯ menu; none on a phone
// (touch); none with the flag off. Light and dark at 1280 px, light at 390 px.
// Needs a seeded server (seed.mjs); makes its own lists, project and tags, deletes them, puts
// desktop-pills back.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/card-tags.mjs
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
const shot = (page, name) => page.screenshot({ path: `${OUT}/card-tags-${name}.png`, fullPage: true });
const settle = (page, ms = 500) => page.waitForTimeout(ms);
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 900 };
const today = new Date().toLocaleDateString('en-CA');
const sideways = async (page, w, where) => ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= w + 1, `${where}: no sideways scroll`);

const features = await api.get('/features');
const pillsWere = features.find((f) => f.id === 'desktop-pills')?.enabled;
await api.put('/features/desktop-pills', { enabled: false });
await api.put('/features/tags', { enabled: true });

let books, jobs, garden, dune, sweep, mow;
async function cleanUp() {
  for (const l of await api.get('/lists')) if (l.name.startsWith('CT ')) await api.call('DELETE', `/lists/${l.id}`);
  for (const p of await api.get('/projects')) if (p.name.startsWith('CT ')) await api.call('DELETE', `/projects/${p.id}`);
  for (const t of await api.get('/tags')) if (!t.auto && t.name.startsWith('CT-')) await api.call('DELETE', `/tags/${t.id}`);
}
async function makeData() {
  await cleanUp();
  books = await api.post('/lists', { name: 'CT Books', kind: 'list' });
  jobs = await api.post('/lists', { name: 'CT Jobs', kind: 'todo' });
  garden = await api.post('/projects', { name: 'CT Garden' });
  dune = await api.post('/tasks', { title: 'Dune', list_id: books.id });
  await api.post('/tasks', { title: 'Emma', list_id: books.id });
  sweep = await api.post('/tasks', { title: 'Sweep', list_id: jobs.id, day: today });
  mow = await api.post('/tasks', { title: 'Mow', project_id: garden.id, day: today });
  await api.post('/tags/set', { type: 'card', id: dune.id, add: ['CT-Sci-fi', 'CT-Lent', 'CT-Signed'] });
  await api.post('/tags/set', { type: 'card', id: sweep.id, add: ['CT-Home'] });
  await api.post('/tags/set', { type: 'card', id: mow.id, add: ['CT-Home'] });
  await api.put('/today-panels/show', { list_id: books.id, on: true });
  await api.put('/today-panels/show', { list_id: jobs.id, on: true });
}
const tagsOf = async (id) => (await api.get(`/tags/of/card/${id}`)).map((t) => t.name);
const chipsUnder = (scope, itemSel, title) => scope.locator(`${itemSel}:has-text("${title}") .item-tags .tag-chip`);
const chipTexts = async (loc) => (await loc.allInnerTexts()).map((t) => t.trim());

/** The chips sit under the item's title, not beside it: their top is below the title text's bottom. */
async function under(page, itemSel, title, where) {
  const item = page.locator(`${itemSel}:has-text("${title}")`).first();
  const below = await item.evaluate((li, text) => {
    const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode()) && !node.textContent.includes(text));
    if (!node) return false;
    const range = document.createRange();
    range.selectNodeContents(node);
    const textBox = range.getBoundingClientRect();
    return li.querySelector('.item-tags').getBoundingClientRect().top >= textBox.bottom - 1;
  }, title);
  ok(below, `${where}: the chips sit under “${title}”`);
}

async function todayDesk(name, page) {
  await page.goto(`${B}/#/today`);
  await page.waitForSelector(`[data-panel="list-${books.id}"]`, { timeout: 8000 });
  await settle(page, 700);
  const bookPanel = page.locator(`[data-panel="list-${books.id}"]`).first();
  await bookPanel.scrollIntoViewIfNeeded();
  ok((await chipTexts(chipsUnder(bookPanel, '.ll-item', 'Dune'))).join(' ') === '#CT-Lent #CT-Sci-fi +1', `${name}: a plain list's panel shows two chips then +1 under Dune`);
  ok((await bookPanel.locator('.ll-item:has-text("Emma") .item-tags').count()) === 0, `${name}: an item with no tags has no chip line`);
  await under(page, `[data-panel="list-${books.id}"] .ll-item`, 'Dune', `${name} list panel`);
  const jobPanel = page.locator(`[data-panel="list-${jobs.id}"]`).first();
  ok((await chipTexts(chipsUnder(jobPanel, '.pi-item', 'Sweep'))).join(' ') === '#CT-Home', `${name}: a to-do's panel shows the chip under Sweep`);
  await under(page, `[data-panel="list-${jobs.id}"] .pi-item`, 'Sweep', `${name} to-do panel`);
  ok((await chipTexts(chipsUnder(page, '.tl-row', 'Mow'))).join(' ') === '#CT-Home', `${name}: the Today list shows the chip under a project's card`);
  ok((await chipTexts(chipsUnder(page, '.tl-row', 'Sweep'))).join(' ') === '#CT-Home', `${name}: and under a to-do`);
  await under(page, '.tl-row', 'Mow', `${name} Today list`);
  await sideways(page, DESK.width, `${name} Today`);
  await shot(page, `${name}-today`);

  // The card dialog: its Tags section and editor; the new tag shows under the item at once.
  await jobPanel.locator('.pi-item:has-text("Sweep") .pi-title').click();
  await page.waitForSelector('dialog[open] .item-tags-section');
  const section = page.locator('dialog[open] .item-tags-section');
  ok((await chipTexts(section.locator('.tag-chip'))).join(' ') === '#CT-Home', `${name}: the dialog's Tags section shows the item's tag`);
  await section.locator('.tags-header-edit').click();
  await page.waitForSelector('.tag-editor input');
  await page.fill('.tag-editor input', 'CT-Quick');
  await page.keyboard.press('Enter');
  await settle(page, 600);
  await shot(page, `${name}-editor`);
  await page.click('.tag-editor-foot button:has-text("Done")');
  await settle(page);
  ok((await chipTexts(page.locator('dialog[open] .item-tags-section .tag-chip'))).join(' ') === '#CT-Home #CT-Quick', `${name}: the dialog shows the tag just added`);
  await page.keyboard.press('Escape');
  await settle(page, 600);
  ok((await chipTexts(chipsUnder(jobPanel, '.pi-item', 'Sweep'))).join(' ') === '#CT-Home #CT-Quick', `${name}: and the panel shows it under the item`);
  ok((await tagsOf(sweep.id)).join(' ') === 'CT-Home CT-Quick', `${name}: the server has it`);
  await api.post('/tags/set', { type: 'card', id: sweep.id, remove: ['CT-Quick'] });
}

async function pagesDesk(name, page) {
  await page.goto(`${B}/#/l/${books.id}`);
  await page.waitForSelector('.ll-item');
  await settle(page);
  ok((await chipTexts(chipsUnder(page, '.ll-item', 'Dune'))).join(' ') === '#CT-Lent #CT-Sci-fi +1', `${name}: a plain list's page shows the chips under Dune`);
  // Tags… in the item's ⋯ menu.
  await page.locator('.ll-item:has-text("Emma") .ll-menu-btn').click();
  await page.click('[role="menuitem"]:has-text("Tags…"), button:has-text("Tags…")');
  await page.waitForSelector('.tag-editor input');
  await page.fill('.tag-editor input', 'CT-Classic');
  await page.keyboard.press('Enter');
  await settle(page, 600);
  await page.click('.tag-editor-foot button:has-text("Done")');
  await settle(page);
  ok((await chipTexts(chipsUnder(page, '.ll-item', 'Emma'))).join(' ') === '#CT-Classic', `${name}: Tags… from the ⋯ menu puts a tag on the item, shown at once`);
  await sideways(page, DESK.width, `${name} list page`);
  await shot(page, `${name}-list-page`);

  await page.goto(`${B}/#/p/${garden.id}`);
  await page.waitForSelector('.kcard, .ub-item');
  await settle(page);
  ok((await chipTexts(chipsUnder(page, ':is(.kcard, .ub-item)', 'Mow'))).join(' ') === '#CT-Home', `${name}: a project's board shows the chip under the card, and no project tag`);
  await shot(page, `${name}-project`);

  await page.goto(`${B}/#/desktop`);
  await page.waitForSelector('.tl-row');
  await settle(page, 700);
  ok((await chipTexts(chipsUnder(page, '.tl-row', 'Mow'))).join(' ') === '#CT-Home', `${name}: the Desktop page's Today list shows the chip`);
  await shot(page, `${name}-desktop`);
}

try {
  for (const [name, scheme] of [['desk', 'light'], ['dark', 'dark']]) {
    await makeData();
    const { page, ctx } = await open(browser, DESK, errors, { name, colorScheme: scheme });
    await todayDesk(name, page);
    await pagesDesk(name, page);
    await ctx.close();
  }

  await makeData();
  {
    const { page, ctx } = await open(browser, PHONE, errors, { name: 'phone', touch: true });
    await page.goto(`${B}/#/l/${books.id}`);
    await page.waitForSelector('.ll-item');
    await settle(page);
    ok((await page.locator('.item-tags').count()) > 0 && (await page.locator('.item-tags:visible').count()) === 0, 'phone: no chips under items');
    await sideways(page, PHONE.width, 'phone list page');
    await shot(page, 'phone-list-page');
    await ctx.close();
  }

  await api.put('/features/tags', { enabled: false });
  {
    const { page, ctx } = await open(browser, DESK, errors, { name: 'off' });
    await page.goto(`${B}/#/l/${books.id}`);
    await page.waitForSelector('.ll-item');
    await settle(page);
    ok((await page.locator('.item-tags').count()) === 0, 'flag off: no chips under items');
    await page.locator('.ll-item:has-text("Dune") .ll-body').click();
    await page.waitForSelector('dialog[open]');
    ok((await page.locator('dialog[open] .item-tags-section').count()) === 0, 'flag off: no Tags section in the dialog');
    await page.keyboard.press('Escape');
    await page.locator('.ll-item:has-text("Emma") .ll-menu-btn').click();
    ok((await page.locator('text=Tags…').count()) === 0, 'flag off: no Tags… in the ⋯ menu');
    await ctx.close();
  }
  ok(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
} finally {
  await api.put('/features/tags', { enabled: true });
  await cleanUp();
  if (pillsWere !== undefined) await api.put('/features/desktop-pills', { enabled: pillsWere });
  await browser.close();
}
