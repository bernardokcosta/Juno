import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomInt } from './crypto.js';
import {
  JUNO_DOIDOCAO_MS,
  JUNO_MAX_DECK_SIZE,
  JUNO_PIZZA_MS,
  JUNO_REPORT_MS,
  JUNO_SPECIAL_FACES,
  JUNO_TIGRINHO_DEAL_MS,
  JUNO_TIGRINHO_SNAP_MS,
  JUNO_TURN_MS,
  canPlayJuno,
  type JunoAction,
  type JunoCard,
  type JunoSpecialCounts,
  type JunoTigrinhoFace,
} from './types.js';
import { JunoRooms, actInRound, createJunoDeck, startRound, type JunoRound } from './junoRooms.js';
import { chooseJunoBotAction } from './junoBot.js';

vi.mock('./crypto.js', async original => {
  const real = await original<typeof import('./crypto.js')>();
  return { ...real, randomInt: vi.fn(real.randomInt) };
});
const random = vi.mocked(randomInt as (max: number) => number);
const FACES = JUNO_SPECIAL_FACES.filter((face): face is JunoTigrinhoFace => face !== 'tigrinho');
const ALL = [true, true, true, true, true, true, true, true, true, true, true] as const;

const card = (id: string, color: JunoCard['color'], face: JunoCard['face'], extra: Partial<JunoCard> = {}): JunoCard => ({
  id,
  color,
  face,
  ...extra,
});
const tiger = () => card('tiger', null, 'tigrinho');
const deal = () => random.mockReturnValueOnce(0);
const transform = (face: JunoTigrinhoFace, pool: readonly JunoTigrinhoFace[] = FACES) =>
  random.mockReturnValueOnce(1).mockReturnValueOnce(pool.indexOf(face));

/** Every player holds `cards` coral nines; player 0 also holds the tiger. */
function setup(count = 3, cards = 3, counts?: Partial<JunoSpecialCounts>): JunoRound {
  const people = Array.from({ length: count }, (_, i) => ({ userId: String(i), name: `P${i}` }));
  const round = startRound(people, 0, true, true, true, true, false, false, true, true, true, true, true, counts);
  round.discard = [card('top', 'mint', '3')];
  round.color = 'mint';
  round.players.forEach((player, i) => {
    player.hand = Array.from({ length: cards }, (_, n) => card(`${i}-${n}`, 'coral', '9'));
  });
  round.players[0]!.hand.push(tiger());
  return round;
}
const playTiger = (round: JunoRound, announce = true, now = 1_000) =>
  actInRound(round, '0', { type: 'play', cardId: 'tiger', announce }, now);

function table(count = 3, counts?: Partial<JunoSpecialCounts>) {
  let now = 1_000;
  const rooms = new JunoRooms({ present: () => true, changed: () => {}, now: () => now });
  const { roomId } = rooms.createRoom('voice', { userId: '0', name: '0' }, ...ALL);
  const send = (id: string, action: JunoAction) => {
    const view = rooms.read(roomId, id, ...ALL);
    return rooms.command(roomId, { userId: id, name: id }, { ...action, gameId: view.game!.id, revision: view.revision }, ...ALL);
  };
  for (let i = 1; i < count; i++) send(String(i), { type: 'join' });
  if (counts) send('0', { type: 'options', specialCounts: counts });
  send('0', { type: 'start' });
  const tables = (rooms as unknown as { tables: Map<string, { round: JunoRound }> }).tables;
  const round = tables.get(roomId)!.round;
  Object.assign(round, setup(count, 3, counts), { deadline: now + JUNO_TURN_MS });
  return {
    rooms, roomId, round, send,
    read: (id: string) => rooms.read(roomId, id, ...ALL),
    wait: (ms: number) => { now += ms; },
  };
}

beforeEach(() => { random.mockClear(); });

