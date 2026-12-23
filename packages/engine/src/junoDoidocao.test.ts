import { describe, expect, it } from 'vitest';
import {
  JUNO_DOIDOCAO_MS,
  JUNO_MAX_DECK_SIZE,
  JUNO_REPORT_MS,
  JUNO_TURN_MS,
  canPlayJuno,
  type JunoAction,
  type JunoCard,
} from './types.js';
import { JunoRooms, actInRound, createJunoDeck, startRound, type JunoRound } from './junoRooms.js';
import { chooseJunoBotAction } from './junoBot.js';

const card = (id: string, color: JunoCard['color'], face: JunoCard['face'], extra: Partial<JunoCard> = {}): JunoCard => ({
  id,
  color,
  face,
  ...extra,
});
const dog = () => card('dog', null, 'doidocao');

/** Player i starts with i + 1 cards named `<i>-<n>`; player 0 also holds the dog. */
function setup(count: number, direction: 1 | -1 = 1): JunoRound {
  const people = Array.from({ length: count }, (_, i) => ({ userId: String(i), name: `P${i}` }));
  const round = startRound(people, 0, true, true, true, true, false, false, true, true, true, true);
  round.discard = [card('top', 'mint', '3')];
  round.color = 'mint';
  round.direction = direction;
  round.players.forEach((player, i) => {
    player.hand = Array.from({ length: i + 1 }, (_, n) => card(`${i}-${n}`, 'coral', '9'));
  });
  round.players[0]!.hand.push(dog());
  return round;
}
const handOwners = (round: JunoRound) => round.players.map(p => p.hand[0]!.id.split('-')[0]);
const playDog = (round: JunoRound, announce = true, now = 1_000) =>
  actInRound(round, '0', { type: 'play', cardId: 'dog', announce }, now);

