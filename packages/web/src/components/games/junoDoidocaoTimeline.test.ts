import { describe, expect, it } from 'vitest';
import { JUNO_DOIDOCAO_MS, JUNO_TURN_MS, type JunoCard, type JunoView } from '@juno/engine';
import {
  DOIDOCAO_ARRIVAL_MS, DOIDOCAO_PICKUP_MS, doidocaoRoute, doidocaoStage, projectDoidocaoHands,
} from './junoDoidocaoTimeline';
import { junoMoveSounds } from './junoSoundCues';
import { JUNO_ASSETS, junoCardSrcSet, junoCardUrl } from './junoAssets';

const card = (id: string): JunoCard => ({ id, color: 'sky', face: '4' });
const view = (patch: Partial<JunoView>): JunoView => ({
  id: 'g', phase: 'playing', hostId: 'a', options: { specials: true, stacking: false, mode: 'single' }, mode: 'single',
  teams: null, hand: [], partnerHand: [], topCard: null, color: 'sky', direction: 1, currentPlayerId: 'a', drawnCardId: null,
  stackDraw: 0, remainingMs: JUNO_TURN_MS, winnerId: null, result: null, lastMove: null,
  players: [{ userId: 'a', name: 'A', cardCount: 3, announced: false }, { userId: 'b', name: 'B', cardCount: 1, announced: false }],
  ...patch,
});
const before = view({ hand: [card('a1'), card('a2'), { id: 'dog', color: null, face: 'doidocao' }] });
const after = view({
  hand: [card('b1')], currentPlayerId: 'b',
  players: [{ userId: 'a', name: 'A', cardCount: 1, announced: false }, { userId: 'b', name: 'B', cardCount: 2, announced: false }],
  lastMove: {
    type: 'play', id: 'm1', userId: 'a', card: { id: 'dog', color: null, face: 'doidocao' },
    handPasses: [{ fromUserId: 'a', toUserId: 'b', amount: 2 }, { fromUserId: 'b', toUserId: 'a', amount: 1 }],
  },
  doidocaoResolution: { id: 'm1', remainingMs: JUNO_DOIDOCAO_MS },
});

describe('Doidocão presentation', () => {
  it('goes from the old hands to the dogs to the new hands within the server pause', () => {
    expect(doidocaoStage(0)).toBe('gather');
    expect(doidocaoStage(DOIDOCAO_PICKUP_MS)).toBe('carried');
    expect(doidocaoStage(DOIDOCAO_ARRIVAL_MS)).toBe('deal');
    expect(doidocaoStage(JUNO_DOIDOCAO_MS)).toBeNull();
  });

  it('keeps the previous hand, without the played card, until the pickup', () => {
    const gathering = projectDoidocaoHands(before, after, 0);
    expect(gathering.hand.map(c => c.id)).toEqual(['a1', 'a2']);
    expect(gathering.players.map(p => p.cardCount)).toEqual([2, 1]);
    expect(projectDoidocaoHands(before, after, DOIDOCAO_PICKUP_MS)).toBe(after);
  });

  it('runs from one hand to the next facing the way it travels', () => {
    const center = { x: 500, y: 300 };
    const right = doidocaoRoute({ x: 100, y: 300 }, { x: 500, y: 60 }, center);
    expect(right.facing).toBe(1);
    expect(right.path[0]).toEqual({ x: 100, y: 300 });
    expect(right.path.at(-1)).toEqual({ x: 500, y: 60 });
    expect(doidocaoRoute({ x: 900, y: 300 }, { x: 500, y: 560 }, center).facing).toBe(-1);
  });

  it('sends the two dogs of a two-player table around opposite sides', () => {
    const top = { x: 540, y: 60 }, bottom = { x: 500, y: 560 }, center = { x: 500, y: 300 };
    const up = doidocaoRoute(bottom, top, center), down = doidocaoRoute(top, bottom, center);
    expect(up.path[6]!.x).toBeGreaterThan(560);
    expect(down.path[6]!.x).toBeLessThan(460);
  });

  it('plays its own clip once and holds the turn cue until the dogs arrive', () => {
    expect(junoMoveSounds(before, after, 'b')).toEqual(['doidocao']);
    const resumed = view({ ...after, doidocaoResolution: undefined });
    expect(junoMoveSounds(after, resumed, 'b')).toEqual(['turn']);
    expect(junoMoveSounds(after, resumed, 'a')).toEqual([]);
    const late = view({ ...after, doidocaoResolution: { id: 'm1', remainingMs: 200 } });
    expect(junoMoveSounds(before, late, 'b')).toEqual([]);
  });

  it('serves relative artwork with the compact variant', () => {
    const url = junoCardUrl({ id: 'dog', color: null, face: 'doidocao' });
    expect(url).toBe('./games/juno/cards/doidocao.webp');
    expect(junoCardSrcSet(url)).toBe('./games/juno/compact/cards/doidocao.webp 288w, ./games/juno/cards/doidocao.webp 720w');
    expect(JUNO_ASSETS.doidocaoRun).toBe('./games/juno/ui/doidocao-run.webp');
  });
});
