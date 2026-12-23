import { randomInt, randomUUID } from './crypto.js';
import {
  JUNO_COLORS,
  JUNO_DOIDOCAO_MS,
  JUNO_MAX_DUO_PLAYERS,
  JUNO_MAX_PLAYERS,
  JUNO_MAX_SPECIAL_CARD_COPIES,
  JUNO_PIZZA_MS,
  JUNO_REPORT_MS,
  JUNO_SPECIAL_CARD_COPIES,
  JUNO_SPECIAL_FACES,
  JUNO_TIGRINHO_DEAL_MS,
  JUNO_TIGRINHO_DRAW,
  JUNO_TIGRINHO_SNAP_MS,
  JUNO_TURN_MS,
  canPlayJuno,
  defaultJunoSpecialCounts,
  type JunoAction,
  type JunoCard,
  type JunoColor,
  type JunoCommand,
  type JunoHandPass,
  type JunoMode,
  type JunoMove,
  type JunoPerson,
  type JunoRoomInfo,
  type JunoScoreboard,
  type JunoSettlement,
  type JunoSnapshot,
  type JunoSpecialCounts,
  type JunoSpecialFace,
  type JunoTigrinhoFace,
  type JunoView,
} from './types.js';
import { applyDuoResults, buildJunoStandings } from './junoStandings.js';
import { chooseJunoBlindCard, chooseJunoBotAction } from './junoBot.js';
import { redistributeJunoPizza } from './junoPizza.js';

export class JunoError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode?: number) {
    super(code);
    this.name = 'JunoError';
    this.code = code;
    this.statusCode =
      statusCode ??
      (['juno_stale', 'juno_exists', 'juno_update_required'].includes(code) ? 409 : 400);
  }
}

function refuse(code: string): never {
  throw new JunoError(code);
}

function shuffle<T>(cards: T[]): void {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
}

function clampSpecialCount(value: number | undefined): number {
  if (value === undefined) return JUNO_SPECIAL_CARD_COPIES;
  return Math.max(0, Math.min(JUNO_MAX_SPECIAL_CARD_COPIES, Math.floor(value)));
}

export function createJunoDeck(
  memory = false,
  intoxicated = false,
  pizza = false,
  specials = true,
  monarch = false,
  zika = false,
  galinhauves = false,
  doidocao = false,
  tigrinho = false,
  specialCounts?: Partial<JunoSpecialCounts>,
): JunoCard[] {
  const cards: JunoCard[] = [];
  const add = (color: JunoColor | null, face: JunoCard['face']) =>
    cards.push({ id: randomUUID(), color, face });
  for (const color of JUNO_COLORS) {
    add(color, '0');
    for (const face of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2'] as const) {
      add(color, face);
      add(color, face);
    }
  }
  for (let i = 0; i < 4; i++) {
    add(null, 'wild');
    add(null, 'draw4');
  }
  if (!specials) return cards;
  const enabledByFace: Record<JunoSpecialFace, boolean> = {
    memory,
    intoxicated,
    pizza,
    monarch,
    zika,
    galinhauves,
    doidocao,
    tigrinho,
  };
  for (const face of JUNO_SPECIAL_FACES) {
    if (!enabledByFace[face]) continue;
    const copies = clampSpecialCount(specialCounts?.[face]);
    for (let i = 0; i < copies; i++) add(null, face);
  }
  return cards;
}

function applyJunoGalinhauves(target: Player): string[] {
  const eligible = target.hand.filter(card => card.egg !== 'heavy');
  if (!eligible.length) return [];
  const count = Math.min(eligible.length, randomInt(1, 5));
  const pool = [...eligible];
  shuffle(pool);
  const chosen = pool.slice(0, count);
  for (const card of chosen) card.egg = 'heavy';
  return chosen.map(card => card.id);
}

/** Every hand moves one seat in the current direction; eggs and flour travel along. */
function passJunoHands(round: JunoRound): JunoHandPass[] {
  const count = round.players.length;
  const hands = round.players.map(player => player.hand);
  return hands.map((hand, index) => {
    const recipient = round.players[(index + round.direction + count) % count]!;
    recipient.hand = hand;
    return { fromUserId: round.players[index]!.userId, toUserId: recipient.userId, amount: hand.length };
  });
}

function projectJunoCard(card: JunoCard): JunoCard {
  return card.egg === 'heavy'
    ? { id: card.id, color: null, face: '0', egg: 'heavy', ...(card.floured ? { floured: true } : {}) }
    : { ...card };
}

/** What the table sees on the pile: a transformed Tigrinho wears its new face. */
function projectTopCard(round: JunoRound): JunoCard {
  const top = round.discard[round.discard.length - 1]!;
  return round.tigrinhoTop?.cardId === top.id ? { ...top, face: round.tigrinhoTop.face } : { ...top };
}

function isNormalJunoCard(card: JunoCard): boolean {
  return /^\d$/.test(card.face);
}

function applyJunoZika(round: JunoRound, target: Player): { removed: JunoCard[]; added: JunoCard[] } {
  const specialIndices: number[] = [];
  for (let i = 0; i < target.hand.length; i += 1) {
    if (!isNormalJunoCard(target.hand[i]!)) specialIndices.push(i);
  }
  if (!specialIndices.length) return { removed: [], added: [] };
  const pickNumeric = (): JunoCard | undefined => {
    const numericIndices: number[] = [];
    for (let i = 0; i < round.drawPile.length; i += 1) {
      if (isNormalJunoCard(round.drawPile[i]!)) numericIndices.push(i);
    }
    if (!numericIndices.length && round.discard.length > 1) {
      const top = round.discard.pop()!;
      round.drawPile.push(...round.discard);
      round.discard = [top];
      shuffle(round.drawPile);
      for (let i = 0; i < round.drawPile.length; i += 1) {
        if (isNormalJunoCard(round.drawPile[i]!)) numericIndices.push(i);
      }
    }
    if (!numericIndices.length) return undefined;
    const chosen = numericIndices[randomInt(numericIndices.length)]!;
    return round.drawPile.splice(chosen, 1)[0];
  };
  const removed: JunoCard[] = [];
  const added: JunoCard[] = [];
  for (const handIndex of specialIndices) {
    const replacement = pickNumeric();
    if (!replacement) break;
    const original = target.hand[handIndex]!;
    if (original.egg === 'heavy') original.egg = 'light';
    target.hand[handIndex] = replacement;
    removed.push({ ...original });
    added.push({ ...replacement });
    round.drawPile.push(original);
  }
  if (removed.length > 0) shuffle(round.drawPile);
  return { removed, added };
}

interface Player extends JunoPerson {
  hand: JunoCard[];
  announced: boolean;
}

export interface JunoRound {
  players: Player[];
  drawPile: JunoCard[];
  discard: JunoCard[];
  color: JunoColor;
  direction: 1 | -1;
  turn: number;
  drawnCardId: string | null;
  deadline: number;
  winnerId: string | null;
  result: JunoView['result'];
  lastMove: JunoMove | null;
  blockedTurns: number;
  reportWindows: { id: string; targetUserId: string; deadline: number }[];
  memoryEnabled?: boolean;
  memoryCurse?: { id: string; targetUserId: string };
  intoxicatedEnabled?: boolean;
  intoxication?: { id: string; targetUserId: string };
  pizzaEnabled?: boolean;
  pizzaResolution?: { id: string; startedAt: number; endsAt: number };
  monarchEnabled?: boolean;
  zikaEnabled?: boolean;
  galinhauvesEnabled?: boolean;
  doidocaoEnabled?: boolean;
  doidocaoResolution?: { id: string; startedAt: number; endsAt: number };
  tigrinhoEnabled?: boolean;
  /** `power` is still to be applied: the turn stays with the author until the snap ends. */
  tigrinhoResolution?: {
    id: string;
    startedAt: number;
    endsAt: number;
    power?: { userId: string; card: JunoCard; face: JunoTigrinhoFace; announce: boolean };
  };
  /** The pile shows what the Tigrinho on top turned into; the card itself stays a Tigrinho. */
  tigrinhoTop?: { cardId: string; face: JunoTigrinhoFace };
  specials: boolean;
  specialCounts?: JunoSpecialCounts;
  stacking: boolean;
  stackDraw: number;
  duos: boolean;
  teams: { a: string[]; b: string[] } | null;
}

