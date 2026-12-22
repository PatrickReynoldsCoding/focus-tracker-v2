// The open book on the whole screen (D97), with no browser or desktop bars. Esc leaves it (the
// browser's own); closing the book does too. Not offered where the browser cannot (an iPhone).
import { useEffect, useState } from 'preact/hooks';
import { say } from '../../core/api';

export const canFullscreen = () => !!document.fullscreenEnabled;
export const leaveFullscreen = () => void (document.fullscreenElement && document.exitFullscreen().catch(() => {}));

export function useFullscreen(): [boolean, () => void] {
  const [on, setOn] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const changed = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  // The whole document, not the book: dialogs and messages are drawn outside it.
  const toggle = () => {
    if (document.fullscreenElement) return leaveFullscreen();
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => say('Full screen is not available here.', 'error'));
  };
  return [on, toggle];
}
