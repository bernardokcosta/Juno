/**
 * Structural contract matching Veyvox's `packages/server/src/games/pluginTypes.ts`
 * and `packages/shared/src/games.ts`. Kept dependency-free so `dist/server.mjs`
 * bundles with zero external imports.
 */

export type GameRoomPhase = 'lobby' | 'playing' | 'finished';

export interface GameRoomSummary {
  roomId: string;
  gameId: string;
  version: string;
  phase: GameRoomPhase;
  playerCount: number;
  maxPlayers: number;
  hostId: string | null;
  hostName: string | null;
}

export type GameRoundOutcome = 'completed' | 'abandoned' | 'unranked';

export interface GameRoundParticipantInput {
  userId: string;
  place: number | null;
  score: number | null;
  xp: number;
  outcome: GameRoundOutcome;
  team?: number | null;
}

export interface GameRoundSettlementInput {
  roundId: string;
  spaceId: string;
  channelId: string | null;
  scoringVersion?: number;
  mode?: string | null;
  finishedAt?: string | number;
  participants: GameRoundParticipantInput[];
}

export interface SettledGameParticipant {
  userId: string;
  place: number | null;
  team: number | null;
  score: number | null;
  xp: number;
  outcome: GameRoundOutcome;
}

export interface SettledGameRound {
  roundId: string;
  status: 'credited';
  participants: SettledGameParticipant[];
}

export interface SanitizedGameProfile {
  userId: string;
  username: string;
  displayName: string;
  nickname: string | null;
  avatarUrl: string | null;
  avatarColor: string;
}

export interface GameRankingEntry {
  user: Record<string, unknown>;
  nickname: string | null;
  rank: number | null;
  totalXp: number;
  wins: number;
  completedRounds: number;
}

export interface GameRankingPage {
  gameId: string;
  spaceId: string;
  limit: number;
  offset: number;
  total: number;
  entries: (GameRankingEntry & { rank: number })[];
  me: GameRankingEntry;
}

export interface GameHostLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface GameHostProgression {
  settleRound(input: GameRoundSettlementInput): SettledGameRound;
  readRanking(
    spaceId: string,
    viewerUserId: string,
    page: { limit: number; offset: number },
  ): GameRankingPage;
}

export interface GameHostContext {
  gameId: string;
  version: string;
  getChannelSpaceId(channelId: string): string | null;
  isUserInVoice(channelId: string, userId: string): boolean;
  notifyChannel(channelId: string, roomId: string, roomListChanged?: boolean): void;
  getProfiles(spaceId: string, userIds: string[]): Record<string, SanitizedGameProfile>;
  progression: GameHostProgression;
  log: GameHostLogger;
}

export interface VeyvoxGameServerPlugin {
  createRoom(
    channelId: string,
    userId: string,
    body: unknown,
    query: Record<string, string>,
  ): { roomId: string; result: unknown };
  getState(
    roomId: string,
    channelId: string,
    userId: string,
    query: Record<string, string>,
  ): unknown;
  handleCommand(
    roomId: string,
    channelId: string,
    userId: string,
    body: unknown,
    query: Record<string, string>,
  ): unknown;
  listRooms(channelId: string): GameRoomSummary[];
  hasActiveRooms?(): boolean;
  tick(): void;
  dispose(): void;
}

export type GamePluginFactory = (host: GameHostContext) => VeyvoxGameServerPlugin;