export function startRound(
  people: JunoPerson[],
  now: number,
  memory = false,
  intoxicated = false,
  pizza = false,
  specials = true,
  stacking = false,
  duos = false,
  monarch = false,
  zika = false,
  galinhauves = false,
  doidocao = false,
  tigrinho = false,
  specialCounts?: Partial<JunoSpecialCounts>,
): JunoRound {
  const resolvedCounts: JunoSpecialCounts = {
    memory: specials && memory ? clampSpecialCount(specialCounts?.memory) : 0,
    intoxicated: specials && intoxicated ? clampSpecialCount(specialCounts?.intoxicated) : 0,
    pizza: specials && pizza ? clampSpecialCount(specialCounts?.pizza) : 0,
    monarch: specials && monarch ? clampSpecialCount(specialCounts?.monarch) : 0,
    zika: specials && zika ? clampSpecialCount(specialCounts?.zika) : 0,
    galinhauves: specials && galinhauves ? clampSpecialCount(specialCounts?.galinhauves) : 0,
    doidocao: specials && doidocao ? clampSpecialCount(specialCounts?.doidocao) : 0,
    tigrinho: specials && tigrinho ? clampSpecialCount(specialCounts?.tigrinho) : 0,
  };
  // With no other special in the deck, Tigrinho may still turn into any of them.
  const onlyTigrinho =
    resolvedCounts.tigrinho > 0 && JUNO_SPECIAL_FACES.every(face => face === 'tigrinho' || resolvedCounts[face] === 0);
  const inPlay = (face: JunoSpecialFace) => resolvedCounts[face] > 0 || onlyTigrinho;
  const deck = createJunoDeck(
    memory,
    intoxicated,
    pizza,
    specials,
    monarch,
    zika,
    galinhauves,
    doidocao,
    tigrinho,
    resolvedCounts,
  );
  shuffle(deck);
  const players = people.map(person => ({ ...person, hand: deck.splice(0, 7), announced: false }));
  const first = deck.findIndex(card => /^\d$/.test(card.face));
  const top = deck.splice(first, 1)[0]!;
  return {
    players,
    drawPile: deck,
    discard: [top],
    color: top.color!,
    direction: 1,
    turn: 0,
    drawnCardId: null,
    deadline: now + JUNO_TURN_MS,
    winnerId: null,
    result: null,
    lastMove: { type: 'start', userId: players[0]!.userId },
    blockedTurns: 0,
    reportWindows: [],
    memoryEnabled: inPlay('memory'),
    intoxicatedEnabled: inPlay('intoxicated'),
    pizzaEnabled: inPlay('pizza'),
    monarchEnabled: inPlay('monarch'),
    zikaEnabled: inPlay('zika'),
    galinhauvesEnabled: inPlay('galinhauves'),
    doidocaoEnabled: inPlay('doidocao'),
    tigrinhoEnabled: inPlay('tigrinho'),
    specials: specials && JUNO_SPECIAL_FACES.some(face => resolvedCounts[face] > 0),
    specialCounts: resolvedCounts,
    stacking,
    stackDraw: 0,
    duos: duos && people.length === 4,
    teams:
      duos && people.length === 4
        ? { a: [people[0]!.userId, people[1]!.userId], b: [people[2]!.userId, people[3]!.userId] }
        : null,
  };
}

function pruneReports(round: JunoRound, now: number): boolean {
  const before = round.reportWindows.length;
  round.reportWindows = round.reportWindows.filter(
    window =>
      !round.result &&
      now < window.deadline &&
      round.players.some(p => p.userId === window.targetUserId && p.hand.length === 1 && !p.announced),
  );
  return before !== round.reportWindows.length;
}

function nextIndex(round: JunoRound, steps = 1): number {
  return (
    (((round.turn + round.direction * steps) % round.players.length) + round.players.length) %
    round.players.length
  );
}

/**
 * A stacking victim without +2/+4 takes the pile at once: stacking is answered
 * only with cards already in hand, never by fishing. Returns true when it took.
 */
function takeStack(round: JunoRound, now: number): boolean {
  const victim = round.players[nextIndex(round)]!;
  if (victim.hand.some(card => card.face === 'draw2' || card.face === 'draw4')) return false;
  const amount = drawCards(round, victim, round.stackDraw).length;
  round.stackDraw = 0;
  round.lastMove = { type: 'draw', userId: victim.userId, amount };
  advance(round, now, 2);
  pruneReports(round, now);
  return true;
}

function advance(round: JunoRound, now: number, steps = 1): void {
  if (round.intoxication?.targetUserId === round.players[round.turn]?.userId) {
    round.intoxication = undefined;
  }
  round.turn = nextIndex(round, steps);
  round.drawnCardId = null;
  round.deadline = now + JUNO_TURN_MS;
}

function drawCards(round: JunoRound, player: Player, amount: number): JunoCard[] {
  const drawn: JunoCard[] = [];
  for (let i = 0; i < amount; i++) {
    if (round.drawPile.length === 0 && round.discard.length > 1) {
      round.drawPile = round.discard.splice(0, round.discard.length - 1);
      shuffle(round.drawPile);
    }
    const card = round.drawPile.pop();
    if (!card) break;
    player.hand.push(card);
    drawn.push(card);
  }
  if (drawn.length) {
    player.announced = false;
    round.blockedTurns = 0;
    round.reportWindows = round.reportWindows.filter(window => window.targetUserId !== player.userId);
  }
  return drawn;
}

function missSpecialTurn(
  round: JunoRound,
  player: Player,
  now: number,
  type: 'memory_miss' | 'intoxicated_miss' | 'egg_miss' | 'timeout',
  misplayedCard?: JunoCard,
): void {
  round.memoryCurse = undefined;
  const amount = drawCards(round, player, 2).length;
  round.lastMove = {
    type,
    userId: player.userId,
    amount,
    ...(misplayedCard ? { misplayedCard: { ...misplayedCard } } : {}),
  };
  advance(round, now);
  pruneReports(round, now);
}

/** These specials pause the table; plays are refused meanwhile, so only one can be active. */
function pausedResolution(round: JunoRound): JunoRound['pizzaResolution'] {
  return round.pizzaResolution ?? round.doidocaoResolution ?? round.tigrinhoResolution;
}

function finishPausedResolution(round: JunoRound, now: number, cancel = false): boolean {
  const resolution = pausedResolution(round);
  if (!resolution || (!cancel && now < resolution.endsAt)) return false;
  if (cancel) {
    const unused = Math.max(0, resolution.endsAt - now);
    for (const window of round.reportWindows) window.deadline -= unused;
    round.deadline = now + JUNO_TURN_MS;
  }
  round.pizzaResolution = undefined;
  round.doidocaoResolution = undefined;
  const power = round.tigrinhoResolution?.power;
  round.tigrinhoResolution = undefined;
  if (power && !cancel) applyTigrinhoPower(round, power, now);
  return true;
}

/** Any other special in play at this table, all equally likely. */
function pickTigrinhoFace(round: JunoRound): JunoTigrinhoFace {
  const enabled: Record<JunoTigrinhoFace, boolean | undefined> = {
    memory: round.memoryEnabled,
    intoxicated: round.intoxicatedEnabled,
    pizza: round.pizzaEnabled,
    monarch: round.monarchEnabled,
    zika: round.zikaEnabled,
    galinhauves: round.galinhauvesEnabled,
    doidocao: round.doidocaoEnabled,
  };
  const all = Object.keys(enabled) as JunoTigrinhoFace[];
  const inPlay = all.filter(face => enabled[face]);
  const pool = inPlay.length ? inPlay : all;
  return pool[randomInt(pool.length)]!;
}

function randomOpponent(round: JunoRound, userId: string): Player {
  const others = round.players.filter(p => p.userId !== userId);
  return others[randomInt(others.length)]!;
}

/** The snap is over: the special the card turned into acts exactly as if it had been played. */
function applyTigrinhoPower(
  round: JunoRound,
  power: NonNullable<NonNullable<JunoRound['tigrinhoResolution']>['power']>,
  now: number,
): void {
  const player = round.players[round.turn];
  if (!player || player.userId !== power.userId) return;
  const alreadyAnnounced = player.announced;
  round.tigrinhoTop = { cardId: power.card.id, face: power.face };
  round.lastMove = {
    id: randomUUID(),
    type: 'play',
    userId: player.userId,
    card: { ...power.card, face: power.face },
    announced: player.announced,
    viaTigrinho: true,
  };
  finishPlay(round, player, power.face, now, {
    announce: power.announce,
    ...(power.face === 'monarch' ? { monarchTarget: randomOpponent(round, player.userId) } : {}),
  });
  // The call was already shown when the Tigrinho itself was played.
  if (alreadyAnnounced) round.lastMove.announced = false;
}

