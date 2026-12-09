import { useSyncExternalStore } from 'react';

export type JunoMusicStatus = 'idle' | 'playing' | 'blocked' | 'error';

let currentStatus: JunoMusicStatus = 'idle';
const listeners = new Set<() => void>();

export function setJunoMusicStatus(status: JunoMusicStatus): void {
  if (currentStatus === status) return;
  currentStatus = status;
  for (const l of listeners) l();
}

export function useJunoMusicState(): { status: JunoMusicStatus; retry: () => void } {
  const status = useSyncExternalStore(
    cb => { listeners.add(cb); return () => listeners.delete(cb); },
    () => currentStatus,
  );
  return { status, retry: () => setJunoMusicStatus('idle') };
}
