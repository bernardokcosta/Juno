/** Scrolls the hand only when none of the playable cards can be seen whole. */
export function revealJunoCard(hand: HTMLElement): void {
  if (hand.scrollWidth <= hand.clientWidth + 1) return;
  const tray = hand.getBoundingClientRect();
  const cards = [...hand.querySelectorAll<HTMLElement>('.juno-card-legal')].map(card => card.getBoundingClientRect());
  const first = cards[0];
  if (!first || cards.some(card => card.left >= tray.left - 1 && card.right <= tray.right + 1)) return;
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  hand.scrollBy({ left: first.left + first.width / 2 - (tray.left + tray.width / 2), behavior: calm ? 'auto' : 'smooth' });
}
