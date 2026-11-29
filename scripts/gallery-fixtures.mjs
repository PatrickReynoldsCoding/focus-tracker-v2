// Makes the Panel gallery's example data (DECISIONS D72): web/src/features/panel-gallery/fixtures.json.
// It seeds a FRESH local server with one made-up story (the Kitchen renovation project, habits,
// to-dos, a Groceries list ...), opens the app's pages in a headless Chrome and keeps every GET answer
// they load, then asks the gallery itself which addresses it still had no answer for and adds those.
// Never run it against the deployed app: it refuses any address that is not localhost.
//
//   npm run build && npx wrangler dev --port 8787 --persist-to /tmp/ft-gallery   (an EMPTY folder)
//   node scripts/gallery-fixtures.mjs           seed, then record the pages
//   npm run build && node scripts/gallery-fixtures.mjs fill   (after a build with the new file: add what the gallery missed)
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const B = process.env.FT_URL ?? 'http://localhost:8787';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(B)) throw new Error(`Only a local server: ${B}`);
const PASSWORD = process.env.FT_PASSWORD ?? 'test-password';
const OUT = new URL('../web/src/features/panel-gallery/fixtures.json', import.meta.url);
const fill = process.argv[2] === 'fill';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.request.post(`${B}/auth/login`, { data: { password: PASSWORD } });
const H = { 'X-FT-Client': 'seed', 'Content-Type': 'application/json' };
async function call(method, path, data) {
  const r = await ctx.request.fetch(`${B}/api${path}`, { method, headers: H, data });
  const t = await r.text();
  if (!r.ok()) throw new Error(`${method} ${path} ${r.status()} ${t}`);
  return t ? JSON.parse(t) : null;
}
const post = (p, d = {}) => call('POST', p, d);
const put = (p, d) => call('PUT', p, d);
const patch = (p, d) => call('PATCH', p, d);
const get = (p) => call('GET', p);

const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-CA');
};

/** A small picture of the kitchen sketch, for the whiteboard's thumbnail. */
async function sketchPng() {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 320, height: 180 });
  await page.setContent(`<body style="margin:0;background:#fff"><svg width="320" height="180" font-family="Comic Sans MS, cursive" font-size="15">
    <rect x="18" y="24" width="120" height="70" rx="6" fill="#fff3bf" stroke="#1e1e1e" stroke-width="2"/><text x="40" y="64">Sink wall</text>
    <rect x="188" y="34" width="112" height="56" rx="6" fill="#d0ebff" stroke="#1e1e1e" stroke-width="2"/><text x="215" y="67">Window</text>
    <path d="M138 60 C160 60 168 62 188 62" stroke="#1e1e1e" stroke-width="2" fill="none"/>
    <rect x="60" y="120" width="200" height="40" rx="6" fill="#d3f9d8" stroke="#1e1e1e" stroke-width="2"/><text x="112" y="145">Worktop (oak)</text></svg></body>`);
  const png = await page.screenshot({ type: 'png' });
  await page.close();
  return `data:image/png;base64,${png.toString('base64')}`;
}

