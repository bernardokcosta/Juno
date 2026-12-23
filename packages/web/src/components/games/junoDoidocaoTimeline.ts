import { JUNO_DOIDOCAO_MS, type JunoView } from '@juno/engine';

/** One clock for the dogs and for the hands they pick up and drop off. */
export const DOIDOCAO_PICKUP_MS = 420;
export const DOIDOCAO_RUN_MS = 2_200;
export const DOIDOCAO_ARRIVAL_MS = 3_350;

/** `gather`: old hands fold into a deck; `carried`: in the dogs' mouths; `deal`: new hands open. */
export type DoidocaoStage = 'gather' | 'carried' | 'deal';

export function doidocaoStage(elapsed: number): DoidocaoStage | null {
  if (elapsed >= JUNO_DOIDOCAO_MS) return null;
  if (elapsed >= DOIDOCAO_ARRIVAL_MS) return 'deal';
  return elapsed >= DOIDOCAO_PICKUP_MS ? 'carried' : 'gather';
}

/** Until the pickup every seat still shows its own previous hand, minus the card just played. */
export function projectDoidocaoHands(before: JunoView, after: JunoView, elapsed: number): JunoView {
  if (doidocaoStage(elapsed) !== 'gather') return after;
  const playedId = after.lastMove?.card?.id;
  return {
    ...after,
    players: after.players.map(person => {
      const previous = before.players.find(p => p.userId === person.userId);
      const pass = after.lastMove?.handPasses?.find(p => p.fromUserId === person.userId);
      return previous && pass
        ? { ...person, cardCount: pass.amount, flouredCardCount: previous.flouredCardCount, eggedCardCount: previous.eggedCardCount }
        : person;
    }),
    hand: before.hand.filter(card => card.id !== playedId),
    partnerHand: before.partnerHand,
  };
}

export interface DoidocaoPoint { x: number; y: number }

export interface DoidocaoRoute {
  /** 1 runs to the right, as in the supplied art; -1 mirrors it. */
  facing: 1 | -1;
  path: DoidocaoPoint[];
}

const PATH_STEPS = 12;

/**
 * Curved run between two hands. It bows away from the piles, and when two seats
 * face each other vertically each dog takes its own side so they never collide.
 */
export function doidocaoRoute(from: DoidocaoPoint, to: DoidocaoPoint, center: DoidocaoPoint): DoidocaoRoute {
  const dx = to.x - from.x, dy = to.y - from.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const vertical = Math.abs(dx) < Math.abs(dy) * .3;
  const facing = vertical ? (dy < 0 ? 1 : -1) : dx > 0 ? 1 : -1;
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  let normal = { x: -dy / distance, y: dx / distance };
  const outward = vertical
    ? normal.x * facing
    : normal.x * (middle.x - center.x) + normal.y * (middle.y - center.y);
  if (outward < 0) normal = { x: -normal.x, y: -normal.y };
  const bow = Math.min(vertical ? 220 : 130, distance * (vertical ? .6 : .25));
  const control = { x: middle.x + normal.x * bow, y: middle.y + normal.y * bow };
  const path = Array.from({ length: PATH_STEPS + 1 }, (_, i) => {
    const linear = i / PATH_STEPS, t = linear * linear * (3 - 2 * linear), u = 1 - t;
    return {
      x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
      y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
    };
  });
  return { facing, path };
}
