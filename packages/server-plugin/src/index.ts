import {
  JUNO_ABSOLUTE_MAX_DECK_SIZE,
  JUNO_COLORS,
  JUNO_MAX_DUO_PLAYERS,
  JUNO_MAX_SPECIAL_CARD_COPIES,
  JUNO_SPECIAL_FACES,
  JunoError,
  JunoRooms,
  applyDuoResults,
  buildJunoStandings,
  type JunoColor,
  type JunoMode,
  type JunoPerson,
  type JunoPlace,
  type JunoRoomCommand,
  type JunoScoreboard,
  type JunoSettlement,
  type JunoSnapshot,
  type JunoSpecialCounts,
  type JunoSpecialFace,
} from '@juno/engine';
import type {
  GameHostContext,
  GameRoomSummary,
  SanitizedGameProfile,
  SettledGameRound,
  VeyvoxGameServerPlugin,
} from './hostTypes.js';

export type * from './hostTypes.js';

interface ParsedCapabilities {
  memory: boolean;
  intoxicated: boolean;
  pizza: boolean;
  monarch: boolean;
  zika: boolean;
  galinhauves: boolean;
  doidocao: boolean;
  tigrinho: boolean;
  six: boolean;
  stacking: boolean;
  duos: boolean;
}

const ALLOWED_QUERY_KEYS = new Set([
  'memory',
  'intoxicated',
  'pizza',
  'monarch',
  'zika',
  'galinhauves',
  'doidocao',
  'tigrinho',
  'six',
  'stacking',
  'duos',
]);

const ALLOWED_COMMAND_KEYS = new Set([
  'type',
  'gameId',
  'revision',
  'cardId',
  'color',
  'announce',
  'specials',
  'specialCounts',
  'stacking',
  'mode',
  'botId',
  'targetUserId',
  'opportunityId',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 64;
}

function parseCapabilities(query: Record<string, string>): ParsedCapabilities {
  for (const key of Object.keys(query)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) {
      throw new JunoError('invalid_body', 400);
    }
  }
  const { memory, intoxicated, pizza, monarch, zika, galinhauves, doidocao, tigrinho, six, stacking, duos } = query;
  const invalid =
    (memory !== undefined && memory !== '1') ||
    (intoxicated !== undefined && (intoxicated !== '1' || memory !== '1')) ||
    (pizza !== undefined && (pizza !== '1' || memory !== '1' || intoxicated !== '1')) ||
    (monarch !== undefined && (monarch !== '1' || memory !== '1' || intoxicated !== '1' || pizza !== '1')) ||
    (zika !== undefined &&
      (zika !== '1' || memory !== '1' || intoxicated !== '1' || pizza !== '1' || monarch !== '1')) ||
    (galinhauves !== undefined &&
      (galinhauves !== '1' ||
        memory !== '1' ||
        intoxicated !== '1' ||
        pizza !== '1' ||
        monarch !== '1' ||
        zika !== '1')) ||
    (doidocao !== undefined &&
      (doidocao !== '1' ||
        memory !== '1' ||
        intoxicated !== '1' ||
        pizza !== '1' ||
        monarch !== '1' ||
        zika !== '1' ||
        galinhauves !== '1')) ||
    (tigrinho !== undefined &&
      (tigrinho !== '1' ||
        memory !== '1' ||
        intoxicated !== '1' ||
        pizza !== '1' ||
        monarch !== '1' ||
        zika !== '1' ||
        galinhauves !== '1' ||
        doidocao !== '1')) ||
    (six !== undefined && six !== '1') ||
    (stacking !== undefined && stacking !== '1') ||
    (duos !== undefined && duos !== '1');
  if (invalid) {
    throw new JunoError('invalid_body', 400);
  }
  return {
    memory: memory === '1',
    intoxicated: intoxicated === '1',
    pizza: pizza === '1',
    monarch: monarch === '1',
    zika: zika === '1',
    galinhauves: galinhauves === '1',
    doidocao: doidocao === '1',
    tigrinho: tigrinho === '1',
    six: six === '1',
    stacking: stacking === '1',
    duos: duos === '1',
  };
}

