import { describe, expect, it, vi } from 'vitest';
import {
  JUNO_SPECIAL_FACES,
  JUNO_SPECIAL_PRESETS,
  JUNO_TURN_MS,
  canPlayJuno,
  defaultJunoSpecialCounts,
  junoSpecialPresetOf,
  uniformJunoSpecialCounts,
  type JunoAction,
  type JunoCard,
  type JunoScoreboard,
  type JunoSettlement,
} from './types.js';
import { createJunoDeck, JunoRooms, startRound, actInRound, type JunoRound } from './junoRooms.js';

const card = (id: string, face: JunoCard['face'] = '3', color: JunoCard['color'] = 'coral'): JunoCard => ({
  id,
  face,
  color,
});

function round(count = 3): JunoRound {
  return {
    players: Array.from({ length: count }, (_, i) => ({
      userId: String(i),
      name: String(i),
      hand: [card(`a${i}`), card(`b${i}`, '5', 'sky'), card(`c${i}`, '8', 'mint')],
      announced: false,
    })),
    drawPile: Array.from({ length: 30 }, (_, i) => card(`d${i}`, '9', 'amber')),
    discard: [card('top')],
    color: 'coral',
    direction: 1,
    turn: 0,
    drawnCardId: null,
    deadline: 45_000,
    winnerId: null,
    result: null,
    lastMove: null,
    blockedTurns: 0,
    reportWindows: [],
    specials: true,
    stacking: false,
    stackDraw: 0,
    duos: false,
    teams: null,
  };
}

