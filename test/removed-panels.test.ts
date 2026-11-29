// Panels the owner removed on 2026-11-29 (D72): "This week" (plan-week, on Today and the Habits tab),
// "Blocked by" (blocked-by, on a project page) and "Sticky notes" (sticky-notes, on Today: the notes
// keep their floating layer and buttons). A saved layout, pill, pop-out window or Desktop
// list may still name them: the web app finds no panel for the id and leaves it out, and the server
// keeps storing what it was given. The week plan and the links behind them stay.
import { describe, expect, it } from 'vitest';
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