describe('Juno Tigrinho special card', () => {
  it('adds four colorless cards to the 140-card full deck and plays over anything but a pending stack', () => {
    const deck = createJunoDeck(true, true, true, true, true, true, true, true, true);
    expect(JUNO_MAX_DECK_SIZE).toBe(140);
    expect(deck).toHaveLength(140);
    const tigers = deck.filter(c => c.face === 'tigrinho');
    expect(tigers).toHaveLength(4);
    expect(tigers.every(c => c.color === null)).toBe(true);
    const top = card('top', 'sky', '7');
    expect(canPlayJuno(tigers[0]!, tigers, top, 'coral')).toBe(true);
    expect(canPlayJuno(tigers[0]!, tigers, top, 'coral', 2)).toBe(false);
    expect(chooseJunoBotAction([tiger()], top, 'coral', null)).toEqual({ type: 'play', cardId: 'tiger', announce: true });
  });

  it('lands on each outcome about half the time and on every other special about equally', () => {
    const seen: Record<string, number> = {};
    const rounds = 2_000;
    for (let i = 0; i < rounds; i++) {
      const round = setup(2, 2);
      playTiger(round);
      const result = round.lastMove!.tigrinho!;
      const key = result.outcome === 'deal' ? 'deal' : result.face;
      seen[key] = (seen[key] ?? 0) + 1;
    }
    expect(Object.keys(seen).sort()).toEqual(['deal', ...FACES].sort());
    expect(seen.deal! / rounds).toBeGreaterThan(.45);
    expect(seen.deal! / rounds).toBeLessThan(.55);
    for (const face of FACES) expect(seen[face]! / rounds).toBeGreaterThan(.04);
  });

  it('deals ten cards to whoever played it, keeps the color and passes the turn after the pause', () => {
    const round = setup();
    const expected = round.drawPile.slice(-10).map(c => c.id).reverse();
    deal();
    playTiger(round);
    expect(round.players.map(p => p.hand.length)).toEqual([13, 3, 3]);
    expect(round.players[0]!.hand.slice(3).map(c => c.id)).toEqual(expected);
    expect(round.color).toBe('mint');
    expect(round.discard.at(-1)!.id).toBe('tiger');
    expect(round.players[round.turn]!.userId).toBe('1');
    expect(round.lastMove).toMatchObject({ type: 'play', userId: '0', amount: 10, tigrinho: { outcome: 'deal' } });
    expect(round.tigrinhoResolution?.id).toBe(round.lastMove!.id);
    const end = 1_000 + JUNO_TIGRINHO_DEAL_MS;
    expect(round.deadline).toBe(end + JUNO_TURN_MS);
    expect(() => actInRound(round, '1', { type: 'draw' }, end - 1)).toThrow('juno_invalid_move');
    actInRound(round, '1', { type: 'draw' }, end);
    expect(round.tigrinhoResolution).toBeUndefined();
  });

  it('cancels a JUNO call and its report window when the ten cards arrive', () => {
    const round = setup(3, 1);
    deal();
    playTiger(round, true);
    expect(round.players[0]!.announced).toBe(false);
    expect(round.lastMove!.announced).toBe(false);
    const silent = setup(3, 1);
    deal();
    playTiger(silent, false);
    expect(silent.reportWindows).toEqual([]);
  });

  it('gives what is left when the piles cannot cover ten cards', () => {
    const round = setup();
    round.drawPile = [card('last', 'sky', '1')];
    deal();
    playTiger(round);
    // The previous top card is recycled; the tiger stays on the pile.
    expect(round.lastMove!.amount).toBe(2);
    expect(round.players[0]!.hand).toHaveLength(5);
  });

  it('holds the drawn power until the snap ends, with the turn still on the author', () => {
    const round = setup();
    transform('memory');
    playTiger(round);
    expect(round.lastMove).toMatchObject({ card: { face: 'tigrinho' }, tigrinho: { outcome: 'transform', face: 'memory' } });
    expect(round.memoryCurse).toBeUndefined();
    expect(round.players[round.turn]!.userId).toBe('0');
    const end = 1_000 + JUNO_TIGRINHO_SNAP_MS;
    expect(() => actInRound(round, '0', { type: 'draw' }, end - 1)).toThrow('juno_invalid_move');
    expect(() => actInRound(round, '1', { type: 'draw' }, end - 1)).toThrow('juno_invalid_move');
  });

  it.each(FACES)('runs the real %s power exactly once after the snap', face => {
    const game = table();
    transform(face);
    const first = game.send('0', { type: 'play', cardId: 'tiger', announce: true });
    expect(first.game!.lastMove).toMatchObject({ card: { face: 'tigrinho' }, tigrinho: { outcome: 'transform', face } });
    expect(first.game!.topCard!.face).toBe('tigrinho');
    expect(first.game!.tigrinhoResolution).toEqual({ id: first.game!.lastMove!.id, remainingMs: JUNO_TIGRINHO_SNAP_MS });
    game.wait(JUNO_TIGRINHO_SNAP_MS - 1);
    expect(game.read('2').revision).toBe(first.revision);

    game.wait(1);
    const after = game.read('2');
    const move = after.game!.lastMove!;
    expect(after.revision).toBeGreaterThan(first.revision);
    expect(move).toMatchObject({ type: 'play', userId: '0', viaTigrinho: true, card: { id: 'tiger', face } });
    expect(move.id).not.toBe(first.game!.lastMove!.id);
    expect(after.game!.tigrinhoResolution).toBeUndefined();
    expect(after.game!.topCard).toMatchObject({ id: 'tiger', face });
    expect(after.game!.currentPlayerId).toBe('1');
    expect(game.round.color).toBe('mint');
    // The real card never stops being a Tigrinho, so recycling keeps the deck intact.
    expect(game.round.discard.at(-1)!.face).toBe('tigrinho');

    const total = after.game!.players.reduce((sum, p) => sum + p.cardCount, 0);
    expect(total).toBe(9);
    const effects: Record<JunoTigrinhoFace, () => void> = {
      memory: () => expect(after.game!.memoryCurse?.targetUserId).toBe('1'),
      intoxicated: () => expect(after.game!.intoxication?.targetUserId).toBe('1'),
      pizza: () => {
        expect(move.pizzaTransfers!.length).toBeGreaterThan(0);
        expect(after.game!.pizzaResolution).toEqual({ id: move.id, remainingMs: JUNO_PIZZA_MS });
      },
      monarch: () => {
        const target = game.round.players.find(p => p.userId === move.targetUserId)!;
        expect(target.userId).not.toBe('0');
        expect(target.hand.map(c => c.id)).toEqual(['0-0', '0-1', '0-2']);
      },
      zika: () => expect(move).toMatchObject({ targetUserId: '1', amount: 0 }),
      galinhauves: () => {
        expect(move.targetUserId).toBe('1');
        expect(game.round.players[1]!.hand.some(c => c.egg === 'heavy')).toBe(true);
      },
      doidocao: () => {
        expect(game.round.players.map(p => p.hand[0]!.id)).toEqual(['2-0', '0-0', '1-0']);
        expect(after.game!.doidocaoResolution).toEqual({ id: move.id, remainingMs: JUNO_DOIDOCAO_MS });
      },
    };
    effects[face]();
    const again = game.read('2');
    expect(again.revision).toBe(after.revision);
    expect(again.game!.lastMove!.id).toBe(move.id);
  });

  it('only turns into specials in play, and into any of them when it is alone in the deck', () => {
    const none = { memory: 0, intoxicated: 0, pizza: 0, monarch: 0, zika: 0, galinhauves: 0, doidocao: 0 };
    const some = setup(3, 3, { ...none, zika: 4, pizza: 1 });
    transform('zika', ['pizza', 'zika']);
    playTiger(some);
    expect(random.mock.calls.at(-1)).toEqual([2]);
    expect(some.lastMove!.tigrinho).toEqual({ outcome: 'transform', face: 'zika' });
    expect(some.memoryEnabled).toBe(false);

    const alone = setup(3, 3, none);
    expect(alone.specials && alone.memoryEnabled && alone.doidocaoEnabled).toBe(true);
    transform('doidocao');
    playTiger(alone);
    expect(random.mock.calls.at(-1)).toEqual([FACES.length]);
    const off = setup(3, 3, { tigrinho: 0 });
    expect(off.tigrinhoEnabled).toBe(false);
  });

  it('wins immediately as the last card, without a draw or a power', () => {
    const round = setup(3, 0);
    playTiger(round);
    expect(round).toMatchObject({ winnerId: '0', result: 'emptyHand' });
    expect(round.lastMove!.tigrinho).toBeUndefined();
    expect(round.tigrinhoResolution).toBeUndefined();
  });

  it('keeps the JUNO call through the snap and gives opponents the full report window after it', () => {
    const called = setup(3, 1);
    transform('memory');
    playTiger(called, true);
    expect(called.players[0]!.announced).toBe(true);
    actInRound(called, '1', { type: 'play', cardId: '1-0' }, 1_000 + JUNO_TIGRINHO_SNAP_MS);
    expect(called.players[0]!.announced).toBe(true);

    const silent = setup(3, 1);
    transform('memory');
    playTiger(silent, false);
    const [window] = silent.reportWindows;
    expect(window!.deadline).toBe(1_000 + JUNO_TIGRINHO_SNAP_MS + JUNO_REPORT_MS);
    actInRound(silent, '2', { type: 'report', targetUserId: '0', opportunityId: window!.id }, window!.deadline - 1);
    expect(silent.players[0]!.hand).toHaveLength(3);
  });

  it('refuses plays while a drawn Pizza or Doidocão pauses the table again', () => {
    const round = setup();
    transform('pizza');
    playTiger(round);
    expect(() => actInRound(round, '1', { type: 'draw' }, 1_000 + JUNO_TIGRINHO_SNAP_MS)).toThrow('juno_invalid_move');
    expect(round.pizzaResolution).toBeDefined();
  });

  it('survives another player leaving mid-snap and is dropped when its author leaves', () => {
    const other = table(4);
    transform('doidocao');
    other.send('0', { type: 'play', cardId: 'tiger' });
    other.send('3', { type: 'leave' });
    expect(other.round.tigrinhoResolution?.power?.face).toBe('doidocao');
    other.wait(JUNO_TIGRINHO_SNAP_MS);
    expect(other.read('1').game!.lastMove).toMatchObject({ viaTigrinho: true, card: { face: 'doidocao' } });

    const author = table(3);
    transform('memory');
    author.send('0', { type: 'play', cardId: 'tiger' });
    author.send('0', { type: 'leave' });
    const view = author.read('1').game!;
    expect(view.tigrinhoResolution).toBeUndefined();
    expect(view.currentPlayerId).toBe('1');
    author.wait(JUNO_TIGRINHO_SNAP_MS);
    expect(author.read('1').game!.memoryCurse).toBeUndefined();
  });

  it('never tells anyone else which ten cards were dealt', () => {
    const game = table();
    deal();
    game.send('0', { type: 'play', cardId: 'tiger' });
    const dealt = game.round.players[0]!.hand.slice(3).map(c => c.id);
    expect(dealt).toHaveLength(10);
    for (const viewer of ['1', '2', 'watcher']) {
      const wire = JSON.stringify(game.read(viewer));
      for (const id of dealt) expect(wire).not.toContain(id);
    }
    expect(game.read('0').game!.hand).toHaveLength(13);
  });

  it('requires a client that knows the card', () => {
    const game = table();
    expect(game.read('0').supportsTigrinho).toBe(true);
    expect(() => game.rooms.read(game.roomId, '1', ...(ALL.slice(0, 10) as unknown as typeof ALL))).toThrow('juno_update_required');
  });
});