function parseRoomCommand(body: unknown): JunoRoomCommand {
  if (!isPlainObject(body)) {
    throw new JunoError('invalid_body', 400);
  }
  for (const key of Object.keys(body)) {
    if (!ALLOWED_COMMAND_KEYS.has(key)) {
      throw new JunoError('invalid_body', 400);
    }
  }
  const type = body.type;
  if (typeof type !== 'string') {
    throw new JunoError('invalid_body', 400);
  }
  if (!isNonEmptyId(body.gameId)) {
    throw new JunoError('invalid_body', 400);
  }
  if (
    typeof body.revision !== 'number' ||
    !Number.isSafeInteger(body.revision) ||
    body.revision < 0
  ) {
    throw new JunoError('invalid_body', 400);
  }
  const base = { gameId: body.gameId, revision: body.revision };

  switch (type) {
    case 'join':
    case 'leave':
    case 'start':
    case 'rematch':
    case 'draw':
    case 'pass':
    case 'announce':
    case 'addBot':
      return { type, ...base };
    case 'removeBot':
      if (!isNonEmptyId(body.botId)) throw new JunoError('invalid_body', 400);
      return { type: 'removeBot', botId: body.botId, ...base };
    case 'report':
      if (!isNonEmptyId(body.targetUserId) || !isNonEmptyId(body.opportunityId)) {
        throw new JunoError('invalid_body', 400);
      }
      return {
        type: 'report',
        targetUserId: body.targetUserId,
        opportunityId: body.opportunityId,
        ...base,
      };
    case 'options': {
      const hasSpecials = body.specials !== undefined;
      const hasSpecialCounts = body.specialCounts !== undefined;
      const hasStacking = body.stacking !== undefined;
      const hasMode = body.mode !== undefined;
      if (!hasSpecials && !hasSpecialCounts && !hasStacking && !hasMode) {
        throw new JunoError('invalid_body', 400);
      }
      if (hasSpecials && typeof body.specials !== 'boolean') throw new JunoError('invalid_body', 400);
      if (hasStacking && typeof body.stacking !== 'boolean') throw new JunoError('invalid_body', 400);
      if (hasMode && body.mode !== 'single' && body.mode !== 'duo') {
        throw new JunoError('invalid_body', 400);
      }
      let specialCounts: Partial<JunoSpecialCounts> | undefined;
      if (hasSpecialCounts) {
        if (!isPlainObject(body.specialCounts)) throw new JunoError('invalid_body', 400);
        const entries = Object.entries(body.specialCounts);
        if (entries.length === 0) throw new JunoError('invalid_body', 400);
        specialCounts = {};
        for (const [key, value] of entries) {
          if (
            !(JUNO_SPECIAL_FACES as readonly string[]).includes(key) ||
            typeof value !== 'number' ||
            !Number.isInteger(value) ||
            value < 0 ||
            value > JUNO_MAX_SPECIAL_CARD_COPIES
          ) {
            throw new JunoError('invalid_body', 400);
          }
          specialCounts[key as JunoSpecialFace] = value;
        }
      }
      return {
        type: 'options',
        ...(hasSpecials ? { specials: body.specials as boolean } : {}),
        ...(specialCounts ? { specialCounts } : {}),
        ...(hasStacking ? { stacking: body.stacking as boolean } : {}),
        ...(hasMode ? { mode: body.mode as JunoMode } : {}),
        ...base,
      };
    }
    case 'play': {
      if (!isNonEmptyId(body.cardId)) throw new JunoError('invalid_body', 400);
      if (body.color !== undefined && !JUNO_COLORS.includes(body.color as JunoColor)) {
        throw new JunoError('invalid_body', 400);
      }
      if (body.targetUserId !== undefined && !isNonEmptyId(body.targetUserId)) {
        throw new JunoError('invalid_body', 400);
      }
      if (body.announce !== undefined && typeof body.announce !== 'boolean') {
        throw new JunoError('invalid_body', 400);
      }
      return {
        type: 'play',
        cardId: body.cardId,
        ...(body.color !== undefined ? { color: body.color as JunoColor } : {}),
        ...(body.targetUserId !== undefined ? { targetUserId: body.targetUserId } : {}),
        ...(body.announce !== undefined ? { announce: body.announce } : {}),
        ...base,
      };
    }
    default:
      throw new JunoError('invalid_body', 400);
  }
}

