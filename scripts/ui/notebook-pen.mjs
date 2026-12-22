// Browser check for the pen in notebooks (D95): a stylus's line follows its pressure and is kept
// after a reload; the highlighter's does not; a palm that lands first is taken back; touches while
// the pen writes do nothing (no ink, no page turned, the stroke goes on); fingers stop drawing once
// a pen has drawn, still move a sticky note with two fingers, and draw again with the finger button;
// a device without a pen has no button and its fingers draw. 1280 px and 390 px, light and E-ink.
// The pen and fingers are Chrome's own simulated input (CDP), not a real stylus.
// Needs a seeded server; it removes the notebook it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-pen.mjs  (FT_ONLY=light-1280 runs one)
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
const book = await api.post('/notebooks', { name: 'Pen check' });
const pages = [];
for (let i = 0; i < 3; i++) pages.push(await api.post(`/notebooks/${book.id}/pages`, { type: 'note' }));

async function check(name, viewport, theme) {
  const { page, ctx } = await open(browser, viewport, errors, { name, touch: true, init: theme && `localStorage.setItem('ft.theme', '${theme}')` });
  const cdp = await ctx.newCDPSession(page);
  const goTo = async () => {
    await page.goto(`${B}/#/nb/${book.id}/1`);
    await page.reload();
    await page.waitForSelector('.nb-tray');
    await page.waitForTimeout(2000);
  };
  await goTo();
  const tool = (label) => page.locator(`.nb-tray button[aria-label^="${label}"]`).click();
  const pen = (type, x, y, force = 0) => cdp.send('Input.dispatchMouseEvent', { type, x, y, force, pointerType: 'pen', button: type === 'mouseMoved' && !force ? 'none' : 'left', buttons: force ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const strokes = () => page.$$eval('.nb-over .nb-ink:not(.nb-live) path', (ps) => ps.map((p) => ({ cls: p.getAttribute('class'), d: p.getAttribute('d'), h: p.getBBox().height })));
  const live = () => page.locator('.nb-over .nb-live path').count();
  const settle = () => page.waitForTimeout(120);
  const penGone = () => page.waitForTimeout(1300);
  const address = () => page.evaluate(() => location.hash);
  const box = await page.locator('.nb-over .nb-pane[data-key]').last().boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  const penLine = async (fy, force) => {
    await pen('mouseMoved', ...at(0.2, fy));
    await pen('mousePressed', ...at(0.2, fy), force(0));
    for (let i = 1; i <= 20; i++) await pen('mouseMoved', ...at(0.2 + i * 0.025, fy), force(i / 20));
    await pen('mouseReleased', ...at(0.7, fy));
    await settle();
  };
  const fingerLine = async (fy) => {
    await touch('touchStart', at(0.2, fy));
    for (let i = 1; i <= 10; i++) await touch('touchMove', at(0.2 + i * 0.04, fy));
    await touch('touchEnd');
    await settle();
  };

  ok((await page.locator('[aria-label="Draw with fingers too"]').count()) === 0, `${name}: no finger button before a pen is used`);
  await tool('Pen 1');
  await fingerLine(0.2);
  let s = await strokes();
  ok(s.length === 1 && s[0].cls === 'pen', `${name}: a finger draws, one width`);

  await penGone();
  await touch('touchStart', at(0.5, 0.6));
  await touch('touchMove', at(0.55, 0.6));
  ok((await live()) === 1, `${name}: a palm that lands first begins a stroke`);
  await pen('mouseMoved', ...at(0.2, 0.3));
  await settle();
  ok((await live()) === 0, `${name}: the pen coming near takes it back`);
  await penLine(0.3, (t) => 0.1 + 0.8 * t);
  await touch('touchEnd');
  await settle();
  s = await strokes();
  ok(s.length === 2 && s[1].cls === 'pen pressed', `${name}: the pen's line follows its pressure, and the palm left no ink`);
  await penLine(0.35, () => 0.1);
  await penLine(0.4, () => 0.95);
  s = await strokes();
  ok(s[3].h > s[2].h * 2.5, `${name}: a hard press is much wider than a light one (${s[2].h.toFixed(1)} and ${s[3].h.toFixed(1)})`);
  ok((await page.locator('[aria-label="Draw with fingers too"][aria-pressed="false"]').count()) === 1, `${name}: the finger button shows, off`);

  const was = await address();
  await pen('mouseMoved', ...at(0.2, 0.5));
  await pen('mousePressed', ...at(0.2, 0.5), 0.5);
  await pen('mouseMoved', ...at(0.3, 0.5), 0.5);
  await touch('touchStart', at(0.97, 0.6), at(0.6, 0.62));
  await pen('mouseMoved', ...at(0.4, 0.5), 0.5);
  await touch('touchMove', at(0.6, 0.6), at(0.5, 0.62));
  await pen('mouseMoved', ...at(0.5, 0.5), 0.5);
  await touch('touchEnd');
  await pen('mouseReleased', ...at(0.5, 0.5));
  await page.waitForTimeout(900);
  s = await strokes();
  ok(s.length === 5, `${name}: a palm while writing does not break the stroke or add ink`);
  ok((await address()) === was, `${name}: nor turn the page`);

  await penGone();
  // Down the page: a sideways finger turns it now (D97, checked in notebook-studio.mjs).
  await touch('touchStart', at(0.5, 0.6));
  for (let i = 1; i <= 10; i++) await touch('touchMove', at(0.5, 0.6 + i * 0.01));
  await touch('touchEnd');
  await settle();
  ok((await strokes()).length === 5, `${name}: fingers no longer draw`);
  await tool('Pen 2');
  await penLine(0.55, (t) => t);
  s = await strokes();
  ok(s.length === 6 && s[5].cls === 'hl', `${name}: the highlighter keeps one width`);
  await page.screenshot({ path: `${OUT}/notebook-pen-${name}.png` });

  await penGone();
  await tool('Eraser');
  await touch('touchStart', at(0.45, 0.3));
  await touch('touchEnd');
  ok((await strokes()).length === 6, `${name}: a finger does not rub out`);
  await tool('Draw with fingers too');
  await tool('Pen 1');
  await fingerLine(0.7);
  ok((await strokes()).length === 7, `${name}: with the finger button on, fingers draw again`);
  await touch('touchStart', at(0.3, 0.6));
  await touch('touchMove', at(0.35, 0.6));
  await penLine(0.8, () => 0.5);
  await touch('touchEnd');
  await settle();
  ok((await strokes()).length === 8, `${name}: and a palm is still taken back`);

  await penGone();
  await tool('Draw with fingers too');
  await tool('Sticky note');
  await page.waitForTimeout(900);
  await page.keyboard.press('Escape');
  const width = () => page.$eval('.nb-over .nb-sticky', (e) => Number(e.style.getPropertyValue('--w')));
  const w0 = await width();
  const n = await page.locator('.nb-over .nb-sticky').boundingBox();
  const [cx, cy] = [n.x + n.width / 2, n.y + n.height / 2];
  await touch('touchStart', [cx - 20, cy]);
  await touch('touchStart', [cx - 20, cy], [cx + 20, cy]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [cx - 20 - i * 4, cy], [cx + 20 + i * 4, cy]);
  await touch('touchEnd');
  await settle();
  ok((await width()) > w0 * 1.3, `${name}: two fingers still resize a sticky note`);

  await page.waitForTimeout(1800);
  const before = (await strokes()).map((x) => x.d);
  await goTo();
  ok(JSON.stringify((await strokes()).map((x) => x.d)) === JSON.stringify(before), `${name}: the same lines after a reload`);
  const tray = await page.locator('.nb-tray').boundingBox();
  ok(tray.x >= 0 && tray.x + tray.width <= viewport.width, `${name}: the tray fits the screen`);
  await ctx.close();
}

try {
  for (const [name, viewport, theme] of [['light-1280', { width: 1280, height: 800 }], ['light-390', { width: 390, height: 844 }], ['eink-1280', { width: 1280, height: 800 }, 'eink']]) {
    if (process.env.FT_ONLY && process.env.FT_ONLY !== name) continue;
    await check(name, viewport, theme);
    for (const p of pages) await api.call('DELETE', `/layers/note/${p.id ?? p.file?.id ?? p.page?.id}`);
  }
  ok(!errors.length, `no console errors ${errors.join('\n')}`);
} finally {
  await api.call('DELETE', `/folders/${book.id}`).catch((e) => console.log(e.message));
  await browser.close();
}
