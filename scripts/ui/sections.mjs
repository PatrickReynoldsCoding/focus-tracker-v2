// Browser check for sections and project pills (D92, flags desktop-sections and project-pills): on a
// computer Today and a project's page as sections: folding (kept after a reload), a panel dragged into
// another section and Undo, a section dragged above another, + New section, Edit's new name, Delete
// keeping the panels, Everything else, a panel removed and brought back; a project's own sections; layouts to pick from (D93); the
// same pills on a phone; no sideways scroll; light and E-ink; the flags off give the old pages.
// Needs a seeded server; it puts the pills, layouts and flags back.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/sections.mjs [light|eink|phone|layouts|off ...]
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
const flags = async (sections, project) => {
  await api.put('/features/desktop-sections', { enabled: sections });
  await api.put('/features/project-pills', { enabled: project });
};
const project = (await api.get('/projects')).find((p) => p.name === 'Focus Tracker v2');
const other = (await api.get('/projects')).find((p) => p.id !== project.id);
const reset = async () => {
  await flags(true, true);
  await api.post('/layout/project/use', { project: project.id, layout: 'standard' });
  for (const l of (await api.get('/layout/project')).layouts) await api.call('DELETE', `/layout/project/layouts/${l.id}`);
  for (const page of ['today', 'project']) {
    const l = await api.get(`/layout/${page}`);
    await api.call('DELETE', `/layout/${page}/pills`);
    await api.call('DELETE', `/layout/${page}/grid`);
    for (const id of Object.keys(l.grids)) await api.call('DELETE', `/layout/${page}/grids/${id}`);
  }
};
await reset();
await api.put('/features/stickies', { enabled: false });
const list = (await api.post('/lists', { name: 'Sections check', kind: 'list', project_id: project.id })).id;

const names = (page) => page.$$eval('.sec', (els) => els.map((e) => e.getAttribute('aria-label')));
const inside = (page, name) => page.$$eval(`.sec[aria-label="${name}"] .fr-item`, (els) => els.map((e) => e.dataset.panel));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = (page, name) => page.screenshot({ path: `${OUT}/sections-${name}.png`, fullPage: true });
const go = async (page, hash, sel = '.sec .fr-item:not(.fr-empty)') => {
  await page.goto(`${B}/#${hash}`);
  await page.reload();
  await page.waitForSelector(sel);
  await page.waitForTimeout(1300);
};
/** Hold a panel's top edge, then carry it onto a section's heading or board. */
async function carry(page, panel, to, dy = 60) {
  const el = page.locator(`.fr-item[data-panel="${panel}"]`).first();
  await el.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(250);
  const a = await el.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 5);
  await page.mouse.down();
  await page.waitForTimeout(650);
  // Follow the target: near the window's edge the page scrolls under the pointer.
  let took = false;
  for (let i = 0; i < 60; i++) {
    const b = await page.locator(`.sec[aria-label="${to}"]`).boundingBox();
    await page.mouse.move(a.x + a.width / 2, Math.max(20, Math.min(880, b.y + Math.min(dy, b.height / 2))) + (i % 2));
    await page.waitForTimeout(50);
    took = i > 3 && !!(await page.$(`.sec-drop[aria-label="${to}"]`));
    if (took) break;
  }
  await page.mouse.up();
  await page.waitForTimeout(700);
  return took;
}
const undo = async (page) => {
  await page.click('.toast button:has-text("Undo")');
  await page.waitForTimeout(900);
};

/** Choose in the page's Layout menu. */
async function pick(page, name) {
  await page.click('.secs-layout');
  await page.click(`[role=menuitem]:has-text("${name}")`);
  await page.waitForTimeout(900);
}

/** Layouts to pick from (D93): made on one project, picked on another, edited for both, renamed and deleted. */
async function layouts() {
  const { page, ctx } = await open(browser, { width: 1280, height: 900 }, errors, { name: 'layouts' });
  const button = () => page.textContent('.secs-layout');
  await go(page, `/p/${project.id}`);
  ok((await button()).includes('Standard'), 'layouts: a project starts on Standard');
  await pick(page, 'New layout');
  await page.fill('dialog input', 'Writing');
  await page.click('dialog label:has-text("Notes first")');
  await page.screenshot({ path: `${OUT}/sections-layout-new.png` });
  await page.click('dialog button:has-text("Make layout")');
  await page.waitForTimeout(1200);
  ok((await button()).includes('Writing') && (await names(page))[0] === 'Notes', 'layouts: a new one, notes first, is used at once');
  await go(page, `/p/${other.id}`);
  ok((await names(page))[0] === 'Work', 'layouts: another project is still on Standard');
  await page.click('.secs-layout');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/sections-layout-menu.png` });
  await page.keyboard.press('Escape');
  await pick(page, 'Writing');
  ok((await names(page))[0] === 'Notes', 'layouts: until it picks the new one');
  await page.hover('.sec[aria-label="Notes"] .sec-head');
  await page.click('[aria-label="Edit Notes"]');
  await page.fill('dialog input', 'Draft');
  await page.click('dialog button:has-text("Save")');
  await page.waitForTimeout(500);
  await go(page, `/p/${project.id}`);
  ok((await names(page))[0] === 'Draft', 'layouts: a change shows on both');
  await pick(page, 'Rename or delete');
  await page.click('[aria-label="Rename Writing"]');
  await page.locator('dialog[open]').last().locator('input').fill('Essays');
  await page.locator('dialog[open]').last().locator('button:has-text("Save")').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/sections-layout-settings.png` });
  await page.click('[aria-label="Delete Essays"]');
  await page.waitForTimeout(900);
  ok((await button()).includes('Standard') && (await names(page))[0] === 'Work', 'layouts: deleted, its project is on Standard');
  await page.click('.pl-notice button');
  await page.waitForTimeout(1200);
  ok((await button()).includes('Essays') && (await names(page))[0] === 'Draft', 'layouts: Undo brings it back, renamed');
  await ctx.close();
}

