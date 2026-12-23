import { junoScatter, type JunoHandAnchor, type JunoPoint } from './junoEffectAnchors';

/** `ui/smoke.webp`: four smoke puffs side by side. */
export const SMOKE_SPRITES = 4;
/** The smoke of the played card is gone by then, even when the turn already moved on. */
export const INTOXICATED_MS = 3_400;

export interface SmokePuff {
  sprite: number;
  size: number;
  delay: number;
  duration: number;
  opacity: number;
  /** Total rotation in degrees. */
  spin: number;
  /** Evenly spaced stops; the puff keeps growing along the way. */
  path: (JunoPoint & { scale: number })[];
}

const STREAM = 18, CLOUD = 14, STOPS = 6;
const between = (min: number, max: number, t: number) => min + (max - min) * t;

/** A curl of smoke leaves the pile, finds the next player and swallows their hand. */
export function smokeTrail(pile: JunoPoint, hand: JunoHandAnchor, size: number): SmokePuff[] {
  const target = { x: (hand.left + hand.right) / 2, y: (hand.top + hand.bottom) / 2 };
  const dx = target.x - pile.x, dy = target.y - pile.y, distance = Math.hypot(dx, dy) || 1;
  const nx = -dy / distance, ny = dx / distance;
  const spread = Math.min(hand.right - hand.left, size * 3);
  const stream = Array.from({ length: STREAM }, (_, i): SmokePuff => {
    const lane = junoScatter(i, 1) - .5;
    return {
      sprite: i % SMOKE_SPRITES,
      size: size * between(.62, .95, junoScatter(i, 2)),
      delay: i * 52,
      duration: between(1_250, 1_600, junoScatter(i, 3)),
      opacity: between(.7, .95, junoScatter(i, 4)),
      spin: between(-120, 120, junoScatter(i, 5)),
      path: Array.from({ length: STOPS }, (_, stop) => {
        const t = stop / (STOPS - 1), eased = 1 - (1 - t) ** 2;
        // The same S-shaped curl as the smoke on the card.
        const sway = Math.sin(eased * Math.PI * 2 + i * .22) * size * .34 * Math.sin(eased * Math.PI) + lane * size * .3;
        return {
          x: pile.x + dx * eased + nx * sway + lane * spread * eased * .7,
          y: pile.y + dy * eased + ny * sway,
          scale: between(.22, 1.25, eased),
        };
      }),
    };
  });
  // A short hand needs fewer puffs, or the cloud turns into a solid wall.
  const puffs = Math.min(CLOUD, Math.max(6, Math.round((hand.right - hand.left) / size * 3.2)));
  return [...stream, ...smokeCloud(hand, size, 620, puffs)];
}

/** Smoke that opens up around a hand and slowly rises out of it. */
export function smokeCloud(hand: JunoHandAnchor, size: number, start = 0, count = CLOUD): SmokePuff[] {
  const width = hand.right - hand.left, height = hand.bottom - hand.top;
  return Array.from({ length: count }, (_, i) => {
    const t = count > 1 ? i / (count - 1) : .5, side = t - .5;
    const x = hand.left + width * t, y = hand.top + height * between(.35, .85, junoScatter(i, 6));
    const drift = side * size * .5 + (junoScatter(i, 7) - .5) * size * .4, rise = size * between(.3, .75, junoScatter(i, 8));
    return {
      sprite: (i + 1) % SMOKE_SPRITES,
      size: size * between(.9, 1.3, junoScatter(i, 9)),
      delay: start + Math.abs(side) * 320 + junoScatter(i, 10) * 160,
      duration: between(1_700, 2_200, junoScatter(i, 11)),
      opacity: between(.6, .9, junoScatter(i, 12)),
      spin: between(-70, 70, junoScatter(i, 13)),
      path: [
        { x, y, scale: .35 },
        { x: x + drift * .45, y: y - rise * .35, scale: .95 },
        { x: x + drift, y: y - rise, scale: 1.4 },
      ],
    };
  });
}
