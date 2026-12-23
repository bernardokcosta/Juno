import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JunoRooms, uniformJunoSpecialCounts, type JunoSpecialCounts } from '@juno/engine';
import i18n from '../../i18n';
import { useJunoStore } from '../../stores/junoStore';
import { JunoLobby } from './JunoLobby';

const command = vi.fn(async () => undefined);

describe('JunoLobby special card presets', () => {
  let root: ReturnType<typeof createRoot>;
  let container: HTMLElement;

  const open = async (options: { specials?: boolean; specialCounts?: JunoSpecialCounts } = {}, userId = 'a') => {
    const rooms = new JunoRooms({ present: () => true, changed: () => undefined });
    const { roomId } = rooms.createRoom('voice', { userId: 'a', name: 'Alice' });
    const snapshot = structuredClone(rooms.read(roomId, 'a'));
    Object.assign(snapshot.game!.options!, options);
    useJunoStore.setState({
      snapshot, connected: true, pending: false, stale: false, loading: false,
      target: { channelId: 'voice', userId }, command,
    } as unknown as Partial<ReturnType<typeof useJunoStore.getState>>);
    await act(async () => root.render(<JunoLobby onRanking={() => undefined} />));
    const toggle = [...container.querySelectorAll('button')].find(b => b.textContent === 'Match options')!;
    await act(async () => toggle.click());
  };
  const preset = (id: string) => document.querySelector<HTMLButtonElement>(`.juno-preset-${id}`)!;
  const checked = () => [...document.querySelectorAll('.juno-preset[aria-checked="true"] strong')].map(e => e.textContent);
  const grid = () => document.querySelector('.juno-specials-grid');
  const click = (element: HTMLElement) => act(async () => element.click());

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await i18n.changeLanguage('en');
    command.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('starts a new table on Normal and sends the full counts of the chosen preset', async () => {
    await open();
    expect(checked()).toEqual(['Normal']);
    expect(grid()).toBeNull();
    await click(preset('crazy'));
    expect(command).toHaveBeenLastCalledWith({ type: 'options', specialCounts: uniformJunoSpecialCounts(4) });
    await click(preset('psycho'));
    expect(command).toHaveBeenLastCalledWith({ type: 'options', specialCounts: uniformJunoSpecialCounts(8) });
  });

  it('opens the per-card steppers on Custom without changing the deck', async () => {
    await open();
    await click(preset('custom'));
    expect(checked()).toEqual(['Custom']);
    expect(command).not.toHaveBeenCalled();
    await click(grid()!.querySelector<HTMLButtonElement>('.juno-stepper-btn:last-child')!);
    expect(command).toHaveBeenLastCalledWith({ type: 'options', specialCounts: { memory: 2 } });
  });

  it('shows a mixed deck as Custom', async () => {
    await open({ specialCounts: { ...uniformJunoSpecialCounts(4), zika: 6 } });
    expect(checked()).toEqual(['Custom']);
    expect(grid()).not.toBeNull();
  });

  it('selects nothing with specials off, and adds only the card the host picks', async () => {
    await open({ specials: false, specialCounts: uniformJunoSpecialCounts(4) });
    expect(checked()).toEqual([]);
    await click(preset('custom'));
    await click(grid()!.querySelector<HTMLButtonElement>('.juno-stepper-btn:last-child')!);
    expect(command).toHaveBeenLastCalledWith({ type: 'options', specialCounts: { ...uniformJunoSpecialCounts(0), memory: 1 } });
  });

  it('locks the presets for everyone but the host', async () => {
    await open({}, 'b');
    expect(preset('crazy').disabled).toBe(true);
  });
});
