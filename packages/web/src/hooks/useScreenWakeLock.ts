import { useEffect } from 'react';

/** Keeps a phone or tablet awake while others play. The browser drops the lock when the page is hidden. */
export function useScreenWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let current = true;
    let lock: WakeLockSentinel | null = null;
    const request = () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      navigator.wakeLock.request('screen').then(next => {
        if (current) lock = next;
        else void next.release();
      }).catch(() => { /* Battery saver or an unsupported frame. */ });
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      current = false;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [active]);
}
