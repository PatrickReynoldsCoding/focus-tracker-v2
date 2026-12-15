// Browser check for Today's habit menu (D81) and "Keep reminding me after a missed day" (D80): a right
// click (a long press on a phone) on a habit in the Today list's strip opens a menu with Log a session,
// Not today and Settings, and logs nothing by itself; Not today in it puts the habit off; Settings
// opens the Habits tab's side panel at the window's right on a computer and the habit dialog on a
// phone. In the settings the switch shows only once a day is chosen and is saved. 1280 and 390 px,
// no console errors. Needs a seeded server (seed.mjs); puts Run back.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/today-habit-menu.mjs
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
/** Not fullPage: that shrinks the window for a moment, which closes menus. */
const shot = (page, name) => page.screenshot({ path: `${OUT}/today-habit-menu-${name}.png` });
const settle = (page, ms = 450) => page.waitForTimeout(ms);
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1280, height: 900 };

const features = await api.get('/features');
const was = (id) => features.find((f) => f.id === id)?.enabled;
const keep = ['desktop-pills', 'habits', 'today-panel'].map((id) => [id, was(id)]);
await api.put('/features/desktop-pills', { enabled: false });
for (const id of ['habits', 'today-panel', 'movable-panels', 'free-panels']) await api.put(`/features/${id}`, { enabled: true });

const run = (await api.get('/habits')).find((h) => h.name === 'Run');
async function reset() {
  await api.call('PATCH', `/habits/${run.id}`, { days: null, remind_missed: false });
  await api.post(`/habits/${run.id}/check`, { count: 0 });
  await api.post(`/habits/${run.id}/not-today`, { on: false });
}
const doneToday = async () => (await api.get('/habits/progress')).find((h) => h.id === run.id)?.done_today ?? 0;

const chip = (page) => page.locator('.today-list .hs-chip[title="Run"]').first();
const menu = (page) => page.locator('[role="menu"][aria-label="Run"]');
async function today(page) {
  await page.goto(`${B}/#/today`);
  await page.waitForSelector('.today-list');
  await settle(page, 700);
}

async function check(viewport, name) {
  await reset();
  const { page, ctx } = await open(browser, viewport, errors, { name });
  await today(page);
  const before = await doneToday();
  await chip(page).click({ button: 'right' });
  await menu(page).waitFor();
  const items = (await menu(page).locator('[role="menuitem"]').allTextContents()).map((t) => t.trim());
  ok(items.join('|') === 'Log a session|Not today|⚙Settings', `${name}: the menu has Log a session, Not today and Settings (${items.join(', ')})`);
  ok((await doneToday()) === before, `${name}: opening the menu logs nothing`);
  await shot(page, `${name}-menu`);
  // Holding a habit is for its menu: it never arranges the panels (D82).
  await page.keyboard.press('Escape');
  await settle(page);
  const at = await chip(page).boundingBox();
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  ok(!(await page.$('.fr-arranging')), `${name}: holding a habit does not arrange the panels`);
  await page.mouse.move(at.x + at.width / 2, at.y + 300, { steps: 3 }); // let go elsewhere: no tap
  await page.mouse.up();
  await chip(page).click({ button: 'right' });
  await menu(page).waitFor();

  await menu(page).locator('[role="menuitem"]:has-text("Not today")').click();
  await page.waitForFunction(() => document.querySelector('.today-list .hs-chip[title="Run"]')?.classList.contains('off'));
  ok(true, `${name}: Not today in the menu puts Run off`);
  await chip(page).click({ button: 'right' });
  ok((await menu(page).locator('[role="menuitem"]').first().textContent()).trim() === 'Back on today', `${name}: a put-off habit's menu offers Back on today`);
  await menu(page).locator('[role="menuitem"]:has-text("Back on today")').click();
  await page.waitForFunction(() => !document.querySelector('.today-list .hs-chip[title="Run"]')?.classList.contains('off'));

  await chip(page).click({ button: 'right' });
  await menu(page).locator('[role="menuitem"]:has-text("Settings")').click();
  const settings = viewport.width >= 900 ? page.locator('.habit-drawer aside.habit-panel:has(.habit-settings)') : page.locator('dialog[open]:has(.habit-settings)');
  await settings.waitFor();
  ok(true, `${name}: Settings opens the ${viewport.width >= 900 ? 'side panel' : 'habit dialog'}`);
  if (viewport.width >= 900) {
    const box = await settings.boundingBox();
    ok(box.x + box.width >= viewport.width - 16 && box.x > viewport.width / 2, `${name}: the side panel sits at the window's right`);
  }

  // The switch: only once a day is chosen; saved.
  const picker = settings.locator('.day-picker');
  await picker.scrollIntoViewIfNeeded();
  const remind = picker.locator('label:has-text("Keep reminding me after a missed day") input');
  ok((await remind.count()) === 0, `${name}: no reminding switch while the habit shows every day`);
  await picker.locator('.day-chips button[aria-label="Monday"]').click();
  await picker.locator('.day-chips button[aria-label="Wednesday"]').click();
  await remind.check();
  await shot(page, `${name}-settings`);
  await settings.locator('.habit-settings button.primary:has-text("Save")').click();
  const saved = async () => (await api.get(`/habits/${run.id}`)).remind_missed;
  const end = Date.now() + 6000;
  while (!(await saved()) && Date.now() < end) await settle(page, 200);
  ok(!!(await saved()), `${name}: the switch is saved`);
  await ctx.close();
}

try {
  await check(DESK, 'desk');
  await check(PHONE, 'phone');
} finally {
  await reset();
  for (const [id, on] of keep) if (on !== undefined) await api.put(`/features/${id}`, { enabled: on });
  await browser.close();
}
ok(errors.length === 0, `no console errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
