// Browser check for panels as tall as their content (D83): a panel given more height than its content
// needs is drawn shorter, its card fills its box, the panel below moves up and a gap left on purpose
// stays; the saved places do not change; more content makes it grow again up to the height it was
// given and then scroll; folding a group in the Today list shrinks it; arranging and letting go
// without a change of height keeps the heights that were given; a short height given by its bottom side
// is kept; a small note fills the height it was given and no more; a quote keeps its height. 1280 px
// and 390 px, light and E-ink. Needs a seeded server; removes what it made.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/panel-fit.mjs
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
const ROW = 44;
const GAP = 12;
await api.put('/features/desktop-pills', { enabled: false });
for (const id of ['free-panels', 'movable-panels', 'today-panel']) await api.put(`/features/${id}`, { enabled: true });

const made = [];
const make = async (name, kind, more = {}) => {
  const l = await api.post('/lists', { name, kind, show_today: true, ...more });
  made.push(l.id);
  return l;
};
const todo = await make('Fit to-do', 'todo');
const under = await make('Fit under', 'list');
const far = await make('Fit far', 'list');
const note = await make('Fit note', 'note');
const add = (title) => api.post('/todos', { title, list_id: todo.id });
await add('One');
await add('Two');
await api.put(`/notes/of/list/${note.id}`, { body: 'One line' });
const L = (l, pre = 'list') => `${pre}-${l.id}`;

/** Each panel on screen: its row and rows, and the px its card leaves empty at the bottom of its box. */
const read = (page) =>
  page.$$eval(
    '.fr-item',
    (els, [ROW, GAP]) =>
      Object.fromEntries(
        els.map((e) => {
          const card = e.querySelector('.card');
          const body = e.querySelector('.fr-body');
          const y = Math.round((e.offsetTop - GAP / 2) / ROW);
          return [e.dataset.panel, { x: e.offsetLeft, y, h: Math.round((e.offsetHeight + GAP) / ROW), empty: card ? Math.round(e.getBoundingClientRect().bottom - card.getBoundingClientRect().bottom) : null, scrolls: body.scrollHeight - body.clientHeight > 1 || [...e.querySelectorAll('.tp-list-scroll, .ed-scroll, .ed-view, .tp-note-scroll')].some((s) => s.scrollHeight - s.clientHeight > 1) }];
        }),
      ),
    [ROW, GAP],
  );

