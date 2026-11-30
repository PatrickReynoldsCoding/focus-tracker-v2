// The Panel gallery (DECISIONS D72): it lists every real panel (the grid panels of the places a panel
// layout arranges: Today and a project page) and every kind of panel each panel source makes, each
// once, with no hand-kept list in the gallery (so a new panel cannot be missed), grouped by concept
// with the code that draws each, as one card per type (the code that draws it); Add panel's Browse
// panel types shows only the types for its page and takes clicks only from its own frame; and its
// example-data sandbox never lets a change reach the server or the offline queue.
import { describe, expect, it, vi } from 'vitest';
import fixtures from '../web/src/features/panel-gallery/fixtures.json';
import { catalogue, CONCEPTS, fileTypesOf, panelTypes, placeTypes, useLabel, whereOf, type Entry, type RegistryView } from '../web/src/features/panel-gallery/catalogue';
import { embedHash, embedParams, howToAdd, pickedKey, PICK, usableOn } from '../web/src/features/panel-gallery/browse-link';
import { findAnswer, makeSandbox, shiftDates, shiftFor, type Fixtures } from '../web/src/features/panel-gallery/fixtures';
import { load, realRegistry } from './web-registry';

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

/** Every kind of panel each panel source can make, one for each code path its panels take (read from
 *  the sources' code: OnToday.tsx itemPanel, ListSettings.tsx LinkedList (lists only), ListBody.tsx ListPanel,
 *  whiteboards/index.tsx TodayBoard). A new source, or a new branch, fails here until it is listed
 *  and has a card. */
const SOURCE_KINDS: Record<string, string[]> = {
  'today/on-today': ['note', 'project-notes', 'list', 'todo', 'one-at-a-time'],
  'today/whiteboards': ['whiteboard'],
  'project/linked-lists': ['list', 'todo', 'one-at-a-time'],
};

/** The entries that show a place's panel. */
const showing = (list: Entry[], place: string, id: string) => list.filter((e) => e.what === 'panel' && e.id === id && e.places.includes(place));

