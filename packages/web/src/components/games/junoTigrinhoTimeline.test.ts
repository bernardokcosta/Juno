import { describe, expect, it } from 'vitest';
import {
  JUNO_DOIDOCAO_MS, JUNO_PIZZA_MS, JUNO_TIGRINHO_DEAL_MS, JUNO_TIGRINHO_DRAW, JUNO_TIGRINHO_SNAP_MS, JUNO_TURN_MS,
  type JunoCard, type JunoView,
} from '@juno/engine';
import {
  TIGRINHO_DEAL_SHEET, TIGRINHO_FLIGHT_MS, TIGRINHO_FRAME_MS, TIGRINHO_SNAP_AT_MS, TIGRINHO_SNAP_SHEET,
  projectTigrinhoDeal, tigrinhoDepartures,
} from './junoTigrinhoTimeline';
import { projectPizzaHands } from './junoPizzaTimeline';
import { junoMoveSounds } from './junoSoundCues';
import { JUNO_ASSETS, junoCardSrcSet, junoCardUrl } from './junoAssets';

const cards = (count: number): JunoCard[] => Array.from({ length: count }, (_, i) => ({ id: `c${i}`, color: 'sky', face: '4' }));
const view = (patch: Partial<JunoView>): JunoView => ({
  id: 'g', phase: 'playing', hostId: 'a', options: { specials: true, stacking: false, mode: 'single' }, mode: 'single',
  teams: null, hand: [], partnerHand: [], topCard: null, color: 'sky', direction: 1, currentPlayerId: 'a', drawnCardId: null,
  stackDraw: 0, remainingMs: JUNO_TURN_MS, winnerId: null, result: null, lastMove: null,
  players: [{ userId: 'a', name: 'A', cardCount: 3, announced: false }, { userId: 'b', name: 'B', cardCount: 1, announced: false }],
  ...patch,
});
const tiger: JunoCard = { id: 'tiger', color: null, face: 'tigrinho' };
const dealt = view({
  hand: cards(12), currentPlayerId: 'b',
  players: [{ userId: 'a', name: 'A', cardCount: 12, announced: false }, { userId: 'b', name: 'B', cardCount: 1, announced: false }],
  lastMove: { type: 'play', id: 'm1', userId: 'a', card: tiger, amount: JUNO_TIGRINHO_DRAW, tigrinho: { outcome: 'deal' } },
  tigrinhoResolution: { id: 'm1', remainingMs: JUNO_TIGRINHO_DEAL_MS },
});
const snapping = view({
  lastMove: { type: 'play', id: 'm1', userId: 'a', card: tiger, tigrinho: { outcome: 'transform', face: 'doidocao' } },
  tigrinhoResolution: { id: 'm1', remainingMs: JUNO_TIGRINHO_SNAP_MS },
});

describe('Tigrinho presentation', () => {
  it('fits both supplied animations and all ten flights inside the server pauses', () => {
    const departures = tigrinhoDepartures(JUNO_TIGRINHO_DRAW);
    expect(departures).toHaveLength(10);
    expect(departures).toEqual([...departures].sort((a, b) => a - b));
    expect(departures.at(-1)! + TIGRINHO_FLIGHT_MS).toBeLessThan(JUNO_TIGRINHO_DEAL_MS);
    expect(TIGRINHO_DEAL_SHEET.startMs + TIGRINHO_DEAL_SHEET.frames * TIGRINHO_FRAME_MS).toBeLessThan(JUNO_TIGRINHO_DEAL_MS);
    expect(TIGRINHO_SNAP_SHEET.startMs + TIGRINHO_SNAP_SHEET.frames * TIGRINHO_FRAME_MS).toBeLessThan(JUNO_TIGRINHO_SNAP_MS);
    expect(TIGRINHO_SNAP_AT_MS).toBe(770);
  });

  it('shows each dealt card only once it lands, in the hand and in the public count', () => {
    const start = projectTigrinhoDeal(dealt, 'a', 0);
    expect(start.hand.map(c => c.id)).toEqual(['c0', 'c1']);
    expect(start.players.map(p => p.cardCount)).toEqual([2, 1]);
    const [first] = tigrinhoDepartures(1);
    expect(projectTigrinhoDeal(dealt, 'a', first! + TIGRINHO_FLIGHT_MS).hand).toHaveLength(3);
    expect(projectTigrinhoDeal(dealt, 'a', JUNO_TIGRINHO_DEAL_MS)).toBe(dealt);
    const opponent = { ...dealt, hand: cards(1) };
    expect(projectTigrinhoDeal(opponent, 'b', 0).hand).toHaveLength(1);
    expect(projectTigrinhoDeal(opponent, 'b', 0).players[0]!.cardCount).toBe(2);
    expect(projectTigrinhoDeal(snapping, 'a', 0)).toBe(snapping);
  });

  it('does not take a second card from the author when the drawn power is Pizza', () => {
    const before = view({ hand: cards(3) });
    const after = view({
      hand: cards(3), lastMove: { type: 'play', id: 'm2', userId: 'a', card: { ...tiger, face: 'pizza' }, viaTigrinho: true, pizzaTransfers: [] },
      pizzaResolution: { id: 'm2', remainingMs: JUNO_PIZZA_MS },
    });
    expect(projectPizzaHands(before, after, [], 'a', 0).players[0]!.cardCount).toBe(3);
  });

  it('plays its own sound first and the drawn power sound with the second move', () => {
    const before = view({ hand: [...cards(2), tiger] });
    expect(junoMoveSounds(before, dealt, 'b')).toEqual(['tigrinho']);
    expect(junoMoveSounds(before, snapping, 'b')).toEqual(['tigrinho']);
    expect(junoMoveSounds(before, { ...snapping, tigrinhoResolution: { id: 'm1', remainingMs: 100 } }, 'b')).toEqual([]);
    const power = view({
      currentPlayerId: 'b', doidocaoResolution: { id: 'm2', remainingMs: JUNO_DOIDOCAO_MS },
      lastMove: { type: 'play', id: 'm2', userId: 'a', card: { ...tiger, face: 'doidocao' }, viaTigrinho: true },
    });
    expect(junoMoveSounds(snapping, power, 'b')).toEqual(['doidocao']);
    // The turn cue waits for the thrown cards to land.
    expect(junoMoveSounds(dealt, { ...dealt, tigrinhoResolution: undefined }, 'b')).toEqual(['turn']);
  });

  it('uses the supplied artwork with a compact version, like the other special cards', () => {
    expect(junoCardUrl(tiger)).toBe('./games/juno/cards/tigrinho.webp');
    expect(junoCardSrcSet(junoCardUrl(tiger))).toContain('./games/juno/compact/cards/tigrinho.webp 288w');
    expect(JUNO_ASSETS.tigrinhoDeal).toBe('./games/juno/ui/tigrinho-deal.webp');
  });
});