export function actInRound(round: JunoRound, userId: string, action: JunoAction, now: number): void {
  if (round.result) refuse('juno_invalid_move');
  const pending = pausedResolution(round);
  if (pending && now < pending.endsAt) refuse('juno_invalid_move');
  finishPausedResolution(round, now);
  // A drawn Tigrinho power may have just paused the table again.
  if (pausedResolution(round)) refuse('juno_invalid_move');
  if (action.type === 'report') {
    const reporter = round.players.find(p => p.userId === userId);
    if (!reporter || reporter.computer) refuse('juno_player_required');
    const window = round.reportWindows.find(
      w => w.id === action.opportunityId && w.targetUserId === action.targetUserId,
    );
    const target = round.players.find(p => p.userId === action.targetUserId);
    if (
      userId === action.targetUserId ||
      !window ||
      now >= window.deadline ||
      !target ||
      target.hand.length !== 1 ||
      target.announced
    ) {
      refuse('juno_invalid_move');
    }
    round.reportWindows = round.reportWindows.filter(w => w.id !== window.id);
    const amount = drawCards(round, target, 2).length;
    round.lastMove = { type: 'report', userId, targetUserId: target.userId, amount };
    pruneReports(round, now);
    return;
  }
  const player = round.players[round.turn]!;
  if (player.userId !== userId) refuse('juno_not_your_turn');
  if (action.type === 'announce') {
    if (player.hand.length !== 2 || player.announced) refuse('juno_invalid_move');
    player.announced = true;
    round.lastMove = { type: 'announce', userId, announced: true };
    return;
  }
  const top = round.discard[round.discard.length - 1]!;
  const blind = round.memoryCurse?.targetUserId === userId;
  if (blind && action.type === 'pass') refuse('juno_invalid_move');
  if (round.stacking && round.stackDraw > 0) {
    if (action.type === 'draw') {
      const amount = drawCards(round, player, round.stackDraw).length;
      if (blind) round.memoryCurse = undefined;
      round.stackDraw = 0;
      round.lastMove = { type: 'draw', userId, amount };
      advance(round, now);
      pruneReports(round, now);
      return;
    }
    if (action.type === 'play') {
      const index = player.hand.findIndex(card => card.id === action.cardId);
      const card = player.hand[index];
      const stacked = card?.face === 'draw2' ? 2 : card?.face === 'draw4' ? 4 : 0;
      if (!card || !stacked || card.egg === 'heavy') refuse('juno_invalid_move');
      if (blind && !canPlayJuno(card, player.hand, top, round.color)) {
        const amount = drawCards(round, player, round.stackDraw).length;
        round.memoryCurse = undefined;
        round.stackDraw = 0;
        round.lastMove = { type: 'memory_miss', userId, amount };
        advance(round, now);
        pruneReports(round, now);
        return;
      }
      if (blind) round.memoryCurse = undefined;
      player.hand.splice(index, 1);
      round.discard.push(card);
      round.color =
        card.color ?? (action.color && JUNO_COLORS.includes(action.color) ? action.color : round.color);
      round.blockedTurns = 0;
      player.announced = player.hand.length === 1 && (action.announce === true || player.announced);
      round.reportWindows = round.reportWindows.filter(w => w.targetUserId !== userId);
      if (player.hand.length === 1 && !player.announced) {
        round.reportWindows.push({ id: randomUUID(), targetUserId: userId, deadline: now + JUNO_REPORT_MS });
      }
      round.stackDraw += stacked;
      round.lastMove = { type: 'play', userId, card: { ...card }, announced: player.announced };
      if (player.hand.length === 0) {
        round.winnerId = userId;
        round.result = 'emptyHand';
        round.stackDraw = 0;
      } else if (takeStack(round, now)) {
        return;
      }
      advance(round, now);
      pruneReports(round, now);
      return;
    }
    refuse('juno_invalid_move');
  }
  if (action.type === 'draw') {
    if (round.drawnCardId) refuse('juno_invalid_move');
    if (blind) {
      // Drawing is the honest way out of the curse, but only for a hand that really could not play.
      if (player.hand.some(card => canPlayJuno(card, player.hand, top, round.color))) {
        missSpecialTurn(round, player, now, 'memory_miss');
        round.lastMove = { ...round.lastMove!, drewBlind: true };
        return;
      }
      round.memoryCurse = undefined;
    }
    const drawn = drawCards(round, player, 1)[0];
    round.lastMove = { type: 'draw', userId, amount: drawn ? 1 : 0 };
    if (!drawn) {
      round.blockedTurns = player.hand.some(card => canPlayJuno(card, player.hand, top, round.color))
        ? 0
        : round.blockedTurns + 1;
      if (round.blockedTurns >= round.players.length) round.result = 'stalemate';
    }
    if (drawn && canPlayJuno(drawn, player.hand, top, round.color)) round.drawnCardId = drawn.id;
    else advance(round, now);
    pruneReports(round, now);
    return;
  }
  if (action.type === 'pass') {
    if (!round.drawnCardId) refuse('juno_invalid_move');
    round.lastMove = { type: 'pass', userId };
    advance(round, now);
    pruneReports(round, now);
    return;
  }
  if (action.type !== 'play') refuse('juno_invalid_move');
  const index = player.hand.findIndex(card => card.id === action.cardId);
  const card = player.hand[index];
  if (!card || (round.drawnCardId && card.id !== round.drawnCardId)) refuse('juno_invalid_move');
  const heavyEgg = card.egg === 'heavy';
  const legal = canPlayJuno(card, player.hand, top, round.color);
  if (blind && !legal) {
    if (heavyEgg) card.egg = 'light';
    missSpecialTurn(round, player, now, 'memory_miss');
    return;
  }
  if (heavyEgg && !legal) {
    card.egg = 'light';
    missSpecialTurn(round, player, now, 'egg_miss', card);
    return;
  }
  if (
    !legal ||
    (card.color === null &&
      card.face !== 'memory' &&
      card.face !== 'intoxicated' &&
      card.face !== 'pizza' &&
      card.face !== 'monarch' &&
      card.face !== 'zika' &&
      card.face !== 'galinhauves' &&
      card.face !== 'doidocao' &&
      card.face !== 'tigrinho' &&
      !blind &&
      !heavyEgg &&
      (!action.color || !JUNO_COLORS.includes(action.color)))
  ) {
    refuse('juno_invalid_move');
  }
  let monarchTarget: Player | undefined;
  if (card.face === 'monarch' && player.hand.length > 1) {
    if (blind || heavyEgg) {
      monarchTarget = randomOpponent(round, userId);
    } else {
      if (!action.targetUserId || action.targetUserId === userId) refuse('juno_invalid_move');
      monarchTarget = round.players.find(p => p.userId === action.targetUserId);
      if (!monarchTarget) refuse('juno_invalid_move');
    }
  }
  let chosenColor = blind || heavyEgg ? round.color : action.color;
  let intoxicatedColor = false;
  if (round.intoxication?.targetUserId === userId && randomInt(2) === 0) {
    if (card.face === 'wild' || card.face === 'draw4') {
      const alternatives = JUNO_COLORS.filter(color => color !== chosenColor);
      chosenColor = alternatives[randomInt(alternatives.length)]!;
      intoxicatedColor = true;
    } else {
      const alternatives = player.hand.filter(other => other.id !== card.id);
      missSpecialTurn(
        round,
        player,
        now,
        'intoxicated_miss',
        alternatives.length ? alternatives[randomInt(alternatives.length)] : undefined,
      );
      return;
    }
  }
  const announce = action.announce === true || player.announced;
  if (blind) round.memoryCurse = undefined;
  if (heavyEgg) card.egg = 'light';
  player.hand.splice(index, 1);
  round.discard.push(card);
  if (
    card.face !== 'memory' &&
    card.face !== 'intoxicated' &&
    card.face !== 'pizza' &&
    card.face !== 'monarch' &&
    card.face !== 'zika' &&
    card.face !== 'galinhauves' &&
    card.face !== 'doidocao' &&
    card.face !== 'tigrinho'
  ) {
    round.color = card.color ?? chosenColor!;
  }
  round.blockedTurns = 0;
  player.announced = player.hand.length === 1 && announce;
  round.reportWindows = round.reportWindows.filter(w => w.targetUserId !== userId);
  if (player.hand.length === 1 && !player.announced) {
    round.reportWindows.push({ id: randomUUID(), targetUserId: userId, deadline: now + JUNO_REPORT_MS });
  }
  let steps = 1;
  if (card.face === 'reverse') {
    round.direction = round.direction === 1 ? -1 : 1;
    if (round.players.length === 2) steps = 2;
  }
  if (card.face === 'skip') steps = 2;
  if (card.face === 'draw2' || card.face === 'draw4') {
    const amount = card.face === 'draw2' ? 2 : 4;
    if (round.stacking) round.stackDraw += amount;
    else {
      drawCards(round, round.players[nextIndex(round)]!, amount);
      steps = 2;
    }
  }
  round.lastMove = {
    type: 'play',
    userId,
    card: { ...card },
    announced: player.announced,
    ...(intoxicatedColor ? { intoxicatedColor: true } : {}),
  };
  if (player.hand.length === 0) {
    round.winnerId = userId;
    round.result = 'emptyHand';
    round.stackDraw = 0;
  } else if (round.stacking && (card.face === 'draw2' || card.face === 'draw4') && takeStack(round, now)) {
    return;
  }
  if (card.face === 'tigrinho' && !round.result) {
    playTigrinho(round, player, card, announce, now);
    return;
  }
  finishPlay(round, player, card.face, now, { steps, announce, ...(monarchTarget ? { monarchTarget } : {}) });
}