describe('Panel gallery: the list', () => {
  it('lists every grid panel of Today and a project page, and every source, exactly once', async () => {
    const reg = await realRegistry();
    const list = catalogue(reg);
    expect(new Set(list.map((e) => e.key)).size).toBe(list.length);
    expect([...reg.gridPlaces()].sort()).toEqual(['project', 'today']);
    const found = registeredInSource();
    expect(found.filter((r) => r.place === 'today' || r.place === 'project').length).toBeGreaterThan(15);
    for (const place of reg.gridPlaces()) {
      for (const p of reg.panels(place)) {
        const n = showing(list, place, p.id).length;
        if (p.fixed) expect(n, `${place}/${p.id} is not a grid panel`).toBe(0);
        else expect(n, `${place}/${p.id}`).toBe(1);
      }
      for (const s of reg.sources(place)) {
        const keys = s.variants?.length ? s.variants.map((v) => `${place}/source:${s.id}/${v.id}`) : [`${place}/source:${s.id}`];
        for (const k of keys) expect(list.filter((e) => e.key === k), k).toHaveLength(1);
      }
    }
    // What the source registers for those places is in the registry the gallery reads.
    for (const r of found.filter((r) => reg.gridPlaces().includes(r.place)))
      expect(r.source ? reg.sources(r.place).map((s) => s.id) : reg.panels(r.place).map((p) => p.id), `${r.place}/${r.id}`).toContain(r.id);
  }, 60_000); // the first test loads every feature of the web app

  it('leaves out fixed panels, the sticky notes and every other place', async () => {
    const reg = await realRegistry();
    const list = catalogue(reg);
    const ids = (place: string) => list.filter((e) => e.places.includes(place)).map((e) => e.id);
    for (const id of ['banners', 'on-today', 'stickies', 'sticky-notes']) expect(showing(list, 'today', id), id).toEqual([]);
    for (const id of ['stickies', 'delete']) expect(showing(list, 'project', id), id).toEqual([]);
    expect(list.some((e) => /stick/i.test(`${e.id} ${e.title}`))).toBe(false);
    for (const place of ['settings', 'card', 'card-tile', 'card-extra', 'focus', 'focus-head', 'projects', 'list']) {
      expect(reg.places(), place).toContain(place); // still registered: it is the gallery that leaves it out
      expect(ids(place), place).toEqual([]);
    }
    // Kept: the always-shown ones, and the Android widget copies.
    expect(showing(list, 'today', 'focus')).toHaveLength(1);
    expect(showing(list, 'project', 'board')).toHaveLength(1);
    expect(catalogue(reg, [{ id: 'w', title: 'W', place: 'android', versions: ['4×2'] }]).find((e) => e.key === 'android/copy:w')?.concept).toBe('widgets');
  });

  it('shows a panel registered for two grid places once, with both places', () => {
    const render = () => null;
    const same = { id: 'shared', title: 'Shared', order: 1, render };
    const reg: RegistryView = {
      places: () => ['today', 'project', 'settings'],
      gridPlaces: () => ['today', 'project'],
      panels: (place) =>
        place === 'settings'
          ? [{ id: 'shared', order: 1, render }]
          : [same, { id: 'twin', title: 'Twin', description: `On ${place}`, order: 2, render: () => null }, { id: 'top', order: 0, fixed: 'top', render }],
      sources: () => [],
    };
    const list = catalogue(reg);
    expect(list.find((e) => e.id === 'shared')).toMatchObject({ places: ['today', 'project'] });
    expect(whereOf(['today', 'project'])).toEqual(['Today', 'Desktop', 'Project']);
    // Same id, different panels: both kept.
    expect(list.filter((e) => e.id === 'twin').map((e) => e.places)).toEqual([['today'], ['project']]);
    expect(list.map((e) => e.id).sort()).toEqual(['shared', 'twin', 'twin']);
  });

  it('picks up a grid panel, a flagged-off panel, a source and a grid place registered later, with no change to the gallery', async () => {
    const reg = await realRegistry();
    const { registerPanel, registerPanelSource, registerPanelLayout } = reg.lookup;
    registerPanel('today', { id: 'gallery-test-new', order: 999, render: () => null, small: () => null, count: () => 2 });
    registerPanel('today', { id: 'gallery-test-off', order: 999, feature: 'no-such-flag', render: () => null });
    registerPanel('today', { id: 'gallery-test-fixed', order: 999, fixed: 'bottom', render: () => null });
    registerPanel('brand-new-place', { id: 'gallery-test-elsewhere', order: 1, render: () => null });
    registerPanel('brand-new-grid', { id: 'gallery-test-grid', order: 1, render: () => null });
    registerPanelLayout({ id: 'gallery-test-layout', order: 999, places: ['brand-new-grid'], component: () => null });
    registerPanelSource('project', { id: 'gallery-test-source', order: 1, Provide: ({ children }: { children: (p: unknown[]) => unknown }) => children([]) });
    const list = catalogue(reg);
    const by = (k: string) => list.find((e) => e.key === k);
    expect(by('today/gallery-test-new')?.versions).toEqual(['full', 'small', 'pill']);
    expect(by('today/gallery-test-off')?.feature).toBe('no-such-flag');
    expect(by('today/gallery-test-fixed')).toBeUndefined();
    expect(by('brand-new-place/gallery-test-elsewhere')).toBeUndefined();
    expect(by('brand-new-grid/gallery-test-grid')?.concept).toBe('other');
    expect(by('project/source:gallery-test-source')?.concept).toBe('other');
    expect(CONCEPTS.map((g) => g.id)).toContain('other');
    registerPanelSource('project', {
      id: 'gallery-test-kinds',
      order: 1,
      variants: [{ id: 'a', title: 'A', kind: 'note' }, { id: 'b', title: 'B', kind: 'todo' }],
      Provide: ({ children }: { children: (p: unknown[]) => unknown }) => children([]),
    });
    const kinds = catalogue(reg).filter((e) => e.id === 'gallery-test-kinds');
    expect(kinds.map((e) => [e.key, e.concept])).toEqual([
      ['project/source:gallery-test-kinds/a', 'notes'],
      ['project/source:gallery-test-kinds/b', 'todos'],
    ]);
  });

  it('gives every panel in use today a concept, so nothing lands in Other', async () => {
    const reg = await realRegistry();
    const other = catalogue(reg).filter((e) => e.concept === 'other' && !e.key.includes('gallery-test'));
    expect(other.map((e) => e.key)).toEqual([]);
  });
});