async function seed() {
  const features = await get('/features');
  if ((await get('/projects')).length || (await get('/categories')).length) throw new Error('The server already has projects: start it with an empty --persist-to folder');
  for (const f of features) if (!f.enabled && f.id !== 'desktop-pills') await put(`/features/${f.id}`, { enabled: true });

  const home = await post('/categories', { label: 'Home', color: 'green' });
  const health = await post('/categories', { label: 'Health', color: 'teal' });
  const mind = await post('/categories', { label: 'Mind', color: 'purple' });
  const admin = await post('/categories', { label: 'Admin', color: 'orange' });
  await put('/rotation', { usual: { monday: admin.id, tuesday: home.id, wednesday: 'away', thursday: home.id, friday: home.id, saturday: 'any', sunday: home.id } });

  const kitchen = await post('/projects', { name: 'Kitchen renovation', category_id: home.id });
  const tax = await post('/projects', { name: 'Tax return', category_id: admin.id });
  const garden = await post('/projects', { name: 'Garden plan', category_id: home.id });
  await post('/projects', { name: 'Bathroom tiles', category_id: home.id, status: 'paused' });

  let full = await get(`/projects/${kitchen.id}/full`);
  const cols = full.columns;
  const todo = cols.find((c) => /to ?do/i.test(c.name)) ?? cols[0];
  const doneCol = cols.find((c) => c.is_done);
  let doing = cols.find((c) => /doing/i.test(c.name));
  if (!doing) doing = await post('/columns', { name: 'Doing', project_id: kitchen.id });
  const card = async (column, title, extra = {}) => post('/tasks', { project_id: kitchen.id, column_id: column.id, title, ...extra });
  const tiles = await card(todo, 'Order wall tiles', { note: 'Grey metro tiles, **about 4 m²**. Ask the shop about delivery on a Tuesday.', color: 'blue' });
  const quotes = await card(todo, 'Get 3 quotes for the worktop');
  const paint = await card(todo, 'Choose a paint colour', { color: 'yellow' });
  const plumber = await card(doing, 'Book the plumber for the sink', { day: day(0), color: 'red' });
  const walls = await card(todo, 'Measure the walls');
  const budget = await card(todo, 'Set a budget');
  for (const c of [walls, budget]) await post(`/tasks/${c.id}/tick`, { done: true });
  const subs = [];
  for (const t of ['Measure the splashback', 'Pick the grout colour', 'Ask about delivery']) subs.push(await post('/subtasks', { task_id: tiles.id, title: t }));
  await post(`/subtasks/${subs[0].id}/tick`, { done: true }).catch(() => patch(`/subtasks/${subs[0].id}`, { done: true }));
  await post('/links', { from_kind: 'tasks', from_id: quotes.id, type: 'blocks', to_kind: 'tasks', to_id: paint.id });
  await put(`/notes/of/project/${kitchen.id}`, { body: '## Budget\n- Tiles: £400 at most\n- Worktop: £650 (oak)\n\nThe plumber said **Tuesdays** are best.' });
  for (const [text, done] of [['Budget agreed', true], ['Tiles on the wall', false], ['The sink works without leaking', false]]) {
    const c = await post('/criteria', { project_id: kitchen.id, text });
    if (done) await patch(`/criteria/${c.id}`, { done: true });
  }
  await post('/resources', { project_id: kitchen.id, title: 'Kitchen budget', type: 'drive', kind: 'sheet', value: 'https://docs.google.com/spreadsheets/d/example-kitchen-budget/edit' });
  await post('/resources', { project_id: kitchen.id, title: 'Tile shop quote', type: 'drive', kind: 'pdf', value: 'https://drive.google.com/file/d/example-tile-quote/view' });
  await post('/resources', { project_id: kitchen.id, title: 'Worktop supplier', type: 'link', kind: 'link', value: 'https://worktop-supplier.example.com' });
  await post('/resources', { category_id: home.id, title: 'Home insurance', type: 'drive', kind: 'doc', value: 'https://docs.google.com/document/d/example-home-insurance/edit' });
  for (const [d, minutes, where] of [[-1, 42, 'Measured the splashback; next, the tile shop'], [-3, 85, 'Two worktop quotes in, one to go'], [-5, 63, null]]) {
    await post('/log', { project_id: kitchen.id, date: day(d), minutes, where_stopped: where });
  }
  await post('/log', { project_id: tax.id, date: day(-2), minutes: 30, where_stopped: 'Found last year’s P60' });
  const board = await post('/whiteboards', { name: 'Kitchen layout sketch', project_id: kitchen.id, show_today: true });
  const el = (id, type, x, y, w, h, extra = {}) => ({ id, type, x, y, width: w, height: h, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, roughness: 1, opacity: 100, seed: 1, version: 1, versionNonce: 1, isDeleted: false, groupIds: [], boundElements: null, link: null, locked: false, ...extra });
  await put(`/whiteboards/${board.id}/scene`, {
    scene: {
      type: 'excalidraw', version: 2,
      elements: [
        el('sink', 'rectangle', 20, 20, 160, 90, { backgroundColor: '#fff3bf' }),
        el('sinkt', 'text', 50, 50, 100, 25, { text: 'Sink wall', originalText: 'Sink wall', fontSize: 20, fontFamily: 1, textAlign: 'left', verticalAlign: 'top', lineHeight: 1.25 }),
        el('win', 'rectangle', 260, 30, 150, 70, { backgroundColor: '#d0ebff' }),
        el('wint', 'text', 295, 52, 80, 25, { text: 'Window', originalText: 'Window', fontSize: 20, fontFamily: 1, textAlign: 'left', verticalAlign: 'top', lineHeight: 1.25 }),
      ],
      appState: { viewBackgroundColor: '#ffffff' }, files: {},
    },
    thumbnail: await sketchPng(),
  });
  await post('/stickies', { project_id: kitchen.id, text: 'Tile grout: grey, not white', color: 'yellow', x: 6, y: 8 });
  await post('/stickies', { project_id: null, text: 'Ask Sam about the van on Thursday', color: 'yellow', x: 6, y: 8 });
  await post('/stickies', { project_id: null, text: 'Library books due Friday', color: 'sky', x: 55, y: 10 });

  const habit = (name, category, extra) => post('/habits', { name, category_id: category.id, ...extra });
  const pacing = await habit('Pacing check-in', health, { sessions: 3, per: 'day', small_version: 'One deep breath' });
  const meds = await habit('Take meds', health, { sessions: 2, per: 'day' });
  const stretch = await habit('Stretch', health, { sessions: 1, per: 'day', size: '10 min', small_version: '1 minute' });
  const read = await habit('Read', mind, { sessions: 1, per: 'day', size: '10 min', notes: 'Paper books only, away from the screen.' });
  await habit('Meditate', mind, { sessions: 1, per: 'day', size: '10 min' });
  const journal = await habit('Journal', mind, { sessions: 1, per: 'day', size: '5 min' });
  await habit('Water the plants', home, { sessions: 2, per: 'week', days: 'tue,sat' });
  const tidy = await habit('Tidy the work area', home, { sessions: 1, per: 'day', size: '10 min', project_id: kitchen.id });
  await post(`/habits/${meds.id}/check`, {});
  await post(`/habits/${journal.id}/check`, {});
  await post(`/habits/${stretch.id}/check`, {});
  for (const d of [-1, -2, -3, -4]) {
    await post(`/habits/${pacing.id}/check`, { day: day(d), count: 3 });
    await post(`/habits/${read.id}/check`, { day: day(d), count: d === -3 ? 0 : 1 });
    await post(`/habits/${meds.id}/check`, { day: day(d), count: 2 });
  }
  await post(`/habits/${tidy.id}/check`, { day: day(-1), count: 1 });
  await post('/plan/sessions', { habit_id: read.id, day: day(0), add: 1 }).catch(() => {});

  for (const t of ['Call the plumber', 'Reply to landlord', 'Book a GP appointment']) await post('/todos', { title: t, day: day(0) });
  const tax2 = await post('/todos', { title: 'Pay council tax', day: day(0) });
  await post(`/todos/${tax2.id}/tick`, { done: true });
  await post('/todos', { title: 'Renew the bus pass', day: day(2) });

  const groceries = await post('/lists', { name: 'Groceries', kind: 'list', color: 'green', show_today: true });
  const gfull = await get(`/lists/${groceries.id}/full`);
  const shop = gfull.columns[0];
  await patch(`/columns/${shop.id}`, { name: 'Supermarket' });
  const chemist = await post('/columns', { name: 'Chemist', list_id: groceries.id });
  for (const t of ['Oat milk', 'Eggs', 'Rice', 'Spinach', 'Coffee beans']) await post('/tasks', { list_id: groceries.id, column_id: shop.id, title: t });
  for (const t of ['Plasters', 'Hay fever tablets']) await post('/tasks', { list_id: groceries.id, column_id: chemist.id, title: t });

  const pacingNote = await post('/lists', { name: 'Pacing plan', kind: 'note', color: 'teal', show_today: true });
  await put(`/notes/of/list/${pacingNote.id}`, { body: 'Rest **20 min** after every hour of tasks.\nNo calls after 4pm.\n\n- Morning: one big task\n- Afternoon: light jobs only\n- Evening: no screens after 9' });

  const weekend = await post('/lists', { name: 'Weekend jobs', kind: 'todo', color: 'orange', show_today: true });
  for (const t of ['Fix the shelf in the hall', 'Take old paint to the tip', 'Clean the oven']) await post('/todos', { title: t, list_id: weekend.id });

  const keep = await post('/lists', { name: 'Keep in mind', kind: 'list', display: 'one', color: 'purple', show_today: true });
  const kfull = await get(`/lists/${keep.id}/full`);
  for (const t of ['Rest is part of the work.', 'One room at a time.', 'Good enough is good enough.']) await post('/tasks', { list_id: keep.id, column_id: kfull.columns[0].id, title: t });

  // Files linked to the project, one of each kind the project page draws (the linked-lists source's
  // variants: a note, a plain list, a to-do list, a list one at a time), and the project's own notes on Today.
  const tileNote = await post('/lists', { name: 'Tile ideas', kind: 'note', project_id: kitchen.id });
  await put(`/notes/of/list/${tileNote.id}`, { body: 'Metro tiles, grey grout.\nAsk for an offcut to try against the paint.' });
  const tools = await post('/lists', { name: 'Tools to borrow', kind: 'list', color: 'blue', project_id: kitchen.id });
  const tfull = await get(`/lists/${tools.id}/full`);
  for (const t of ['Tile cutter', 'Spirit level', 'Grout float']) await post('/tasks', { list_id: tools.id, column_id: tfull.columns[0].id, title: t });
  const plumberList = await post('/lists', { name: 'Before the plumber comes', kind: 'todo', color: 'red', project_id: kitchen.id });
  for (const t of ['Clear under the sink', 'Turn the water off at the stopcock']) await post('/todos', { title: t, list_id: plumberList.id });
  const tips = await post('/lists', { name: 'Kitchen tips', kind: 'list', display: 'one', color: 'yellow', project_id: kitchen.id });
  const tipsFull = await get(`/lists/${tips.id}/full`);
  for (const t of ['Measure twice, cut once.', 'Seal the grout after a week.']) await post('/tasks', { list_id: tips.id, column_id: tipsFull.columns[0].id, title: t });
  await put('/today-panels/show', { project_id: kitchen.id, on: true });

  await put('/focus', { project_id: kitchen.id });
  await post('/session/start', { project_id: kitchen.id, planned_min: 60 });
  await post('/pomodoro/start', {});
  await post('/focus-queue', { task_id: tiles.id, at: 'now' });
  await post('/focus-queue', { task_id: quotes.id, at: 'end' });
  await post('/reminders', { project_id: null, text: 'Bin day: put the recycling out', due: `${day(0)}T19:00:00.000Z` });
  const now = new Date().toISOString();
  await post('/notifications', { kind: 'reminder', title: 'Bin day', body: 'Put the recycling out tonight', due: now });
  await post('/notifications', { kind: 'habit', title: 'Pacing check-in', body: 'Time for a pacing check-in: 0 of 3 today', due: now });
  await post('/tags', { name: 'home', color: 'green' }).catch(() => {});
  await post('/tags', { name: 'health', color: 'teal' }).catch(() => {});
  await post('/tokens', { name: 'SwiftBar on the Mac' });
  await post('/tokens', { name: 'Android phone' });
  await post('/profiles', { label: 'Work', color: 'blue' }).catch(() => {});

  full = await get(`/projects/${kitchen.id}/full`);
  return { project: kitchen.id, card: tiles.id, list: groceries.id, note: pacingNote.id, todo: weekend.id, whiteboard: board.id, category: home.id };
}