function unrankedScoreboard(input: JunoSettlement): JunoScoreboard {
  return {
    roundId: input.roundId,
    status: 'unranked',
    standings: input.standings.map(row => ({
      userId: row.userId,
      name: row.name,
      ...(row.computer ? { computer: row.computer } : {}),
      place: null,
      xp: 0,
      cardCount: row.cardCount,
      outcome: row.outcome === 'abandoned' ? 'abandoned' : 'unranked',
      ...(row.team != null ? { team: row.team } : {}),
    })),
  };
}

/**
 * Veyvox refused the round itself (e.g. a participant is no longer a member of
 * the space), so repeating the same request can never succeed. Only the error's
 * name and message survive the trip out of the plugin process.
 */
function isRoundRefused(error: unknown): boolean {
  return error instanceof Error && error.name === 'GameProgressionError';
}

function validateAndComputeSettlement(input: JunoSettlement) {
  const winner = input.standings.find(
    row => row.place === 1 && row.outcome === 'completed' && row.cardCount === 0,
  );
  if (
    !winner ||
    input.standings.length < 2 ||
    input.standings.length > 6 ||
    new Set(input.standings.map(row => row.userId)).size !== input.standings.length
  ) {
    throw new Error('Invalid Juno settlement');
  }
  const completed: number[] = [];
  for (const row of input.standings) {
    if (row.outcome === 'abandoned') continue;
    if (row.cardCount === null || !Number.isInteger(row.cardCount) || row.cardCount < 0) {
      throw new Error('Invalid Juno settlement');
    }
    completed.push(row.cardCount);
  }
  if (completed.reduce((sum, count) => sum + count, 0) > JUNO_ABSOLUTE_MAX_DECK_SIZE) {
    throw new Error('Invalid Juno settlement');
  }
  if (completed.filter(count => count === 0).length !== 1) {
    throw new Error('Invalid Juno settlement');
  }
  if (input.duos) {
    const { a, b, starterIds } = input.duos;
    if (
      a.length !== 2 ||
      b.length !== 2 ||
      starterIds.length !== JUNO_MAX_DUO_PLAYERS ||
      input.standings.length !== starterIds.length ||
      new Set(starterIds).size !== starterIds.length ||
      [...a, ...b].some((id, i) => id !== starterIds[i])
    ) {
      throw new Error('Invalid Juno settlement');
    }
    for (const row of input.standings) {
      const team = a.includes(row.userId) ? 1 : b.includes(row.userId) ? 2 : null;
      if (team === null || row.team !== team) {
        throw new Error('Invalid Juno settlement');
      }
    }
  } else if (input.standings.some(row => row.team)) {
    throw new Error('Invalid Juno settlement');
  }
  const computed = buildJunoStandings(
    input.standings,
    input.standings
      .filter(row => row.outcome !== 'abandoned')
      .map(row => ({ userId: row.userId, cardCount: row.cardCount! })),
    winner.userId,
    input.result,
  );
  const settled = input.duos ? applyDuoResults(computed, winner.userId, input.duos) : computed;
  for (const row of settled) {
    const proposed = input.standings.find(p => p.userId === row.userId)!;
    if (
      row.place !== proposed.place ||
      row.xp !== proposed.xp ||
      row.outcome !== proposed.outcome ||
      (row.team ?? null) !== (proposed.team ?? null) ||
      (row.cardCount !== null &&
        (!Number.isInteger(row.cardCount) || row.cardCount < 0 || row.cardCount > JUNO_ABSOLUTE_MAX_DECK_SIZE))
    ) {
      throw new Error('Invalid Juno award');
    }
  }
  return settled;
}

