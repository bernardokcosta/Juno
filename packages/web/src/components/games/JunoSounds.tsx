import { useEffect } from 'react';
import type { JunoView } from '@juno/engine';
import { useJunoStore } from '../../stores/junoStore';
import { useJunoPreferences } from '../../stores/junoPreferences';
import { JUNO_DUBBINGS, resolveJunoDubbing } from './junoAssets';
import appI18n from '../../i18n';
import { JUNO_SOUNDS, junoMoveSounds, type JunoSoundCue } from './junoSoundCues';

export function JunoSounds() {
  const transport = useJunoStore(s => s.transport);
  const context = useJunoStore(s => s.context);

  useEffect(() => {
    if (!transport || !context) return;
    let previous: JunoView | null = null;
    let seenError = useJunoStore.getState().error;

    const play = (name: JunoSoundCue) => {
      const state = useJunoStore.getState();
      const ctx = state.context;
      const prefs = useJunoPreferences.getState();
      if (!ctx || ctx.audio.deafened || ctx.audio.sfxVolume <= 0 || prefs.effectsVolume <= 0) return;

      const definition = JUNO_SOUNDS[name];
      let sound: string = definition.sound;
      if (
        name === 'memory' ||
        name === 'intoxicated' ||
        name === 'pizza' ||
        name === 'monarch' ||
        name === 'zika' ||
        name === 'galinhauves' ||
        name === 'doidocao' ||
        name === 'tigrinho'
      ) {
        const language = prefs.language === 'auto' ? (appI18n.resolvedLanguage ?? appI18n.language) : prefs.language;
        const edition = JUNO_DUBBINGS[resolveJunoDubbing(prefs.dubbingLanguage, language)];
        sound = {
          memory: edition.memorySound,
          intoxicated: edition.intoxicatedSound,
          pizza: edition.pizzaSound,
          monarch: edition.monarchSound,
          zika: edition.zikaSound,
          galinhauves: edition.galinhauvesSound,
          doidocao: edition.doidocaoSound,
          tigrinho: edition.tigrinhoSound,
        }[name];
      }

      const effectiveGain = Math.max(0, Math.min(1, (prefs.effectsVolume / 100) * definition.gain));
      transport.audio.playSfx(`sounds/${sound}.ogg`, effectiveGain);
    };

    useJunoStore.getState().setPlayFeedback(play);

    const unsubscribe = useJunoStore.subscribe((state) => {
      if (state.error && state.error !== seenError) {
        seenError = state.error;
        play('invalid');
      } else if (!state.error) {
        seenError = null;
      }

      const currentGame = state.snapshot?.game ?? null;
      if (previous && currentGame && state.context) {
        const cues = junoMoveSounds(previous, currentGame, state.context.userId);
        for (const cue of cues) play(cue);
      }
      previous = currentGame;
    });

    return () => {
      unsubscribe();
      useJunoStore.getState().setPlayFeedback(null);
    };
  }, [transport, context?.userId, context?.roomId]);

  return null;
}
