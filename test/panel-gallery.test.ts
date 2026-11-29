// The Panel gallery (DECISIONS D72): it lists every panel the registry has, in every place, with no
// hand-kept list (so a new panel cannot be missed), and its example-data sandbox never lets a change
// reach the server or the offline queue.
import { describe, expect, it, vi } from 'vitest';
import fixtures from '../web/src/features/panel-gallery/fixtures.json';
import { catalogue, GROUPS, type RegistryView } from '../web/src/features/panel-gallery/catalogue';
import { findAnswer, makeSandbox, shiftDates, shiftFor, type Fixtures } from '../web/src/features/panel-gallery/fixtures';

const F = fixtures as unknown as Fixtures;

// Every registerPanel / registerPanelSource call in the web app's features, read from the source.
const SOURCES = import.meta.glob('../web/src/features/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
function registeredInSource(): { place: string; id: string; source: boolean }[] {
  const out: { place: string; id: string; source: boolean }[] = [];
  for (const [file, text] of Object.entries(SOURCES)) {
    if (file.includes('/panel-gallery/')) continue;
    // Constants such as `const FLAG = 'x'` are not ids; ids are written as literals in this code base.
    for (const m of text.matchAll(/registerPanel(Source)?\(\s*'([\w-]+)'\s*,\s*\{\s*id:\s*'([\w-]+)'/g)) out.push({ place: m[2], id: m[3], source: !!m[1] });
  }
  return out;
}

/** The registry, filled by importing every feature as the app does (with the little of a browser they need at load). */
// Loaded by name, so the server's type check does not read the browser's code.
const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
async function realRegistry(): Promise<RegistryView & { lookup: any }> {
  const g = globalThis as any;
  const store = new Map<string, string>();
  g.localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k), key: () => null, length: 0 };
  g.location ??= { hash: '#/today', href: 'http://localhost/#/today', origin: 'http://localhost', pathname: '/', search: '', reload: () => {}, replace: () => {} };
  const noop = () => {};
  // Any element: properties can be set, and any method does nothing and gives another such element.
  const el = (): any => new Proxy({ style: {}, dataset: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } } as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : typeof k === 'string' ? () => el() : undefined) });
  g.document ??= Object.assign(el(), { documentElement: el(), head: el(), body: el(), querySelector: () => null, querySelectorAll: () => [], visibilityState: 'visible' });
  g.window ??= g;
  g.addEventListener ??= noop;
  g.removeEventListener ??= noop;
  g.matchMedia ??= () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop });
  g.history ??= { state: null, pushState: noop, back: noop, replaceState: noop };
  g.requestAnimationFrame ??= (f: () => void) => setTimeout(f, 0);
  await load('../web/src/features');
  const reg = await load('../web/src/core/registry');
  return { places: reg.allPlaces, panels: reg.allPanels, sources: reg.allSources, lookup: reg };
}

describe('Panel gallery: the list', () => {
  it('lists every panel and source the features register, in every place', async () => {
    const reg = await realRegistry();
    const keys = new Set(catalogue(reg).map((e) => e.key));
    const found = registeredInSource();
    expect(found.length).toBeGreaterThan(50);
    for (const r of found) expect(keys, `${r.place}/${r.id}`).toContain(r.source ? `${r.place}/source:${r.id}` : `${r.place}/${r.id}`);
    // And every place the registry has (whatever registers it) has its panels listed.
    for (const place of reg.places()) for (const p of reg.panels(place)) expect(keys).toContain(`${place}/${p.id}`);
  }, 60_000); // the first test loads every feature of the web app

  it('picks up a panel, a flagged-off panel, a source and a place registered later, with no change to the gallery', async () => {
    const reg = await realRegistry();
    const { registerPanel, registerPanelSource } = reg.lookup;
    registerPanel('today', { id: 'gallery-test-new', order: 999, render: () => null, small: () => null, count: () => 2 });
    registerPanel('today', { id: 'gallery-test-off', order: 999, feature: 'no-such-flag', render: () => null });
    registerPanel('brand-new-place', { id: 'gallery-test-elsewhere', order: 1, render: () => null });
    registerPanelSource('project', { id: 'gallery-test-source', order: 1, Provide: ({ children }: { children: (p: unknown[]) => unknown }) => children([]) });
    const list = catalogue(reg);
    const by = (k: string) => list.find((e) => e.key === k);
    expect(by('today/gallery-test-new')?.versions).toEqual(['full', 'small', 'pill']);
    expect(by('today/gallery-test-off')?.feature).toBe('no-such-flag');
    expect(by('brand-new-place/gallery-test-elsewhere')?.group).toBe('other');
    expect(by('project/source:gallery-test-source')?.group).toBe('files');
    expect(GROUPS.map((g) => g.id)).toContain('other');
  });

  it('has a group for every place in use today, so nothing lands in Other', async () => {
    const reg = await realRegistry();
    const other = catalogue(reg).filter((e) => e.group === 'other' && !e.key.includes('gallery-test'));
    expect(other.map((e) => e.key)).toEqual([]);
  });
});