describe('Panel gallery: every kind of panel, by concept', () => {
  it('has a card for every kind of panel each source can make', async () => {
    const reg = await realRegistry();
    const list = catalogue(reg);
    const sources = reg.gridPlaces().flatMap((place) => reg.sources(place).map((s) => ({ place, s })));
    expect(sources.map(({ place, s }) => `${place}/${s.id}`).filter((k) => !k.includes('gallery-test')).sort()).toEqual(Object.keys(SOURCE_KINDS).sort());
    for (const [key, kinds] of Object.entries(SOURCE_KINDS)) {
      const [place, id] = key.split('/');
      const s = reg.sources(place).find((x) => x.id === id)!;
      expect((s.variants ?? []).map((v) => v.id), key).toEqual(kinds);
      for (const k of kinds) expect(list.filter((e) => e.key === `${place}/source:${id}/${k}`), `${key} ${k}`).toHaveLength(1);
    }
  });

  it('draws each kind from its source’s own branch, and the example data has one of each', async () => {
    await realRegistry();
    const { onTodayVariant } = await load('../web/src/features/today-panels/OnToday');
    const { listVariant } = await load('../web/src/features/today-panels/ListBody');
    // Every branch a list can take is a listed kind (a linked note is no panel: D72, removed-panels.test.ts).
    for (const kind of ['list', 'todo']) for (const display of ['full', 'one']) expect(SOURCE_KINDS['project/linked-lists']).toContain(listVariant({ kind, display }));
    for (const type of ['note', 'list']) for (const kind of ['note', 'project', 'list', 'todo']) for (const display of ['full', 'one']) expect(SOURCE_KINDS['today/on-today']).toContain(onTodayVariant({ type, kind, display }));
    // The example story has a file of every kind on each page, so no card says "no example data".
    const onToday = F.answers['/today-panels'] as { type: string; kind: string; display?: string }[];
    expect([...new Set(onToday.map(onTodayVariant))].sort()).toEqual([...SOURCE_KINDS['today/on-today']].sort());
    const project = F.answers[`/projects/${F.refs.project}/full`] as { lists: { id: string; kind: string; display: string }[] };
    project.lists = project.lists.filter((l) => l.kind !== 'note');
    expect([...new Set(project.lists.map(listVariant))].sort()).toEqual([...SOURCE_KINDS['project/linked-lists']].sort());
    expect((F.answers['/whiteboards?show_today=true'] as unknown[]).length).toBeGreaterThan(0);
    // ... and each loads on its own, as the Desktop page and a pop-out window draw it.
    for (const l of [...onToday.filter((i) => i.type === 'list'), ...project.lists] as { id: string }[]) expect(F.answers[`/lists/${l.id}/full`], l.id).toBeTruthy();
  });

  it('says which code draws every card, and that code is there', async () => {
    const reg = await realRegistry();
    const { WIDGET_COPIES } = await load('../web/src/features/panel-gallery/widgets');
    const list = catalogue(reg, WIDGET_COPIES).filter((e) => !e.key.includes('gallery-test'));
    for (const e of list) {
      expect(e.drawnBy, e.key).toBeTruthy();
      const [file, component] = e.drawnBy!.split('#');
      const text = SOURCES[`../web/src/features/${file}`];
      expect(text, `${e.key}: ${file}`).toBeTruthy();
      if (component) expect(text, `${e.key}: ${component} in ${file}`).toMatch(new RegExp(`(function|const|class) ${component}\\b`));
    }
  });

  it('puts every kind of note panel side by side under Notes', async () => {
    const reg = await realRegistry();
    const notes = catalogue(reg).filter((e) => e.concept === 'notes');
    expect(notes.map((e) => e.key)).toEqual(expect.arrayContaining(['project/notes', 'today/source:on-today/note', 'today/source:on-today/project-notes']));
    expect(notes.map((e) => e.key)).not.toContain('project/source:linked-lists/note');
    expect(notes.find((e) => e.key === 'project/notes')?.drawnBy).toBe('today-panels/OnToday.tsx#NotePanel');
    const lists = catalogue(reg).filter((e) => e.concept === 'lists').map((e) => e.key);
    expect(lists).toEqual(expect.arrayContaining(['today/source:on-today/list', 'project/source:linked-lists/list', 'today/source:on-today/one-at-a-time']));
    const todos = catalogue(reg).filter((e) => e.concept === 'todos').map((e) => e.key);
    expect(todos).toEqual(expect.arrayContaining(['today/todos', 'today/today-list', 'today/source:on-today/todo', 'project/source:linked-lists/todo']));
  });
});