async function check(theme, width) {
  const phone = width < 700;
  const name = `${theme}-${width}`;
  const key = phone ? 'phone' : 'cells';
  const half = phone ? 4 : 6;
  const cells = { [L(todo)]: { x: 0, y: 0, w: half, h: 14 }, [L(under)]: { x: 0, y: 14, w: half, h: 8 }, [L(far)]: { x: 0, y: 25, w: half, h: 6 }, [L(note)]: { x: phone ? 0 : 6, y: phone ? 31 : 0, w: half, h: 12 } };
  const want = { items: {}, removed: [], [key]: cells };
  await api.put('/layout/today/grid', want);
  const saved = async () => (await api.get('/layout/today')).grid[key];
  const { page, ctx } = await open(browser, { width, height: phone ? 844 : 900 }, errors, { name, touch: phone, reducedMotion: 'reduce', init: theme === 'eink' ? () => localStorage.setItem('ft.theme', 'eink') : undefined });
  const go = async () => {
    await page.goto(`${B}/#/today`);
    await page.waitForSelector('.today-list, .fr-item');
    if (phone && (await page.$('.pl-row'))) await page.locator('.pl-row :is(button, a):has-text("All")').first().click();
    await page.waitForSelector(`.fr-item[data-panel="${L(todo)}"]`);
    await page.waitForTimeout(1800);
  };
  await go();
  let r = await read(page);
  console.log(`   ${name}`, JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [v.y, v.h, v.empty, v.scrolls]]))));
  const a = r[L(todo)];
  ok(a.h < 14 && !a.scrolls, `${name}: a short to-do given 14 rows is drawn ${a.h} rows tall, all of it showing`);
  for (const [id, p] of Object.entries(r)) ok(p.h === 0 || p.empty === null || Math.abs(p.empty) <= 2 || p.scrolls, `${name}: ${id}'s card fills its box (${p.empty} px left)`);
  ok(r[L(under)].y === a.h, `${name}: the panel below moved up to it (row ${r[L(under)].y})`);
  ok(r[L(far)].y - (r[L(under)].y + r[L(under)].h) === 3, `${name}: the gap of 3 rows left on purpose stays`);
  ok(JSON.stringify(await saved()) === JSON.stringify(cells), `${name}: the saved places are as they were`);
  await page.screenshot({ path: `${OUT}/panel-fit-${name}.png`, fullPage: false });

  // More to show: by default it grows past its 14 rows to show everything, pushing the panel below down (D84).
  const extra = [];
  for (let i = 0; i < 24; i++) extra.push((await add(`More ${i}`)).id);
  await page.reload();
  await go();
  r = await read(page);
  ok(r[L(todo)].h > 14 && !r[L(todo)].scrolls, `${name}: with 26 to-dos it grows to ${r[L(todo)].h} rows, no scroll bar`);
  ok(r[L(under)].y === r[L(todo)].h, `${name}: the panel below moves down under it (row ${r[L(under)].y})`);
  // Set to keep its height: up to 14 rows, and then it scrolls.
  await api.put('/layout/today/grid', { ...want, panels: { [L(todo)]: { grow: false } } });
  await page.reload();
  await go();
  r = await read(page);
  ok(r[L(todo)].h === 14 && r[L(todo)].scrolls, `${name}: kept to its height, it takes its 14 rows and scrolls (${r[L(todo)].h})`);
  ok(r[L(under)].y === 14, `${name}: the panel below is back where it was put`);
  await api.put('/layout/today/grid', want);
  for (const id of extra) await api.call('DELETE', `/todos/${id}`);
  await page.reload();
  await page.waitForTimeout(500);
  await go();

  // Arrange: move the note's width with no change of height: the heights given stay.
  const edge = async (id) => {
    await page.$eval(`.fr-item[data-panel="${id}"]`, (e) => scrollBy(0, e.getBoundingClientRect().top - 250));
    await page.waitForTimeout(250);
    const b = await page.locator(`.fr-item[data-panel="${id}"]`).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + 5);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.waitForSelector('.fr-arranging');
    await page.waitForTimeout(250);
  };
  const pull = async (id, side, dx, dy) => {
    const g = await page.locator(`.fr-item[data-panel="${id}"] .fr-${side}`).boundingBox();
    const [x, y] = [g.x + g.width / 2, g.y + g.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(500);
  };
  await edge(L(todo));
  const col = (await page.locator('.fr-board').boundingBox()).width / (phone ? 4 : 12);
  await pull(L(todo), 'right', -col, 0);
  let s = await saved();
  ok(s[L(todo)].w === half - 1 && s[L(todo)].h === 14 && s[L(under)].y === 14 && s[L(far)].y === 25, `${name}: made narrower, it keeps its 14 rows, and the panels below their places`);
  // Dragging the bottom up gives it a new height; down past its content only raises the most it takes.
  const h0 = (await read(page))[L(todo)].h;
  await pull(L(todo), 'bottom', 0, 3 * ROW);
  s = await saved();
  ok(s[L(todo)].h === h0 + 3, `${name}: dragging its bottom sets the most it takes (${s[L(todo)].h} rows)`);
  ok((await api.get('/layout/today')).grid.panels?.[L(todo)]?.grow === false, `${name}: given a height by hand, it keeps that height instead of growing`);
  r = await read(page);
  ok(r[L(todo)].h === h0 && r[L(under)].y === h0, `${name}: let go, it fits its content again (${r[L(todo)].h} rows)`);
  await pull(L(todo), 'bottom', 0, -2 * ROW);
  s = await saved();
  r = await read(page);
  ok(s[L(todo)].h === h0 - 2 && r[L(todo)].h === h0 - 2, `${name}: made shorter than its content, it stays so (${r[L(todo)].h} rows)`);
  await page.keyboard.press('Escape');

  // The note: one line is short; a long one grows to show it all, or, kept to its height, fills its 12 rows.
  const n0 = (await read(page))[L(note)].h;
  ok(n0 < 12, `${name}: a one-line note is ${n0} rows`);
  await api.put(`/notes/of/list/${note.id}`, { body: Array.from({ length: 60 }, (_, i) => `Line ${i}`).join('\n\n') });
  await page.reload();
  await go();
  r = await read(page);
  ok(r[L(note)].h > 12 && !r[L(note)].scrolls, `${name}: a long note grows to ${r[L(note)].h} rows, no scroll bar`);
  const g = (await api.get('/layout/today')).grid;
  await api.put('/layout/today/grid', { ...g, panels: { ...g.panels, [L(note)]: { grow: false } } });
  await page.reload();
  await go();
  r = await read(page);
  ok(r[L(note)].h === 12 && r[L(note)].scrolls, `${name}: kept to its height, a long note takes its 12 rows and scrolls (${r[L(note)].h})`);
  if (!phone) await settings(page, name);
  await api.put(`/notes/of/list/${note.id}`, { body: 'One line' });
  await ctx.close();
}

