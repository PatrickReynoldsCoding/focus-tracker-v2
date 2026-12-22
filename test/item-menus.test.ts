import { describe, expect, it } from 'vitest';
import { placeAt } from '../web/src/core/place-at';
import { call } from './helpers';

describe('right-click and hold menus (D96)', () => {
  it('are on by default and the owner can switch them off', async () => {
    const find = async () => (await call('GET', '/features')).find((x: any) => x.id === 'item-menus');
    expect(await find()).toMatchObject({ enabled: true });
    await call('PUT', '/features/item-menus', { enabled: false });
    expect((await find()).enabled).toBe(false);
    await call('PUT', '/features/item-menus', { enabled: true });
  });

  it('open at the pointer and always fit in the window', () => {
    const menu = { width: 200, height: 300 };
    const view = { width: 390, height: 844 };
    expect(placeAt({ x: 50, y: 100, touch: false }, menu, view)).toEqual({ top: 100, left: 50 });
    expect(placeAt({ x: 50, y: 100, touch: true }, menu, view)).toEqual({ top: 112, left: 50 });
    expect(placeAt({ x: 380, y: 800, touch: false }, menu, view)).toEqual({ top: 500, left: 180 });
    expect(placeAt({ x: 150, y: 200, touch: false }, { width: 380, height: 900 }, view)).toEqual({ top: 8, left: 8 });
  });
});
