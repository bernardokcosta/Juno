import { useEffect, useState } from 'react';
import { JUNO_TIGRINHO_DEAL_MS, type JunoView } from '@juno/engine';
import { TIGRINHO_FLIGHT_MS, projectTigrinhoDeal, tigrinhoDepartures } from './junoTigrinhoTimeline';

/** The ten cards are already authoritative; this only delays showing each one until it lands. */
export function useJunoTigrinhoPresentation(
  game: JunoView | null, viewerId: string | undefined, observedAt: number, active: boolean,
): JunoView | null {
  const [, tick] = useState(0);
  const move = game?.lastMove, resolution = game?.tigrinhoResolution;
  const dealing = !!game && active && game.phase === 'playing' && move?.tigrinho?.outcome === 'deal' && resolution?.id === move.id
    && typeof Element.prototype.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const startedAt = dealing ? observedAt - (JUNO_TIGRINHO_DEAL_MS - resolution!.remainingMs) : null;
  const amount = dealing ? move!.amount ?? 0 : 0;
  useEffect(() => {
    if (startedAt === null) return;
    const elapsed = Date.now() - startedAt;
    const timers = [...new Set(tigrinhoDepartures(amount).map(at => at + TIGRINHO_FLIGHT_MS))].filter(at => at > elapsed)
      .map(at => window.setTimeout(() => tick(n => n + 1), Math.ceil(at - elapsed)));
    return () => { for (const timer of timers) window.clearTimeout(timer); };
  }, [startedAt, amount]);
  return game && startedAt !== null ? projectTigrinhoDeal(game, viewerId, Date.now() - startedAt) : game;
}