async function computer(theme) {
  const n = `computer ${theme}`;
  const { page, ctx } = await open(browser, { width: 1280, height: 900 }, errors, { name: n, init: theme === 'eink' ? () => localStorage.setItem('ft.theme', 'eink') : undefined });
  await go(page, '/today');
  const today = await names(page);
  ok(today[0] === 'Today' && today.includes('Notes'), `${n}: Today is sections (${today.join(', ')})`);
  ok(!(await page.$('.pl-pill')), `${n}: no row of pills`);
  ok((await sideways(page)) <= 0, `${n}: no sideways scroll on Today`);
  await shot(page, `today-${theme}`);

  await page.click('.sec[aria-label="Notes"] .sec-fold');
  ok((await inside(page, 'Notes')).length === 0, `${n}: a folded section draws nothing`);
  await page.reload();
  await page.waitForSelector('.sec .fr-item');
  ok(!!(await page.$('.sec-shut[aria-label="Notes"]')), `${n}: it stays folded after a reload`);
  await page.click('text=Fold all');
  ok((await page.$$('.sec-shut')).length === today.length, `${n}: Fold all`);
  await page.click('text=Open all');
  await page.waitForTimeout(600);

  await go(page, `/p/${project.id}`);
  ok((await names(page)).slice(0, 3).join() === 'Work,Notes,Files', `${n}: a project's page is sections`);
  ok((await inside(page, 'Work')).includes(`list-${list}`), `${n}: its linked list is in Work`);
  ok((await sideways(page)) <= 0, `${n}: no sideways scroll on the project`);
  await shot(page, `project-${theme}`);

  // A panel to another section, and back with one Undo.
  ok(await carry(page, 'notes', 'Files'), `${n}: a section lights up under a carried panel`);
  ok((await inside(page, 'Files')).includes('notes') && !(await inside(page, 'Notes')).includes('notes'), `${n}: the panel moved to Files`);
  ok((await api.get('/layout/project')).pills.find((p) => p.id === 'files').panels.includes('notes'), `${n}: and is saved in that pill`);
  const boxes = await page.$$eval('.sec[aria-label="Files"] .fr-item', (els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]).filter((r) => r[3] > r[1] + 1));
  ok(!boxes.some((a, i) => boxes.some((b, j) => i < j && a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1)), `${n}: nothing overlaps there`);
  await undo(page);
  ok((await inside(page, 'Notes')).includes('notes'), `${n}: Undo puts it back`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  ok(!(await page.$('.fr-arranging')), `${n}: Esc finishes arranging in every section`);

  // The order of the sections.
  await page.evaluate(() => scrollTo(0, 0));
  await page.click('text=Fold all');
  await page.hover('.sec[aria-label="Files"] .sec-head');
  const grip = await page.locator('.sec[aria-label="Files"] .sec-grip').boundingBox();
  const work = await page.locator('.sec[aria-label="Work"]').boundingBox();
  await page.mouse.move(grip.x + 20, grip.y + 12);
  await page.mouse.down();
  await page.mouse.move(grip.x, work.y + 4, { steps: 6 });
  ok(!!(await page.$('.sec-before[aria-label="Work"]')), `${n}: a line shows where the section goes`);
  await page.mouse.up();
  await page.waitForTimeout(500);
  ok((await names(page))[0] === 'Files', `${n}: Files is first`);
  await page.hover('.sec[aria-label="Files"] .sec-head');
  await page.click('[aria-label="More for Files"]');
  await page.click('text=Move down');
  await page.waitForTimeout(400);
  ok((await names(page)).slice(0, 2).join() === 'Work,Files', `${n}: Move down in the ⋯ menu`);

  // Making, renaming, removing.
  await page.click('.sec-new');
  await page.fill('dialog input', 'Mine');
  await page.click('dialog button:has-text("Add section")');
  await page.waitForTimeout(500);
  ok((await names(page)).includes('Mine') && !!(await page.$('.sec[aria-label="Mine"] .sec-empty')), `${n}: a new empty section`);
  await page.click('text=Fold all'); // the new one is open, the others folded
  await page.click('text=Open all');
  await page.waitForTimeout(900);
  ok(await carry(page, 'resources', 'Mine', 20), `${n}: an empty section takes a panel`);
  ok((await inside(page, 'Mine')).join() === 'resources', `${n}: it is in it`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  await page.hover('.sec[aria-label="Mine"] .sec-head');
  await page.click('[aria-label="Edit Mine"]');
  await page.fill('dialog input', 'Ours');
  await page.click('dialog button:has-text("Save")');
  await page.waitForTimeout(400);
  ok((await names(page)).includes('Ours'), `${n}: renamed`);
  await page.hover('.sec[aria-label="Ours"] .sec-head');
  await page.click('[aria-label="More for Ours"]');
  await page.click('text=Delete section');
  await page.waitForTimeout(900);
  ok((await names(page)).at(-1) === 'Everything else' && (await inside(page, 'Everything else')).includes('resources'), `${n}: its panel is in Everything else`);
  await shot(page, `rest-${theme}`);

  // Removed from the page, and brought back into a section.
  await page.locator('.fr-item[data-panel="notes"]').hover();
  await page.click('.fr-item[data-panel="notes"] > .fr-gear');
  await page.click('dialog button:has-text("Remove from the page")');
  await page.waitForTimeout(900);
  ok(!(await page.$('.fr-item[data-panel="notes"]')), `${n}: a removed panel is gone, not in Everything else`);
  await page.hover('.sec[aria-label="Files"] .sec-head');
  await page.click('[aria-label="Add a panel to Files"]');
  await page.waitForSelector('dialog[open]');
  await page.locator('dialog li', { hasText: 'Notes' }).first().locator('button').first().click();
  await page.waitForTimeout(1200);
  ok((await inside(page, 'Files')).includes('notes'), `${n}: + Panel brings it back in Files`);
  await page.keyboard.press('Escape');

  // One project's own.
  await pick(page, 'Only this project');
  ok((await page.textContent('.secs-layout')).includes('Only this project'), `${n}: the project has its own sections`);
  await page.hover('.sec[aria-label="Files"] .sec-head');
  await page.click('[aria-label="Edit Files"]');
  await page.fill('dialog input', 'Only here');
  await page.click('dialog button:has-text("Save")');
  await page.waitForTimeout(500);
  await go(page, `/p/${other.id}`);
  ok(!(await names(page)).includes('Only here'), `${n}: another project keeps the shared ones`);
  await go(page, `/p/${project.id}`);
  ok((await names(page)).includes('Only here'), `${n}: this one has its own after a reload`);
  await pick(page, 'Standard');
  ok((await names(page)).includes('Files'), `${n}: and goes back to the shared ones`);
  await ctx.close();
}

async function phone() {
  const { page, ctx } = await open(browser, { width: 390, height: 844 }, errors, { name: 'phone', touch: true });
  await go(page, `/p/${project.id}`, '.pl-pill');
  const pills = await page.$$eval('.pl-pill', (els) => els.map((e) => e.textContent.trim()));
  ok(pills.join() === '🎯Work,📚Notes,📎Files,More,All', `phone: a project's pills (${pills.join(', ')})`);
  ok(!!(await page.$('.fr-item[data-panel="board"]')) && !(await page.$('.sec')), 'phone: the first pill has the board, no sections');
  ok((await sideways(page)) <= 0, 'phone: no sideways scroll');
  await shot(page, 'phone-project');
  await page.click('.pl-pill:has-text("Notes")');
  await page.waitForTimeout(600);
  ok(!!(await page.$('.fr-item[data-panel="notes"]')) && !(await page.$('.fr-item[data-panel="board"]')), 'phone: Notes shows the notes');
  await page.click('.pl-gear');
  await page.click('dialog [role=radio]:has-text("Only this project")');
  await page.waitForTimeout(800);
  ok((await api.get('/layout/project')).own.includes(project.id), 'phone: the settings give the project its own pills');
  await shot(page, 'phone-settings');
  await ctx.close();
}

/** The parts, each on its own; run them side by side against servers of their own. */
const parts = {
  light: () => computer('light'),
  eink: () => computer('eink'),
  phone,
  layouts,
  off: async () => {
    await flags(false, false);
    const { page, ctx } = await open(browser, { width: 1280, height: 900 }, errors, { name: 'off' });
    await go(page, `/p/${project.id}`, '.fr-item[data-panel="board"]');
    ok(!(await page.$('.sec, .pl-pill')) && (await page.$$('.fr-board')).length === 1, 'flags off: a project is one page of panels');
    await ctx.close();
  },
};
const chosen = process.argv.slice(2);
try {
  for (const name of chosen.length ? chosen : Object.keys(parts)) {
    await reset();
    await parts[name]();
  }
  ok(!errors.length, `no console errors ${errors.join('\n')}`);
} finally {
  await reset();
  await api.call('DELETE', `/lists/${list}`);
  await api.put('/features/stickies', { enabled: true });
  await flags(false, false);
  await browser.close();
}
