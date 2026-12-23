import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JunoCard } from '@juno/engine';
import { JUNO_FORGET_MS, JUNO_RECALL_MS, useJunoForgottenHand } from './useJunoForgottenHand';

const hand: JunoCard[] = [{ id: 'one', color: 'mint', face: '3' }, { id: 'two', color: null, face: 'wild' }];
let state: ReturnType<typeof useJunoForgottenHand>;
function Probe({ cards, curseId }: { cards: JunoCard[]; curseId?: string }) {
  state = useJunoForgottenHand(cards, curseId);
  return null;
}

describe('useJunoForgottenHand', () => {
  let root: ReturnType<typeof createRoot>;
  const render = (cards: JunoCard[], curseId?: string) => act(() => root.render(<Probe cards={cards} curseId={curseId} />));
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => { act(() => root.unmount()); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('fades the hand that was on screen, then drops the faces and recalls it once', () => {
    render(hand);
    expect(state).toEqual({ forgotten: null, recalled: false });
    render([], 'curse');
    expect([...state.forgotten!.keys()]).toEqual(['one', 'two']);
    act(() => { vi.advanceTimersByTime(JUNO_FORGET_MS); });
    expect(state.forgotten).toBeNull();
    render(hand);
    expect(state).toEqual({ forgotten: null, recalled: true });
    act(() => { vi.advanceTimersByTime(JUNO_RECALL_MS); });
    expect(state.recalled).toBe(false);
  });

  it('has nothing to reveal when the page opens during the curse', () => {
    render([], 'curse');
    expect(state.forgotten).toBeNull();
  });
});