describe('Juno authoritative rules', () => {
  it('builds 108 unique cards and deals seven with a numeric first discard', () => {
    const deck = createJunoDeck();
    expect(deck).toHaveLength(108);
    expect(new Set(deck.map(c => c.id)).size).toBe(108);
    expect(deck.filter(c => c.face === 'draw4')).toHaveLength(4);
    const state = startRound([{ userId: 'a', name: 'A' }, { userId: 'b', name: 'B' }], 0);
    expect(state.players.every(p => p.hand.length === 7)).toBe(true);
    expect(state.discard[0]?.face).toMatch(/^\d$/);
    expect(state.drawPile.length + 15).toBe(108);
  });

  it('refuses out-of-turn, unowned and illegal cards without mutations', () => {
    const state = round();
    const before = JSON.stringify(state);
    expect(() => actInRound(state, '1', { type: 'draw' }, 0)).toThrow('juno_not_your_turn');
    expect(() => actInRound(state, '0', { type: 'play', cardId: 'a1' }, 0)).toThrow('juno_invalid_move');
    expect(() => actInRound(state, '0', { type: 'play', cardId: 'b0' }, 0)).toThrow('juno_invalid_move');
    expect(JSON.stringify(state)).toBe(before);
  });

  it.each([
    ['skip', 2, 1],
    ['reverse', 2, -1],
    ['draw2', 2, 1],
  ] as const)('applies %s', (face, turn, direction) => {
    const state = round();
    state.players[0]!.hand[0] = card('special', face);
    actInRound(state, '0', { type: 'play', cardId: 'special' }, 0);
    expect(state.turn).toBe(turn);
    expect(state.direction).toBe(direction);
    if (face === 'draw2') expect(state.players[1]!.hand).toHaveLength(5);
  });

  it('reverse acts as skip with two players', () => {
    const state = round(2);
    state.players[0]!.hand[0] = card('r', 'reverse');
    actInRound(state, '0', { type: 'play', cardId: 'r' }, 0);
    expect(state.turn).toBe(0);
  });

  it('requires a wild color and forbids +4 while holding the active color', () => {
    const state = round();
    state.players[0]!.hand.push(card('wild', 'draw4', null));
    expect(() => actInRound(state, '0', { type: 'play', cardId: 'wild', color: 'sky' }, 0)).toThrow(
      'juno_invalid_move',
    );
    state.players[0]!.hand = [card('wild', 'draw4', null), card('other', '2', 'mint')];
    expect(() => actInRound(state, '0', { type: 'play', cardId: 'wild' }, 0)).toThrow('juno_invalid_move');
    actInRound(state, '0', { type: 'play', cardId: 'wild', color: 'sky', announce: true }, 0);
    expect(state.color).toBe('sky');
    expect(state.players[1]!.hand).toHaveLength(7);
    expect(state.turn).toBe(2);
  });

  it('allows only the drawn card after drawing; pass cannot precede a draw', () => {
    const state = round();
    state.drawPile.push(card('new', '3', 'sky'));
    expect(() => actInRound(state, '0', { type: 'pass' }, 0)).toThrow('juno_invalid_move');
    actInRound(state, '0', { type: 'draw' }, 0);
    expect(state.drawnCardId).toBe('new');
    expect(() => actInRound(state, '0', { type: 'draw' }, 0)).toThrow('juno_invalid_move');
    expect(() => actInRound(state, '0', { type: 'play', cardId: 'a0' }, 0)).toThrow('juno_invalid_move');
    actInRound(state, '0', { type: 'play', cardId: 'new' }, 0);
    expect(state.turn).toBe(1);
  });

  it('automatically passes after drawing an unplayable card', () => {
    const state = round();
    actInRound(state, '0', { type: 'draw' }, 0);
    expect(state.turn).toBe(1);
  });

  it.each([true, false])('announcing Juno = %s never automatically draws a missed-call penalty', announce => {
    const state = round();
    state.players[0]!.hand.pop();
    actInRound(state, '0', { type: 'play', cardId: 'a0', announce }, 0);
    expect(state.players[0]!.hand).toHaveLength(1);
    expect(state.players[0]!.announced).toBe(announce);
  });

  it('confirms an explicit JUNO call without extending the turn and honors it on the next play', () => {
    const state = round();
    state.players[0]!.hand.pop();
    actInRound(state, '0', { type: 'announce' }, 1000);
    expect(state.lastMove).toMatchObject({ type: 'announce', userId: '0', announced: true });
    expect(state.deadline).toBe(45_000);
    expect(() => actInRound(state, '0', { type: 'announce' }, 1001)).toThrow('juno_invalid_move');
    actInRound(state, '0', { type: 'play', cardId: 'a0' }, 1002);
    expect(state.players[0]!.hand).toHaveLength(1);
    expect(state.players[0]!.announced).toBe(true);
  });

  it('rejects premature/out-of-turn JUNO calls and clears a call when drawing', () => {
    const state = round();
    expect(() => actInRound(state, '0', { type: 'announce' }, 0)).toThrow('juno_invalid_move');
    expect(() => actInRound(state, '1', { type: 'announce' }, 0)).toThrow('juno_not_your_turn');
    state.players[0]!.hand.pop();
    actInRound(state, '0', { type: 'announce' }, 0);
    actInRound(state, '0', { type: 'draw' }, 1);
    expect(state.players[0]!.announced).toBe(false);
  });

  it('applies final-card penalties before recording a winner', () => {
    const state = round();
    state.players[0]!.hand = [card('last', 'draw2')];
    actInRound(state, '0', { type: 'play', cardId: 'last' }, 0);
    expect(state.winnerId).toBe('0');
    expect(state.players[1]!.hand).toHaveLength(5);
  });

  it('recycles discards without drawing the top card and conserves the deck', () => {
    const state = round();
    state.drawPile = [];
    state.discard.unshift(card('recycled', '9', 'sky'));
    actInRound(state, '0', { type: 'draw' }, 0);
    expect(state.players[0]!.hand.some(c => c.id === 'recycled')).toBe(true);
    expect(state.discard.map(c => c.id)).toEqual(['top']);
  });

  it('ends a blocked full cycle instead of hanging forever', () => {
    const state = round();
    state.drawPile = [];
    for (const p of state.players) p.hand = [card(`blocked${p.userId}`, '9', 'sky')];
    for (const p of state.players) actInRound(state, p.userId, { type: 'draw' }, 0);
    expect(state.result).toBe('stalemate');
  });

  it.each([2, 3, 4])('completes randomized %s-player rounds while conserving every card', count => {
    for (let sample = 0; sample < 20; sample++) {
      const state = startRound(
        Array.from({ length: count }, (_, i) => ({ userId: String(i), name: String(i) })),
        0,
      );
      const original = new Set(
        [...state.drawPile, ...state.discard, ...state.players.flatMap(p => p.hand)].map(c => c.id),
      );
      let moves = 0;
      while (!state.result && moves++ < 5_000) {
        const player = state.players[state.turn]!;
        const playable = player.hand.find(
          c =>
            (!state.drawnCardId || c.id === state.drawnCardId) &&
            canPlayJuno(c, player.hand, state.discard.at(-1)!, state.color),
        );
        actInRound(
          state,
          player.userId,
          playable
            ? { type: 'play', cardId: playable.id, color: 'mint', announce: true }
            : { type: state.drawnCardId ? 'pass' : 'draw' },
          moves,
        );
        const cards = [...state.drawPile, ...state.discard, ...state.players.flatMap(p => p.hand)];
        expect(cards).toHaveLength(108);
        expect(new Set(cards.map(c => c.id))).toEqual(original);
      }
      expect(state.result).toBeTruthy();
    }
  });
});

