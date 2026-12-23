import { describe, expect, it, vi } from 'vitest';
import { revealJunoCard } from './junoHandScroll';

const rect = (left: number, width: number) => ({ left, width, right: left + width, top: 0, bottom: 90, height: 90, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;

/** A 300px tray with 60px cards at the given places. */
function tray(legal: number[], scrollWidth = 600) {
  const hand = document.createElement('div');
  Object.defineProperties(hand, { scrollWidth: { value: scrollWidth }, clientWidth: { value: 300 } });
  hand.getBoundingClientRect = () => rect(0, 300);
  for (const left of legal) {
    const card = document.createElement('button');
    card.className = 'juno-hand-card juno-card-legal';
    card.getBoundingClientRect = () => rect(left, 60);
    hand.append(card);
  }
  const scrollBy = vi.fn();
  hand.scrollBy = scrollBy as typeof hand.scrollBy;
  return { hand, scrollBy };
}

describe('revealJunoCard', () => {
  it('centers the first playable card when every one is off screen', () => {
    const { hand, scrollBy } = tray([400, 500]);
    revealJunoCard(hand);
    expect(scrollBy).toHaveBeenCalledWith({ left: 280, behavior: 'smooth' });
  });
  it('treats a half-hidden card as off screen', () => {
    const { hand, scrollBy } = tray([-30]);
    revealJunoCard(hand);
    expect(scrollBy).toHaveBeenCalledWith({ left: -150, behavior: 'smooth' });
  });
  it('stays put when a playable card is already visible, nothing is playable, or the hand fits', () => {
    for (const { hand, scrollBy } of [tray([100, 500]), tray([]), tray([400], 300)]) {
      revealJunoCard(hand);
      expect(scrollBy).not.toHaveBeenCalled();
    }
  });
});
