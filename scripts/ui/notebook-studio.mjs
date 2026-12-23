// Browser check for the notebook's studio (D97): the book fills a 16:10 window with no ribbon; short
// flicks, slow drags and slanting swipes turn the page, also with a pen in hand, and a small nudge
// does not; three pens, the pen menu, palettes, the colour wheel on a hold, a saved palette; ＋ on
// every page with a paper and a drawing (a full spread, D99: one page, no crease, ink across the middle kept); All
// pages rearranges by dragging and moves pages to another notebook; pinch, Ctrl+wheel and the keys
// zoom, a zoomed page pans and takes ink in the right place; full screen.
// 1680 x 1050 and 390 px, light and E-ink. Fingers are Chrome's simulated touch (CDP).
// Needs a seeded server; it removes the notebooks it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-studio.mjs  (FT_ONLY=light-1680 runs one)
import { mkdirSync } from 'node:fs';
import { apiCtx, B, launch, open, OUT } from './lib.mjs';

mkdirSync(OUT, { recursive: true });
const RUNS = [
  ['light-1680', { width: 1680, height: 930 }, null],
  ['light-390', { width: 390, height: 844 }, null],
  ['eink-1680', { width: 1680, height: 930 }, 'eink'],
];

async function check(browser, api, name, viewport, theme) {
  const errors = [];
  const ok = (cond, msg) => {
    if (!cond) throw new Error(`FAILED: ${name}: ${msg}`);
    console.log(`ok - ${name}: ${msg}`);
  };
  const wide = viewport.width > 900;
  const book = await api.post('/notebooks', { name: `Studio ${name}` });
  const other = await api.post('/notebooks', { name: `Other ${name}` });
  try {
    const files = [];
    for (let i = 0; i < 8; i++) files.push((await api.post(`/notebooks/${book.id}/pages`, { type: 'note' })).file);
    const { page, ctx } = await open(browser, viewport, errors, { name, touch: true, init: theme ? `localStorage.setItem('ft.theme', '${theme}')` : undefined });
    page.setDefaultTimeout(8000);
    const cdp = await ctx.newCDPSession(page);
    const shot = (n) => page.screenshot({ path: `${OUT}/notebook-studio-${name}-${n}.png` });
    const wait = (ms) => page.waitForTimeout(ms);
    const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    const spread = () => page.evaluate(() => Number(location.hash.split('/').pop()));
    const goTo = async (n) => {
      await page.goto(`${B}/#/nb/${book.id}/${n}`);
      await page.reload();
      await page.waitForSelector('.nb-tray');
      await wait(1800);
    };
    const mid = viewport.width / 2;
    const y = viewport.height * 0.45;
    const unit = wide ? 1 : 0.6;
    const swipe = async (dx, ms, dy = 0) => {
      const x = mid - dx / 2;
      const n = Math.max(3, Math.round(ms / 16));
      await touch('touchStart', [x, y]);
      for (let i = 1; i <= n; i++) {
        await touch('touchMove', [x + (dx * i) / n, y + (dy * i) / n]);
        await wait(ms / n / 2);
      }
      await touch('touchEnd');
      await wait(900);
    };
    const turns = async (msg, by, ...a) => {
      const was = await spread();
      await swipe(...a);
      const is = await spread();
      ok(is === was + by * (wide ? 2 : 1), `${msg} (${was} to ${is})`);
    };
    const button = (label) => page.locator(`button[aria-label="${label}"]`);
    const pen = (i) => page.locator(`.nb-tray button[aria-label^="Pen ${i}"]`);
    const strokes = () => page.$$eval('.nb-over .nb-ink:not(.nb-live) path', (ps) => ps.map((p) => ({ c: p.style.getPropertyValue('--c'), b: (({ left, right, top }) => ({ left, right, top }))(p.getBoundingClientRect()) })));
    const line = async (x0, x1, at) => {
      const n0 = (await strokes()).length;
      await page.mouse.move(x0, at);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 12, at + Math.sin(i) * 6);
      await page.mouse.up();
      await wait(150);
      const s = await strokes();
      ok(s.length === n0 + 1, `a line is drawn (${s.length})`);
      return s[s.length - 1];
    };
    const near = (a, b, by = 8) => Math.abs(a - b) <= by;

    // The book in the window.
    await goTo(2);
    const wrap = await page.locator('.nb-wrap').boundingBox();
    ok(wrap.width >= viewport.width * 0.92 && wrap.height >= viewport.height * 0.92, `the book fills the window (${Math.round(wrap.width)} x ${Math.round(wrap.height)})`);
    ok((await page.locator('.nb-ribbon').count()) === 0, 'no ribbon');
    await shot('open');

    // Swiping.
    await turns('a short flick turns the page', 1, -90 * unit, 100);
    await turns('and one back', -1, 90 * unit, 100);
    await turns('a slow drag turns it', 1, -330 * unit, 700);
    await turns('a slanting swipe turns it', 1, -150 * unit, 150, 90 * unit);
    await turns('a nudge does not', 0, 7, 60);
    await page.evaluate(() => localStorage.setItem('ft.nb.fingers', '0'));
    await goTo(2);
    await pen(1).click();
    await turns('with a pen in hand and fingers not drawing, a flick turns the page', 1, -120 * unit, 100);
    ok((await strokes()).length === 0, 'and leaves no ink');

    // Pens, palettes, the wheel.
    await page.evaluate(() => localStorage.removeItem('ft.nb.fingers'));
    await goTo(2);
    ok((await page.locator('.nb-penbtn').count()) === 3, 'three pens');
    await pen(3).click();
    await pen(3).click();
    const menu = page.locator('.nb-penmenu');
    ok(await menu.isVisible(), 'a tap on the pen in hand opens its menu');
    await menu.getByRole('radio', { name: 'Highlighter' }).click();
    ok((await pen(3).getAttribute('aria-label')).includes('ighlighter'), 'its kind can be changed');
    await menu.getByRole('radio', { name: 'Marker' }).click();
    await shot('pen-menu');
    await button('Palettes').click();
    await page.locator('.nb-pal', { hasText: 'Scholar' }).first().click();
    ok((await page.locator('.nb-ib-colors button').count()) === 4, 'a palette fills the colour bar');
    await shot('palettes');
    await button('Palettes').click();
    const dot = await page.locator('.nb-ib-colors button').nth(1).boundingBox();
    await touch('touchStart', [dot.x + dot.width / 2, dot.y + dot.height / 2]);
    await wait(700);
    await touch('touchEnd');
    ok(await page.locator('.nb-wheel').isVisible(), 'holding a colour opens the wheel');
    const disc = await page.locator('.nb-wheel-disc').boundingBox();
    await page.mouse.click(disc.x + disc.width * 0.8, disc.y + disc.height * 0.6);
    await shot('wheel');
    const cancel = await page.getByRole('button', { name: 'Cancel' }).boundingBox();
    const pop = await page.locator('.nb-wheel').boundingBox();
    ok(cancel.x >= pop.x, 'Cancel is inside the wheel');
    await page.fill('[aria-label="Hex colour"]', '#0a7f5c');
    await page.getByRole('button', { name: 'Use this colour' }).click();
    await button('Palettes').click();
    await page.getByRole('button', { name: 'Save these colours as a palette' }).click();
    await page.fill('[aria-label="Palette name"]', `Mine ${name}`);
    await page.keyboard.press('Enter');
    ok(await page.locator('.nb-pal', { hasText: `Mine ${name}` }).isVisible(), 'the colours are saved as a palette');
    await button('Palettes').click();
    const s1 = await line(mid + 40, mid + 40 + 110 * unit, y);
    ok(s1.c === '#0a7f5c', `the pen draws in the new colour (${s1.c})`);

    // ＋ on every page; a full spread.
    await page.locator('.nb-tray button[aria-label^="Hand"]').click();
    for (const n of [1, 3]) {
      await goTo(n);
      ok((await page.locator('.nb-face.nb-on .nb-add-page').count()) === (wide ? 2 : 1), `＋ is on each page open at ${n}`);
    }
    const plus = page.locator('.nb-face.nb-on[data-side="r"] .nb-add-page');
    const count = async () => (await api.get(`/notebooks/${book.id}`)).pages.length;
    const c0 = await count();
    await plus.click();
    await page.getByRole('button', { name: 'Squared' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Drawing' }).click();
    await shot('new-page');
    await page.getByRole('button', { name: 'Add page' }).click();
    await wait(1800);
    const pages = (await api.get(`/notebooks/${book.id}`)).pages;
    ok(pages.length === c0 + 1, 'it makes a page');
    const at = pages.findIndex((p) => p.type === 'drawing' && p.spread);
    ok(at > 0 && at < pages.length - 1 && pages[at].paper === 'grid', `a squared drawing, after the page it was made on (${at + 1} of ${pages.length})`);
    if (wide) {
      const live = await page.locator('.nb-live .nb-paper.nb-spread').boundingBox();
      ok(live && live.width > viewport.width * 0.9, `it is one page across both sides (${Math.round(live?.width)} px)`);
      await pen(3).click();
      const s = await line(mid - 250, mid + 250, y);
      await shot('spread-ink');
      ok(near(s.b.left, mid - 250, 14) && near(s.b.right, mid + 250, 14), 'ink crosses the middle where the pen goes');
      await wait(1500);
      await page.reload();
      await page.waitForSelector('.nb-tray');
      await wait(1800);
      const again = await strokes();
      ok(again.length === 1 && near(again[0].b.left, s.b.left, 2) && near(again[0].b.right, s.b.right, 2), 'and is there after a reload');
      await shot('spread');
      await page.locator('.nb-live .nb-add-page').click();
      await page.locator('dialog[open]').waitFor();
      ok(true, '＋ on a spread opens too');
      await page.keyboard.press('Escape');
      await wait(200);
    }

    // Zoom.
    await goTo(2);
    const width = () => page.locator('.nb-book').evaluate((e) => e.getBoundingClientRect().width);
    const w0 = await width();
    await touch('touchStart', [mid - 40, y]);
    await touch('touchStart', [mid - 40, y], [mid + 40, y]);
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', [mid - 40 - i * 8, y], [mid + 40 + i * 8, y]);
      await wait(16);
    }
    await touch('touchEnd');
    await wait(300);
    const zoomed = (await width()) / w0;
    ok(zoomed > 2 && zoomed < 3.2, `two fingers zoom (${zoomed.toFixed(2)})`);
    await shot('zoomed');
    const was = await spread();
    const left = () => page.locator('.nb-book').evaluate((e) => e.getBoundingClientRect().left);
    const l0 = await left();
    await swipe(-60, 150);
    ok((await spread()) === was && near((await left()) - l0, -60, 14), 'one finger then pans');
    await pen(1).click();
    const from = wide ? mid + 60 : mid - 60; // on one page: a line over the gutter becomes one on each
    const z = await line(from, from + 120, y);
    ok(near(z.b.left, from, 20) && near(z.b.right, from + 120, 20), 'the pen draws where it is, zoomed in');
    await button('Back to life size').click();
    await wait(300);
    ok(near(await width(), w0, 2), 'the % button goes back to life size');
    await page.locator('.nb-tray button[aria-label^="Hand"]').click();
    await page.mouse.move(mid, y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -60);
    await page.keyboard.up('Control');
    await wait(200);
    ok((await width()) > w0 * 1.3, 'Ctrl and the wheel zoom');
    await page.keyboard.press('0');
    await wait(200);
    ok(near(await width(), w0, 2), '0 goes back');

    // All pages: rearrange, move to another notebook.
    await button('All pages').click();
    await wait(400);
    const thumbs = page.locator('.nb-ov-open');
    ok((await thumbs.count()) === c0 + 1, 'All pages shows every page');
    await page.locator('.nb-ov-scroll').evaluate((e) => (e.scrollTop = 0));
    await shot('all');
    const order = async () => (await api.get(`/notebooks/${book.id}`)).pages.map((p) => p.id);
    const o0 = await order();
    const a = await thumbs.nth(0).boundingBox();
    const b = await thumbs.nth(1).boundingBox();
    await touch('touchStart', [a.x + a.width / 2, a.y + a.height / 2]);
    await wait(700);
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', [a.x + a.width / 2 + ((b.x + b.width * 0.9 - a.x - a.width / 2) * i) / 8, a.y + a.height / 2]);
      await wait(30);
    }
    await shot('dragging');
    await touch('touchEnd');
    await wait(900);
    const o1 = await order();
    ok(o1[0] === o0[1] && o1[1] === o0[0], 'holding and dragging a page moves it');
    ok(!(await page.locator('.nb-ov-bar').isVisible()), 'and the drop mark goes');
    await page.locator('.nb-ov-tick').nth(0).click();
    await page.locator('.nb-ov-tick').nth(1).click();
    await page.getByRole('button', { name: 'Move to notebook…' }).click();
    await shot('move');
    await page.locator('.nb-ov-books button', { hasText: `Other ${name}` }).click();
    await wait(1200);
    ok((await order()).length === o1.length - 2, 'two pages leave the notebook');
    ok((await api.get(`/notebooks/${other.id}`)).pages.map((p) => p.id).join() === o1.slice(0, 2).join(), 'and are in the other one, in order');
    await button('Close all pages').click();

    // Full screen.
    await button('Full screen').click();
    await wait(500);
    ok(await page.evaluate(() => !!document.fullscreenElement), 'the button fills the screen');
    await button('Leave full screen').click();
    await wait(400);
    ok(await page.evaluate(() => !document.fullscreenElement), 'and leaves it');
    const over = await page.$$eval('.nb-bar > *, .nb-tray', (es) => es.map((e) => [e.getAttribute('aria-label') ?? e.className, e.getBoundingClientRect()]).filter(([, r]) => r.left < 0 || r.right > innerWidth).map(([n, r]) => `${n} ${r.left}-${r.right} of ${innerWidth}`));
    ok(!over.length, `the bars fit the screen ${over.join(', ')}`);
    ok(!errors.length, `no console errors ${errors.join('\n')}`);
    await ctx.close();
  } finally {
    for (const n of [book, other]) await api.call('DELETE', `/folders/${n.id}?contents=delete`).catch((e) => console.log(e.message));
  }
}

const browser = await launch();
try {
  const api = await apiCtx(browser);
  const pens = (await api.get('/settings')).mode?.['notebooks.pens'] ?? '';
  try {
    for (const [name, viewport, theme] of RUNS) if (!process.env.FT_ONLY || process.env.FT_ONLY === name) await check(browser, api, name, viewport, theme);
  } finally {
    await api.put('/settings/notebooks.pens', { value: pens });
  }
} finally {
  await browser.close();
}
