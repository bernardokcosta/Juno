import { JUNO_TIGRINHO_DEAL_MS, type JunoView } from '@juno/engine';
import { junoPartnerId } from './junoSeats';

/** Both sheets keep the 40 ms frames of the supplied animations. */
export const TIGRINHO_FRAME_MS = 40;
/** `ui/tigrinho-deal.webp`: supplied frames 8-71, a throw every 13 frames. */
export const TIGRINHO_DEAL_SHEET = { columns: 8, rows: 8, frames: 64, startMs: 200 };
/** `ui/tigrinho-snap.webp`: supplied frames 6-53, the fingers snap on the 14th. */
export const TIGRINHO_SNAP_SHEET = { columns: 8, rows: 6, frames: 48, startMs: 250 };
export const TIGRINHO_SNAP_AT_MS = TIGRINHO_SNAP_SHEET.startMs + 13 * TIGRINHO_FRAME_MS;
export const TIGRINHO_FLIGHT_MS = 620;

/** Four throws in the art carry the ten cards. */
const THROWS = [8, 21, 34, 47].map(frame => TIGRINHO_DEAL_SHEET.startMs + frame * TIGRINHO_FRAME_MS);
const BURSTS = [3, 2, 3, 2];
const DEPARTURES = THROWS.flatMap((at, i) => Array.from({ length: BURSTS[i]! }, (_, n) => at + n * 70));

/** When each dealt card leaves the tiger's hand; the last one lands well before the pause ends. */
export function tigrinhoDepartures(amount: number): number[] {
  return Array.from({ length: Math.max(0, amount) }, (_, i) => DEPARTURES[Math.min(i, DEPARTURES.length - 1)]!);
}

/** The dealt cards are already in the hand, at its end; each one only shows when it lands. */
export function projectTigrinhoDeal(game: JunoView, viewerId: string | undefined, elapsed: number): JunoView {
  const move = game.lastMove;
  if (move?.tigrinho?.outcome !== 'deal' || elapsed >= JUNO_TIGRINHO_DEAL_MS) return game;
  const flying = tigrinhoDepartures(move.amount ?? 0).filter(at => at + TIGRINHO_FLIGHT_MS > elapsed).length;
  if (!flying) return game;
  const landed = <T,>(hand: T[]) => hand.slice(0, Math.max(0, hand.length - flying));
  return {
    ...game,
    players: game.players.map(person => person.userId === move.userId
      ? { ...person, cardCount: Math.max(0, person.cardCount - flying) } : person),
    hand: move.userId === viewerId ? landed(game.hand) : game.hand,
    partnerHand: move.userId === junoPartnerId(game, viewerId) ? landed(game.partnerHand) : game.partnerHand,
  };
}