/** Half the time the author takes ten cards, half the time the card turns into another special. */
function playTigrinho(round: JunoRound, player: Player, card: JunoCard, announce: boolean, now: number): void {
  const id = randomUUID();
  round.tigrinhoTop = undefined;
  if (randomInt(2) === 0) {
    const amount = drawCards(round, player, JUNO_TIGRINHO_DRAW).length;
    round.lastMove = { ...round.lastMove!, id, amount, announced: false, tigrinho: { outcome: 'deal' } };
    round.tigrinhoResolution = { id, startedAt: now, endsAt: now + JUNO_TIGRINHO_DEAL_MS };
    advance(round, now);
  } else {
    const face = pickTigrinhoFace(round);
    round.lastMove = { ...round.lastMove!, id, tigrinho: { outcome: 'transform', face } };
    round.tigrinhoResolution = {
      id,
      startedAt: now,
      endsAt: now + JUNO_TIGRINHO_SNAP_MS,
      power: { userId: player.userId, card: { ...card }, face, announce },
    };
    round.drawnCardId = null;
  }
  const { endsAt } = round.tigrinhoResolution;
  for (const window of round.reportWindows) window.deadline += endsAt - now;
  round.deadline = endsAt + JUNO_TURN_MS;
  pruneReports(round, now);
}

/** Applies the power of `face` and passes the turn; `round.lastMove` already describes the play. */
function finishPlay(
  round: JunoRound,
  player: Player,
  face: JunoCard['face'],
  now: number,
  { steps = 1, announce, monarchTarget }: { steps?: number; announce: boolean; monarchTarget?: Player },
): void {
  const { userId } = player;
  const move = round.lastMove!;
  if (face === 'pizza' && !round.result) {
    pruneReports(round, now);
    const pizzaTransfers = redistributeJunoPizza(round.players);
    const recipients = new Set(pizzaTransfers.map(t => t.toUserId));
    for (const person of round.players) {
      if (recipients.has(person.userId) || person.hand.length !== 1) person.announced = false;
    }
    round.reportWindows = round.reportWindows.filter(w => !recipients.has(w.targetUserId));
    const id = randomUUID();
    round.lastMove = { ...move, id, pizzaTransfers, announced: player.announced };
    round.pizzaResolution = { id, startedAt: now, endsAt: now + JUNO_PIZZA_MS };
    for (const window of round.reportWindows) window.deadline += JUNO_PIZZA_MS;
  }
  if (face === 'monarch' && !round.result && monarchTarget) {
    const previousHand = player.hand;
    player.hand = monarchTarget.hand;
    monarchTarget.hand = previousHand;
    monarchTarget.announced = false;
    round.reportWindows = round.reportWindows.filter(
      w => w.targetUserId !== userId && w.targetUserId !== monarchTarget.userId,
    );
    player.announced = player.hand.length === 1 && announce;
    if (previousHand.length === 1 && player.hand.length === 1 && !player.announced) {
      round.reportWindows.push({ id: randomUUID(), targetUserId: userId, deadline: now + JUNO_REPORT_MS });
    }
    round.lastMove = { ...move, targetUserId: monarchTarget.userId, announced: player.announced };
  }
  if (face === 'zika' && !round.result) {
    const zikaTarget = round.players[nextIndex(round)]!;
    const zikaSwap = applyJunoZika(round, zikaTarget);
    const id = randomUUID();
    round.lastMove = {
      ...move,
      id,
      targetUserId: zikaTarget.userId,
      amount: zikaSwap.removed.length,
      zikaSwap,
    };
  }
  if (face === 'galinhauves' && !round.result) {
    const galinhauvesTarget = round.players[nextIndex(round)]!;
    const eggedCardIds = applyJunoGalinhauves(galinhauvesTarget);
    const id = randomUUID();
    round.lastMove = {
      ...move,
      id,
      targetUserId: galinhauvesTarget.userId,
      amount: eggedCardIds.length,
      eggedCardIds,
    };
  }
  if (face === 'doidocao' && !round.result) {
    const keptCount = player.hand.length;
    const handPasses = passJunoHands(round);
    for (const person of round.players) person.announced = false;
    round.reportWindows = [];
    player.announced = player.hand.length === 1 && announce;
    const id = randomUUID();
    round.lastMove = { ...move, id, handPasses, announced: player.announced };
    round.doidocaoResolution = { id, startedAt: now, endsAt: now + JUNO_DOIDOCAO_MS };
    if (keptCount === 1 && player.hand.length === 1 && !player.announced) {
      round.reportWindows.push({
        id: randomUUID(),
        targetUserId: userId,
        deadline: now + JUNO_DOIDOCAO_MS + JUNO_REPORT_MS,
      });
    }
  }
  advance(round, now, steps);
  const paused = pausedResolution(round);
  if (paused) round.deadline = paused.endsAt + JUNO_TURN_MS;
  if (face === 'memory') {
    const id = randomUUID();
    const targetUserId = round.players[round.turn]!.userId;
    round.lastMove = { ...move, id, targetUserId };
    if (!round.result) round.memoryCurse = { id, targetUserId };
  }
  if (face === 'intoxicated') {
    const id = randomUUID();
    const targetUserId = round.players[round.turn]!.userId;
    round.lastMove = { ...move, id, targetUserId };
    if (!round.result) round.intoxication = { id, targetUserId };
  }
  if (round.result) {
    round.memoryCurse = undefined;
    round.intoxication = undefined;
  }
  pruneReports(round, now);
}

interface Table {
  roomId: string;
  channelId: string;
  id: string;
  hostId: string;
  people: JunoPerson[];
  round: JunoRound | null;
  humanSeatRevisions: Map<string, number>;
  options: {
    specials: boolean;
    specialCounts: JunoSpecialCounts;
    stacking: boolean;
    mode: JunoMode;
  };
  revision: number;
  createdAt: number;
  updatedAt: number;
  spaceId: string | null;
  starters: JunoPerson[];
  settlement?: JunoSettlement;
  scoreboard?: JunoScoreboard;
  retryAt: number;
  botTurn?: { userId: string; drawnCardId: string | null; due: number };
  memoryClients: Set<string>;
  intoxicatedClients: Set<string>;
  pizzaClients: Set<string>;
  monarchClients: Set<string>;
  zikaClients: Set<string>;
  galinhauvesClients: Set<string>;
  doidocaoClients: Set<string>;
  tigrinhoClients: Set<string>;
  sixClients: Set<string>;
  stackingClients: Set<string>;
  duosClients: Set<string>;
}

export interface JunoRoomOptions {
  present: (channelId: string, userId: string) => boolean;
  changed: (channelId: string, roomId: string, roomListChanged?: boolean) => void;
  now?: () => number;
  spaceIdForChannel?: (channelId: string) => string | null;
  settle?: (input: JunoSettlement) => JunoScoreboard;
}

const EMPTY_CAPABILITIES = {
  supportsMemory: true,
  supportsIntoxicated: true,
  supportsPizza: true,
  supportsMonarch: true,
  supportsZika: true,
  supportsGalinhauves: true,
  supportsDoidocao: true,
  supportsTigrinho: true,
  supportsSix: true,
  supportsOptions: true,
  supportsStacking: true,
  supportsDuos: true,
} as const;

/** Ephemeral authority supporting multiple rooms per channel. All state transitions complete synchronously before notifying readers. */
export class JunoRooms {
  private tables = new Map<string, Table>();
  private revision = 0;
  private now: () => number;

  constructor(private options: JunoRoomOptions) {
    this.now = options.now ?? Date.now;
  }

