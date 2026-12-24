// How far the ink trails the pen in a notebook (D109), read off the screen: the pen moves along a
// straight line at a steady speed, the tab is filmed, and in each picture the end of the ink is
// found; the lag is how long ago the pen was there. On a page full of ink. It leaves out the pen's own hardware
// and the monitor, which are the same whatever the app does.
// It also counts how often the ink shows ahead of the pen (guessed too far).
// Needs a server (no seed); it removes the notebook it makes.
// Usage: FT_URL=http://localhost:8787 node scripts/ui/notebook-lag.mjs  (FT_MOST=30 fails over 30 ms)
import { apiCtx, B, launch, open } from './lib.mjs';

const SPEED = 0.6; // px a ms
const RUNS = 4;
const errors = [];
const browser = await launch({ gpu: true });
const api = await apiCtx(browser);
const book = await api.post('/notebooks', { name: 'Lag' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.timeOrigin + performance.now();
try {
  for (let i = 0; i < 4; i++) await api.post(`/notebooks/${book.id}/pages`, { type: 'note' });
  const { page, ctx } = await open(browser, { width: 1280, height: 800 }, errors, { touch: true });
  const cdp = await ctx.newCDPSession(page);
  const goTo = async () => {
    await page.goto(`${B}/#/nb/${book.id}/1`);
    await page.reload();
    await page.waitForSelector('.nb-tray');
    await sleep(1500);
  };
  await goTo();
  const pane = page.locator('.nb-over .nb-pane[data-key]').last();
  const key = await pane.getAttribute('data-key');
  const word = (n) => ({ id: `w${n}`, kind: 'pen', c: 'ink', w: 3, pts: Array.from({ length: 24 }, (_, i) => [60 + (n % 40) * 22 + i * 0.7, 640 + Math.floor(n / 40) * 26 + 6 * Math.sin(i), 0.5]) });
  await api.put(`/layers/${key.replace(':', '/')}`, { data: { v: 1, strokes: Array.from({ length: 1000 }, (_, n) => word(n)), items: [] } });
  await goTo();
  const box = await pane.boundingBox();
  const pen = (type, x, y, buttons, button = 'none') => cdp.send('Input.dispatchMouseEvent', { type, x, y, buttons, button, force: buttons ? 0.6 : 0, pointerType: 'pen', clickCount: type === 'mouseMoved' ? 0 : 1 });
  const shots = [];
  cdp.on('Page.screencastFrame', (f) => {
    shots.push({ t: f.metadata.timestamp * 1000, data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  const from = box.x + 60;
  const to = box.x + box.width - 60;
  const lags = [];
  let ahead = 0;
  for (let run = 0; run < RUNS; run++) {
    const y = Math.round(box.y + 230 + run * 45); // clear of the page's name and its other ink
    await pen('mouseMoved', from, y, 0);
    await sleep(100);
    shots.length = 0;
    await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
    await sleep(150);
    await pen('mousePressed', from, y, 1, 'left');
    const start = now();
    const sent = [];
    for (;;) {
      const x = from + (now() - start) * SPEED;
      if (x > to) break;
      sent.push(pen('mouseMoved', x, y, 1));
      await sleep(5);
    }
    const end = now();
    await Promise.all(sent);
    await pen('mouseReleased', to, y, 0, 'left');
    await cdp.send('Page.stopScreencast');
    const during = shots.filter((s) => s.t > start + 120 && s.t < end - 10);
    // The end of the ink in each picture: the last dark spot along the pen's way.
    const tips = await page.evaluate(
      async ({ list, y, from, to }) => {
        const c = document.createElement('canvas');
        const g = c.getContext('2d', { willReadFrequently: true });
        const out = [];
        for (const data of list) {
          const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          c.width = img.width;
          c.height = img.height;
          g.drawImage(img, 0, 0);
          const k = img.width / innerWidth;
          const px = g.getImageData(0, Math.round(y * k), img.width, 1).data;
          let tip = null;
          for (let x = Math.round(from * k); x < Math.round((to + 40) * k); x++) if (px[x * 4] < 130) tip = x / k;
          out.push(tip);
        }
        return out;
      },
      { list: during.map((s) => s.data), y, from, to },
    );
    tips.forEach((tip, i) => {
      if (tip === null) return;
      const lag = during[i].t - (start + (tip - from) / SPEED);
      lags.push(lag);
      if (lag < -2) ahead++;
    });
    await sleep(200);
  }
  lags.sort((a, b) => a - b);
  const at = (q) => Math.round(lags[Math.floor((lags.length - 1) * q)]);
  if (lags.length < 20) throw new Error(`FAILED: only ${lags.length} pictures`);
  console.log(`ink trails the pen by ${at(0.5)} ms (middle half ${at(0.25)} to ${at(0.75)}, worst tenth over ${at(0.9)}), in ${lags.length} pictures; ahead of it in ${ahead}`);
  const most = Number(process.env.FT_MOST);
  if (most && at(0.5) > most) throw new Error(`FAILED: over ${most} ms`);
  if (errors.length) throw new Error(`console errors: ${errors.join('\n')}`);
} finally {
  await api.call('DELETE', `/folders/${book.id}`).catch((e) => console.log(e.message));
  await browser.close();
}