function hydratePerson<T extends JunoPerson>(
  person: T,
  profiles: Record<string, SanitizedGameProfile>,
): T {
  if (person.computer) return person;
  const profile = profiles[person.userId];
  if (!profile) {
    return {
      ...person,
      name: 'Deleted User',
      user: undefined,
      nickname: null,
    };
  }
  return {
    ...person,
    name: profile.nickname ?? profile.displayName ?? profile.username,
    nickname: profile.nickname,
    user: {
      id: profile.userId,
      username: profile.username,
      displayName: profile.displayName,
      avatar: profile.avatarUrl,
      avatarColor: profile.avatarColor,
    },
  };
}

function hydrateSnapshot(
  host: GameHostContext,
  channelId: string,
  snapshot: JunoSnapshot,
): JunoSnapshot {
  if (!snapshot.game) return snapshot;
  const spaceId = host.getChannelSpaceId(channelId);
  if (!spaceId) return snapshot;

  const game = snapshot.game;
  const userIds = [
    ...new Set(
      [...game.players, ...(game.scoreboard?.standings ?? [])]
        .filter(p => !p.computer)
        .map(p => p.userId),
    ),
  ];
  if (userIds.length === 0) return snapshot;

  const profiles = host.getProfiles(spaceId, userIds);
  return {
    ...snapshot,
    game: {
      ...game,
      players: game.players.map(p => hydratePerson(p, profiles)),
      ...(game.scoreboard
        ? {
            scoreboard: {
              ...game.scoreboard,
              standings: game.scoreboard.standings.map(s => hydratePerson(s, profiles)),
            },
          }
        : {}),
    },
  };
}

function resolveDisplayName(host: GameHostContext, channelId: string, userId: string): string {
  const spaceId = host.getChannelSpaceId(channelId);
  if (!spaceId) return userId;
  const profile = host.getProfiles(spaceId, [userId])[userId];
  if (!profile) return userId;
  return profile.nickname ?? profile.displayName ?? profile.username;
}

export interface CreateJunoPluginOptions {
  now?: () => number;
}

