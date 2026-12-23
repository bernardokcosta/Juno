import { describe, expect, it } from 'vitest';
import { INTOXICATED_MS, SMOKE_SPRITES, smokeCloud, smokeTrail } from './junoIntoxicatedTimeline';
import { JUNO_ASSETS } from './junoAssets';

const pile = { x: 640, y: 300 };
const own = { own: true, left: 300, right: 980, top: 560, bottom: 690 };
const seat = { own: false, left: 60, right: 180, top: 90, bottom: 150 };

describe('Entorpecido smoke', () => {
  it('leaves the pile small and reaches the hand of the next player', () => {
    for (const hand of [own, seat]) {
      const size = 200, puffs = smokeTrail(pile, hand, size), first = puffs[0]!;
      expect(Math.hypot(first.path[0]!.x - pile.x, first.path[0]!.y - pile.y)).toBeLessThan(size * .2);
      expect(first.path[0]!.scale).toBeLessThan(.3);
      for (const puff of puffs) {
        const end = puff.path[puff.path.length - 1]!;
        expect(end.x).toBeGreaterThan(hand.left - size);
        expect(end.x).toBeLessThan(hand.right + size);
        expect(end.y).toBeGreaterThan(hand.top - size);
        expect(end.y).toBeLessThan(hand.bottom + size);
      }
    }
  });

  it('is gone in time, always grows and only uses sprites of the sheet', () => {
    const puffs = [...smokeTrail(pile, own, 290), ...smokeCloud(own, 200, 0, 8), ...smokeCloud(seat, 100, 0, 1)];
    for (const { sprite, delay, duration, opacity, path } of puffs) {
      expect(sprite).toBeLessThan(SMOKE_SPRITES);
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay + duration).toBeLessThanOrEqual(INTOXICATED_MS);
      expect(opacity).toBeLessThanOrEqual(1);
      path.forEach(({ scale }, i) => { if (i) expect(scale).toBeGreaterThan(path[i - 1]!.scale); });
    }
    expect(JUNO_ASSETS.smoke).toBe('./games/juno/ui/smoke.webp');
  });

  it('thins out over a narrow hand', () => {
    expect(smokeTrail(pile, seat, 160).length).toBeLessThan(smokeTrail(pile, own, 160).length);
  });
});
