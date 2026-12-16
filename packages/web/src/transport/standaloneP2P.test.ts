import { describe, expect, it, vi } from 'vitest';
import {
  StandaloneClientTransport,
  StandaloneHostTransport,
  type P2PChannel,
  type P2PNetworkAdapter,
} from './standaloneP2P';

function createMemoryP2PNetwork(): P2PNetworkAdapter {
  const hosts = new Map<string, (channel: P2PChannel) => void>();

  return {
    openHost: async (peerId, onConnection) => {
      hosts.set(peerId, onConnection);
      return {
        close: () => {
          hosts.delete(peerId);
        },
      };
    },
    connectToHost: async (hostPeerId) => {
      const handler = hosts.get(hostPeerId);
      if (!handler) throw new Error('Room not found');
      const clientListeners: ((d: unknown) => void)[] = [];
      const hostListeners: ((d: unknown) => void)[] = [];
      const clientClose: (() => void)[] = [];
      const hostClose: (() => void)[] = [];
      let closed = false;

      const hostSide: P2PChannel = {
        peerId: 'client-1',
        send: (data) => {
          if (closed) return;
          for (const cb of clientListeners) cb(data);
        },
        onData: (cb) => hostListeners.push(cb),
        onClose: (cb) => hostClose.push(cb),
        close: () => {
          if (closed) return;
          closed = true;
          for (const cb of clientClose) cb();
          for (const cb of hostClose) cb();
        },
      };

      const clientSide: P2PChannel = {
        peerId: hostPeerId,
        send: (data) => {
          if (closed) return;
          for (const cb of hostListeners) cb(data);
        },
        onData: (cb) => clientListeners.push(cb),
        onClose: (cb) => clientClose.push(cb),
        close: () => {
          if (closed) return;
          closed = true;
          for (const cb of hostClose) cb();
          for (const cb of clientClose) cb();
        },
      };

      queueMicrotask(() => handler(hostSide));
      return clientSide;
    },
  };
}

describe('Standalone P2P WebRTC transport', () => {
  it('runs Juno engine on host, keeps hands private per peer, and notifies on host disconnect', async () => {
    const adapter = createMemoryP2PNetwork();
    const host = new StandaloneHostTransport({ playerName: 'Alice', roomCode: 'ABC123', adapter });
    const hostCtx = await host.ready();
    expect(hostCtx.capabilities.ranking).toBe(false);
    expect(hostCtx.capabilities.bots).toBe(true);

    const onDisconnected = vi.fn();
    const client = new StandaloneClientTransport({
      playerName: 'Bob',
      roomCode: 'ABC123',
      adapter,
      onHostDisconnected: onDisconnected,
    });
    const clientCtx = await client.ready();
    expect(clientCtx.displayName).toBe('Bob');

    const initial = await client.readState();
    expect(initial.game?.phase).toBe('lobby');
    expect(initial.game?.players).toHaveLength(1);

    // Bob joins the table
    const afterJoin = await client.sendCommand({
      type: 'join',
      gameId: initial.game!.id,
      revision: initial.revision,
    });
    expect(afterJoin.game?.players).toHaveLength(2);

    // Alice starts the round -> client receives a private pushed snapshot directly
    const pushedSnapshots: unknown[] = [];
    client.onSnapshot((snap) => pushedSnapshots.push(snap));
    const hostStarted = await host.sendCommand({
      type: 'start',
      gameId: afterJoin.game!.id,
      revision: afterJoin.revision,
    });
    expect(pushedSnapshots.length).toBeGreaterThanOrEqual(1);
    const clientView = await client.readState();

    expect(hostStarted.game?.phase).toBe('playing');
    expect(hostStarted.game?.hand).toHaveLength(7);
    expect(clientView.game?.hand).toHaveLength(7);
    // Hands must be strictly private and disjoint card IDs (both on pushed snapshot and readState)
    const hostCardIds = new Set(hostStarted.game!.hand.map((c) => c.id));
    for (const card of clientView.game!.hand) {
      expect(hostCardIds.has(card.id)).toBe(false);
    }
    const lastPushed = pushedSnapshots[pushedSnapshots.length - 1] as typeof clientView;
    expect(lastPushed.game?.hand).toHaveLength(7);
    for (const card of lastPushed.game!.hand) {
      expect(hostCardIds.has(card.id)).toBe(false);
    }

    // Host disconnects -> client receives disconnect notification
    host.dispose();
    expect(onDisconnected).toHaveBeenCalledTimes(1);
    client.dispose();
  });
});
