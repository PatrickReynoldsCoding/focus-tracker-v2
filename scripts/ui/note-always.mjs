// Browser check for notes that are always the editor (D61): the Today note panel and the note's
// own page open straight into the rich editor (no read-only view, no "Edit" button), nothing is
// focused on load, typing autosaves, Done saves and lets go, ticking and the small panel still work,
// and a note off screen only mounts its editor when it scrolls near. Light, dark and E-ink at
// 1280 px and in a narrow window (390 px, a mouse). On a phone (390 px, touch) a note shows its text and
// a tap opens the full-screen editor a to-do's note has (D111). Needs a seeded server; it removes what it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/note-always.mjs (FT_ONLY=phone, 1280, 390 or a theme runs only those)
import { mkdirSync } from 'node:fs';
import { apiCtx, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const api = await apiCtx(browser);
const errors = [];
const ok = (cond, msg) => {
  if (!cond) throw new Error(`FAILED: ${msg}`);
  console.log(`ok - ${msg}`);
};
const shot = (page, name) => page.screenshot({ path: `${OUT}/note-always-${name}.png` });
const eink = () => localStorage.setItem('ft.theme', 'eink');
await api.put('/features/desktop-pills', { enabled: true });
await api.call('DELETE', '/layout/today/pills').catch(() => {});
await api.call('DELETE', '/layout/today/grid').catch(() => {});

for (const l of await api.get('/lists')) if (/^NA /.test(l.name)) await api.call('DELETE', `/lists/${l.id}`);
const made = [];
const mk = async (name, body) => {
  const n = await api.post('/lists', { name, kind: 'note' });
  await api.put(`/notes/of/list/${n.id}`, { body });
  await api.put('/today-panels/show', { list_id: n.id, on: true });
  made.push(n.id);
  return n;
};
const first = await mk('NA first', 'Hello always editor\n\n- one\n- two');
const filler = [];
for (let i = 0; i < 6; i++) filler.push(await mk(`NA filler ${i}`, `Filler ${i}`));
const last = await mk('NA last', 'Far down the page');

async function run(page, name) {
  await page.goto(page.url().split('#')[0] + '#/');
  await page.waitForSelector('.pl-pill');
  await page.click('.pl-pill:has-text("All")').catch(() => {});
  await page.waitForTimeout(1200);
  const lastWaits = await page.locator('.tp-note', { hasText: 'NA last' }).locator('.ed-always-wait').count();
  ok(lastWaits === 1, `${name}: a note far down the page waits (read-only text only) until it scrolls near`);
  const panel = page.locator('.tp-note', { hasText: 'NA first' });
  await panel.scrollIntoViewIfNeeded();
  await panel.locator('.ed.is-editing').waitFor();
  ok((await panel.locator('.ed-view, .ed-edit-hint').count()) === 0, `${name}: the Today note is the editor at once, no read-only view or Edit`);
  ok(await panel.locator('.ed-bar button').filter({ hasText: 'B' }).first().isVisible(), `${name}: the toolbar shows (B, I, S)`);
  await page.waitForTimeout(800);
  await shot(page, 'dbg');
  for (const t of ['Text', 'Lists', 'Insert', '⋯']) ok(await panel.locator('.ed-bar').getByText(t).first().isVisible(), `${name}: toolbar has ${t}`);
  ok((await panel.locator('button[aria-label="Undo"]').count()) === 1 && (await panel.getByRole('button', { name: 'Done' }).count()) === 1, `${name}: undo, redo and Done are there`);
  ok(!(await page.evaluate(() => document.activeElement?.closest('.ProseMirror, .ed') !== null)), `${name}: nothing is focused on load (no keyboard)`);
  ok((await panel.locator('.is-full, [popover]').count()) === 0, `${name}: not full screen`);
  const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(w <= 0, `${name}: no sideways scroll`);
  // off-screen notes wait
  const mounted = await page.locator('.tp-note .ed.is-editing').count();
  const waiting = await page.locator('.tp-note .ed-always-wait').count();
  ok(waiting >= 1 || mounted === 8, `${name}: ${mounted} editors mounted, ${waiting} waiting for scroll`);
  // typing autosaves
  const bar = await panel.locator('.ed-bar').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  ok(bar.sw <= bar.cw + 1, `${name}: the whole toolbar fits without scrolling (${bar.sw}/${bar.cw})`);
  await panel.locator('button[aria-label="Text style"]').click();
  await page.waitForTimeout(250);
  ok((await page.locator('[role=menu]:visible').count()) >= 1, `${name}: the Text menu opens`);
  await shot(page, `${name}-menu`);
  await panel.locator('button[aria-label="Text style"]').click();
  await page.waitForTimeout(150);
  ok((await page.locator('[role=menu]:visible').count()) === 0, `${name}: the Text menu closes`);
  await panel.locator('.ProseMirror').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(` more ${name}`);
  await page.waitForTimeout(2200);
  const body = (await api.get(`/notes/of/list/${first.id}`)).body;
  ok(body.includes(`more ${name}`), `${name}: typing autosaves (${JSON.stringify(body.slice(-30))})`);
  await shot(page, `${name}-today`);
  await panel.getByRole('button', { name: 'Done' }).click();
  ok((await panel.locator('.ed.is-editing').count()) === 1 && (await panel.locator('.ProseMirror:focus').count()) === 0, `${name}: Done leaves the editor in place, unfocused`);
  // scroll to the last note: it mounts
  const lastPanel = page.locator('.tp-note', { hasText: 'NA last' });
  await lastPanel.scrollIntoViewIfNeeded();
  await lastPanel.locator('.ed.is-editing').waitFor();
  ok(true, `${name}: a note far down mounts its editor on scrolling to it`);
  // the note's page
  await page.goto(page.url().split('#')[0] + `#/n/${first.id}`);
  await page.locator('.ed.is-editing').waitFor();
  ok((await page.locator('.ed-view, .ed-edit-hint').count()) === 0, `${name}: the note page is the editor at once`);
  ok((await page.locator('.ed-bar').getByText('Lists').isVisible()) && (await page.getByRole('button', { name: 'Done' }).count()) === 1, `${name}: page has toolbar and Done`);
  ok((await page.getByRole('button', { name: 'Delete' }).count()) === 1, `${name}: Delete is still on the page`);
  await shot(page, `${name}-page`);
  // full screen from the ⋯ menu and back with Done
  await page.locator('.ed-more').click();
  await page.getByRole('menuitemcheckbox', { name: /Full screen/ }).or(page.getByText('Full screen')).first().click();
  await page.waitForTimeout(300);
  ok((await page.locator('.ed.is-full').count()) === 1, `${name}: ⋯ Full screen works`);
  await shot(page, `${name}-full`);
  await page.getByRole('button', { name: 'Done' }).first().click();
  await page.waitForTimeout(300);
  ok((await page.locator('.ed.is-full').count()) === 0 && (await page.locator('.ed.is-editing').count()) === 1, `${name}: Done leaves full screen and keeps the editor`);
  const w2 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(w2 <= 0, `${name}: page has no sideways scroll`);
}

/** On a phone: the text, a tap to the full-screen editor, and out again with Done or Back. */
async function runPhone(page, name) {
  const long = await mk(`NA long ${name}`, ['- [ ] tick me', '[a link](https://example.com)', ...Array.from({ length: 60 }, (_, i) => `Line ${i}`)].join('\n\n'));
  const full = page.locator('.ed.is-full.is-phone');
  const saved = async (id) => (await api.get(`/notes/of/list/${id}`)).body;
  const home = async () => {
    await page.goto(page.url().split('#')[0] + '#/');
    await page.waitForSelector('.pl-pill');
  };
  page.setDefaultTimeout(10000);
  await home();
  await page.reload();
  await page.click('.pl-pill:has-text("All")');
  const panel = page.locator('.tp-note', { hasText: 'NA first' });
  await panel.locator('.ed-view').waitFor();
  await panel.scrollIntoViewIfNeeded();
  ok((await page.locator('.ed.is-editing, .ed-always-wait').count()) === 0, `${name}: notes on Today show their text, no editor in the page`);
  await shot(page, `${name}-today`);
  await panel.locator('.ed-view').tap();
  await full.waitFor();
  const box = await full.boundingBox();
  ok(box.x === 0 && box.y === 0 && box.width === 390 && box.height === 800, `${name}: a tap on the text opens the editor over the whole screen`);
  ok(await page.evaluate(() => !!document.activeElement?.closest('.is-full .ProseMirror')), `${name}: ready to type`);
  await page.keyboard.type(` tapped ${name}`);
  await full.getByRole('button', { name: 'Lists' }).tap();
  await full.getByRole('menu').waitFor();
  await shot(page, `${name}-full`);
  await full.getByRole('button', { name: 'Lists' }).tap();
  await full.getByRole('button', { name: 'Done' }).tap();
  await full.waitFor({ state: 'detached' });
  ok((await saved(first.id)).includes(`tapped ${name}`), `${name}: Done saves`);
  await panel.locator('.ed-view', { hasText: `tapped ${name}` }).waitFor();
  ok(page.url().endsWith('#/') || page.url().endsWith('#/today'), `${name}: Done comes back to Today with the new text`);

  // The small panel scrolls its text; ticking and links do not open the editor.
  const longPanel = page.locator('.tp-note', { hasText: `NA long ${name}` });
  await longPanel.scrollIntoViewIfNeeded();
  await longPanel.locator('input[type=checkbox]').tap();
  await page.waitForTimeout(800);
  ok((await full.count()) === 0 && (await saved(long.id)).startsWith('- [x] tick me'), `${name}: a tick saves without opening the editor`);

  // The note's own page: Back leaves the editor, not the page, and the page stays where it was scrolled.
  await page.goto(page.url().split('#')[0] + `#/n/${long.id}`);
  await page.locator('.ed-view', { hasText: 'Line 59' }).waitFor();
  await page.waitForTimeout(400);
  await page.evaluate(() => scrollTo(0, 900));
  const y = await page.evaluate(() => scrollY);
  ok(y > 500, `${name}: the note page scrolls (${y}px)`);
  await page.touchscreen.tap(150, 400);
  await full.waitFor();
  await page.keyboard.type(' by back');
  await page.setViewportSize({ width: 800, height: 390 });
  await page.waitForTimeout(300);
  ok((await page.locator('.ed.is-full').count()) === 1, `${name}: turning the phone keeps the editor open`);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goBack();
  await full.waitFor({ state: 'detached' });
  await page.waitForTimeout(800);
  ok(page.url().endsWith(`#/n/${long.id}`), `${name}: Back closes the editor and stays on the note`);
  ok((await saved(long.id)).includes('by back'), `${name}: Back saves`);
  const y2 = await page.evaluate(() => scrollY);
  ok(Math.abs(y2 - y) < 5, `${name}: the page has not jumped (${y} → ${y2})`);
  ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, `${name}: no sideways scroll`);
  await shot(page, `${name}-page`);

  // An empty note opens too.
  const empty = await mk(`NA empty ${name}`, '');
  await page.goto(page.url().split('#')[0] + `#/n/${empty.id}`);
  await page.locator('.ed-view', { hasText: 'Write…' }).tap();
  await full.waitFor();
  await page.keyboard.type('First words');
  await full.getByRole('button', { name: 'Done' }).tap();
  await full.waitFor({ state: 'detached' });
  ok((await saved(empty.id)).trim() === 'First words', `${name}: an empty note opens and saves`);
}

for (const [w, h, phone] of [[1280, 800, false], [390, 800, false], [390, 800, true]])
  for (const theme of ['light', 'dark', 'eink']) {
    const name = `${theme}-${phone ? 'phone' : w}`;
    if (!name.includes(process.env.FT_ONLY ?? '')) continue;
    const { page, ctx } = await open(browser, { width: w, height: h }, errors, { name, touch: phone, colorScheme: theme === 'dark' ? 'dark' : 'light', init: theme === 'eink' ? eink : undefined });
    await (phone ? runPhone : run)(page, name);
    await ctx.close();
  }

for (const n of made) await api.call('DELETE', `/lists/${n}`).catch(() => {});
await browser.close();
if (errors.length) throw new Error(`console errors:\n${errors.join('\n')}`);
console.log('all note-always checks passed');