/** Every GET /api answer the page loads while `run` goes. */
async function record(store, run) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', async (r) => {
    const u = new URL(r.url());
    if (r.request().method() !== 'GET' || !u.pathname.startsWith('/api/') || !r.ok()) return;
    const path = u.pathname.slice(4) + u.search;
    if (/^\/(features)(\?|$)/.test(path)) return;
    try {
      store[path] = await r.json();
    } catch {
      /* not JSON (a thumbnail) */
    }
  });
  await page.goto(`${B}/#/today`);
  await page.waitForSelector('.shell');
  await run(page);
  await page.close();
  if (errors.length) console.warn('page errors:', errors.join('\n'));
}

const pause = (page, ms = 1200) => page.waitForTimeout(ms);

async function recordPages(refs) {
  const store = {};
  const visit = (hash) => async (page) => {
    await page.goto(`${B}/#${hash}`);
    await pause(page);
  };
  for (const h of ['/today', `/p/${refs.project}`, '/projects', '/habits', '/settings/all', `/n/${refs.list}`, `/n/${refs.note}`, `/n/${refs.todo}`, '/plan', '/plan/next', '/files', '/queue', '/insights', `/w/${refs.whiteboard}`]) {
    await record(store, visit(h));
  }
  await record(store, async (page) => {
    await page.goto(`${B}/#/p/${refs.project}`);
    await page.waitForSelector('.board');
    await page.click('text=Order wall tiles');
    await pause(page, 1500);
  });
  // What the Android widgets draw (the gallery's drawn copies read these): status, and the Files widget's feeds.
  for (const p of ['/status', '/today/list', '/widget/files?folder=root&deep=1&sort=changed', `/widget/file/list/${refs.list}`, `/widget/file/note/${refs.note}`, `/widget/file/todo/${refs.todo}`]) {
    store[p] = await get(p);
  }
  // Every list, note and to-do list as it loads itself (the Desktop page and a pop-out window draw a file's panel on its own).
  for (const l of await get('/lists')) store[`/lists/${l.id}/full`] = await get(`/lists/${l.id}/full`);
  return store;
}

/** The gallery's own list of addresses it had no answer for (window.__ftGalleryMisses). */
async function galleryMisses() {
  const page = await ctx.newPage();
  await page.goto(`${B}/#/panels`);
  await page.waitForSelector('.pg-page', { timeout: 15000 });
  await page.evaluate(async () => {
    for (const b of document.querySelectorAll('.pg-group.folded > header button')) b.click();
  });
  await pause(page, 3000);
  const misses = await page.evaluate(() => window.__ftGalleryMisses ?? []);
  await page.close();
  return misses;
}

let out;
if (!fill) {
  const refs = await seed();
  const answers = await recordPages(refs);
  // The day and time they were made, so the gallery can move every date to today's.
  out = { made: { day: day(0), at: Date.now() }, refs, answers };
} else {
  out = JSON.parse(readFileSync(OUT, 'utf8'));
  const misses = await galleryMisses();
  for (const path of misses) {
    try {
      out.answers[path] = await get(path);
      console.log('added', path);
    } catch (e) {
      console.warn('still none:', path, e.message);
    }
  }
}
writeFileSync(OUT, JSON.stringify(out, null, 0) + '\n');
console.log(`${Object.keys(out.answers).length} answers in ${OUT.pathname}`);
await browser.close();
