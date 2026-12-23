import { useLayoutEffect, useRef, useState } from 'react';
import type { JunoCard } from '@juno/engine';

/** Long enough for the last card of a big hand to fade. */
export const JUNO_FORGET_MS = 1_700;
export const JUNO_RECALL_MS = 700;

/**
 * The faces the viewer was already looking at when the curse landed, so they can
 * fade away in front of them. Nothing new is revealed: a hand that was never on
 * screen (reload, late join) has nothing to forget, and the faces leave the page
 * as soon as the fade ends.
 */
export function useJunoForgottenHand(hand: readonly JunoCard[], curseId: string | undefined) {
  const shown = useRef<readonly JunoCard[]>([]);
  const cursed = useRef(curseId);
  const [forgotten, setForgotten] = useState<ReadonlyMap<string, JunoCard> | null>(null);
  const [recalled, setRecalled] = useState(false);

  useLayoutEffect(() => { if (!curseId) shown.current = hand; }, [hand, curseId]);
  useLayoutEffect(() => {
    if (cursed.current === curseId) return;
    cursed.current = curseId;
    setRecalled(!curseId);
    setForgotten(curseId && shown.current.length ? new Map(shown.current.map(card => [card.id, card])) : null);
    const timer = window.setTimeout(() => { setForgotten(null); setRecalled(false); }, curseId ? JUNO_FORGET_MS : JUNO_RECALL_MS);
    return () => window.clearTimeout(timer);
  }, [curseId]);

  return { forgotten, recalled };
}
