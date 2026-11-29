// The Panel gallery's example data (D72): GET answers recorded from a local server seeded with one
// made-up story (scripts/gallery-fixtures.mjs: the Kitchen renovation project, habits in Health, Mind
// and Home, to-dos, a Groceries list, a Pacing plan note ...). Never the owner's data.
//
// `makeSandbox` turns them into the stand-in for the server that core/api.ts uses while the gallery
// is open: a GET is answered from the recording, with its dates moved so the story happens today; a
// change is answered with what was sent and goes nowhere.

/** core/api.ts's Sandbox (written out here so this file has no browser code and the tests can load it). */
export interface Sandbox {
  read: (path: string) => Promise<unknown> | null;
  write: (method: string, path: string, body: unknown) => Promise<unknown>;
}

/** A GET the example data has no answer for (a 404, as the server would say for something missing). */
export class NoExample extends Error {
  status = 404;
}

export interface Fixtures {
  /** When the recording was made: its day (YYYY-MM-DD) and time (ms). */
  made: { day: string; at: number };
  /** The ids of the story's main things, for the gallery's pages. */
  refs: { project: string; card: string; list: string; note: string; todo: string; whiteboard: string; category: string };
  /** GET path (after /api, with its query) → the server's answer. */
  answers: Record<string, unknown>;
}

const DAY_MS = 86_400_000;
/** The recording's running session and pomodoro look as if they started this long before now. */
export const AGE_MS = 18 * 60_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const IN_TEXT_RE = /\b\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z)?\b/g;

const dayNumber = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);
const isoDay = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

/** How far to move the recording's dates: days for a day, milliseconds for a time. */
export function shiftFor(made: Fixtures['made'], today: string, now: number) {
  return { days: dayNumber(today) - dayNumber(made.day), ms: now - made.at - AGE_MS };
}

/** A day or a time moved by the shift; anything else as it is. */
export function shiftValue(v: string, s: { days: number; ms: number }): string {
  if (DAY_RE.test(v)) return isoDay(dayNumber(v) + s.days);
  if (TIME_RE.test(v)) return new Date(Date.parse(v) + s.ms).toISOString();
  return v;
}

/** A copy of an answer with every day and time in it moved (values and keys such as a day strip's). */
export function shiftDates(data: unknown, s: { days: number; ms: number }): unknown {
  if (typeof data === 'string') return shiftValue(data, s);
  if (Array.isArray(data)) return data.map((x) => shiftDates(x, s));
  if (data && typeof data === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) out[DAY_RE.test(k) ? shiftValue(k, s) : k] = shiftDates(v, s);
    return out;
  }
  return data;
}

/** A path with its days moved back to the recording's (a panel asks for `/log?from=<this week>`). */
const unshiftPath = (path: string, s: { days: number; ms: number }) => path.replace(IN_TEXT_RE, (d) => shiftValue(d, { days: -s.days, ms: -s.ms }));

/** The addresses that only the server can answer and that hold no data: the feature switches. */
const FROM_SERVER = /^\/features(\?|$)/;
export const fromServer = (path: string) => FROM_SERVER.test(path);

export interface SandboxOptions {
  today: string;
  now: number;
  /** Called for a GET with no recorded answer (the gallery lists them). */
  onMiss?: (path: string) => void;
  /** Called for every change a panel tries to send. */
  onWrite?: (method: string, path: string, body: unknown) => void;
}

/** The recorded answer for a path: exactly, else the same address with its query in another order. */
export function findAnswer(f: Fixtures, path: string): { found: boolean; data?: unknown } {
  if (path in f.answers) return { found: true, data: f.answers[path] };
  const [base, query = ''] = path.split('?');
  const want = new URLSearchParams(query);
  want.sort();
  for (const [k, v] of Object.entries(f.answers)) {
    const [b, q = ''] = k.split('?');
    if (b !== base) continue;
    const have = new URLSearchParams(q);
    have.sort();
    if (have.toString() === want.toString()) return { found: true, data: v };
  }
  return { found: false };
}

/** What a change is answered with: what was sent, with an id and times, as the server would echo a row. */
function echo(method: string, path: string, body: unknown, now: number): unknown {
  const sent = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const at = new Date(now).toISOString();
  const seg = path.split(/[/?]/)[2];
  const id = typeof sent.id === 'string' ? sent.id : method !== 'POST' && seg ? seg : `example-${now.toString(36)}`;
  return { ...sent, id, created_at: at, updated_at: at, example: true };
}

export function makeSandbox(f: Fixtures, o: SandboxOptions): Sandbox {
  const shift = shiftFor(f.made, o.today, o.now);
  return {
    read(path) {
      if (fromServer(path)) return null;
      const hit = findAnswer(f, unshiftPath(path, shift));
      if (!hit.found) {
        o.onMiss?.(path);
        return Promise.reject(new NoExample(`No example data yet (GET ${path.split('?')[0]})`));
      }
      // A fresh copy each time, so a panel that changes what it was given changes only its own.
      return Promise.resolve(shiftDates(hit.data, shift));
    },
    write(method, path, body) {
      o.onWrite?.(method, path, body);
      return Promise.resolve(echo(method, path, body, o.now));
    },
  };
}
