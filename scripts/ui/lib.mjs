import { chromium } from 'playwright-core';
export const B = process.env.FT_URL ?? 'http://localhost:8787';
export const PASSWORD = 'test-password';
export const OUT = process.env.FT_SHOTS ?? '/tmp/ft-ui-shots';
/** `gpu`: with the computer's graphics chip, as the owner's own Chrome has (without it everything is drawn in software: no good for timing). */
export const launch = ({ gpu = false } = {}) =>
  chromium.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    headless: true,
    ...(gpu && { args: ['--enable-gpu', '--use-angle=gl-egl', '--ignore-gpu-blocklist'], ignoreDefaultArgs: ['--disable-gpu', '--use-angle=swiftshader-webgl'] }),
  });
export async function apiCtx(browser) {
  const c = await browser.newContext();
  await c.request.post(`${B}/auth/login`, { data: { password: PASSWORD } });
  const H = { 'X-FT-Client': 'seed', 'Content-Type': 'application/json' };
  const call = async (m, p, d) => {
    const r = await c.request.fetch(`${B}/api${p}`, { method: m, headers: H, data: d });
    const t = await r.text();
    if (!r.ok()) throw new Error(`${m} ${p} ${r.status()} ${t}`);
    return t ? JSON.parse(t) : null;
  };
  return { call, post: (p, d) => call('POST', p, d), put: (p, d) => call('PUT', p, d), get: (p) => call('GET', p) };
}
export async function open(browser, viewport, errors, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: !!opts.touch, isMobile: !!opts.touch, colorScheme: opts.colorScheme ?? 'light', reducedMotion: opts.reducedMotion });
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`${opts.name ?? ''}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${opts.name ?? ''}: ${e.message}`));
  await page.goto(B);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button.primary');
  await page.waitForSelector('.shell');
  return { page, ctx };
}
/** The line being drawn in a notebook (live-ink.ts): how many there are, and the box round their ink on screen. */
export const liveInk = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.nb-live-canvas');
    const strokes = Number(c.dataset.strokes ?? 0) + document.querySelectorAll('.nb-over .nb-live path').length;
    const { left, top, width } = c.getBoundingClientRect();
    const k = width / c.width;
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 3, n = 0; i < px.length; i += 4, n++) {
      if (px[i] < 100) continue;
      const [x, y] = [left + (n % c.width) * k, top + Math.floor(n / c.width) * k];
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x + k);
      box[3] = Math.max(box[3], y + k);
    }
    return { strokes, box: box[0] < box[2] ? box : null };
  });
