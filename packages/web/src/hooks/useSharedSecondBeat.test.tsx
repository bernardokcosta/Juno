import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSharedSecondBeat } from './useSharedSecondBeat';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useSharedSecondBeat', () => {
  const pass = (ms: number) => { for (let at = 0; at < ms; at += 500) act(() => { vi.advanceTimersByTime(500); }); };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => vi.useRealTimers());

  it('renders once per second shown, and rests while off screen', () => {
    const start = Date.now(), shown: number[] = [];
    function Countdown({ active }: { active: boolean }) {
      const seconds = useSharedSecondBeat(now => Math.ceil(Math.max(0, start + 10_000 - now) / 1000), active);
      shown.push(seconds);
      return <b>{seconds}</b>;
    }
    const container = document.createElement('div');
    const root = createRoot(container);
    const show = (active: boolean) => act(() => root.render(<Countdown active={active} />));
    show(true);
    shown.length = 0;
    pass(3_000);
    expect(shown).toEqual([9, 8, 7]);

    show(false);
    const before = shown.length;
    pass(3_000);
    expect(shown).toHaveLength(before);

    show(true);
    expect(container.textContent).toBe('4');
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
  });
});
