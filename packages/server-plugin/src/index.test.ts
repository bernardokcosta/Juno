import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it, vi } from 'vitest';
import { canPlayJuno, type JunoSnapshot } from '@juno/engine';
import {
  createGamePlugin,
  type GameHostContext,
  type GameManifest,
  type GamePluginPermission,
  type GameRoundSettlementInput,
  type SanitizedGameProfile,
  type SettledGameRound,
} from './index.js';

const FULL_QUERY: Record<string, string> = {
  memory: '1',
  intoxicated: '1',
  pizza: '1',
  monarch: '1',
  zika: '1',
  galinhauves: '1',
  doidocao: '1',
  tigrinho: '1',
  six: '1',
  stacking: '1',
  duos: '1',
};

const manifest = JSON.parse(
  fs.readFileSync(new URL('../../../manifest.json', import.meta.url), 'utf8'),
) as GameManifest;

/** Same check as Veyvox: a host call the manifest does not ask for throws. */
function need(permission: GamePluginPermission): void {
  if (!manifest.permissions?.includes(permission)) {
    throw new Error(`The manifest does not ask for the permission "${permission}"`);
  }
}

/** The error as it arrives from the server's side of the plugin process. */
function refusedRound(message: string): Error {
  const error = new Error(message);
  error.name = 'GameProgressionError';
  return error;
}