describe('Panel gallery: the example data', () => {
  it('is the made-up story, never anything else', () => {
    const text = JSON.stringify(F.answers);
    expect(text).toContain('Kitchen renovation');
    expect(text).toContain('Pacing check-in');
    expect(F.answers[`/projects/${F.refs.project}/full`]).toBeTruthy();
  });

  it('moves the recording’s dates to today', () => {
    const s = shiftFor({ day: '2026-11-29', at: 0 }, '2026-12-02', 1000);
    expect(shiftDates({ day: '2026-11-29', '2026-11-28': 1, at: '2026-11-29T10:00:00.000Z', name: '2026 plan' }, s)).toEqual({
      day: '2026-12-02',
      '2026-12-01': 1,
      at: new Date(Date.parse('2026-11-29T10:00:00.000Z') + s.ms).toISOString(),
      name: '2026 plan',
    });
    expect(shiftFor({ day: '2026-11-29', at: 0 }, '2026-11-29', 0).days).toBe(0);
  });

  it('finds an answer whatever the order of its query', () => {
    expect(findAnswer({ ...F, answers: { '/x?a=1&b=2': 5 } }, '/x?b=2&a=1')).toEqual({ found: true, data: 5 });
    expect(findAnswer({ ...F, answers: { '/x?a=1': 5 } }, '/x?a=2').found).toBe(false);
  });
});

describe('Panel gallery: the sandbox blocks every change', () => {
  it('answers GETs from the example data and sends no change to the server or the offline queue', async () => {
    const api = await load('../web/src/core/api');
    const offline = await load('../web/src/core/offline');
    const fetchSpy = vi.fn(async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      const writes: string[] = [];
      const misses: string[] = [];
      api.setSandbox(makeSandbox(F, { today: '2026-12-01', now: Date.now(), onWrite: (m, p) => writes.push(`${m} ${p}`), onMiss: (p) => misses.push(p) }));
      expect(api.inSandbox()).toBe(true);
      expect(offline.enabled()).toBe(false);

      const today = await api.get('/today');
      expect(today.focus.name).toBe('Kitchen renovation');
      expect(today.day).toBe('2026-12-01');
      await expect(api.get('/no-such-thing')).rejects.toThrow(/No example data/);
      expect(misses).toEqual(['/no-such-thing']);

      const before = api.version.value;
      const row = await api.post('/tasks', { id: 'new1', title: 'Order grout' });
      expect(row).toMatchObject({ id: 'new1', title: 'Order grout' });
      await api.patch('/tasks/abc', { title: 'x' });
      await api.put(`/notes/of/project/${F.refs.project}`, { body: 'x' });
      await api.del('/tasks/abc');
      await api.post('/session/start', {});
      let shown = false;
      const out = await api.optimistic(
        () => ((shown = true), () => (shown = false)),
        () => api.post('/tasks/abc/tick', { done: true }),
        'Ticked',
      );
      expect(out).toBeTruthy();
      expect(shown).toBe(true); // kept on screen, not rolled back
      await api.change(() => api.post('/undo'));
      expect(api.version.value).toBe(before); // nothing reloads from the "server"
      expect(writes).toEqual(['POST /tasks', 'PATCH /tasks/abc', `PUT /notes/of/project/${F.refs.project}`, 'DELETE /tasks/abc', 'POST /session/start', 'POST /tasks/abc/tick', 'POST /undo']);

      // Nothing went out, nothing waits in the queue, and the queue cannot be sent.
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(offline.waiting()).toBe(0);
      await offline.flush();
      expect(fetchSpy).not.toHaveBeenCalled();

      // The feature switches are the one thing read from the server (they hold no data).
      await api.get('/features');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(String((fetchSpy.mock.calls[0] as unknown[])[0])).toBe('/api/features');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