/** ⚙ Panel settings on a computer (D84): the height choice, a new name, and the list's own settings. */
async function settings(page, name) {
  const item = page.locator(`.fr-item[data-panel="${L(todo)}"]`);
  await item.hover();
  await item.locator('.fr-gear').click();
  await page.waitForSelector('dialog[open].panel-settings');
  ok(await page.locator('dialog[open] .panel-own-settings .swatches').isVisible(), `${name}: ⚙ shows the list's own settings (its colour)`);
  ok(!(await item.locator('.list-gear').count()), `${name}: the list has no second ⚙ of its own on the panel`);
  await page.locator('dialog[open] label:has-text("Grow to fit") input').check();
  await page.waitForTimeout(300);
  ok((await api.get('/layout/today')).grid.panels?.[L(todo)]?.grow === undefined, `${name}: Grow to fit saved`);
  await page.fill('dialog[open] input[type=text]', 'Renamed list');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  ok((await api.get('/layout/today')).grid.panels?.[L(todo)]?.title === 'Renamed list', `${name}: the new name saved`);
  await page.locator('dialog[open] button:has-text("Done")').click();
  await page.waitForTimeout(300);
  ok((await item.locator('h2').innerText()).includes('Renamed list'), `${name}: the panel shows its new name`);
  await page.screenshot({ path: `${OUT}/panel-settings-${name}.png`, fullPage: false });
  await item.hover();
  await item.locator('.fr-gear').click();
  await page.locator('dialog[open] button:has-text("Use its own name")').click();
  await page.locator('dialog[open] button:has-text("Done")').click();
  await page.waitForTimeout(300);
  ok((await item.locator('h2').innerText()).includes('Fit to-do'), `${name}: its own name is back`);
}

/** Folding a habit group in the Today list: it shrinks at once and grows back. */
async function folding() {
  const habits = (await api.get('/habits')).slice(0, 1);
  const cat = await api.post('/categories', { label: 'Fit group', color: 'blue' });
  await api.call('PATCH', `/habits/${habits[0].id}`, { category_id: cat.id });
  await api.put('/layout/today/grid', { items: {}, removed: [], cells: { 'today-list': { x: 0, y: 0, w: 6, h: 20 }, [L(under)]: { x: 0, y: 20, w: 6, h: 6 } } });
  const { page, ctx } = await open(browser, { width: 1280, height: 900 }, errors, { name: 'fold', reducedMotion: 'reduce' });
  await page.goto(`${B}/#/today`);
  await page.waitForSelector('.today-list .hs-chip');
  await page.waitForTimeout(1800);
  const before = await read(page);
  await page.locator('.today-list button:has-text("Fit group"), .today-list summary:has-text("Fit group")').first().click();
  await page.waitForTimeout(500);
  const after = await read(page);
  ok(after['today-list'].h < before['today-list'].h && Math.abs(after['today-list'].empty) <= 2, `fold: folding a habit group shrinks the Today list (${before['today-list'].h} → ${after['today-list'].h} rows)`);
  ok(after[L(under)].y === after['today-list'].h, 'fold: and the panel below moves up');
  await page.locator('.today-list button:has-text("Fit group"), .today-list summary:has-text("Fit group")').first().click();
  await page.waitForTimeout(500);
  ok((await read(page))['today-list'].h === before['today-list'].h, 'fold: opening it again gives the room back');
  await ctx.close();
  await api.call('PATCH', `/habits/${habits[0].id}`, { category_id: null });
  await api.call('DELETE', `/categories/${cat.id}`);
}

try {
  for (const theme of ['light', 'eink']) for (const width of [1280, 390]) await check(theme, width);
  await folding();
} finally {
  await api.call('DELETE', '/layout/today/grid').catch(() => {});
  for (const id of made) await api.call('DELETE', `/lists/${id}`).catch(() => {});
  await browser.close();
}
if (errors.length) throw new Error(`console errors:\n${errors.join('\n')}`);
console.log('all panel fit checks passed');
