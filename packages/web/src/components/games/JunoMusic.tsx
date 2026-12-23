import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import { useJunoStore, type JunoTarget } from '../../stores/junoStore';
import { useJunoPreferences } from '../../stores/junoPreferences';

const MUSIC_ASSET_PATH = 'games/juno/music/charting-the-dark.mp3';

export function useJunoMusicView(_ref: RefObject<HTMLElement | null>, _target: JunoTarget | null): void {
  // Focus lease is coordinated by Veyvox host via host:focus_changed in bridge mode,
  // or document visibility in standalone mode.
}

const subscribeVisibility = (listener: () => void) => {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
};
const isPageVisible = () => document.visibilityState !== 'hidden';

export function JunoMusic() {
  const transport = useJunoStore(s => s.transport);
  const focused = useJunoStore(s => s.context?.focused ?? false);
  // Inside Veyvox the host decides; on its own, a phone must go quiet when the player leaves the page.
  const standalone = useJunoStore(s => s.context?.mode === 'standalone');
  const visible = useSyncExternalStore(subscribeVisibility, isPageVisible);
  const deafened = useJunoStore(s => s.context?.audio.deafened ?? false);
  const musicVolume = useJunoPreferences(s => s.musicVolume);

  useEffect(() => {
    if (!transport) return;
    const shouldPlay = focused && (visible || !standalone) && !deafened && musicVolume > 0;
    if (shouldPlay) {
      transport.audio.playMusic(MUSIC_ASSET_PATH, musicVolume / 100, true);
    } else {
      transport.audio.pauseMusic();
    }
  }, [transport, focused, visible, standalone, deafened, musicVolume]);

  useEffect(() => {
    if (!transport) return;
    return () => {
      transport.audio.pauseMusic();
    };
  }, [transport]);

  return null;
}