describe('Juno Doidocão special card', () => {
  it('adds four colorless cards to the 136-card full deck and plays over anything but a pending stack', () => {
    const deck = createJunoDeck(true, true, true, true, true, true, true, true);
    expect(JUNO_MAX_DECK_SIZE).toBe(136);
    expect(deck).toHaveLength(136);
    const dogs = deck.filter(c => c.face === 'doidocao');
    expect(dogs).toHaveLength(4);
    expect(dogs.every(c => c.color === null)).toBe(true);
    const top = card('top', 'sky', '7');
    expect(canPlayJuno(dogs[0]!, dogs, top, 'coral')).toBe(true);
    expect(canPlayJuno(dogs[0]!, dogs, top, 'coral', 2)).toBe(false);
  });

  it.each([2, 3, 4, 5, 6])('hands every whole hand to the next of %i players, clockwise', count => {
    const round = setup(count);
    playDog(round);
    expect(handOwners(round)).toEqual(round.players.map((_, i) => String((i - 1 + count) % count)));
    expect(round.color).toBe('mint');
    expect(round.discard.at(-1)!.id).toBe('dog');
    expect(round.players[round.turn]!.userId).toBe('1');
    expect(round.lastMove?.handPasses).toEqual(
      round.players.map((_, i) => ({ fromUserId: String(i), toUserId: String((i + 1) % count), amount: i + 1 })),
    );
  });

  it.each([2, 3, 4, 5, 6])('follows the reversed play direction with %i players', count => {
    const round = setup(count, -1);
    playDog(round);
    expect(handOwners(round)).toEqual(round.players.map((_, i) => String((i + 1) % count)));
    expect(round.players[round.turn]!.userId).toBe(String(count - 1));
  });

  it('carries egg and flour marks along with the cards', () => {
    const round = setup(3);
    round.players[1]!.hand = [card('1-0', 'sky', '4', { egg: 'heavy', floured: true })];
    playDog(round);
    expect(round.players[2]!.hand).toEqual([card('1-0', 'sky', '4', { egg: 'heavy', floured: true })]);
  });

  it('wins immediately as the last card without moving any hand', () => {
    const round = setup(3);
    round.players[0]!.hand = [dog()];
    playDog(round);
    expect(round.result).toBe('emptyHand');
    expect(round.winnerId).toBe('0');
    expect(round.players.map(p => p.hand.length)).toEqual([0, 2, 3]);
    expect(round.lastMove?.handPasses).toBeUndefined();
    expect(round.doidocaoResolution).toBeUndefined();
  });

  it('works blind under the Memory Curse and clears it', () => {
    const round = setup(3);
    round.memoryCurse = { id: 'curse', targetUserId: '0' };
    playDog(round);
    expect(round.memoryCurse).toBeUndefined();
    expect(handOwners(round)).toEqual(['2', '0', '1']);
  });

  it('pauses the table while the dogs run, then gives the next player a full turn', () => {
    const round = setup(3);
    playDog(round);
    const end = 1_000 + JUNO_DOIDOCAO_MS;
    expect(round.deadline).toBe(end + JUNO_TURN_MS);
    expect(() => actInRound(round, '1', { type: 'draw' }, end - 1)).toThrow('juno_invalid_move');
    actInRound(round, '1', { type: 'draw' }, end);
    expect(round.doidocaoResolution).toBeUndefined();
    expect(round.lastMove).toMatchObject({ type: 'draw', userId: '1' });
  });

  it('drops stale JUNO calls and report windows, keeping the Monarca rule for the author', () => {
    const round = setup(3);
    round.players[2]!.hand = [card('2-0', 'sky', '1')];
    round.players[1]!.announced = true;
    round.reportWindows = [{ id: 'old', targetUserId: '2', deadline: 9_000 }];
    playDog(round, false);
    expect(round.players[0]!.hand.map(c => c.id)).toEqual(['2-0']);
    expect(round.players.map(p => p.announced)).toEqual([false, false, false]);
    expect(round.reportWindows).toEqual([
      { id: expect.any(String), targetUserId: '0', deadline: 1_000 + JUNO_DOIDOCAO_MS + JUNO_REPORT_MS },
    ]);

    const called = setup(3);
    called.players[2]!.hand = [card('2-0', 'sky', '1')];
    playDog(called, true);
    expect(called.players[0]!.announced).toBe(true);
    expect(called.reportWindows).toEqual([]);
  });

  it('lets a bot play it without a color or target', () => {
    expect(chooseJunoBotAction([dog()], card('top', 'sky', '9'), 'sky', null)).toEqual({
      type: 'play',
      cardId: 'dog',
      announce: true,
    });
  });

  it('shows every viewer only public counts, ends the pause when someone leaves, and gates old clients', () => {
    let now = 0;
    const rooms = new JunoRooms({ present: () => true, changed: () => {}, now: () => now });
    const all = [true, true, true, true, true, true, true, true, true, true] as const;
    const { roomId } = rooms.createRoom('voice', { userId: '0', name: 'P0' }, ...all);
    const send = (userId: string, action: JunoAction) => {
      const view = rooms.read(roomId, userId, ...all);
      return rooms.command(roomId, { userId, name: `P${userId}` }, { ...action, gameId: view.game!.id, revision: view.revision }, ...all);
    };
    send('1', { type: 'join' });
    send('2', { type: 'join' });
    expect(send('0', { type: 'start' }).game?.doidocaoEnabled).toBe(true);
    const round = (rooms as unknown as { tables: Map<string, { round: JunoRound }> }).tables.get(roomId)!.round;
    Object.assign(round, { players: setup(3).players, discard: [card('top', 'mint', '3')], color: 'mint' });

    now = 1_000;
    const view = send('0', { type: 'play', cardId: 'dog', announce: true });
    expect(view.game?.hand.map(c => c.id)).toEqual(['2-0', '2-1', '2-2']);
    expect(view.game?.doidocaoResolution).toEqual({ id: view.game?.lastMove?.id, remainingMs: JUNO_DOIDOCAO_MS });
    const wire = JSON.stringify(view.game);
    expect(wire).not.toContain('"0-0"');
    expect(wire).not.toContain('"1-0"');

    expect(() => rooms.read(roomId, '1', true, true, true, true, true, true, true, true, true)).toThrow('juno_update_required');

    const left = send('2', { type: 'leave' });
    expect(left.game?.doidocaoResolution).toBeUndefined();
    expect(rooms.read(roomId, '0', ...all).game?.remainingMs).toBe(JUNO_TURN_MS);
  });
});