describe('Juno rooms, privacy, multi-room and lifecycle', () => {
  function setup() {
    let now = 0;
    const seated = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    const changed = vi.fn();
    const rooms = new JunoRooms({ present: (_channel, id) => seated.has(id), changed, now: () => now });
    const { roomId } = rooms.createRoom('voice', { userId: 'a', name: 'a' });
    const send = (id: string, action: JunoAction, six = false) => {
      const snapshot = rooms.read(roomId, id, false, false, false, six);
      return rooms.command(
        roomId,
        { userId: id, name: id },
        { ...action, gameId: snapshot.game!.id, revision: snapshot.revision },
        false,
        false,
        false,
        six,
      );
    };
    return { rooms, roomId, seated, changed, send, setTime: (value: number) => { now = value; } };
  }

  it('supports multiple independent rooms in the same voice channel', () => {
    const rooms = new JunoRooms({ present: () => true, changed: vi.fn(), now: () => 0 });
    const r1 = rooms.createRoom('voice', { userId: 'a', name: 'Alice' });
    const r2 = rooms.createRoom('voice', { userId: 'b', name: 'Bob' });
    expect(r1.roomId).not.toBe(r2.roomId);
    expect(rooms.hasActiveRooms()).toBe(true);
    const list = rooms.listRooms('voice');
    expect(list).toHaveLength(2);
    expect(list.map(r => r.hostId).sort()).toEqual(['a', 'b']);
    expect(rooms.listRooms('other-channel')).toEqual([]);
  });

  it('caps seats at six, rejects late joins, and never serializes hidden cards', () => {
    const { rooms, roomId, send } = setup();
    rooms.read(roomId, 'a', false, false, false, true);
    for (const id of ['b', 'c', 'd', 'e', 'f']) send(id, { type: 'join' }, true);
    expect(() => send('g', { type: 'join' }, true)).toThrow('juno_full');
    send('a', { type: 'start' }, true);
    const a = rooms.read(roomId, 'a', false, false, false, true);
    const b = rooms.read(roomId, 'b', false, false, false, true);
    expect(a.game!.hand).toHaveLength(7);
    expect(rooms.read(roomId, 'g', false, false, false, true).game!.hand).toEqual([]);
    for (const c of b.game!.hand) expect(JSON.stringify(a)).not.toContain(`"${c.id}"`);
    expect(() => send('g', { type: 'join' }, true)).toThrow('juno_in_progress');
  });

  it('requires every seated human on a six-capable client before growing beyond four', () => {
    const { rooms, roomId, send } = setup();
    send('b', { type: 'join' }, true);
    send('c', { type: 'join' }, true);
    send('d', { type: 'join' });
    rooms.read(roomId, 'a', false, false, false, true);
    expect(() => send('e', { type: 'join' }, true)).toThrow('juno_update_required');
    expect(() => send('a', { type: 'addBot' }, true)).toThrow('juno_update_required');
    expect(() => send('e', { type: 'join' })).toThrow('juno_update_required');
    send('d', { type: 'leave' });
    send('e', { type: 'join' }, true);
    expect(rooms.read(roomId, 'e', false, false, false, true).game!.players).toHaveLength(4);
    send('f', { type: 'join' }, true);
    expect(rooms.read(roomId, 'f', false, false, false, true).game!.players).toHaveLength(5);
    expect(() => rooms.read(roomId, 'f')).toThrow('juno_update_required');
    send('a', { type: 'start' }, true);
    expect(rooms.read(roomId, 'a', false, false, false, true).game!.phase).toBe('playing');
    expect(() => rooms.read(roomId, 'a')).toThrow('juno_update_required');
  });

  it('keeps six protection on the starter roster after departures, and leave without six still succeeds', () => {
    const { rooms, roomId, send } = setup();
    rooms.read(roomId, 'a', false, false, false, true);
    for (const id of ['b', 'c', 'd', 'e', 'f']) send(id, { type: 'join' }, true);
    send('a', { type: 'start' }, true);
    send('e', { type: 'leave' }, true);
    send('f', { type: 'leave' }, true);
    expect(rooms.read(roomId, 'a', false, false, false, true).game!.players).toHaveLength(4);
    expect(() => rooms.read(roomId, 'a')).toThrow('juno_update_required');
    const snapshot = rooms.read(roomId, 'd', false, false, false, true);
    const left = rooms.command(roomId, { userId: 'd', name: 'd' }, {
      type: 'leave',
      gameId: snapshot.game!.id,
      revision: snapshot.revision,
    });
    expect(left.game).toBeNull();
    expect(left.supportsSix).toBe(true);
  });

  it('completes a randomized six-player round while conserving every card', () => {
    const { rooms, roomId, send } = setup();
    rooms.read(roomId, 'a', false, false, false, true);
    for (const id of ['b', 'c', 'd', 'e', 'f']) send(id, { type: 'join' }, true);
    send('a', { type: 'start' }, true);
    for (let i = 0; i < 5_000; i++) {
      const view = rooms.read(roomId, 'a', false, false, false, true).game!;
      if (view.phase === 'finished') break;
      const own = rooms.read(roomId, view.currentPlayerId!, false, false, false, true).game!;
      const playable = own.hand.find(
        c => (!own.drawnCardId || c.id === own.drawnCardId) && canPlayJuno(c, own.hand, own.topCard!, own.color!),
      );
      send(
        own.currentPlayerId!,
        playable
          ? { type: 'play', cardId: playable.id, color: 'mint', announce: true }
          : { type: own.drawnCardId ? 'pass' : 'draw' },
        true,
      );
    }
    const done = rooms.read(roomId, 'a', false, false, false, true).game!;
    expect(done.phase).toBe('finished');
    expect(done.players).toHaveLength(6);
    expect(done.winnerId ?? done.result).toBeTruthy();
  });

  it('rejects repeated commands and non-host starts', () => {
    const { rooms, roomId, send } = setup();
    send('b', { type: 'join' });
    expect(() => send('b', { type: 'start' })).toThrow('juno_host_required');
    const old = rooms.read(roomId, 'a');
    send('a', { type: 'start' });
    expect(() =>
      rooms.command(roomId, { userId: 'a', name: 'a' }, {
        type: 'start',
        gameId: old.game!.id,
        revision: old.revision,
      }),
    ).toThrow('juno_stale');
  });

  it('lets a seated player leave outside their turn with a revision from before the turn changed', () => {
    const { rooms, roomId, send, setTime } = setup();
    send('b', { type: 'join' });
    send('c', { type: 'join' });
    send('a', { type: 'start' });
    const old = rooms.read(roomId, 'c');
    setTime(JUNO_TURN_MS);
    const current = rooms.read(roomId, 'c');
    expect(current.revision).toBeGreaterThan(old.revision);
    expect(current.game!.currentPlayerId).toBe('b');
    const left = rooms.command(roomId, { userId: 'c', name: 'c' }, {
      type: 'leave',
      gameId: old.game!.id,
      revision: old.revision,
    });
    expect(left.game!.players.map(p => p.userId)).toEqual(['a', 'b']);
    expect(left.game!.currentPlayerId).toBe('b');
  });

  it('rejects a stale leave from a previous seat, another game, or a future revision', () => {
    const { rooms, roomId, send } = setup();
    send('b', { type: 'join' });
    const old = rooms.read(roomId, 'b');
    send('b', { type: 'leave' });
    send('b', { type: 'join' });
    const current = rooms.read(roomId, 'b');
    const leave = (gameId: string, revision: number) =>
      rooms.command(roomId, { userId: 'b', name: 'b' }, { type: 'leave', gameId, revision });
    expect(() => leave(old.game!.id, old.revision)).toThrow('juno_stale');
    expect(() => leave('other-game', current.revision)).toThrow('juno_stale');
    expect(() => leave(current.game!.id, current.revision + 1)).toThrow('juno_stale');
    expect(rooms.read(roomId, 'b').game!.players).toHaveLength(2);
  });

  it('automatically draws/passes expired turns and removes departed players', () => {
    const { rooms, roomId, send, setTime, seated } = setup();
    send('b', { type: 'join' });
    send('c', { type: 'join' });
    send('a', { type: 'start' });
    setTime(JUNO_TURN_MS);
    rooms.tick();
    expect(rooms.read(roomId, 'b').game!.currentPlayerId).toBe('b');
    seated.delete('b');
    rooms.tick();
    expect(rooms.read(roomId, 'c').game!.currentPlayerId).toBe('c');
    seated.delete('a');
    rooms.tick();
    expect(rooms.read(roomId, 'c').game).toMatchObject({ hostId: 'c', phase: 'finished', result: 'playersLeft' });
    seated.delete('c');
    rooms.tick();
    expect(rooms.read(roomId, 'c').game).toBeNull();
  });

  it('expires idle lobbies and supports disposal', () => {
    const { rooms, roomId, setTime } = setup();
    setTime(15 * 60_000);
    rooms.tick();
    expect(rooms.read(roomId, 'a').game).toBeNull();
    rooms.dispose();
    expect(rooms.hasActiveRooms()).toBe(false);
  });
});

