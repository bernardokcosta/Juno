import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { JUNO_DOIDOCAO_MS, type JunoView } from '@juno/engine';
import {
  DOIDOCAO_ARRIVAL_MS, DOIDOCAO_PICKUP_MS, doidocaoStage, projectDoidocaoHands, type DoidocaoStage,
} from './junoDoidocaoTimeline';

interface Presentation { id: string; startedAt: number; before: JunoView | null }

/** The new hands are already authoritative; this only delays showing them until the dogs arrive. */
export function useJunoDoidocaoPresentation(
  game: JunoView | null, viewerId: string | undefined, observedAt: number, active: boolean,
): { game: JunoView | null; stage: DoidocaoStage | null } {
  const previous = useRef<{ game: JunoView | null; viewerId?: string }>({ game, viewerId });
  const held = useRef<Presentation | null>(null);
  const [, tick] = useState(0);
  const presentation = useMemo<Presentation | null>(() => {
    const move = game?.lastMove, resolution = game?.doidocaoResolution;
    if (!game || !active || game.phase !== 'playing' || !move?.id || resolution?.id !== move.id
      || typeof Element.prototype.animate !== 'function'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
    if (held.current?.id === move.id) return held.current;
    const last = previous.current;
    // Mounting or reconnecting in the middle of the run shows the final hands at once.
    if (!last.game || last.viewerId !== viewerId || last.game.id !== game.id || last.game.lastMove?.id === move.id
      || resolution.remainingMs < JUNO_DOIDOCAO_MS - 1_500) return null;
    // A missed intervening move is not a reliable view of the hands being picked up.
    const reliable = move.handPasses?.every(pass =>
      last.game!.players.find(p => p.userId === pass.fromUserId)?.cardCount
        === pass.amount + (pass.fromUserId === move.userId && !move.viaTigrinho ? 1 : 0));
    return {
      id: move.id,
      startedAt: observedAt - (JUNO_DOIDOCAO_MS - resolution.remainingMs),
      before: reliable && !last.game.maskedHand ? last.game : null,
    };
  }, [game, viewerId, observedAt, active]);
  useLayoutEffect(() => { previous.current = { game, viewerId }; held.current = presentation; }, [game, viewerId, presentation]);
  useEffect(() => {
    if (!presentation) return;
    const elapsed = Date.now() - presentation.startedAt;
    const timers = [DOIDOCAO_PICKUP_MS, DOIDOCAO_ARRIVAL_MS, JUNO_DOIDOCAO_MS].filter(ms => ms > elapsed)
      .map(ms => window.setTimeout(() => tick(n => n + 1), Math.ceil(ms - elapsed)));
    return () => { for (const timer of timers) window.clearTimeout(timer); };
  }, [presentation]);
  if (!game || !presentation) return { game, stage: null };
  const elapsed = Date.now() - presentation.startedAt;
  return {
    game: presentation.before ? projectDoidocaoHands(presentation.before, game, elapsed) : game,
    stage: doidocaoStage(elapsed),
  };
}
