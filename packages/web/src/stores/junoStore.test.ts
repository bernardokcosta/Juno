import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JunoSnapshot } from '@juno/engine';
import { TransportError, type JunoHostContextState, type JunoTransport } from '../transport/types';
import { useJunoStore } from './junoStore';

const context = { mode: 'veyvox', userId: 'a', channelId: 'c', spaceId: 's', focused: true, visible: true } as JunoHostContextState;
const table = (revision: number) => ({ revision, game: { id: 'g', phase: 'playing' } }) as unknown as JunoSnapshot;

describe('junoStore when the call drops', () => {
  const readState = vi.fn<JunoTransport['readState']>();
  const sendCommand = vi.fn<JunoTransport['sendCommand']>();
  const leaveRoom = vi.fn();
  let changeContext: (next: JunoHostContextState) => void;
  const connect = (mode: JunoTransport['mode'] = 'veyvox') => useJunoStore.getState().initTransport({
    mode, ready: async () => context, readState, sendCommand, leaveRoom,
    onInvalidated: () => () => undefined,
    onContextChanged: (listener: typeof changeContext) => { changeContext = listener; return () => undefined; },
  } as unknown as JunoTransport);

  beforeEach(() => { vi.resetAllMocks(); vi.useFakeTimers(); readState.mockResolvedValue(table(1)); });
  afterEach(() => { useJunoStore.getState().reset(); vi.useRealTimers(); });

  it.each([
    ['the seat in the call is gone', new TransportError('Forbidden', 403, 'game_voice_required')],
    ['the network is gone', new TransportError('Failed to fetch', 500)],
  ])('keeps the table and shows no error while %s, then picks it up again', async (_name, error) => {
    await connect();
    readState.mockRejectedValue(error);
    await useJunoStore.getState().load();
    expect(useJunoStore.getState()).toMatchObject({ connected: false, stale: true, error: null, snapshot: table(1) });
    expect(leaveRoom).not.toHaveBeenCalled();

    readState.mockResolvedValue(table(2));
    changeContext({ ...context, focused: false });
    changeContext(context);
    await vi.waitFor(() => expect(useJunoStore.getState()).toMatchObject({ connected: true, stale: false, snapshot: table(2) }));
  });

  it('treats a move that did not get through the same way', async () => {
    await connect();
    const error = new TransportError('Failed to fetch', 500);
    readState.mockRejectedValue(error); sendCommand.mockRejectedValue(error);
    await useJunoStore.getState().command({ type: 'draw' });
    expect(useJunoStore.getState()).toMatchObject({ connected: false, pending: false, stale: true, error: null });
  });

  it('still shows real errors, and those of a table that never opened', async () => {
    const refused = new TransportError('Disabled', 403, 'game_disabled');
    await connect();
    readState.mockRejectedValue(refused);
    await useJunoStore.getState().load();
    expect(useJunoStore.getState()).toMatchObject({ connected: true, error: refused });

    useJunoStore.getState().reset();
    const outside = new TransportError('Forbidden', 403, 'game_voice_required');
    readState.mockRejectedValue(outside);
    await connect();
    expect(useJunoStore.getState().error).toBe(outside);
  });

  it('refreshes an aged table when it comes back on screen, and only then', async () => {
    await connect();
    changeContext({ ...context, visible: false });
    changeContext(context);
    expect(readState).toHaveBeenCalledTimes(1);
    changeContext({ ...context, visible: false });
    vi.advanceTimersByTime(3_000);
    changeContext({ ...context, visible: false });
    expect(readState).toHaveBeenCalledTimes(1);
    changeContext(context);
    expect(readState).toHaveBeenCalledTimes(2);
  });
});

describe('junoStore and the notices of a changed table', () => {
  const readState = vi.fn<JunoTransport['readState']>();
  let notify: () => void;
  beforeEach(async () => {
    vi.resetAllMocks(); vi.useFakeTimers(); readState.mockResolvedValue(table(1));
    await useJunoStore.getState().initTransport({
      mode: 'veyvox', ready: async () => context, readState, leaveRoom: vi.fn(),
      onInvalidated: (listener: () => void) => { notify = listener; return () => undefined; },
      onContextChanged: () => () => undefined,
    } as unknown as JunoTransport);
    readState.mockClear();
  });
  afterEach(() => { useJunoStore.getState().reset(); vi.useRealTimers(); });

  it('answers notices that come together with one fetch', async () => {
    readState.mockResolvedValue(table(4));
    notify(); notify(); notify();
    await vi.advanceTimersByTimeAsync(200);
    expect(readState).toHaveBeenCalledTimes(1);
    expect(useJunoStore.getState().snapshot).toEqual(table(4));
  });

  it('fetches once more, and never twice at a time, for a notice that comes during a fetch', async () => {
    let answer: (snapshot: JunoSnapshot) => void = () => undefined;
    readState.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    notify();
    await vi.advanceTimersByTimeAsync(100);
    notify();
    await vi.advanceTimersByTimeAsync(100);
    expect(readState).toHaveBeenCalledTimes(1);

    readState.mockResolvedValue(table(3));
    answer(table(2));
    await vi.advanceTimersByTimeAsync(100);
    expect(readState).toHaveBeenCalledTimes(2);
    expect(useJunoStore.getState().snapshot).toEqual(table(3));
  });

  it('asks for nothing after the table is gone', async () => {
    notify();
    useJunoStore.getState().reset();
    await vi.advanceTimersByTimeAsync(200);
    expect(readState).not.toHaveBeenCalled();
  });

  it('keeps the parts of the table that did not change', async () => {
    const players = [{ userId: 'a', cardCount: 7 }, { userId: 'b', cardCount: 7 }];
    const full = (revision: number, first: number) => ({ revision, game: { id: 'g', phase: 'playing', players: [{ ...players[0], cardCount: first }, { ...players[1] }] } }) as unknown as JunoSnapshot;
    readState.mockResolvedValue(full(2, 7));
    await useJunoStore.getState().load();
    const before = useJunoStore.getState().snapshot?.game?.players;
    readState.mockResolvedValue(full(3, 6));
    await useJunoStore.getState().load();
    const after = useJunoStore.getState().snapshot?.game?.players;
    expect(after?.[0]?.cardCount).toBe(6);
    expect(after?.[1]).toBe(before?.[1]);
  });
});