export function createGamePlugin(
  host: GameHostContext,
  options?: CreateJunoPluginOptions,
): VeyvoxGameServerPlugin {
  const rooms = new JunoRooms({
    now: options?.now,
    present: (channelId, userId) => host.isUserInVoice(channelId, userId),
    changed: (channelId, roomId, roomListChanged) => {
      host.notifyChannel(channelId, roomId, roomListChanged);
    },
    spaceIdForChannel: channelId => host.getChannelSpaceId(channelId),
    settle: input => {
      if (input.standings.some(row => row.computer)) {
        return {
          roundId: input.roundId,
          status: 'unranked',
          standings: input.standings.map(row => ({ ...row, xp: 0 })),
        };
      }
      if (input.result !== 'emptyHand') {
        return unrankedScoreboard(input);
      }
      try {
        const verified = validateAndComputeSettlement(input);
        const settleRows = (rows: typeof verified) =>
          host.progression.settleRound({
            roundId: input.roundId,
            spaceId: input.spaceId,
            channelId: input.channelId,
            scoringVersion: input.scoringVersion,
            mode: input.duos ? 'duo' : 'single',
            finishedAt: input.finishedAt,
            participants: rows.map(row => ({
              userId: row.userId,
              place: row.place,
              score: row.cardCount,
              xp: row.xp,
              outcome: row.outcome,
              team: row.team ?? null,
            })),
          });
        const finishers = verified.filter(row => row.outcome !== 'abandoned');
        let settled: SettledGameRound;
        try {
          settled = settleRows(verified);
        } catch (error) {
          // Whoever abandoned the round may have left the space too. They earn
          // nothing, so the others are credited without them.
          if (!isRoundRefused(error) || finishers.length === verified.length) throw error;
          settled = settleRows(finishers);
        }
        const nameByUserId = new Map(verified.map(row => [row.userId, row.name]));
        const settledIds = new Set(settled.participants.map(p => p.userId));
        return {
          roundId: settled.roundId,
          status: settled.status,
          standings: [
            ...settled.participants.map(p => ({
              userId: p.userId,
              name: nameByUserId.get(p.userId) ?? p.userId,
              place: p.place as JunoPlace | null,
              cardCount: p.score,
              xp: p.xp,
              outcome: p.outcome,
              team: (p.team ?? null) as 1 | 2 | null,
            })),
            ...verified.filter(row => row.outcome === 'abandoned' && !settledIds.has(row.userId)),
          ],
        };
      } catch (error) {
        if (isRoundRefused(error)) {
          // A pending result keeps the room, and with it the plugin process, alive.
          host.log.warn('Juno round refused by the host; finishing it unranked', {
            roundId: input.roundId,
            spaceId: input.spaceId,
            error: error instanceof Error ? error.message : String(error),
          });
          return unrankedScoreboard(input);
        }
        host.log.error('Juno settlement failed; retaining pending result for retry', {
          roundId: input.roundId,
          spaceId: input.spaceId,
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
  });

  function assertRoomChannel(roomId: string, channelId: string): void {
    const ownerChannel = rooms.getRoomChannelId(roomId);
    if (ownerChannel !== null && ownerChannel !== channelId) {
      throw new JunoError('game_room_not_found', 404);
    }
  }

  return {
    createRoom(channelId, userId, _body, query) {
      const caps = parseCapabilities(query);
      const name = resolveDisplayName(host, channelId, userId);
      const { roomId, snapshot } = rooms.createRoom(
        channelId,
        { userId, name },
        caps.memory,
        caps.intoxicated,
        caps.pizza,
        caps.six,
        caps.stacking,
        caps.duos,
        caps.monarch,
        caps.zika,
        caps.galinhauves,
        caps.doidocao,
        caps.tigrinho,
      );
      return {
        roomId,
        result: hydrateSnapshot(host, channelId, snapshot),
      };
    },

    getState(roomId, channelId, userId, query) {
      assertRoomChannel(roomId, channelId);
      const caps = parseCapabilities(query);
      const snapshot = rooms.read(
        roomId,
        userId,
        caps.memory,
        caps.intoxicated,
        caps.pizza,
        caps.six,
        caps.stacking,
        caps.duos,
        caps.monarch,
        caps.zika,
        caps.galinhauves,
        caps.doidocao,
        caps.tigrinho,
      );
      return hydrateSnapshot(host, channelId, snapshot);
    },

    handleCommand(roomId, channelId, userId, body, query) {
      assertRoomChannel(roomId, channelId);
      const caps = parseCapabilities(query);
      const command = parseRoomCommand(body);
      const name = resolveDisplayName(host, channelId, userId);
      const snapshot = rooms.command(
        roomId,
        { userId, name },
        command,
        caps.memory,
        caps.intoxicated,
        caps.pizza,
        caps.six,
        caps.stacking,
        caps.duos,
        caps.monarch,
        caps.zika,
        caps.galinhauves,
        caps.doidocao,
        caps.tigrinho,
      );
      return hydrateSnapshot(host, channelId, snapshot);
    },

    listRooms(channelId): GameRoomSummary[] {
      const list = rooms.listRooms(channelId);
      const spaceId = host.getChannelSpaceId(channelId);
      const hostIds = [
        ...new Set(list.map(room => room.hostId).filter((id): id is string => id !== null)),
      ];
      const profiles = spaceId && hostIds.length > 0 ? host.getProfiles(spaceId, hostIds) : {};
      return list.map(room => {
        const profile = room.hostId ? profiles[room.hostId] : undefined;
        const hostName = profile
          ? (profile.nickname ?? profile.displayName ?? profile.username)
          : room.hostName;
        return {
          roomId: room.roomId,
          gameId: host.gameId,
          version: host.version,
          phase: room.phase,
          playerCount: room.playerCount,
          maxPlayers: room.maxPlayers,
          hostId: room.hostId,
          hostName,
        };
      });
    },

    hasActiveRooms() {
      return rooms.hasActiveRooms();
    },

    tick() {
      rooms.tick();
    },

    dispose() {
      rooms.dispose();
    },
  };
}
