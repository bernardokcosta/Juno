/** Authoritative Juno wire contract. Hidden hands and draw order are server-only. */
export const JUNO_COLORS = ['coral', 'amber', 'mint', 'sky'] as const;
export type JunoColor = (typeof JUNO_COLORS)[number];
export type JunoFace =
  | '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
  | 'skip' | 'reverse' | 'draw2' | 'wild' | 'draw4'
  | 'memory' | 'intoxicated' | 'pizza' | 'monarch' | 'zika' | 'galinhauves' | 'doidocao' | 'tigrinho';

export const JUNO_SPECIAL_FACES = [
  'memory',
  'intoxicated',
  'pizza',
  'monarch',
  'zika',
  'galinhauves',
  'doidocao',
  'tigrinho',
] as const;
export type JunoSpecialFace = (typeof JUNO_SPECIAL_FACES)[number];
/** Tigrinho never turns into another Tigrinho. */
export type JunoTigrinhoFace = Exclude<JunoSpecialFace, 'tigrinho'>;
export type JunoSpecialCounts = Record<JunoSpecialFace, number>;

/** Copies of every special card each lobby preset puts in the deck. */
export const JUNO_SPECIAL_PRESETS = { normal: 1, crazy: 4, psycho: 8 } as const;
export type JunoSpecialPreset = keyof typeof JUNO_SPECIAL_PRESETS;
export const JUNO_SPECIAL_CARD_COPIES = JUNO_SPECIAL_PRESETS.normal;
export const JUNO_MAX_SPECIAL_CARD_COPIES = JUNO_SPECIAL_PRESETS.psycho;
export const JUNO_ABSOLUTE_MAX_DECK_SIZE = 108 + JUNO_SPECIAL_FACES.length * JUNO_MAX_SPECIAL_CARD_COPIES;

export function uniformJunoSpecialCounts(count: number): JunoSpecialCounts {
  return {
    memory: count,
    intoxicated: count,
    pizza: count,
    monarch: count,
    zika: count,
    galinhauves: count,
    doidocao: count,
    tigrinho: count,
  };
}

export function defaultJunoSpecialCounts(enabled = true): JunoSpecialCounts {
  return uniformJunoSpecialCounts(enabled ? JUNO_SPECIAL_CARD_COPIES : 0);
}

/** The preset these counts match, or null when the host picked their own mix. */
export function junoSpecialPresetOf(counts: JunoSpecialCounts): JunoSpecialPreset | null {
  const presets = Object.keys(JUNO_SPECIAL_PRESETS) as JunoSpecialPreset[];
  return presets.find(preset => JUNO_SPECIAL_FACES.every(face => counts[face] === JUNO_SPECIAL_PRESETS[preset])) ?? null;
}
export const JUNO_PIZZA_MS = 5_000;
/** The table waits while one dog per player carries each hand to the next seat. */
export const JUNO_DOIDOCAO_MS = 4_000;
/** Tigrinho deals this many cards to whoever played it when luck runs out. */
export const JUNO_TIGRINHO_DRAW = 10;
/** The table waits while Tigrinho throws the cards. */
export const JUNO_TIGRINHO_DEAL_MS = 3_600;
/** The table waits for the finger snap; the drawn power only takes effect afterwards. */
export const JUNO_TIGRINHO_SNAP_MS = 3_000;
export const JUNO_TURN_MS = 45_000;
export const JUNO_REPORT_MS = 10_000;
export const JUNO_MIN_PLAYERS = 2;
export const JUNO_MAX_PLAYERS = 6;
export const JUNO_MAX_DUO_PLAYERS = 4;

export interface JunoCard {
  id: string;
  color: JunoColor | null;
  face: JunoFace;
  floured?: boolean;
  egg?: 'heavy' | 'light';
}

export interface JunoPizzaTransfer {
  fromUserId: string;
  toUserId: string;
  amount: number;
}

/** Whole-hand handover; `amount` equals the already public card count. */
export interface JunoHandPass {
  fromUserId: string;
  toUserId: string;
  amount: number;
}

export interface JunoUserProfile {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  avatarColor?: string | null;
  isDeleted?: boolean;
}

export type User = JunoUserProfile;

