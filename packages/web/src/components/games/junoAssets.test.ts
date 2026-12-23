import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { JUNO_SPECIAL_FACES } from '@juno/engine';
import { isJunoSpecialFace, JUNO_DUBBINGS, junoCardSrcSet, junoCardUrl, resolveJunoDubbing, type JunoDubbingLanguage } from './junoAssets';
import { JUNO_SOUNDS } from './junoSoundCues';

const EDITIONS = Object.keys(JUNO_DUBBINGS) as JunoDubbingLanguage[];
/** Vitest runs from packages/web, where Vite serves public/ as the site root. */
const shipped = (url: string) => existsSync(resolve('public', url));

describe('Juno dubbing editions', () => {
  it('follows the game language, falls back to pt-BR and respects a manual choice', () => {
    expect(resolveJunoDubbing('auto', 'en')).toBe('en-US');
    expect(resolveJunoDubbing('auto', 'en-GB')).toBe('en-US');
    expect(resolveJunoDubbing('auto', 'pt')).toBe('pt-BR');
    expect(resolveJunoDubbing('auto', 'ja')).toBe('pt-BR');
    expect(resolveJunoDubbing('pt-BR', 'en')).toBe('pt-BR');
    expect(resolveJunoDubbing('en-US', 'pt')).toBe('en-US');
  });

  it.each(EDITIONS)('ships the card, compact card and voice clip of every special in %s', edition => {
    for (const face of JUNO_SPECIAL_FACES) {
      const url = junoCardUrl({ id: face, color: null, face }, false, edition);
      const compact = junoCardSrcSet(url)!.split(' ')[0]!;
      expect(compact).toContain('/compact/cards/');
      for (const file of [url, compact, `sounds/${JUNO_SOUNDS[face].sound}${JUNO_DUBBINGS[edition].soundSuffix}.ogg`]) {
        expect(shipped(file), file).toBe(true);
      }
    }
  });

  it('shares ordinary cards and the back between editions', () => {
    expect(isJunoSpecialFace('wild')).toBe(false);
    expect(junoCardUrl({ id: 'w', color: null, face: 'wild' }, false, 'en-US')).toBe('./games/juno/cards/wild.webp');
    expect(junoCardUrl({ id: 't', color: null, face: 'tigrinho' }, true, 'en-US')).toBe('./games/juno/cards/back.webp');
  });
});
