// The owner's pens and palettes: kept on this device (there at once) and in the profile's setting
// `notebooks.pens`, so they follow to other devices. Sent with api(), not change(): no reload of
// the screens and no undo step.
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, get, localStorageGet, localStorageSet, mode } from '../../core/api';
import { useSignal } from '../../core/signal';
import { parseBox, type PenBox } from './pens';

const SETTING = 'notebooks.pens';
const WAIT = 800;
// Per profile on this device too. `unsent` marks a change the server does not have yet.
const localKey = (m: string) => `ft.nb.pens.${m}`;
const unsentKey = (m: string) => `ft.nb.pens.unsent.${m}`;

const fromText = (text: string | null | undefined): PenBox => {
  try {
    return parseBox(JSON.parse(text ?? 'null'));
  } catch {
    return parseBox(null);
  }
};

export function usePens(): { box: PenBox; change: (fn: (b: PenBox) => PenBox) => void } {
  const m = useSignal(mode);
  const [state, setState] = useState(() => ({ m, box: fromText(localStorageGet(localKey(m))) }));
  const now = useRef(state);
  const timer = useRef<number | undefined>(undefined);
  const touched = useRef(false);

  const send = (keepalive = false) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const at = now.current.m;
    // A write goes to the profile on screen: another profile's waits until it is open again.
    if (at !== mode.value || localStorageGet(unsentKey(at)) !== '1') return;
    const value = JSON.stringify(now.current.box);
    api('PUT', `/settings/${SETTING}`, { value }, { keepalive })
      .then(() => {
        if (localStorageGet(localKey(at)) === value) localStorageSet(unsentKey(at), '');
      })
      .catch(() => {}); // still on this device; sent with the next change
  };
  const later = () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(send, WAIT);
  };
  const show = (next: { m: string; box: PenBox }) => {
    now.current = next;
    setState(next);
  };

  useEffect(() => {
    let live = true;
    touched.current = false;
    show({ m, box: fromText(localStorageGet(localKey(m))) });
    if (localStorageGet(unsentKey(m)) === '1') later();
    // Offline, the saved copy of the settings can be older than this device's own.
    else if (navigator.onLine !== false)
      get<{ mode: Record<string, string> }>('/settings')
        .then((s) => {
          const text = s.mode[SETTING];
          if (!live || touched.current || m !== mode.value || !text) return;
          const box = fromText(text);
          localStorageSet(localKey(m), JSON.stringify(box));
          show({ m, box });
        })
        .catch(() => {});
    const leaving = () => send(true);
    addEventListener('pagehide', leaving);
    return () => {
      live = false;
      removeEventListener('pagehide', leaving);
      send(true);
    };
  }, [m]);

  const change = (fn: (b: PenBox) => PenBox) => {
    const box = fn(now.current.box);
    if (box === now.current.box) return;
    touched.current = true;
    localStorageSet(localKey(now.current.m), JSON.stringify(box));
    localStorageSet(unsentKey(now.current.m), '1');
    show({ ...now.current, box });
    later();
  };

  return { box: state.box, change };
}
