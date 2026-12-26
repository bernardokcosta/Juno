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

  const init = {
    type: 'host:init', protocolVersion: 1, gameId: 'juno', version: '1.0.0', roomId: 'room-1', channelId: 'ch-1', spaceId: 'sp-1',
    user: { id: 'u1', username: 'alice', displayName: 'Alice', avatarUrl: null }, locale: 'pt', reducedMotion: false,
    audio: { deafened: false, sfxVolume: 1 }, focused: true, capabilities: { ranking: true, bots: true },
  };
  const connect = async (extra: Record<string, unknown> = {}) => {
    const { parentWin, posted } = createMockParent();
    const transport = new VeyvoxBridgeTransport(window, parentWin);
    const send = (data: unknown) => window.dispatchEvent(new MessageEvent('message', { source: parentWin, data }));
    transport.setPresentation({ immersive: true, keepAwake: true });
    send({ ...init, ...extra });
    const ctx = await transport.ready();
    return { transport, posted, send, ctx };
  };

  it('sends nothing new to a Veyvox older than 1.18.4', async () => {
    const { transport, posted, ctx } = await connect();
    expect(ctx).toMatchObject({ visible: true, immersive: false });
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' }));
    transport.setPresentation({ immersive: false, keepAwake: false });
    expect(posted).toEqual([{ type: 'game:ready', protocolVersion: 1 }]);
    transport.dispose();
  });

  it('passes every key on, even one a dialog keeps to itself, until disposed', async () => {
    const { transport, posted } = await connect({ features: { keyEvents: 1 } });
    expect(posted[1]).toMatchObject({ type: 'game:set_keys', codes: expect.arrayContaining(['Space', 'Enter', 'Escape']) });
    const field = document.body.appendChild(document.createElement('button'));
    field.addEventListener('keydown', event => event.stopPropagation());
    field.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', bubbles: true }));
    field.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyV', bubbles: true }));
    field.remove();
    const relayed = [{ type: 'game:key_event', code: 'KeyV', down: true }, { type: 'game:key_event', code: 'KeyV', down: false }];
    expect(posted.slice(2)).toEqual(relayed);
    transport.dispose();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' }));
    expect(posted.slice(2)).toEqual(relayed);
  });

  it('asks for the screen once the host is ready and follows what it applies', async () => {
    const { transport, posted, send } = await connect({ features: { presentation: 1, visibility: 1 }, visible: true });
    expect(posted[1]).toEqual({ type: 'game:set_presentation', orientation: 'any', immersive: true, keepAwake: true });
    const changed = vi.fn();
    transport.onContextChanged(changed);
    send({ type: 'host:presentation_changed', immersive: false, orientation: 'any', keepAwake: true });
    expect(changed).not.toHaveBeenCalled();
    send({ type: 'host:presentation_changed', immersive: true, orientation: 'any', keepAwake: true });
    expect(transport.getContext()?.immersive).toBe(true);
    send({ type: 'host:visibility_changed', visible: false, reason: 'minimized' });
    expect(transport.getContext()?.visible).toBe(false);
    transport.dispose();
  });

  it('tells from the size of the frame that an older Veyvox hid the game', async () => {
    const resize = (width: number, height: number) => {
      vi.stubGlobal('innerWidth', width); vi.stubGlobal('innerHeight', height);
      window.dispatchEvent(new Event('resize'));
    };
    const old = await connect();
    const changed = vi.fn();
    old.transport.onContextChanged(changed);
    resize(800, 600);
    expect(changed).not.toHaveBeenCalled();
    resize(0, 0);
    expect(old.transport.getContext()?.visible).toBe(false);
    resize(800, 600);
    expect(old.transport.getContext()?.visible).toBe(true);
    old.transport.dispose();

    // The current one says so itself, and is the only one believed.
    const current = await connect({ features: { visibility: 1 }, visible: true });
    resize(0, 0);
    expect(current.transport.getContext()?.visible).toBe(true);
    current.transport.dispose();
    vi.unstubAllGlobals();
  });
});
