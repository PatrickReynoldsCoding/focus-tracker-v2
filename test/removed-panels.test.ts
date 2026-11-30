// Panels the owner removed on 2026-11-29 (D72): "This week" (plan-week, on Today and the Habits tab),
// "Blocked by" (blocked-by, on a project page) and "Sticky notes" (sticky-notes, on Today: the notes
// keep their floating layer and buttons). A saved layout, pill, pop-out window or Desktop
// list may still name them: the web app finds no panel for the id and leaves it out, and the server
// keeps storing what it was given. The week plan and the links behind them stay.
// "A note linked to the project" (the linked-lists source's `note` kind, panel `list-<note id>` on a
// project page, 2026-11-30) is swapped for the project's ✎ Notes panel when a saved layout is read.
import { describe, expect, it } from 'vitest';
import { swapLinkedNotes } from '../src/modules/layout';
import { call, tool } from './helpers';
import { load, realRegistry } from './web-registry';

const GONE = [
  ['today', 'plan-week'],
  ['habits', 'plan-week'],
  ['project', 'blocked-by'],
  ['today', 'sticky-notes'],
] as const;

describe('removed panels', () => {
  it('are no longer registered, and a saved id naming one finds nothing', async () => {
    const reg = await realRegistry();
    const { lookupPanel, standIn } = reg.lookup;
    const on = new Proxy({}, { get: () => true }); // every flag on
    for (const [place, id] of GONE) {
      expect(reg.panels(place).map((p) => p.id), `${place}/${id}`).not.toContain(id);
      // Pills, pop-out windows and the Desktop page skip an id that finds no panel.
      expect(lookupPanel(place, id, on), `${place}/${id}`).toBeNull();
      expect(standIn(reg.panels(place), id)).toBeUndefined();
    }
    // The usual pills (none saved) leave it out too.
    const { usualPills } = await load('../web/src/features/layout/pills');
    const ids = usualPills(reg.panels('today'), []).flatMap((p: { panels: string[] }) => p.panels);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain('plan-week');
    // What stays: the card dialog's links, the blocked mark on a card, the project's Linked items.
    expect(reg.panels('card').map((p) => p.id)).toContain('links');
    expect(reg.panels('card-tile').map((p) => p.id)).toContain('blocked');
    expect(reg.panels('project').map((p) => p.id)).toContain('links');
    for (const place of ['today', 'project']) expect(reg.panels(place).find((p) => p.id === 'stickies')?.fixed, `${place} sticky layer`).toBe('top');
  }, 60_000);

  it('still saves and reads layouts that name them, and Claude is not offered them', async () => {
    const m = { mode: (await call('POST', '/modes', { label: `Removed panels ${Math.random().toString(36).slice(2, 6)}` })).id as string };
    const pills = [{ id: 'old', name: 'Mine', icon: null, panels: ['todos', 'plan-week'] }];
    await call('PUT', '/layout/today/pills', { pills }, m);
    await call('PUT', '/layout/project/grid', { items: { 'blocked-by': { x: 0, y: 0, w: 12 }, notes: { x: 0, y: 1, w: 6 } }, removed: [] }, m);
    expect((await call('GET', '/layout/today', undefined, m)).pills).toEqual(pills);
    expect((await call('GET', '/layout/project', undefined, m)).grid.items['blocked-by']).toBeTruthy();
    const offered = (await tool('get_today_pills', {})).panels.map((p: { id: string }) => p.id);
    expect(offered).not.toContain('plan-week');
    // The week plan behind the old panel is still there.
    expect((await call('GET', '/plan?week=this')).days).toHaveLength(7);
  });
});

