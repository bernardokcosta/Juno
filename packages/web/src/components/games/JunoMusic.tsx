import { useEffect, type RefObject } from 'react';
import { useJunoStore, type JunoTarget } from '../../stores/junoStore';
import { useJunoPreferences } from '../../stores/junoPreferences';

const MUSIC_ASSET_PATH = 'games/juno/music/charting-the-dark.mp3';

export function useJunoMusicView(_ref: RefObject<HTMLElement | null>, _target: JunoTarget | null): void {
  // Focus lease is coordinated by Veyvox host via host:focus_changed in bridge mode,
  // or document visibility in standalone mode.
}

export function JunoMusic() {
  const transport = useJunoStore(s => s.transport);
  const focused = useJunoStore(s => s.context?.focused ?? false);
  const deafened = useJunoStore(s => s.context?.audio.deafened ?? false);
  const musicVolume = useJunoPreferences(s => s.musicVolume);

  useEffect(() => {
    if (!transport) return;
    const shouldPlay = focused && !deafened && musicVolume > 0;
    if (shouldPlay) {
      transport.audio.playMusic(MUSIC_ASSET_PATH, musicVolume / 100, true);
    } else {
      transport.audio.pauseMusic();
    }
  }, [transport, focused, deafened, musicVolume]);

  useEffect(() => {
    if (!transport) return;
    return () => {
      transport.audio.pauseMusic();
    };
  }, [transport]);

  return null;
}