function createMockHost() {
  const voiceMembers = new Map<string, Set<string>>([
    ['vc-1', new Set(['u1', 'u2', 'u3', 'u4'])],
    ['vc-2', new Set(['u1', 'u2'])],
  ]);
  const profiles: Record<string, SanitizedGameProfile> = {
    u1: {
      userId: 'u1',
      username: 'alice',
      displayName: 'Alice',
      nickname: 'Ali',
      avatarUrl: '/api/uploads/alice.webp',
      avatarColor: '#7c6cf6',
    },
    u2: {
      userId: 'u2',
      username: 'bob',
      displayName: 'Bob',
      nickname: null,
      avatarUrl: null,
      avatarColor: '#22c55e',
    },
    u3: {
      userId: 'u3',
      username: 'carol',
      displayName: 'Carol',
      nickname: null,
      avatarUrl: null,
      avatarColor: '#f59e0b',
    },
    u4: {
      userId: 'u4',
      username: 'dave',
      displayName: 'Dave',
      nickname: 'Dav',
      avatarUrl: null,
      avatarColor: '#ef4444',
    },
  };

  const notifyChannel = vi.fn();
  const spaceMembers = new Set(Object.keys(profiles));
  const settleRound = vi.fn((input: GameRoundSettlementInput): SettledGameRound => {
    need('ranking.write');
    const stranger = input.participants.find(p => !spaceMembers.has(p.userId));
    if (stranger) {
      throw refusedRound(`Participant is not an eligible human space member: ${stranger.userId}`);
    }
    return {
      roundId: input.roundId,
      status: 'credited',
      participants: input.participants.map(p => ({
        userId: p.userId,
        place: p.place,
        team: p.team ?? null,
        score: p.score,
        xp: p.xp,
        outcome: p.outcome,
      })),
    };
  });
  const readRanking = vi.fn(() => {
    need('ranking.read');
    throw new Error('Not used by Juno');
  });

  const host: GameHostContext = {
    gameId: 'juno',
    version: '1.0.0',
    getChannelSpaceId: channelId => (channelId.startsWith('vc-') ? 'space-1' : null),
    isUserInVoice: (channelId, userId) => {
      need('voice.presence');
      return voiceMembers.get(channelId)?.has(userId) ?? false;
    },
    notifyChannel,
    getProfiles: (_spaceId, userIds) => {
      need('profiles.read');
      const result: Record<string, SanitizedGameProfile> = {};
      for (const id of userIds) {
        const profile = profiles[id];
        if (profile) result[id] = profile;
      }
      return result;
    },
    progression: {
      settleRound,
      readRanking,
    },
    log: {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
  };

  return { host, voiceMembers, spaceMembers, profiles, notifyChannel, settleRound };
}

/** A ranked round of u1, u2 and u3 that u3 abandons, played until a hand is empty. */
function playRoundWithLeaver(
  mock: ReturnType<typeof createMockHost>,
  afterLeaving: () => void,
) {
  let now = 1_000;
  const plugin = createGamePlugin(mock.host, { now: () => now });
  const { roomId } = plugin.createRoom('vc-1', 'u1', {}, FULL_QUERY);
  const read = (userId: string) => plugin.getState(roomId, 'vc-1', userId, FULL_QUERY) as JunoSnapshot;
  const send = (userId: string, command: Record<string, unknown>) => {
    const current = read(userId);
    plugin.handleCommand(
      roomId,
      'vc-1',
      userId,
      { ...command, gameId: current.game!.id, revision: current.revision },
      FULL_QUERY,
    );
  };
  send('u1', { type: 'options', specials: false });
  send('u2', { type: 'join' });
  send('u3', { type: 'join' });
  send('u1', { type: 'start' });
  mock.voiceMembers.get('vc-1')!.delete('u3');
  plugin.tick();
  afterLeaving();

  for (let step = 0; step < 5_000 && read('u1').game?.phase !== 'finished'; step++) {
    const actorId = read('u1').game!.currentPlayerId!;
    const view = read(actorId).game!;
    const playable = view.hand.find(
      c => (!view.drawnCardId || c.id === view.drawnCardId) && canPlayJuno(c, view.hand, view.topCard!, view.color!),
    );
    send(
      actorId,
      playable
        ? { type: 'play', cardId: playable.id, color: 'coral', announce: true }
        : { type: view.drawnCardId ? 'pass' : 'draw' },
    );
    now += 100;
  }
  expect(read('u1').game?.result).toBe('emptyHand');
  return { plugin, read, send, advance: (ms: number) => { now += ms; } };
}

describe('@juno/server-plugin createGamePlugin', () => {
  it('creates multiple independent rooms in the same channel and lists hydrated summaries', () => {
    const { host, notifyChannel } = createMockHost();
    const plugin = createGamePlugin(host);

    expect(plugin.hasActiveRooms?.()).toBe(false);

    const r1 = plugin.createRoom('vc-1', 'u1', {}, FULL_QUERY);
    const r2 = plugin.createRoom('vc-1', 'u2', {}, FULL_QUERY);
    expect(r1.roomId).not.toBe(r2.roomId);
    expect(plugin.hasActiveRooms?.()).toBe(true);

    const snap1 = r1.result as JunoSnapshot;
    expect(snap1.game?.players[0]?.name).toBe('Ali');
    expect(snap1.game?.players[0]?.user).toMatchObject({
      id: 'u1',
      username: 'alice',
      avatar: '/api/uploads/alice.webp',
    });

    const summaries = plugin.listRooms('vc-1');
    expect(summaries).toHaveLength(2);
    expect(summaries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          roomId: r1.roomId,
          gameId: 'juno',
          version: '1.0.0',
          phase: 'lobby',
          playerCount: 1,
          maxPlayers: 6,
          hostId: 'u1',
          hostName: 'Ali',
        }),
        expect.objectContaining({
          roomId: r2.roomId,
          gameId: 'juno',
          version: '1.0.0',
          phase: 'lobby',
          playerCount: 1,
          maxPlayers: 6,
          hostId: 'u2',
          hostName: 'Bob',
        }),
      ]),
    );
    expect(notifyChannel).toHaveBeenCalledWith('vc-1', r1.roomId, true);
    expect(notifyChannel).toHaveBeenCalledWith('vc-1', r2.roomId, true);

    plugin.dispose();
    expect(plugin.hasActiveRooms?.()).toBe(false);
    expect(plugin.listRooms('vc-1')).toEqual([]);
  });

  it('plays a practice round with a bot and never settles XP', () => {
    let now = 1_000;
    const { host, settleRound } = createMockHost();
    const plugin = createGamePlugin(host, { now: () => now });

    const { roomId, result } = plugin.createRoom('vc-1', 'u1', {}, FULL_QUERY);
    let snap = result as JunoSnapshot;
    snap = plugin.handleCommand(
      roomId,
      'vc-1',
      'u1',
      { type: 'options', specials: false, gameId: snap.game!.id, revision: snap.revision },
      FULL_QUERY,
    ) as JunoSnapshot;
    snap = plugin.handleCommand(
      roomId,
      'vc-1',
      'u1',
      { type: 'addBot', gameId: snap.game!.id, revision: snap.revision },
      FULL_QUERY,
    ) as JunoSnapshot;
    snap = plugin.handleCommand(
      roomId,
      'vc-1',
      'u1',
      { type: 'start', gameId: snap.game!.id, revision: snap.revision },
      FULL_QUERY,
    ) as JunoSnapshot;
    expect(snap.game?.phase).toBe('playing');
    expect(snap.game?.practice).toBe(true);

    for (let step = 0; step < 2_000; step++) {
      const current = plugin.getState(roomId, 'vc-1', 'u1', FULL_QUERY) as JunoSnapshot;
      if (current.game?.phase === 'finished') break;
      if (current.game?.currentPlayerId === 'u1') {
        const playable = current.game.hand.find(
          c =>
            (!current.game!.drawnCardId || c.id === current.game!.drawnCardId) &&
            canPlayJuno(c, current.game!.hand, current.game!.topCard!, current.game!.color!),
        );
        plugin.handleCommand(
          roomId,
          'vc-1',
          'u1',
          playable
            ? {
                type: 'play',
                cardId: playable.id,
                color: 'mint',
                announce: true,
                gameId: current.game.id,
                revision: current.revision,
              }
            : {
                type: current.game.drawnCardId ? 'pass' : 'draw',
                gameId: current.game.id,
                revision: current.revision,
              },
          FULL_QUERY,
        );
      } else {
        now += 1_000;
        plugin.tick();
      }
    }

    const done = plugin.getState(roomId, 'vc-1', 'u1', FULL_QUERY) as JunoSnapshot;
    expect(done.game?.phase).toBe('finished');
    expect(done.game?.scoreboard?.status).toBe('unranked');
    expect(settleRound).not.toHaveBeenCalled();
  });

  it('settles a ranked human-only round via host.progression.settleRound mapping cardCount to score', () => {
    let now = 1_000;
    const { host, settleRound } = createMockHost();
    const plugin = createGamePlugin(host, { now: () => now });

    const { roomId, result } = plugin.createRoom('vc-1', 'u1', {}, FULL_QUERY);
    let snap = result as JunoSnapshot;
    snap = plugin.handleCommand(
      roomId,
      'vc-1',
      'u1',
      { type: 'options', specials: false, gameId: snap.game!.id, revision: snap.revision },
      FULL_QUERY,
    ) as JunoSnapshot;
    snap = plugin.handleCommand(
      roomId,
      'vc-1',
      'u2',
      { type: 'join', gameId: snap.game!.id, revision: snap.revision },
      FULL_QUERY,
    ) as JunoSnapshot;
    snap = plugin.handleCommand(
      roomId,
      'vc-1',
      'u1',
      { type: 'start', gameId: snap.game!.id, revision: snap.revision },
      FULL_QUERY,
    ) as JunoSnapshot;

    for (let step = 0; step < 3_000; step++) {
      const state = plugin.getState(roomId, 'vc-1', 'u1', FULL_QUERY) as JunoSnapshot;
      if (state.game?.phase === 'finished') break;
      const actorId = state.game!.currentPlayerId!;
      const actorSnap = plugin.getState(roomId, 'vc-1', actorId, FULL_QUERY) as JunoSnapshot;
      const view = actorSnap.game!;
      const playable = view.hand.find(
        c => (!view.drawnCardId || c.id === view.drawnCardId) && canPlayJuno(c, view.hand, view.topCard!, view.color!),
      );
      plugin.handleCommand(
        roomId,
        'vc-1',
        actorId,
        playable
          ? {
              type: 'play',
              cardId: playable.id,
              color: 'coral',
              announce: true,
              gameId: view.id,
              revision: actorSnap.revision,
            }
          : {
              type: view.drawnCardId ? 'pass' : 'draw',
              gameId: view.id,
              revision: actorSnap.revision,
            },
        FULL_QUERY,
      );
      now += 100;
    }

    const done = plugin.getState(roomId, 'vc-1', 'u1', FULL_QUERY) as JunoSnapshot;
    expect(done.game?.phase).toBe('finished');
    if (done.game?.result === 'emptyHand') {
      expect(settleRound).toHaveBeenCalledTimes(1);
      const arg = settleRound.mock.calls[0]![0];
      expect(arg.spaceId).toBe('space-1');
      expect(arg.channelId).toBe('vc-1');
      expect(arg.mode).toBe('single');
      expect(arg.participants).toHaveLength(2);
      const winner = arg.participants.find(p => p.place === 1)!;
      expect(winner.score).toBe(0);
      expect(winner.xp).toBeGreaterThanOrEqual(120);
      expect(done.game?.scoreboard?.status).toBe('credited');
      expect(done.game?.scoreboard?.standings.find(s => s.userId === 'u1')?.name).toBe('Ali');
    }
  });

  it('rejects invalid capability queries, invalid command bodies, and cross-channel room access', () => {
    const { host } = createMockHost();
    const plugin = createGamePlugin(host);

    // intoxicated=1 without memory=1 is invalid
    expect(() => plugin.createRoom('vc-1', 'u1', {}, { intoxicated: '1' })).toThrow('invalid_body');
    // unknown query param is invalid
    expect(() => plugin.createRoom('vc-1', 'u1', {}, { bogus: '1' })).toThrow('invalid_body');

    const { roomId, result } = plugin.createRoom('vc-1', 'u1', {}, FULL_QUERY);
    const snap = result as JunoSnapshot;

    // Cross-channel access rejected
    expect(() => plugin.getState(roomId, 'vc-2', 'u1', FULL_QUERY)).toThrow('game_room_not_found');
    expect(() =>
      plugin.handleCommand(
        roomId,
        'vc-2',
        'u1',
        { type: 'leave', gameId: snap.game!.id, revision: snap.revision },
        FULL_QUERY,
      ),
    ).toThrow('game_room_not_found');

    // Invalid command payloads rejected
    expect(() => plugin.handleCommand(roomId, 'vc-1', 'u1', { type: 'unknown' }, FULL_QUERY)).toThrow('invalid_body');
    expect(() =>
      plugin.handleCommand(
        roomId,
        'vc-1',
        'u1',
        { type: 'play', gameId: snap.game!.id, revision: snap.revision },
        FULL_QUERY,
      ),
    ).toThrow('invalid_body');
  });

  it('credits the remaining players when the one who abandoned also left the space', () => {
    const mock = createMockHost();
    const { read, plugin, advance } = playRoundWithLeaver(mock, () => mock.spaceMembers.delete('u3'));

    const board = read('u1').game!.scoreboard!;
    expect(board.status).toBe('credited');
    expect(board.standings.map(row => row.outcome)).toEqual(['completed', 'completed', 'abandoned']);
    expect(board.standings[2]).toMatchObject({ userId: 'u3', place: null, xp: 0 });
    expect(mock.settleRound.mock.calls.at(-1)![0].participants.map(p => p.userId).sort()).toEqual(['u1', 'u2']);

    const calls = mock.settleRound.mock.calls.length;
    advance(5_000);
    plugin.tick();
    expect(mock.settleRound).toHaveBeenCalledTimes(calls);
  });

  it('finishes a round the host refuses for good as unranked, so its room can end', () => {
    const mock = createMockHost();
    const { read, send, plugin, advance } = playRoundWithLeaver(mock, () => mock.spaceMembers.clear());

    expect(read('u1').game!.scoreboard!.status).toBe('unranked');
    expect(read('u1').game!.scoreboard!.standings.every(row => row.xp === 0)).toBe(true);
    const calls = mock.settleRound.mock.calls.length;
    advance(5_000);
    plugin.tick();
    expect(mock.settleRound).toHaveBeenCalledTimes(calls);

    send('u1', { type: 'rematch' });
    expect(read('u1').game?.phase).toBe('lobby');
    mock.voiceMembers.get('vc-1')!.clear();
    plugin.tick();
    expect(plugin.hasActiveRooms?.()).toBe(false);
  });

  it('keeps retrying a round that failed for a passing reason', () => {
    const mock = createMockHost();
    mock.settleRound.mockImplementationOnce(() => {
      throw new Error('database is locked');
    });
    const { read, plugin, advance } = playRoundWithLeaver(mock, () => {});
    expect(read('u1').game!.scoreboard!.status).toBe('pending');
    advance(1_000);
    plugin.tick();
    expect(read('u1').game!.scoreboard!.status).toBe('credited');
  });

  it('bundles into one file without imports, as the plugin process requires', async () => {
    const { metafile } = await build({
      entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node22',
      write: false,
      outfile: 'server.mjs',
      metafile: true,
    });
    expect(Object.values(metafile.outputs).flatMap(output => output.imports)).toEqual([]);
  });
});