  private changed(channelId: string, roomId: string, table?: Table, roomListChanged = false): void {
    const revision = ++this.revision;
    if (table) {
      table.revision = revision;
      table.updatedAt = this.now();
      if (table.round?.lastMove && !table.round.lastMove.id) {
        table.round.lastMove.id = randomUUID();
      }
    }
    this.options.changed(channelId, roomId, roomListChanged);
  }

  private complete(table: Table): void {
    const round = table.round;
    const result = round?.result;
    if (!result) return;
    round.reportWindows = [];
    round.memoryCurse = undefined;
    round.intoxication = undefined;
    round.pizzaResolution = undefined;
    round.doidocaoResolution = undefined;
    round.tigrinhoResolution = undefined;
    round.stackDraw = 0;
    const practice = table.starters.some(p => p.computer);
    if (practice ? !!table.scoreboard : !this.options.settle || !table.spaceId) return;
    const teams = round.duos ? round.teams : null;
    if (!table.settlement) {
      const base = buildJunoStandings(
        table.starters,
        round.players.map(p => ({ userId: p.userId, cardCount: p.hand.length })),
        round.winnerId,
        result,
      );
      const standings = teams
        ? applyDuoResults(base, result === 'emptyHand' ? round.winnerId : null, teams)
        : base;
      if (practice) {
        table.scoreboard = {
          roundId: table.id,
          status: 'unranked',
          standings: standings.map(p => ({ ...p, xp: 0 })),
        };
        return;
      }
      if (!table.spaceId) return;
      table.settlement = {
        roundId: table.id,
        spaceId: table.spaceId,
        channelId: table.channelId,
        finishedAt: this.now(),
        scoringVersion: 1,
        result,
        duos: teams ? { ...teams, starterIds: table.starters.map(p => p.userId) } : null,
        standings,
      };
      table.scoreboard = {
        roundId: table.id,
        status: result === 'emptyHand' ? 'pending' : 'unranked',
        standings: standings.map(p => ({ ...p })),
      };
    }
    if (!this.options.settle || table.scoreboard?.status !== 'pending' || this.now() < table.retryAt) return;
    table.retryAt = this.now() + 1000;
    try {
      // The integration cannot mutate the frozen proposal kept for a retry.
      const { duos, standings } = table.settlement;
      table.scoreboard = this.options.settle({
        ...table.settlement,
        standings: standings.map(p => ({ ...p })),
        duos: duos ? { a: [...duos.a], b: [...duos.b], starterIds: [...duos.starterIds] } : null,
      });
      if (table.scoreboard.status !== 'pending') {
        this.changed(table.channelId, table.roomId, table, false);
      }
    } catch {
      /* The integration reports failures; keep the same pending result for the next pass. */
    }
  }

  private remove(table: Table, userId: string): void {
    table.people = table.people.filter(person => person.userId !== userId);
    table.humanSeatRevisions.delete(userId);
    table.memoryClients.delete(userId);
    table.intoxicatedClients.delete(userId);
    table.pizzaClients.delete(userId);
    table.monarchClients.delete(userId);
    table.zikaClients.delete(userId);
    table.galinhauvesClients.delete(userId);
    table.doidocaoClients.delete(userId);
    table.tigrinhoClients.delete(userId);
    table.sixClients.delete(userId);
    table.stackingClients.delete(userId);
    table.duosClients.delete(userId);
    if (table.round?.memoryCurse?.targetUserId === userId) table.round.memoryCurse = undefined;
    if (table.round?.intoxication?.targetUserId === userId) table.round.intoxication = undefined;
    if (!table.people.some(person => !person.computer)) {
      if (table.scoreboard?.status === 'pending') {
        this.changed(table.channelId, table.roomId, table, true);
        return;
      }
      this.tables.delete(table.roomId);
      this.changed(table.channelId, table.roomId, undefined, true);
      return;
    }
    if (table.hostId === userId) {
      table.hostId = table.people.find(person => !person.computer)!.userId;
    }
    const round = table.round;
    if (round && !round.result) {
      const index = round.players.findIndex(p => p.userId === userId);
      if (index >= 0) {
        // A drawn power outlives other players leaving; only its author takes it away.
        const power = round.tigrinhoResolution?.power;
        if ((!power || power.userId === userId) && finishPausedResolution(round, this.now(), true)) {
          table.botTurn = undefined;
        }
        const currentId = round.players[round.turn]!.userId;
        const nextId = round.players[nextIndex(round)]!.userId;
        const [removed] = round.players.splice(index, 1);
        for (const card of removed!.hand) if (card.egg === 'heavy') card.egg = 'light';
        round.drawPile.push(...removed!.hand);
        shuffle(round.drawPile);
        round.turn = round.players.findIndex(p => p.userId === (currentId === userId ? nextId : currentId));
        if (round.turn < 0) round.turn = 0;
        if (currentId === userId) {
          round.drawnCardId = null;
          round.deadline = this.now() + JUNO_TURN_MS;
        }
        round.blockedTurns = 0;
        round.lastMove = { type: 'leave', userId };
        if (!round.result && round.players.length < 2) {
          round.result = 'playersLeft';
          round.winnerId = null;
        }
        pruneReports(round, this.now());
      }
    }
    this.complete(table);
    this.changed(table.channelId, table.roomId, table, true);
  }

  private settle(roomId: string): void {
    const table = this.tables.get(roomId);
    if (!table) return;
    const now = this.now();
    if (table.round && pruneReports(table.round, now)) {
      this.changed(table.channelId, roomId, table, false);
    }
    this.complete(table);
    for (const person of [...table.people]) {
      if (!person.computer && !this.options.present(table.channelId, person.userId)) {
        this.remove(table, person.userId);
      }
    }
    if (!this.tables.has(roomId)) return;
    if (!table.people.length && table.scoreboard?.status !== 'pending') {
      this.tables.delete(roomId);
      this.changed(table.channelId, roomId, undefined, true);
      return;
    }
    const round = table.round;
    if (!round || round.result) {
      if (table.scoreboard?.status !== 'pending' && now - table.updatedAt >= 15 * 60_000) {
        this.tables.delete(roomId);
        this.changed(table.channelId, roomId, undefined, true);
      }
      return;
    }
    if (now - table.createdAt >= 2 * 60 * 60_000) {
      round.result = 'expired';
      this.complete(table);
      this.changed(table.channelId, roomId, table, true);
      return;
    }
    if (pausedResolution(round)) {
      const snapped = round.tigrinhoResolution?.power !== undefined;
      if (!finishPausedResolution(round, now)) {
        table.botTurn = undefined;
        return;
      }
      if (snapped) this.changed(table.channelId, roomId, table, false);
      // Only time elapsed: refresh presentation without invalidating the first
      // otherwise-current command issued at the end of the pause.
      else this.options.changed(table.channelId, roomId, false);
      // The drawn power may pause the table again (Pizza, Doidocão).
      if (pausedResolution(round)) {
        table.botTurn = undefined;
        return;
      }
    }
    if (now >= round.deadline) {
      const player = round.players[round.turn]!;
      if (round.stacking && round.stackDraw > 0) {
        const amount = drawCards(round, player, round.stackDraw).length;
        round.memoryCurse = undefined;
        round.stackDraw = 0;
        round.lastMove = { type: 'timeout', userId: player.userId, amount };
        advance(round, now);
      } else if (round.memoryCurse?.targetUserId === player.userId) {
        missSpecialTurn(round, player, now, 'timeout');
      } else {
        const drawn = round.drawnCardId ? [] : drawCards(round, player, 1);
        if (!round.drawnCardId && !drawn.length) {
          const top = round.discard[round.discard.length - 1]!;
          round.blockedTurns = player.hand.some(card => canPlayJuno(card, player.hand, top, round.color))
            ? 0
            : round.blockedTurns + 1;
          if (round.blockedTurns >= round.players.length) round.result = 'stalemate';
        }
        round.lastMove = { type: 'timeout', userId: player.userId, amount: drawn.length };
        advance(round, now);
      }
      this.complete(table);
      this.changed(table.channelId, roomId, table, Boolean(round.result));
    }
    if (round.result) return;
    const player = round.players[round.turn]!;
    if (!player.computer) {
      table.botTurn = undefined;
      return;
    }
    if (!table.botTurn || table.botTurn.userId !== player.userId || table.botTurn.drawnCardId !== round.drawnCardId) {
      table.botTurn = { userId: player.userId, drawnCardId: round.drawnCardId, due: now + 900 };
      return;
    }
    if (now < table.botTurn.due) return;
    table.botTurn = undefined;
    const action =
      round.memoryCurse?.targetUserId === player.userId
        ? { type: 'play' as const, cardId: chooseJunoBlindCard(player.hand.map(card => card.id)), announce: true }
        : chooseJunoBotAction(
            player.hand.map(projectJunoCard),
            round.discard.at(-1)!,
            round.color,
            round.drawnCardId,
            round.stacking ? round.stackDraw : 0,
            round.players
              .filter(p => p.userId !== player.userId)
              .map(p => ({ userId: p.userId, cardCount: p.hand.length })),
          );
    actInRound(round, player.userId, action, now);
    this.complete(table);
    this.changed(table.channelId, roomId, table, Boolean(round.result));
  }

