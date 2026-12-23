import type { JunoView } from '@juno/engine';
import { junoSeats } from './junoSeats';
import { layoutPixels } from '../../platform/interfaceScale';

export interface JunoPoint { x: number; y: number }
/** Layout pixels relative to the effect layer. */
export interface JunoHandAnchor {
  own: boolean;
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export interface JunoEffectAnchors {
  table: { width: number; height: number };
  hand: JunoHandAnchor;
  /** An opponent's cards together with their avatar; your own hand on its own. */
  person: JunoHandAnchor;
  pile: JunoPoint;
}

/** Stable per index, so the same effect always looks the same and can be tested. */
export function junoScatter(index: number, salt: number): number {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/** Where one player's cards and the discard pile are on screen. Public seats only, no card data. */
export function junoEffectAnchors(
  root: HTMLElement,
  players: JunoView['players'],
  viewerId: string | undefined,
  userId: string,
): JunoEffectAnchors | null {
  const match = root.closest('.juno-match'), box = root.getBoundingClientRect();
  if (!match || !box.width || !box.height) return null;
  const position = Object.entries(junoSeats(players, viewerId)).find(([, person]) => person?.userId === userId)?.[0];
  const seat = match.querySelector(`[data-seat="${position}"]`);
  const own = userId === viewerId;
  const element = own ? match.querySelector('.juno-hand') : seat?.querySelector('.juno-opponent-cards, .juno-partner-hand');
  let rect = element?.getBoundingClientRect();
  if (!rect?.width || !rect.height) rect = seat?.getBoundingClientRect();
  if (!rect?.width) return null;
  let { left, right, top, bottom } = rect;
  const cards = own ? match.querySelectorAll('.juno-hand-card') : [];
  if (cards.length) {
    // The tray spans the whole table; only the part that has cards on screen counts.
    const first = cards[0]!.getBoundingClientRect(), last = cards[cards.length - 1]!.getBoundingClientRect();
    left = Math.max(left, Math.min(first.left, last.left));
    right = Math.min(right, Math.max(first.right, last.right));
    ({ top, bottom } = first);
  }
  const pile = match.querySelector('.juno-discard')?.getBoundingClientRect() ?? box;
  const area = (rect: { left: number; right: number; top: number; bottom: number }): JunoHandAnchor => ({
    own,
    left: layoutPixels(rect.left - box.x),
    right: layoutPixels(rect.right - box.x),
    top: layoutPixels(rect.top - box.y),
    bottom: layoutPixels(rect.bottom - box.y),
  });
  const avatar = own ? undefined : seat?.querySelector('.juno-avatar-frame')?.getBoundingClientRect();
  return {
    table: { width: layoutPixels(box.width), height: layoutPixels(box.height) },
    hand: area({ left, right, top, bottom }),
    person: area(avatar ? {
      left: Math.min(left, avatar.left), right: Math.max(right, avatar.right), top: Math.min(top, avatar.top), bottom: Math.max(bottom, avatar.bottom),
    } : { left, right, top, bottom }),
    pile: { x: layoutPixels(pile.x + pile.width / 2 - box.x), y: layoutPixels(pile.y + pile.height / 2 - box.y) },
  };
}

/** Effects are decorative: they never run for people who asked for less motion. */
export function canAnimateJuno(root: HTMLElement): boolean {
  return typeof root.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
