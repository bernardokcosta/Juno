import { JUNO_SPECIAL_FACES, type JunoCard, type JunoColor, type JunoSpecialFace } from '@juno/engine';

const ROOT = './games/juno';
export const JUNO_MUSIC_URL = `${ROOT}/music/charting-the-dark.mp3`;
/**
 * Only editions with real, supplied media are selectable. UI language is separate.
 * An edition holds every special card: `<cards>/<face>.webp` and `<sound><soundSuffix>.ogg`.
 */
export const JUNO_DUBBINGS = {
  'pt-BR': { languageCode: 'pt', cards: `${ROOT}/cards`, soundSuffix: '' },
  'en-US': { languageCode: 'en', cards: `${ROOT}/cards/en-US`, soundSuffix: '_en_us' },
} as const;
export type JunoDubbingLanguage = keyof typeof JUNO_DUBBINGS;
/** Match the game's UI language if a real edition exists; otherwise use supplied pt-BR. */
export function resolveJunoDubbing(selection: 'auto' | JunoDubbingLanguage, language: string): JunoDubbingLanguage {
  if (selection !== 'auto') return selection;
  const base = language.toLowerCase().split('-')[0];
  return (Object.keys(JUNO_DUBBINGS) as JunoDubbingLanguage[]).find(edition => edition.toLowerCase().split('-')[0] === base) ?? 'pt-BR';
}
export const JUNO_PALETTE: Record<JunoColor, string> = { coral: '#ff315e', amber: '#ffce29', mint: '#31e43c', sky: '#1297ff' };
export const JUNO_ASSETS = {
  background: `${ROOT}/ui/background.webp`, logo: `${ROOT}/ui/logo.svg`, orbit: `${ROOT}/ui/orbit.svg`,
  avatarFrame: `${ROOT}/ui/avatar-frame.svg`, playerPlate: `${ROOT}/ui/player-plate.svg`,
  primary: `${ROOT}/ui/button-primary.svg`, secondary: `${ROOT}/ui/button-secondary.svg`,
  crown: `${ROOT}/ui/crown.svg`, gold: `${ROOT}/ui/medal-gold.svg`, silver: `${ROOT}/ui/medal-silver.svg`,
  bronze: `${ROOT}/ui/medal-bronze.svg`, rankingRow: `${ROOT}/ui/ranking-row.svg`,
  hammer: `${ROOT}/ui/hammer.gif`, hammerStill: `${ROOT}/ui/hammer-still.webp`,
  pizza: `${ROOT}/ui/pizza.webp`, flour: `${ROOT}/ui/flour.webp`,
  flourParticle: `${ROOT}/ui/flour-particle.webp`, flourImpact: `${ROOT}/ui/flour-impact.webp`,
  memoryWalk: `${ROOT}/ui/memory-walk.webp`, memoryKeepsakes: `${ROOT}/ui/memory-keepsakes.webp`, smoke: `${ROOT}/ui/smoke.webp`,
  chicken: `${ROOT}/ui/chicken.webp`, eggHeavy: `${ROOT}/ui/egg-heavy.webp`, eggLight: `${ROOT}/ui/egg-light.webp`,
  doidocao: `${ROOT}/ui/doidocao.webp`, doidocaoRun: `${ROOT}/ui/doidocao-run.webp`,
  tigrinho: `${ROOT}/ui/tigrinho.webp`, tigrinhoDeal: `${ROOT}/ui/tigrinho-deal.webp`, tigrinhoSnap: `${ROOT}/ui/tigrinho-snap.webp`,
  stack: {
    plus: `${ROOT}/ui/stack-plus.webp`,
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), `${ROOT}/ui/stack-${i}.webp`])),
  } as Record<'0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9', string> & { plus: string },
};

/** Largest displayed slot, including room for its hover effect; cards grow on tall screens. */
export const JUNO_CARD_SIZES = '(min-width: 1000px) and (min-height: 1100px) 160px, (min-height: 860px) 120px, 96px';
export function junoCardSrcSet(url: string): string | undefined {
  if (url !== JUNO_ASSETS.flour && url !== JUNO_ASSETS.eggHeavy && url !== JUNO_ASSETS.eggLight && !url.startsWith(`${ROOT}/cards/`)) return;
  return `${ROOT}/compact${url.slice(ROOT.length)} 288w, ${url} 720w`;
}

export function isJunoSpecialFace(face: string): face is JunoSpecialFace {
  return (JUNO_SPECIAL_FACES as readonly string[]).includes(face);
}

/** Opaque runtime ids are never artwork paths; opponents always use the same back. */
export function junoCardUrl(card?: JunoCard, back = false, dubbing: JunoDubbingLanguage = 'pt-BR'): string {
  if (back || !card) return `${ROOT}/cards/back.webp`;
  if (isJunoSpecialFace(card.face)) return `${JUNO_DUBBINGS[dubbing].cards}/${card.face}.webp`;
  if (card.face === 'wild' || card.face === 'draw4') return `${ROOT}/cards/${card.face}.webp`;
  return `${ROOT}/cards/${card.color}-${card.face}.webp`;
}