describe('Juno immutable settlement lifecycle', () => {
  function setup() {
    let now = 0;
    let failing = false;
    const present = new Set(['a', 'b', 'c', 'd']);
    const settle = vi.fn((input: JunoSettlement): JunoScoreboard => {
      if (failing) throw new Error('disk unavailable');
      return {
        roundId: input.roundId,
        status: input.result === 'emptyHand' ? 'credited' : 'unranked',
        standings: input.standings,
      };
    });
    const rooms = new JunoRooms({
      present: (_channel, id) => present.has(id),
      changed: () => {},
      now: () => now,
      spaceIdForChannel: () => 'space',
      settle,
    });
    const { roomId } = rooms.createRoom('voice', { userId: 'a', name: 'a' });
    const send = (id: string, action: JunoAction) => {
      const view = rooms.read(roomId, id);
      return rooms.command(roomId, { userId: id, name: id }, {
        ...action,
        gameId: view.game!.id,
        revision: view.revision,
      });
    };
    for (const id of ['b', 'c', 'd']) send(id, { type: 'join' });
    send('a', { type: 'start' });
    const finish = () => {
      for (let i = 0; i < 3000; i++) {
        const view = rooms.read(roomId, 'a').game!;
        if (view.phase === 'finished') return view;
        const own = rooms.read(roomId, view.currentPlayerId!).game!;
        const playable = own.hand.find(
          c => (!own.drawnCardId || c.id === own.drawnCardId) && canPlayJuno(c, own.hand, own.topCard!, own.color!),
        );
        send(
          own.currentPlayerId!,
          playable
            ? { type: 'play', cardId: playable.id, color: 'mint', announce: true }
            : { type: own.drawnCardId ? 'pass' : 'draw' },
        );
      }
      throw new Error('round did not finish');
    };
    return {
      rooms,
      roomId,
      present,
      settle,
      send,
      finish,
      fail: (value: boolean) => { failing = value; },
      advance: () => { now += 1000; },
    };
  }

  it('keeps a pre-finish departed starter as abandoned and final standings immutable', () => {
    const { rooms, roomId, present, settle, send, finish } = setup();
    send('d', { type: 'leave' });
    const done = finish();
    expect(done.scoreboard?.status).toBe('credited');
    expect(done.scoreboard?.standings.find(p => p.userId === 'd')).toMatchObject({
      place: null,
      cardCount: null,
      xp: 0,
      outcome: 'abandoned',
    });
    const frozen = JSON.stringify(done.scoreboard);
    present.delete(done.winnerId!);
    rooms.tick();
    for (let i = 0; i < 100; i++) {
      expect(JSON.stringify(rooms.read(roomId, 'watcher').game!.scoreboard)).toBe(frozen);
    }
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('retains pending final state after the last person leaves and retries without replay', () => {
    const { rooms, roomId, present, settle, send, finish, fail, advance } = setup();
    fail(true);
    const done = finish();
    expect(done.scoreboard?.status).toBe('pending');
    expect(() => send(done.hostId, { type: 'rematch' })).toThrow('juno_invalid_move');
    const frozen = JSON.stringify(done.scoreboard?.standings);
    present.clear();
    advance();
    rooms.tick();
    expect(rooms.read(roomId, 'watcher').game?.scoreboard?.status).toBe('pending');
    fail(false);
    advance();
    rooms.tick();
    expect(settle.mock.calls.at(-1)?.[0].standings).toEqual(JSON.parse(frozen));
    expect(rooms.read(roomId, 'watcher').game).toBeNull();
  });

  it('retains the native winner and recipients across pending-credit retries', () => {
    const { rooms, roomId, settle, finish, fail, advance } = setup();
    fail(true);
    const done = finish();
    const frozen = JSON.stringify(done.scoreboard!.standings);
    expect('remapPendingRecipient' in rooms).toBe(false);
    expect(JSON.stringify(rooms.read(roomId, 'watcher').game!.scoreboard!.standings)).toBe(frozen);
    expect(rooms.read(roomId, 'watcher').game!.hand).toEqual([]);
    fail(false);
    advance();
    rooms.tick();
    expect(settle.mock.calls.at(-1)?.[0].standings).toEqual(JSON.parse(frozen));
    expect(rooms.read(roomId, 'watcher').game!.winnerId).toBe(done.winnerId);
  });

  it('supports configuring per-card special counts with default 4 each', () => {
    const customDeck = createJunoDeck(true, true, true, true, true, true, true, true, true, {
      memory: 0,
      intoxicated: 2,
      pizza: 6,
      monarch: 1,
      zika: 8,
      galinhauves: 0,
      doidocao: 3,
      tigrinho: 5,
    });
    expect(customDeck.filter(c => c.face === 'memory')).toHaveLength(0);
    expect(customDeck.filter(c => c.face === 'intoxicated')).toHaveLength(2);
    expect(customDeck.filter(c => c.face === 'pizza')).toHaveLength(6);
    expect(customDeck.filter(c => c.face === 'monarch')).toHaveLength(1);
    expect(customDeck.filter(c => c.face === 'zika')).toHaveLength(8);
    expect(customDeck.filter(c => c.face === 'galinhauves')).toHaveLength(0);
    expect(customDeck.filter(c => c.face === 'doidocao')).toHaveLength(3);
    expect(customDeck).toHaveLength(108 + 2 + 6 + 1 + 8 + 3 + 5);

    const rooms = new JunoRooms({
      present: () => true,
      changed: () => {},
    });
    const { roomId } = rooms.createRoom('voice', { userId: 'a', name: 'Alice' });
    const send = (id: string, action: JunoAction) => {
      const view = rooms.read(roomId, id);
      return rooms.command(roomId, { userId: id, name: id }, {
        ...action,
        gameId: view.game!.id,
        revision: view.revision,
      });
    };
    const created = rooms.read(roomId, 'a');
    expect(created.game?.options.specials).toBe(true);
    expect(created.game?.options.specialCounts).toEqual({
      memory: 1,
      intoxicated: 1,
      pizza: 1,
      monarch: 1,
      zika: 1,
      galinhauves: 1,
      doidocao: 1,
      tigrinho: 1,
    });

    const updated = send('a', { type: 'options', specialCounts: { memory: 0, zika: 6 } });
    expect(updated.game?.options.specials).toBe(true);
    expect(updated.game?.options.specialCounts).toEqual({
      memory: 0,
      intoxicated: 1,
      pizza: 1,
      monarch: 1,
      zika: 6,
      galinhauves: 1,
      doidocao: 1,
      tigrinho: 1,
    });

    // Rejects out-of-range counts
    expect(() => send('a', { type: 'options', specialCounts: { zika: 9 } })).toThrow('juno_invalid_move');
    expect(() => send('a', { type: 'options', specialCounts: { zika: -1 } })).toThrow('juno_invalid_move');

    // Setting all special counts to 0 automatically turns specials off
    const allZero = send('a', {
      type: 'options',
      specialCounts: { memory: 0, intoxicated: 0, pizza: 0, monarch: 0, zika: 0, galinhauves: 0, doidocao: 0, tigrinho: 0 },
    });
    expect(allZero.game?.options.specials).toBe(false);

    // Turning specials back on restores the default, one of each
    const restored = send('a', { type: 'options', specials: true });
    expect(restored.game?.options.specials).toBe(true);
    expect(restored.game?.options.specialCounts).toEqual({
      memory: 1,
      intoxicated: 1,
      pizza: 1,
      monarch: 1,
      zika: 1,
      galinhauves: 1,
      doidocao: 1,
      tigrinho: 1,
    });
  });

  it('recognizes each lobby preset from its counts and anything else as custom', () => {
    expect(junoSpecialPresetOf(defaultJunoSpecialCounts())).toBe('normal');
    expect(junoSpecialPresetOf(uniformJunoSpecialCounts(4))).toBe('crazy');
    expect(junoSpecialPresetOf(uniformJunoSpecialCounts(8))).toBe('psycho');
    expect(junoSpecialPresetOf(uniformJunoSpecialCounts(2))).toBeNull();
    expect(junoSpecialPresetOf({ ...uniformJunoSpecialCounts(4), zika: 5 })).toBeNull();
  });

  it.each([['normal', 116], ['crazy', 140], ['psycho', 172]] as const)('deals the %s preset from a %i-card deck', (preset, size) => {
    const deck = createJunoDeck(true, true, true, true, true, true, true, true, true,
      uniformJunoSpecialCounts(JUNO_SPECIAL_PRESETS[preset]));
    expect(deck).toHaveLength(size);
    for (const face of JUNO_SPECIAL_FACES) {
      expect(deck.filter(card => card.face === face)).toHaveLength(JUNO_SPECIAL_PRESETS[preset]);
    }
  });
});