export interface JunoPerson {
  userId: string;
  name: string;
  user?: JunoUserProfile;
  nickname?: string | null;
  computer?: 1 | 2 | 3 | 4 | 5;
}

export type JunoPlace = 1 | 2 | 3 | 4 | 5 | 6;
export type JunoMode = 'single' | 'duo';
export const JUNO_BASE_XP: Record<JunoPlace, number> = { 1: 120, 2: 80, 3: 40, 4: 20, 5: 10, 6: 5 };

/**
 * Dynamic Juno XP: base placement award plus small deterministic bonuses.
 * Card pressure is the average opposing hand size (capped at +20): finishing
 * with fewer cards than the table around you pays more, even below the top.
 * Field size rewards beating larger tables, and stability rewards rounds
 * where nobody abandoned. Ties share the same inputs, so tied players keep
 * identical XP. All inputs are integers; the result is an integer >= base.
 */
export function junoDynamicXp(
  place: JunoPlace,
  ownCards: number,
  totalCompletedCards: number,
  completedCount: number,
  abandonedCount: number,
): number {
  const base = JUNO_BASE_XP[place];
  const opponents = Math.max(1, completedCount - 1);
  const cardBonus = Math.max(0, Math.min(20, Math.floor((totalCompletedCards - ownCards) / opponents)));
  const fieldBonus = completedCount >= 5 ? 10 : completedCount === 4 ? 5 : 0;
  const stabilityBonus = abandonedCount === 0 ? 5 : 0;
  return base + cardBonus + fieldBonus + stabilityBonus;
}

export interface JunoStanding extends JunoPerson {
  place: JunoPlace | null;
  cardCount: number | null;
  xp: number;
  outcome: 'completed' | 'abandoned' | 'unranked';
  team?: 1 | 2 | null;
}

export interface JunoScoreboard {
  roundId: string;
  status: 'pending' | 'credited' | 'unranked';
  standings: JunoStanding[];
}

export interface JunoSettlement {
  roundId: string;
  spaceId: string;
  channelId: string | null;
  finishedAt: number;
  scoringVersion: 1;
  result: NonNullable<JunoView['result']>;
  standings: JunoStanding[];
  duos: (NonNullable<JunoView['teams']> & { starterIds: string[] }) | null;
}

export interface JunoRankingMember {
  user: JunoUserProfile;
  nickname: string | null;
  rank: number | null;
  totalXp: number;
  wins: number;
  completedRounds: number;
}

export interface JunoRankingPage {
  spaceId: string;
  limit: number;
  offset: number;
  total: number;
  entries: (JunoRankingMember & { rank: number })[];
  me: JunoRankingMember;
}

export type JunoAction =
  | { type: 'join' | 'start' | 'rematch' | 'draw' | 'pass' | 'announce' | 'addBot' }
  | { type: 'leave' }
  | { type: 'removeBot'; botId: string }
  | {
      type: 'options';
      specials?: boolean;
      specialCounts?: Partial<JunoSpecialCounts>;
      stacking?: boolean;
      mode?: JunoMode;
    }
  | { type: 'report'; targetUserId: string; opportunityId: string }
  | { type: 'play'; cardId: string; color?: JunoColor; targetUserId?: string; announce?: boolean };

export type JunoRoomCommand = JunoAction & { gameId: string; revision: number };
export type JunoCommand = { type: 'create' } | JunoRoomCommand;

export interface JunoMove {
  type:
    | 'start' | 'play' | 'draw' | 'pass' | 'timeout' | 'leave'
    | 'announce' | 'report' | 'memory_miss' | 'intoxicated_miss' | 'egg_miss';
  /** Stable across refreshes; presentation must not replay the same action. */
  id?: string;
  userId: string;
  targetUserId?: string;
  card?: JunoCard;
  amount?: number;
  announced?: boolean;
  /** Private feedback: serialized only to the player whose attempt failed. */
  misplayedCard?: JunoCard;
  intoxicatedColor?: boolean;
  /** A cursed player drew although one of their hidden cards could be played. */
  drewBlind?: true;
  /** Public quantities only; transferred card identities stay private. */
  pizzaTransfers?: JunoPizzaTransfer[];
  /** Public quantities only; every hand moves one seat in the play direction. */
  handPasses?: JunoHandPass[];
  /** Public coin toss: either `amount` cards for the author, or the special this card turns into. */
  tigrinho?: { outcome: 'deal' } | { outcome: 'transform'; face: JunoTigrinhoFace };
  /** The power of a Tigrinho already on the pile: no card leaves the author's hand in this move. */
  viaTigrinho?: true;
  /** Private feedback: serialized only to the player targeted by Zika. */
  zikaSwap?: { removed: JunoCard[]; added: JunoCard[] };
  /** Private feedback: serialized only to the player targeted by Galinhauves. */
  eggedCardIds?: string[];
}

