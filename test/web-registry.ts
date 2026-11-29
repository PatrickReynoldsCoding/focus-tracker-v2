// The web app's registry in a test: every feature imported as the app does, with the little of a
// browser they need at load (the Panel gallery's and the removed panels' tests read it).
import type { RegistryView } from '../web/src/features/panel-gallery/catalogue';

/** The registry, filled by importing every feature as the app does (with the little of a browser they need at load). */
// Loaded by name, so the server's type check does not read the browser's code.
export const load = (path: string): Promise<any> => import(/* @vite-ignore */ path);
export async function realRegistry(): Promise<RegistryView & { lookup: any }> {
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
  return { places: reg.allPlaces, gridPlaces: reg.allGridPlaces, panels: reg.allPanels, sources: reg.allSources, lookup: reg };
}
