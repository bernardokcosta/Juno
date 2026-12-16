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

function getSnapshot(): number {
  return currentNow;
}

export function useSharedSecondBeat(active = true): number {
  return useSyncExternalStore(active ? subscribe : noopSubscribe, getSnapshot, getSnapshot);
}