describe('removed panel: a note linked to the project', () => {
  it('is no longer a kind of the linked-lists source, Add panel or Browse', async () => {
    const reg = await realRegistry();
    const variants = reg.sources('project').find((s: { id: string }) => s.id === 'linked-lists')!.variants!;
    expect(variants.map((v: { id: string }) => v.id)).not.toContain('note');
    expect(variants.flatMap((v: { fileTypes?: string[] }) => v.fileTypes ?? [])).not.toContain('note');
    // The source makes no panel for a linked note, only for lists.
    const { LinkedListSource } = await load('../web/src/features/today-panels/ListSettings');
    let made: { id: string }[] = [];
    LinkedListSource({ props: { project: { lists: [{ id: 'n1', name: 'N', kind: 'note' }, { id: 'l1', name: 'L', kind: 'list' }] }, setProject: () => {} }, children: (p: { id: string }[]) => ((made = p), null) });
    expect(made.map((p) => p.id)).toEqual(['list-l1']);
  }, 60_000);

  it('a saved layout shows ✎ Notes in its place, or drops it when Notes is already there', () => {
    const notes = new Set(['list-n1', 'list-n2']);
    // Notes was removed from project pages, and a linked note sat at the top: Notes takes its place and size.
    const swapped = swapLinkedNotes(
      { items: { 'list-n1': { x: 6, y: 0, w: 6 }, notes: { x: 0, y: 9, w: 12 }, 'list-l1': { x: 0, y: 1, w: 4 } }, removed: ['notes', 'list-n2'], cells: { 'list-n1': { x: 6, y: 0, w: 6, h: 8 } }, phone: { 'list-n1': { x: 0, y: 3, w: 4, h: 6 } } },
      notes,
    );
    expect(swapped).toEqual({ items: { notes: { x: 6, y: 0, w: 6 }, 'list-l1': { x: 0, y: 1, w: 4 } }, removed: [], cells: { notes: { x: 6, y: 0, w: 6, h: 8 } }, phone: { notes: { x: 0, y: 3, w: 4, h: 6 } } });
    // Notes already on the page: the linked note is a duplicate and goes.
    expect(swapLinkedNotes({ items: { 'list-n1': { x: 6, y: 0, w: 6 }, notes: { x: 0, y: 2, w: 12 } }, removed: [], cells: { 'list-n1': { x: 0, y: 0, w: 6, h: 4 } } }, notes)).toEqual({
      items: { notes: { x: 0, y: 2, w: 12 } },
      removed: [],
      cells: {},
    });
    // Both removed: nothing comes back.
    expect(swapLinkedNotes({ items: {}, removed: ['notes', 'list-n1'] }, notes)).toEqual({ items: {}, removed: ['notes'] });
  });

  it('is swapped when the server reads a project layout, in every profile, and the note file stays', async () => {
    for (const label of ['Swap A', 'Swap B']) {
      const m = { mode: (await call('POST', '/modes', { label: `${label} ${Math.random().toString(36).slice(2, 6)}` })).id as string };
      const project = await call('POST', '/projects', { name: 'Kitchen' }, m);
      const note = await call('POST', '/lists', { name: 'Tile ideas', kind: 'note', project_id: project.id }, m);
      const list = await call('POST', '/lists', { name: 'Tools', kind: 'list', project_id: project.id }, m);
      const grid = { items: { [`list-${note.id}`]: { x: 6, y: 0, w: 6 }, [`list-${list.id}`]: { x: 0, y: 0, w: 6 } }, removed: ['notes'], cells: { [`list-${note.id}`]: { x: 6, y: 0, w: 6, h: 8 } } };
      await call('PUT', '/layout/project/grid', grid, m);
      const got = (await call('GET', '/layout/project', undefined, m)).grid;
      expect(got.items).toEqual({ notes: { x: 6, y: 0, w: 6 }, [`list-${list.id}`]: { x: 0, y: 0, w: 6 } });
      expect(got.cells).toEqual({ notes: { x: 6, y: 0, w: 6, h: 8 } });
      expect(got.removed).toEqual([]);
      // Claude reads the same.
      expect((await tool('get_page_layout', { page: 'project', mode: m.mode })).grid.items.notes).toEqual({ x: 6, y: 0, w: 6 });
      // Today is untouched: there a note is its own NotePanel (list-<id>), which stays.
      await call('PUT', '/layout/today/grid', { items: { [`list-${note.id}`]: { x: 0, y: 0, w: 6 } }, removed: [] }, m);
      expect((await call('GET', '/layout/today', undefined, m)).grid.items[`list-${note.id}`]).toBeTruthy();
      expect((await call('GET', `/lists/${note.id}/full`, undefined, m)).name).toBe('Tile ideas');
    }
  });
});
