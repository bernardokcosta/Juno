import { useSyncExternalStore } from 'react';

let currentNow = Date.now();
let timerId: number | null = null;
const listeners = new Set<() => void>();

function notify() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  currentNow = Date.now();
  for (const listener of listeners) listener();
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible' && listeners.size > 0) {
    currentNow = Date.now();
    for (const listener of listeners) listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    currentNow = Date.now();
    timerId = window.setInterval(notify, 500);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    }
  };
}

function noopSubscribe(): () => void {
  return () => {};
}

/** What `read` makes of the shared clock. The component renders again only when that changes, not on every beat. */
export function useSharedSecondBeat(read: (now: number) => number, active = true): number {
  const getSnapshot = () => read(currentNow);
  return useSyncExternalStore(active ? subscribe : noopSubscribe, getSnapshot, getSnapshot);
}