  tick(): void {
    for (const roomId of [...this.tables.keys()]) this.settle(roomId);
  }

  dispose(): void {
    this.tables.clear();
  }

  hasActiveRooms(): boolean {
    return this.tables.size > 0;
  }

  getRoomChannelId(roomId: string): string | null {
    return this.tables.get(roomId)?.channelId ?? null;
  }

  listRooms(channelId: string): JunoRoomInfo[] {
    const roomIds: string[] = [];
    for (const [roomId, table] of this.tables.entries()) {
      if (table.channelId === channelId) roomIds.push(roomId);
    }
    for (const roomId of roomIds) this.settle(roomId);

    const rooms: JunoRoomInfo[] = [];
    for (const table of this.tables.values()) {
      if (table.channelId !== channelId) continue;
      if (!table.people.some(person => !person.computer)) continue;
      const host = table.people.find(person => person.userId === table.hostId);
      rooms.push({
        roomId: table.roomId,
        channelId: table.channelId,
        phase: !table.round ? 'lobby' : table.round.result ? 'finished' : 'playing',
        playerCount: table.people.length,
        maxPlayers: table.options.mode === 'duo' ? JUNO_MAX_DUO_PLAYERS : JUNO_MAX_PLAYERS,
        hostId: table.hostId ?? null,
        hostName: host?.name ?? null,
      });
    }
    return rooms;
  }

  /**
   * Six-seat tables need every seated human on a six-capable client, including
   * finished rounds: places 5-6 stay out of reach for older layouts until rematch.
   */
  private sixRequired(table: Table): boolean {
    return table.people.length > 4 || table.starters.length > 4;
  }

  private sixConsent(table: Table, supportsSix: boolean): boolean {
    return supportsSix && table.people.every(p => p.computer || table.sixClients.has(p.userId));
  }

  createRoom(
    channelId: string,
    person: JunoPerson,
    supportsMemory = false,
    supportsIntoxicated = false,
    supportsPizza = false,
    supportsSix = false,
    supportsStacking = false,
    supportsDuos = false,
    supportsMonarch = false,
    supportsZika = false,
    supportsGalinhauves = false,
    supportsDoidocao = false,
    supportsTigrinho = false,
  ): { roomId: string; snapshot: JunoSnapshot } {
    if (person.computer) refuse('juno_player_required');
    if (this.tables.size >= 1_000) refuse('juno_capacity');
    const roomId = randomUUID();
    const table: Table = {
      roomId,
      channelId,
      id: randomUUID(),
      hostId: person.userId,
      people: [{ ...person }],
      round: null,
      humanSeatRevisions: new Map([[person.userId, this.revision + 1]]),
      options: {
        specials: true,
        specialCounts: defaultJunoSpecialCounts(true),
        stacking: false,
        mode: 'single',
      },
      revision: 0,
      createdAt: this.now(),
      updatedAt: this.now(),
      spaceId: this.options.spaceIdForChannel?.(channelId) ?? null,
      starters: [],
      retryAt: 0,
      memoryClients: new Set(supportsMemory ? [person.userId] : []),
      intoxicatedClients: new Set(supportsIntoxicated ? [person.userId] : []),
      pizzaClients: new Set(supportsPizza ? [person.userId] : []),
      monarchClients: new Set(supportsMonarch ? [person.userId] : []),
      zikaClients: new Set(supportsZika ? [person.userId] : []),
      galinhauvesClients: new Set(supportsGalinhauves ? [person.userId] : []),
      doidocaoClients: new Set(supportsDoidocao ? [person.userId] : []),
      tigrinhoClients: new Set(supportsTigrinho ? [person.userId] : []),
      sixClients: new Set(supportsSix ? [person.userId] : []),
      stackingClients: new Set(supportsStacking ? [person.userId] : []),
      duosClients: new Set(supportsDuos ? [person.userId] : []),
    };
    this.tables.set(roomId, table);
    this.changed(channelId, roomId, table, true);
    return {
      roomId,
      snapshot: this.read(
        roomId,
        person.userId,
        supportsMemory,
        supportsIntoxicated,
        supportsPizza,
        supportsSix,
        supportsStacking,
        supportsDuos,
        supportsMonarch,
        supportsZika,
        supportsGalinhauves,
        supportsDoidocao,
        supportsTigrinho,
      ),
    };
  }