export interface JunoReportOpportunity {
  id: string;
  targetUserId: string;
  remainingMs: number;
}

export interface JunoView {
  id: string;
  phase: 'lobby' | 'playing' | 'finished';
  hostId: string;
  options: {
    specials: boolean;
    specialCounts?: JunoSpecialCounts;
    stacking: boolean;
    mode: JunoMode;
  };
  mode: JunoMode;
  teams: { a: string[]; b: string[] } | null;
  players: (JunoPerson & {
    cardCount: number;
    announced: boolean;
    flouredCardCount?: number;
    eggedCardCount?: number;
  })[];
  hand: JunoCard[];
  partnerHand: JunoCard[];
  topCard: JunoCard | null;
  color: JunoColor | null;
  direction: 1 | -1;
  currentPlayerId: string | null;
  drawnCardId: string | null;
  stackDraw: number;
  remainingMs: number;
  winnerId: string | null;
  result: 'emptyHand' | 'playersLeft' | 'stalemate' | 'expired' | null;
  lastMove: JunoMove | null;
  scoreboard?: JunoScoreboard | null;
  supportsBots?: boolean;
  supportsAnnounce?: boolean;
  supportsReports?: boolean;
  reportOpportunities?: JunoReportOpportunity[];
  practice?: boolean;
  memoryEnabled?: boolean;
  memoryCurse?: { id: string; targetUserId: string };
  intoxicatedEnabled?: boolean;
  intoxication?: { id: string; targetUserId: string };
  pizzaEnabled?: boolean;
  pizzaResolution?: { id: string; remainingMs: number };
  monarchEnabled?: boolean;
  zikaEnabled?: boolean;
  galinhauvesEnabled?: boolean;
  doidocaoEnabled?: boolean;
  doidocaoResolution?: { id: string; remainingMs: number };
  tigrinhoEnabled?: boolean;
  tigrinhoResolution?: { id: string; remainingMs: number };
  /** A cursed viewer receives opaque owned slots, never the concealed faces. */
  maskedHand?: { id: string }[];
}

export interface JunoSnapshot {
  revision: number;
  game: JunoView | null;
  supportsMemory?: boolean;
  supportsIntoxicated?: boolean;
  supportsPizza?: boolean;
  supportsMonarch?: boolean;
  supportsZika?: boolean;
  supportsGalinhauves?: boolean;
  supportsDoidocao?: boolean;
  supportsTigrinho?: boolean;
  supportsSix?: boolean;
  supportsOptions?: boolean;
  supportsStacking?: boolean;
  supportsDuos?: boolean;
}

export interface JunoRoomInfo {
  roomId: string;
  channelId: string;
  phase: 'lobby' | 'playing' | 'finished';
  playerCount: number;
  maxPlayers: number;
  hostId: string | null;
  hostName: string | null;
}

/** Presentation may highlight legal cards; the server rechecks every play. */
export function canPlayJuno(
  card: JunoCard,
  hand: readonly JunoCard[],
  top: JunoCard,
  color: JunoColor,
  stackDraw = 0,
): boolean {
  if (stackDraw > 0) return card.face === 'draw2' || card.face === 'draw4';
  if (card.face === 'draw4') return !hand.some(other => other.egg !== 'heavy' && other.color === color);
  return (
    card.face === 'memory' ||
    card.face === 'intoxicated' ||
    card.face === 'pizza' ||
    card.face === 'monarch' ||
    card.face === 'zika' ||
    card.face === 'galinhauves' ||
    card.face === 'doidocao' ||
    card.face === 'tigrinho' ||
    card.face === 'wild' ||
    card.color === color ||
    card.face === top.face
  );
}
