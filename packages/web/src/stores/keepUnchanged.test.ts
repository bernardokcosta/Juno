import { describe, expect, it } from 'vitest';
import { keepUnchanged } from './keepUnchanged';

const card = (id: string) => ({ id, color: 'coral', face: '5' });

describe('keepUnchanged', () => {
  it('gives back the old object when nothing changed', () => {
    const prev = { revision: 1, game: { hand: [card('a')], topCard: null } };
    expect(keepUnchanged(prev, structuredClone(prev))).toBe(prev);
  });

  it('keeps every other card when one leaves the middle of the hand', () => {
    const prev = [card('a'), card('b'), card('c')];
    const next = keepUnchanged(prev, [card('a'), card('c')]);
    expect(next).toEqual([card('a'), card('c')]);
    expect(next[0]).toBe(prev[0]);
    expect(next[1]).toBe(prev[2]);
  });

  it('replaces only the player who changed, and the list around them', () => {
    const prev = { players: [{ userId: 'a', cardCount: 7 }, { userId: 'b', cardCount: 7 }], options: { mode: 'single' } };
    const next = keepUnchanged(prev, { players: [{ userId: 'a', cardCount: 6 }, { userId: 'b', cardCount: 7 }], options: { mode: 'single' } });
    expect(next.players).toEqual([{ userId: 'a', cardCount: 6 }, { userId: 'b', cardCount: 7 }]);
    expect(next.players).not.toBe(prev.players);
    expect(next.players[1]).toBe(prev.players[1]);
    expect(next.options).toBe(prev.options);
  });

  it('never carries over what the new state no longer has', () => {
    const prev: { hand: object[]; memoryCurse?: object } = { hand: [card('a')], memoryCurse: { id: 'x' } };
    const next = keepUnchanged(prev, { hand: [] });
    expect(next).toEqual({ hand: [] });
    expect('memoryCurse' in next).toBe(false);
    expect(keepUnchanged<{ hand: object[]; memoryCurse?: undefined }>({ hand: [] }, { hand: [], memoryCurse: undefined })).toHaveProperty('memoryCurse');
  });

  it('notices a new order, and null against an object', () => {
    const prev = [card('a'), card('b')];
    expect(keepUnchanged(prev, [card('b'), card('a')])).toEqual([card('b'), card('a')]);
    expect(keepUnchanged({ game: { id: 'g' } }, { game: null })).toEqual({ game: null });
    expect(keepUnchanged({ game: null }, { game: { id: 'g' } })).toEqual({ game: { id: 'g' } });
  });
});