  read(
    roomId: string,
    userId: string,
    supportsMemory = false,
    supportsIntoxicated = false,
    supportsPizza = false,
    supportsSix = false,
    supportsStacking = false,
    supportsDuos = false,
    supportsMonarch = false,
    supportsZika = false,
    supportsGalinhauves = false,
    supportsDoidocao = false,
    supportsTigrinho = false,
  ): JunoSnapshot {
    this.settle(roomId);
    const table = this.tables.get(roomId);
    if (!table) return { revision: this.revision, game: null, ...EMPTY_CAPABILITIES };
    if (this.sixRequired(table) && !supportsSix) refuse('juno_update_required');
    const round = table.round;
    if (round?.memoryEnabled && !supportsMemory) refuse('juno_update_required');
    if (round?.intoxicatedEnabled && !supportsIntoxicated) refuse('juno_update_required');
    if (round?.pizzaEnabled && !supportsPizza) refuse('juno_update_required');
    if (round?.monarchEnabled && !supportsMonarch) refuse('juno_update_required');
    if (round?.zikaEnabled && !supportsZika) refuse('juno_update_required');
    if (round?.galinhauvesEnabled && !supportsGalinhauves) refuse('juno_update_required');
    if (round?.doidocaoEnabled && !supportsDoidocao) refuse('juno_update_required');
    if (round?.tigrinhoEnabled && !supportsTigrinho) refuse('juno_update_required');
    if (round?.stacking && !supportsStacking) refuse('juno_update_required');
    if (round?.duos && !supportsDuos) refuse('juno_update_required');
    if (!round && table.people.some(person => person.userId === userId && !person.computer)) {
      if (supportsMemory) table.memoryClients.add(userId);
      else table.memoryClients.delete(userId);
      if (supportsIntoxicated) table.intoxicatedClients.add(userId);
      else table.intoxicatedClients.delete(userId);
      if (supportsPizza) table.pizzaClients.add(userId);
      else table.pizzaClients.delete(userId);
      if (supportsMonarch) table.monarchClients.add(userId);
      else table.monarchClients.delete(userId);
      if (supportsZika) table.zikaClients.add(userId);
      else table.zikaClients.delete(userId);
      if (supportsGalinhauves) table.galinhauvesClients.add(userId);
      else table.galinhauvesClients.delete(userId);
      if (supportsDoidocao) table.doidocaoClients.add(userId);
      else table.doidocaoClients.delete(userId);
      if (supportsTigrinho) table.tigrinhoClients.add(userId);
      else table.tigrinhoClients.delete(userId);
      if (supportsSix) table.sixClients.add(userId);
      else table.sixClients.delete(userId);
      if (supportsStacking) table.stackingClients.add(userId);
      else table.stackingClients.delete(userId);
      if (supportsDuos) table.duosClients.add(userId);
      else table.duosClients.delete(userId);
    }
    const self = table.people.some(person => person.userId === userId && !person.computer)
      ? round?.players.find(person => person.userId === userId)
      : undefined;
    const blind = !!self && round?.memoryCurse?.targetUserId === userId;
    const partnerId =
      self && round?.teams
        ? (round.teams.a.includes(self.userId) ? round.teams.a : round.teams.b).find(
            id => id !== self.userId,
          )
        : undefined;
    const partner = partnerId ? round?.players.find(person => person.userId === partnerId) : undefined;
    let lastMove: JunoMove | null = null;
    if (round?.lastMove) {
      const { misplayedCard, zikaSwap, eggedCardIds, ...publicMove } = round.lastMove;
      lastMove = {
        ...publicMove,
        ...(publicMove.card ? { card: { ...publicMove.card } } : {}),
        ...(publicMove.pizzaTransfers
          ? { pizzaTransfers: publicMove.pizzaTransfers.map(t => ({ ...t })) }
          : {}),
        ...(publicMove.tigrinho ? { tigrinho: { ...publicMove.tigrinho } } : {}),
        ...(publicMove.handPasses ? { handPasses: publicMove.handPasses.map(pass => ({ ...pass })) } : {}),
        ...(self && !blind && publicMove.userId === userId && misplayedCard
          ? { misplayedCard: { ...misplayedCard } }
          : {}),
        ...(self && !blind && publicMove.targetUserId === userId && zikaSwap
          ? {
              zikaSwap: {
                removed: zikaSwap.removed.map(c => ({ ...c })),
                added: zikaSwap.added.map(c => ({ ...c })),
              },
            }
          : {}),
        ...(self && !blind && publicMove.targetUserId === userId && eggedCardIds
          ? { eggedCardIds: [...eggedCardIds] }
          : {}),
      };
    }
    return {
      revision: table.revision,
      ...EMPTY_CAPABILITIES,
      game: {
        id: table.id,
        phase: !round ? 'lobby' : round.result ? 'finished' : 'playing',
        hostId: table.hostId,
        options: round
          ? {
              specials: round.specials,
              ...(round.specialCounts ? { specialCounts: { ...round.specialCounts } } : {}),
              stacking: round.stacking,
              mode: round.duos ? 'duo' : 'single',
            }
          : { ...table.options, specialCounts: { ...table.options.specialCounts } },
        mode: round ? (round.duos ? 'duo' : 'single') : 'single',
        teams: round?.teams ? { a: [...round.teams.a], b: [...round.teams.b] } : null,
        players: table.people.map(person => {
          const player = round?.players.find(p => p.userId === person.userId);
          return {
            ...person,
            cardCount: player?.hand.length ?? 0,
            announced: player?.announced ?? false,
            ...(round?.pizzaEnabled
              ? { flouredCardCount: player?.hand.filter(card => card.floured).length ?? 0 }
              : {}),
            ...(round?.galinhauvesEnabled
              ? { eggedCardCount: player?.hand.filter(card => card.egg === 'heavy').length ?? 0 }
              : {}),
          };
        }),
        hand: blind ? [] : (self?.hand.map(card => ({ ...card })) ?? []),
        partnerHand: partner?.hand.map(card => ({ ...card })) ?? [],
        ...(blind ? { maskedHand: self!.hand.map(card => ({ id: card.id })) } : {}),
        topCard: round && !blind ? projectTopCard(round) : null,
        color: blind ? null : (round?.color ?? null),
        direction: round?.direction ?? 1,
        currentPlayerId: round && !round.result ? round.players[round.turn]!.userId : null,
        drawnCardId:
          self && !blind && round?.players[round.turn]?.userId === userId ? round.drawnCardId : null,
        stackDraw: round?.stackDraw ?? 0,
        remainingMs:
          round && !round.result ? Math.min(JUNO_TURN_MS, Math.max(0, round.deadline - this.now())) : 0,
        winnerId: round?.winnerId ?? null,
        result: round?.result ?? null,
        lastMove,
        supportsBots: true,
        supportsAnnounce: true,
        practice: (round ? table.starters : table.people).some(p => !!p.computer),
        supportsReports: true,
        reportOpportunities:
          round?.reportWindows.map(window => ({
            id: window.id,
            targetUserId: window.targetUserId,
            remainingMs: Math.max(0, window.deadline - Math.max(this.now(), pausedResolution(round)?.endsAt ?? 0)),
          })) ?? [],
        memoryEnabled: round?.memoryEnabled ?? false,
        ...(round?.memoryCurse ? { memoryCurse: { ...round.memoryCurse } } : {}),
        intoxicatedEnabled: round?.intoxicatedEnabled ?? false,
        ...(round?.intoxication ? { intoxication: { ...round.intoxication } } : {}),
        pizzaEnabled: round?.pizzaEnabled ?? false,
        ...(round?.pizzaResolution
          ? {
              pizzaResolution: {
                id: round.pizzaResolution.id,
                remainingMs: Math.max(0, round.pizzaResolution.endsAt - this.now()),
              },
            }
          : {}),
        monarchEnabled: round?.monarchEnabled ?? false,
        zikaEnabled: round?.zikaEnabled ?? false,
        galinhauvesEnabled: round?.galinhauvesEnabled ?? false,
        doidocaoEnabled: round?.doidocaoEnabled ?? false,
        ...(round?.doidocaoResolution
          ? {
              doidocaoResolution: {
                id: round.doidocaoResolution.id,
                remainingMs: Math.max(0, round.doidocaoResolution.endsAt - this.now()),
              },
            }
          : {}),
        tigrinhoEnabled: round?.tigrinhoEnabled ?? false,
        ...(round?.tigrinhoResolution
          ? {
              tigrinhoResolution: {
                id: round.tigrinhoResolution.id,
                remainingMs: Math.max(0, round.tigrinhoResolution.endsAt - this.now()),
              },
            }
          : {}),
        ...(table.scoreboard
          ? {
              scoreboard: {
                ...table.scoreboard,
                standings: table.scoreboard.standings.map(p => ({ ...p })),
              },
            }
          : {}),
      },
    };
  }

