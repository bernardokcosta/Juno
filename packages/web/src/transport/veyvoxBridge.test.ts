import { describe, expect, it, vi } from 'vitest';
import { VeyvoxBridgeTransport } from './veyvoxBridge';

function createMockParent() {
  const posted: unknown[] = [];
  const parentWin = {
    postMessage: vi.fn((msg: unknown) => {
      posted.push(msg);
    }),
  } as unknown as Window;
  return { parentWin, posted };
}

describe('VeyvoxBridgeTransport', () => {
  it('completes handshake, proxies API/storage/audio, and emits WS invalidations', async () => {
    const { parentWin, posted } = createMockParent();
    const transport = new VeyvoxBridgeTransport(window, parentWin);

    expect(posted[0]).toEqual({ type: 'game:ready', protocolVersion: 1 });

    window.dispatchEvent(new MessageEvent('message', {
      source: parentWin,
      data: {
        type: 'host:init',
        protocolVersion: 1,
        gameId: 'juno',
        version: '1.0.0',
        roomId: 'room-1',
        channelId: 'ch-1',
        spaceId: 'sp-1',
        user: { id: 'u1', username: 'alice', displayName: 'Alice', avatarUrl: null },
        locale: 'pt',
        reducedMotion: false,
        audio: { deafened: false, sfxVolume: 0.8 },
        focused: true,
        capabilities: { ranking: true, bots: true },
      },
    }));

    const ctx = await transport.ready();
    expect(ctx.userId).toBe('u1');
    expect(ctx.roomId).toBe('room-1');

    // API proxy
    const statePromise = transport.readState({ memory: '1' });
    const reqMsg = posted[1] as { requestId: string; type: string; endpoint: string };
    expect(reqMsg.type).toBe('game:api_request');
    expect(reqMsg.endpoint).toBe('state');

    window.dispatchEvent(new MessageEvent('message', {
      source: parentWin,
      data: {
        type: 'host:api_response',
        requestId: reqMsg.requestId,
        ok: true,
        status: 200,
        data: { revision: 3, game: null },
      },
    }));
    await expect(statePromise).resolves.toEqual({ revision: 3, game: null });

    // Storage proxy
    const stgPromise = transport.storage.get('preferences');
    const stgMsg = posted[2] as { requestId: string; type: string; key: string };
    expect(stgMsg.type).toBe('game:storage_get');
    window.dispatchEvent(new MessageEvent('message', {
      source: parentWin,
      data: {
        type: 'host:storage_response',
        requestId: stgMsg.requestId,
        key: 'preferences',
        value: '{"effectsVolume":75}',
      },
    }));
    await expect(stgPromise).resolves.toBe('{"effectsVolume":75}');

    // Audio proxy
    transport.audio.playSfx('sounds/juno/carta_jogada.ogg', 0.65);
    expect(posted[3]).toEqual({
      type: 'game:audio_play_sfx',
      assetPath: 'sounds/juno/carta_jogada.ogg',
      volume: 0.65,
    });

    // WS invalidation
    const invalidated = vi.fn();
    transport.onInvalidated(invalidated);
    window.dispatchEvent(new MessageEvent('message', {
      source: parentWin,
      data: { type: 'host:ws_invalidated', channelId: 'ch-1', gameId: 'juno', roomId: 'room-1' },
    }));
    expect(invalidated).toHaveBeenCalledTimes(1);

    transport.dispose();
  });
});