describe('Panel gallery: one card per type of panel (the code that draws it)', () => {
  it('merges every entry drawn by the same code into one type, and only those', async () => {
    const reg = await realRegistry();
    const { WIDGET_COPIES } = await load('../web/src/features/panel-gallery/widgets');
    const list = catalogue(reg, WIDGET_COPIES).filter((e) => !e.key.includes('gallery-test'));
    const types = panelTypes(list);
    // Every entry is in exactly one type, the type of its drawing code.
    expect(types.flatMap((t) => t.uses).length).toBe(list.length);
    expect(new Set(types.map((t) => t.key)).size).toBe(types.length);
    for (const t of types) for (const u of t.uses) expect(u.drawnBy ?? u.key, t.key).toBe(t.key);
    const drawers = new Set(list.map((e) => e.drawnBy).filter(Boolean));
    expect(types.filter((t) => t.drawnBy).length).toBe(drawers.size);
    const of = (d: string) => types.find((t) => t.drawnBy === d)!;
    // The owner's example: one Notes card, used three ways; the linked note panel was removed.
    const notes = of('today-panels/OnToday.tsx#NotePanel');
    expect(notes.title).toBe('Notes');
    expect(notes.uses.map((u) => u.key).sort()).toEqual(['project/notes', 'today/source:on-today/note', 'today/source:on-today/project-notes']);
    expect(notes.uses.map(useLabel)).toEqual(expect.arrayContaining(['a note on Today', 'a project’s notes on Today']));
    expect(types.find((t) => t.drawnBy === 'today-panels/ListSettings.tsx#LinkedList')).toBeUndefined();
    // Lists and to-do lists on Today and linked to a project; one at a time on both.
    expect(of('today-panels/ListBody.tsx#ListPanel').uses.map((u) => u.key).sort()).toEqual(['project/source:linked-lists/list', 'project/source:linked-lists/todo', 'today/source:on-today/list', 'today/source:on-today/todo']);
    expect(of('today-panels/ListBody.tsx#ListPanel').title).toBe('List or to-do list');
    expect(of('today-panels/OneAtATime.tsx#OneAtATime').uses.map((u) => u.key).sort()).toEqual(['project/source:linked-lists/one-at-a-time', 'today/source:on-today/one-at-a-time']);
    expect(of('today-panels/OneAtATime.tsx#OneAtATime').title).toBe('List one at a time');
    // Each kind a source makes names the files it shows, so Browse can open the picker for them.
    for (const e of list.filter((x) => x.what === 'source')) expect(e.variant?.fileTypes?.length, e.key).toBeGreaterThan(0);
    expect(fileTypesOf(notes).sort()).toEqual(['note', 'project-note']);
  });

  it('merges a panel registered later with one drawn by the same code', () => {
    const render = () => null;
    const reg: RegistryView = {
      places: () => ['today', 'project'],
      gridPlaces: () => ['today', 'project'],
      panels: (place) => (place === 'today' ? [{ id: 'a', title: 'A', order: 1, drawnBy: 'x/X.tsx#Same', render }] : [{ id: 'b', title: 'B', description: 'other', order: 1, drawnBy: 'x/X.tsx#Same', render }, { id: 'c', order: 2, render }]),
      sources: () => [],
    };
    const types = panelTypes(catalogue(reg));
    expect(types.map((t) => [t.key, t.uses.map((u) => u.key)])).toEqual([
      ['x/X.tsx#Same', ['today/a', 'project/b']],
      ['project/c', ['project/c']],
    ]);
    expect(types[0].places).toEqual(['today', 'project']);
  });
});

