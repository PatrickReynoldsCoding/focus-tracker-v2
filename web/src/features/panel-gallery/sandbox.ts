// The Panel gallery's sandbox (D72). The gallery is a page of its own: opening #/panels loads the
// app again in "gallery mode", and leaving it loads the app again in the usual mode (index.tsx), so
// no screen of the real app ever shares a page with example data. In gallery mode, for the life of
// the page:
// - every API request is answered from the example data (core/api.ts setSandbox; the feature
//   switches are the only thing read from the server), and the offline layer is suspended: the
//   device's saved copies are not shown or written and its queue is neither filled nor sent;
// - every change is answered locally and goes nowhere ("Example only");
// - a fetch() a feature makes itself (a sticky's save, a whiteboard's scene) is answered the same way;
// - localStorage writes (a view, a fold, a theme picked in Settings) stay in memory, so the gallery
//   reads this device's settings but never changes them.

import { say, setSandbox } from '../../core/api';
import { signal } from '../../core/signal';
import fixturesUrl from './fixtures.json?url';
import { fromServer, makeSandbox, type Fixtures } from './fixtures';

export const GALLERY_PATH = '/panels';
/** Whether the address is the gallery's (#/panels, #/panels?…). */
export function onGalleryPage(hash = location.hash): boolean {
  const path = hash.replace(/^#/, '').split('?')[0];
  return path === GALLERY_PATH || path.startsWith(`${GALLERY_PATH}/`);
}

/** The example data, once loaded. */
export const fixtures = signal<Fixtures | null>(null);
/** GETs with no example answer, for the gallery's "no example data" list (and the recording script). */
export const misses = signal<string[]>([]);
/** How many changes were stopped. */
export const blocked = signal(0);

let started = false;
export const galleryMode = () => started;

let saidAt = 0;
function stopped(method: string, path: string) {
  blocked.value++;
  (window as unknown as { __ftGalleryBlocked?: string[] }).__ftGalleryBlocked?.push(`${method} ${path}`);
  if (Date.now() - saidAt > 1500) say('Example only: nothing is saved.');
  saidAt = Date.now();
}
function missed(path: string) {
  if (misses.value.includes(path)) return;
  misses.value = [...misses.value, path];
  (window as unknown as { __ftGalleryMisses?: string[] }).__ftGalleryMisses = misses.value;
}

/** Start gallery mode (once, before the app draws). */
export function startGalleryMode(): void {
  if (started) return;
  started = true;
  (window as unknown as { __ftGalleryBlocked: string[] }).__ftGalleryBlocked = [];
  keepStorageInMemory();
  const realFetch = window.fetch.bind(window);
  const today = new Date().toLocaleDateString('en-CA');
  const ready = realFetch(fixturesUrl)
    .then((r) => r.json() as Promise<Fixtures>)
    .then((f) => {
      fixtures.value = f;
      return makeSandbox(f, { today, now: Date.now(), onMiss: missed, onWrite: stopped });
    });
  setSandbox({
    read: (path) => (fromServer(path) ? null : ready.then((s) => s.read(path)!)),
    write: (method, path, body) => ready.then((s) => s.write(method, path, body)),
  });
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const read = method === 'GET' || method === 'HEAD';
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(4) + url.search;
      if (read && fromServer(path)) return realFetch(input, init);
      if (read)
        return ready
          .then((s) => s.read(path)!)
          .then(
            (data) => json(200, data),
            (e: Error) => json(404, { error: e.message }),
          );
      return ready.then((s) => s.write(method, path, null)).then((data) => json(200, data));
    }
    if (!read) {
      // Signing out, or anything else that would change something: not from the gallery.
      stopped(method, url.pathname);
      return Promise.resolve(json(200, {}));
    }
    return realFetch(input, init);
  };
}

const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

/** localStorage that reads this device's values and keeps every write in memory. */
function keepStorageInMemory() {
  let real: Storage | null = null;
  try {
    real = window.localStorage;
  } catch {
    /* blocked */
  }
  const own = new Map<string, string | null>();
  const keys = () => {
    const all = new Set<string>();
    for (let i = 0; real && i < real.length; i++) all.add(real.key(i)!);
    for (const [k, v] of own) v === null ? all.delete(k) : all.add(k);
    return [...all];
  };
  const store: Storage = {
    get length() {
      return keys().length;
    },
    key: (i) => keys()[i] ?? null,
    getItem: (k) => (own.has(k) ? own.get(k)! : (real?.getItem(k) ?? null)),
    setItem: (k, v) => void own.set(k, String(v)),
    removeItem: (k) => void own.set(k, null),
    clear: () => keys().forEach((k) => own.set(k, null)),
  };
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, get: () => store });
  } catch {
    /* the browser refused: writes then reach the device's storage (only views and folds of example ids) */
  }
}