  command(
    roomId: string,
    person: JunoPerson,
    command: JunoCommand,
    supportsMemory = false,
    supportsIntoxicated = false,
    supportsPizza = false,
    supportsSix = false,
    supportsStacking = false,
    supportsDuos = false,
    supportsMonarch = false,
    supportsZika = false,
    supportsGalinhauves = false,
    supportsDoidocao = false,
    supportsTigrinho = false,
  ): JunoSnapshot {
    this.settle(roomId);
    const table = this.tables.get(roomId);
    if (person.computer || table?.people.some(p => p.userId === person.userId && p.computer)) {
      refuse('juno_player_required');
    }
    if (command.type === 'create') {
      if (table) refuse('juno_exists');
      refuse('juno_invalid_move');
    }
    if (table?.round?.memoryEnabled && !supportsMemory && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.intoxicatedEnabled && !supportsIntoxicated && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.pizzaEnabled && !supportsPizza && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.monarchEnabled && !supportsMonarch && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.zikaEnabled && !supportsZika && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.galinhauvesEnabled && !supportsGalinhauves && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.doidocaoEnabled && !supportsDoidocao && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.tigrinhoEnabled && !supportsTigrinho && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.stacking && !supportsStacking && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table?.round?.duos && !supportsDuos && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (table && this.sixRequired(table) && !supportsSix && command.type !== 'leave') {
      refuse('juno_update_required');
    }
    if (!table || command.gameId !== table.id || (command.type !== 'leave' && command.revision !== table.revision)) {
      refuse('juno_stale');
    }
    const seated = table.people.some(p => p.userId === person.userId);
    const seatCap = table.options.mode === 'duo' ? JUNO_MAX_DUO_PLAYERS : JUNO_MAX_PLAYERS;
    const seatFull = table.options.mode === 'duo' ? 'juno_table_full' : 'juno_full';
    let roomListChanged = false;
    if (command.type === 'join') {
      if (table.round) refuse('juno_in_progress');
      if (!seated) {
        if (table.people.length >= seatCap) refuse(seatFull);
        if (table.people.length >= 4 && !this.sixConsent(table, supportsSix)) refuse('juno_update_required');
        if (supportsSix) table.sixClients.add(person.userId);
        else table.sixClients.delete(person.userId);
        table.people.push({ ...person });
        table.humanSeatRevisions.set(person.userId, this.revision + 1);
        roomListChanged = true;
      }
    } else if (command.type === 'addBot' || command.type === 'removeBot') {
      if (table.hostId !== person.userId) refuse('juno_host_required');
      if (table.round) refuse('juno_in_progress');
      if (command.type === 'addBot') {
        if (table.people.length >= seatCap) refuse(seatFull);
        if (table.people.length >= 4 && !this.sixConsent(table, supportsSix)) refuse('juno_update_required');
        const computer = ([1, 2, 3, 4, 5] as const).find(n => !table.people.some(p => p.computer === n))!;
        table.people.push({ userId: `juno-bot:${randomUUID()}`, name: `Juno Bot ${computer}`, computer });
        roomListChanged = true;
      } else if (command.type === 'removeBot') {
        const botId = command.botId;
        if (!table.people.some(p => p.userId === botId && p.computer)) refuse('juno_invalid_move');
        table.people = table.people.filter(p => p.userId !== botId);
        roomListChanged = true;
      }
    } else if (command.type === 'options') {
      if (table.hostId !== person.userId) refuse('juno_host_required');
      if (table.round) refuse('juno_in_progress');
      if (
        command.specials === undefined &&
        command.specialCounts === undefined &&
        command.stacking === undefined &&
        command.mode === undefined
      ) {
        refuse('juno_invalid_move');
      }
      if (command.mode === 'duo' && table.people.length > JUNO_MAX_DUO_PLAYERS) refuse('juno_invalid_move');
      if (command.specialCounts !== undefined) {
        const entries = Object.entries(command.specialCounts);
        if (entries.length === 0) refuse('juno_invalid_move');
        for (const [key, value] of entries) {
          if (
            !(JUNO_SPECIAL_FACES as readonly string[]).includes(key) ||
            typeof value !== 'number' ||
            !Number.isInteger(value) ||
            value < 0 ||
            value > JUNO_MAX_SPECIAL_CARD_COPIES
          ) {
            refuse('juno_invalid_move');
          }
        }
        for (const [key, value] of entries) {
          table.options.specialCounts[key as JunoSpecialFace] = value as number;
        }
        if (command.specials === undefined) {
          table.options.specials = JUNO_SPECIAL_FACES.some(face => table.options.specialCounts[face] > 0);
        }
      }
      if (command.specials !== undefined) {
        table.options.specials = command.specials;
        if (
          command.specials &&
          command.specialCounts === undefined &&
          !JUNO_SPECIAL_FACES.some(face => table.options.specialCounts[face] > 0)
        ) {
          table.options.specialCounts = defaultJunoSpecialCounts(true);
        }
      }
      if (command.stacking !== undefined) table.options.stacking = command.stacking;
      if (command.mode !== undefined) {
        if (table.options.mode !== command.mode) roomListChanged = true;
        table.options.mode = command.mode;
      }
    } else if (command.type === 'leave') {
      const joinedAtRevision = table.humanSeatRevisions.get(person.userId);
      if (joinedAtRevision === undefined) refuse('juno_player_required');
      // A turn change does not invalidate the caller's seat; a new seat does.
      if (command.revision < joinedAtRevision || command.revision > table.revision) refuse('juno_stale');
      this.remove(table, person.userId);
      return (!supportsMemory && table.round?.memoryEnabled) ||
        (!supportsIntoxicated && table.round?.intoxicatedEnabled) ||
        (!supportsPizza && table.round?.pizzaEnabled) ||
        (!supportsMonarch && table.round?.monarchEnabled) ||
        (!supportsZika && table.round?.zikaEnabled) ||
        (!supportsGalinhauves && table.round?.galinhauvesEnabled) ||
        (!supportsDoidocao && table.round?.doidocaoEnabled) ||
        (!supportsTigrinho && table.round?.tigrinhoEnabled) ||
        (!supportsSix && this.sixRequired(table)) ||
        (!supportsStacking && !!table.round?.stacking) ||
        (!supportsDuos && !!table.round?.duos)
        ? { revision: this.revision, game: null, ...EMPTY_CAPABILITIES }
        : this.read(
            roomId,
            person.userId,
            supportsMemory,
            supportsIntoxicated,
            supportsPizza,
            supportsSix,
            supportsStacking,
            supportsDuos,
            supportsMonarch,
            supportsZika,
            supportsGalinhauves,
            supportsDoidocao,
            supportsTigrinho,
          );
    } else {
      if (!seated) refuse('juno_player_required');
      if (command.type === 'start' || command.type === 'rematch') {
        if (table.hostId !== person.userId) refuse('juno_host_required');
        if (command.type === 'rematch') {
          if (!table.round?.result || table.scoreboard?.status === 'pending') refuse('juno_invalid_move');
          table.id = randomUUID();
          table.round = null;
          table.people = [{ ...person }];
          table.createdAt = this.now();
          table.humanSeatRevisions = new Map([[person.userId, this.revision + 1]]);
          table.starters = [];
          table.settlement = undefined;
          table.scoreboard = undefined;
          table.retryAt = 0;
          table.botTurn = undefined;
          table.memoryClients = new Set(supportsMemory ? [person.userId] : []);
          table.intoxicatedClients = new Set(supportsIntoxicated ? [person.userId] : []);
          table.pizzaClients = new Set(supportsPizza ? [person.userId] : []);
          table.monarchClients = new Set(supportsMonarch ? [person.userId] : []);
          table.zikaClients = new Set(supportsZika ? [person.userId] : []);
          table.galinhauvesClients = new Set(supportsGalinhauves ? [person.userId] : []);
          table.doidocaoClients = new Set(supportsDoidocao ? [person.userId] : []);
          table.tigrinhoClients = new Set(supportsTigrinho ? [person.userId] : []);
          table.sixClients = new Set(supportsSix ? [person.userId] : []);
          table.stackingClients = new Set(supportsStacking ? [person.userId] : []);
          table.duosClients = new Set(supportsDuos ? [person.userId] : []);
          roomListChanged = true;
        } else {
          if (
            table.round ||
            table.people.length < 2 ||
            (table.options.mode === 'duo' && table.people.length !== JUNO_MAX_DUO_PLAYERS)
          ) {
            refuse('juno_need_players');
          }
          if (supportsMemory) table.memoryClients.add(person.userId);
          else table.memoryClients.delete(person.userId);
          if (supportsIntoxicated) table.intoxicatedClients.add(person.userId);
          else table.intoxicatedClients.delete(person.userId);
          if (supportsPizza) table.pizzaClients.add(person.userId);
          else table.pizzaClients.delete(person.userId);
          if (supportsMonarch) table.monarchClients.add(person.userId);
          else table.monarchClients.delete(person.userId);
          if (supportsZika) table.zikaClients.add(person.userId);
          else table.zikaClients.delete(person.userId);
          if (supportsGalinhauves) table.galinhauvesClients.add(person.userId);
          else table.galinhauvesClients.delete(person.userId);
          if (supportsDoidocao) table.doidocaoClients.add(person.userId);
          else table.doidocaoClients.delete(person.userId);
          if (supportsTigrinho) table.tigrinhoClients.add(person.userId);
          else table.tigrinhoClients.delete(person.userId);
          if (supportsSix) table.sixClients.add(person.userId);
          else table.sixClients.delete(person.userId);
          if (supportsStacking) table.stackingClients.add(person.userId);
          else table.stackingClients.delete(person.userId);
          if (supportsDuos) table.duosClients.add(person.userId);
          else table.duosClients.delete(person.userId);
          const memory = table.people.every(p => p.computer || table.memoryClients.has(p.userId));
          const intoxicated =
            memory && table.people.every(p => p.computer || table.intoxicatedClients.has(p.userId));
          const pizza =
            intoxicated && table.people.every(p => p.computer || table.pizzaClients.has(p.userId));
          const monarch =
            pizza && table.people.every(p => p.computer || table.monarchClients.has(p.userId));
          const zika = monarch && table.people.every(p => p.computer || table.zikaClients.has(p.userId));
          const galinhauves =
            zika && table.people.every(p => p.computer || table.galinhauvesClients.has(p.userId));
          const doidocao =
            galinhauves && table.people.every(p => p.computer || table.doidocaoClients.has(p.userId));
          const tigrinho =
            doidocao && table.people.every(p => p.computer || table.tigrinhoClients.has(p.userId));
          const specials = table.options.specials;
          const stacking =
            table.options.stacking &&
            table.people.every(p => p.computer || table.stackingClients.has(p.userId));
          const duos =
            table.options.mode === 'duo' &&
            table.people.every(p => p.computer || table.duosClients.has(p.userId));
          table.round = startRound(
            table.people,
            this.now(),
            memory && specials,
            intoxicated && specials,
            pizza && specials,
            specials,
            stacking,
            duos,
            monarch && specials,
            zika && specials,
            galinhauves && specials,
            doidocao && specials,
            tigrinho && specials,
            table.options.specialCounts,
          );
          table.createdAt = this.now();
          table.starters = table.people.map(p => ({
            userId: p.userId,
            name: p.name,
            ...(p.computer ? { computer: p.computer } : {}),
          }));
          roomListChanged = true;
        }
      } else {
        if (!table.round) refuse('juno_invalid_move');
        const wasFinished = Boolean(table.round.result);
        actInRound(table.round, person.userId, command, this.now());
        if (!wasFinished && table.round.result) roomListChanged = true;
      }
    }
    this.complete(table);
    this.changed(table.channelId, roomId, table, roomListChanged);
    return this.read(
      roomId,
      person.userId,
      supportsMemory,
      supportsIntoxicated,
      supportsPizza,
      supportsSix,
      supportsStacking,
      supportsDuos,
      supportsMonarch,
      supportsZika,
      supportsGalinhauves,
      supportsDoidocao,
      supportsTigrinho,
    );
  }
}