describe('Add panel: Browse panel types', () => {
  /** What Browse works out for a page: the types and how each is added. */
  async function forPage(place: 'today' | 'project', files: string[], addable: string[] = []) {
    const reg = await realRegistry();
    const types = panelTypes(catalogue(reg).filter((e) => !e.key.includes('gallery-test')));
    const flags = new Proxy({}, { get: () => true }) as Record<string, boolean>;
    const panels = new Set(reg.panels(place).filter((p) => !p.fixed && p.id !== 'todos').map((p) => p.id));
    const shown = placeTypes(types, place, usableOn({ panels, files: new Set(files), flags }));
    return shown.map((t) => ({ title: t.title, key: t.key, uses: t.uses.map((u) => u.key), how: howToAdd(t, addable, new Set(files)) }));
  }

  it('shows only the types that can go on Today, with only Today’s uses', async () => {
    const today = await forPage('today', ['note', 'project-note', 'list', 'todo', 'whiteboard'], ['pomodoro']);
    const keys = today.flatMap((t) => t.uses);
    expect(keys.every((k) => k.startsWith('today/'))).toBe(true);
    expect(today.find((t) => t.title === 'Notes')?.uses.sort()).toEqual(['today/source:on-today/note', 'today/source:on-today/project-notes']);
    expect(today.find((t) => t.key.endsWith('#LinkedList'))).toBeUndefined();
    expect(today.find((t) => t.key.endsWith('#ProjectBoards'))).toBeUndefined();
    expect(today.some((t) => t.uses.some((k) => k.includes('copy:')))).toBe(false);
    expect(today.find((t) => t.title === 'Pomodoro')?.how).toBe('add');
    expect(today.find((t) => t.title === 'Focus')?.how).toBe('on');
    expect(today.find((t) => t.title === 'Notes')?.how).toBe('file');
  });

  it('shows only the types that can go on a project page', async () => {
    const project = await forPage('project', ['list', 'todo', 'whiteboard']);
    expect(project.every((t) => t.uses.every((k) => k.startsWith('project/')))).toBe(true);
    expect(project.find((t) => t.title === 'Notes')?.uses).toEqual(['project/notes']);
    expect(project.find((t) => t.key.endsWith('#LinkedList'))).toBeUndefined(); // removed (D72)
    expect(project.find((t) => t.key.endsWith('#ListPanel'))?.how).toBe('file');
    expect(project.find((t) => t.title === 'Board')?.how).toBe('on');
    expect(project.find((t) => t.key.endsWith('#TodayBoard'))).toBeUndefined();
    expect(project.find((t) => t.key.endsWith('#PomodoroPanel'))).toBeUndefined();
  });

  it('leaves out a kind whose flag is off or whose files the page does not take', async () => {
    const reg = await realRegistry();
    const types = panelTypes(catalogue(reg));
    const flags = new Proxy({}, { get: (_t, k) => k !== 'list-one-at-a-time' && k !== 'whiteboards' }) as Record<string, boolean>;
    const shown = placeTypes(types, 'today', usableOn({ panels: new Set(), files: new Set(['note', 'list', 'whiteboard']), flags }));
    const uses = shown.flatMap((t) => t.uses.map((u) => u.key));
    expect(uses).toContain('today/source:on-today/list');
    expect(uses).not.toContain('today/source:on-today/one-at-a-time'); // its flag is off
    expect(uses).not.toContain('today/source:whiteboards/whiteboard'); // the source's flag is off
    expect(uses).not.toContain('today/source:on-today/todo'); // to-do files not taken here
    expect(uses).not.toContain('today/source:on-today/project-notes');
  });

  it('passes the page’s choices to the frame in its address', () => {
    const hash = embedHash({ place: 'project', uses: ['project/notes', 'project/source:linked-lists/list'], file: ['today-panels/ListBody.tsx#ListPanel'], on: ['board/TodoBoard.tsx#TodoBoard'] });
    const p = embedParams(hash)!;
    expect(p.place).toBe('project');
    expect([...p.uses]).toEqual(['project/notes', 'project/source:linked-lists/list']);
    expect(p.how.get('today-panels/ListBody.tsx#ListPanel')).toBe('file');
    expect(p.how.get('board/TodoBoard.tsx#TodoBoard')).toBe('on');
    expect(embedParams('#/panels')).toBeNull();
  });

  it('takes a click only from its own frame, on its own origin, for a type it shows', () => {
    const frame = {};
    const want = { origin: 'https://ft.example', frame };
    const keys = ['pomodoro/Pomodoro.tsx#PomodoroPanel'];
    const msg = (o: Partial<{ origin: string; source: unknown; data: unknown }>) => ({ origin: 'https://ft.example', source: frame, data: { type: PICK, key: keys[0] }, ...o });
    expect(pickedKey(msg({}), want, keys)).toBe(keys[0]);
    expect(pickedKey(msg({ origin: 'https://evil.example' }), want, keys)).toBeNull();
    expect(pickedKey(msg({ origin: 'null' }), want, keys)).toBeNull();
    expect(pickedKey(msg({ source: {} }), want, keys)).toBeNull();
    expect(pickedKey(msg({ source: null }), { ...want, frame: null }, keys)).toBeNull();
    expect(pickedKey(msg({ data: { type: 'other', key: keys[0] } }), want, keys)).toBeNull();
    expect(pickedKey(msg({ data: { type: PICK, key: 'not/a#Type' } }), want, keys)).toBeNull();
    expect(pickedKey(msg({ data: 'pomodoro' }), want, keys)).toBeNull();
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
