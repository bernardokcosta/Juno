import { Peer, type DataConnection } from 'peerjs';
import {
  JunoError,
  JunoRooms,
  type JunoCommand,
  type JunoRankingPage,
  type JunoSnapshot,
} from '@juno/engine';
import {
  TransportError,
  type JunoAudioBridge,
  type JunoHostContextState,
  type JunoStorageBridge,
  type JunoTransport,
} from './types';
import { generateRoomCode, normalizeRoomCode } from './roomCode';

export { generateRoomCode, normalizeRoomCode };

const PEER_PREFIX = 'veyvox-juno-';

/** Minimal channel abstraction so unit tests can run P2P flows deterministically in memory. */
export interface P2PChannel {
  readonly peerId: string;
  send(data: unknown): void;
  onData(cb: (data: unknown) => void): void;
  onClose(cb: () => void): void;
  close(): void;
}

export interface P2PNetworkAdapter {
  openHost(peerId: string, onConnection: (channel: P2PChannel) => void): Promise<{ close(): void }>;
  connectToHost(hostPeerId: string): Promise<P2PChannel>;
}

function wrapDataConnection(conn: DataConnection): P2PChannel {
  return {
    peerId: conn.peer,
    send: (data) => { if (conn.open) conn.send(data); },
    onData: (cb) => { conn.on('data', cb); },
    onClose: (cb) => { conn.on('close', cb); conn.on('error', cb); },
    close: () => { conn.close(); },
  };
}

export const defaultPeerJsAdapter: P2PNetworkAdapter = {
  openHost: (peerId, onConnection) =>
    new Promise((resolve, reject) => {
      const peer = new Peer(peerId);
      let settled = false;
      peer.on('open', () => {
        if (settled) return;
        settled = true;
        resolve({ close: () => peer.destroy() });
      });
      peer.on('connection', (conn) => {
        conn.on('open', () => onConnection(wrapDataConnection(conn)));
      });
      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
    }),
  connectToHost: (hostPeerId) =>
    new Promise((resolve, reject) => {
      const peer = new Peer();
      let settled = false;
      peer.on('open', () => {
        const conn = peer.connect(hostPeerId, { reliable: true });
        conn.on('open', () => {
          if (settled) return;
          settled = true;
          const wrapped = wrapDataConnection(conn);
          resolve({
            ...wrapped,
            close: () => {
              conn.close();
              peer.destroy();
            },
          });
        });
        conn.on('error', (err) => {
          if (!settled) {
            settled = true;
            peer.destroy();
            reject(err);
          }
        });
      });
      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(err);
        }
      });
    }),
};

function createLocalStorageBridge(): JunoStorageBridge {
  return {
    get: async (key) => {
      try {
        return localStorage.getItem(`juno-standalone:${key}`);
      } catch {
        return null;
      }
    },
    set: async (key, value) => {
      try {
        if (value === null) localStorage.removeItem(`juno-standalone:${key}`);
        else localStorage.setItem(`juno-standalone:${key}`, value);
      } catch {
        /* Ignore blocked storage */
      }
    },
  };
}

function createDirectAudioBridge(): JunoAudioBridge & { dispose(): void } {
  let musicEl: HTMLAudioElement | null = null;
  let currentMusicSrc: string | null = null;
  let audioCtx: AudioContext | null = null;
  const sfxBuffers = new Map<string, Promise<AudioBuffer | null>>();
  let musicWanted = false;

  // Phones refuse audio until a touch: start the music on the next one.
  const stopWaitingForTouch = () => document.removeEventListener('pointerup', startMusic);
  const startMusic = () => {
    stopWaitingForTouch();
    if (!musicWanted || !musicEl) return;
    void musicEl.play().catch((err: unknown) => {
      if (musicWanted && err instanceof DOMException && err.name === 'NotAllowedError') document.addEventListener('pointerup', startMusic);
    });
  };

  const getAudioContext = (): AudioContext | null => {
    if (audioCtx) return audioCtx;
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
      return audioCtx;
    } catch {
      return null;
    }
  };

  const playHtmlFallback = (src: string, volume: number) => {
    if (typeof Audio === 'undefined') return;
    try {
      const audio = new Audio(src);
      audio.volume = volume;
      void audio.play().catch(() => {});
    } catch {
      /* Ignore autoplay blocks */
    }
  };

  const loadSfxBuffer = (ctx: AudioContext, src: string): Promise<AudioBuffer | null> => {
    const cached = sfxBuffers.get(src);
    if (cached) return cached;
    const promise = fetch(src)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => (buf ? ctx.decodeAudioData(buf) : null))
      .catch(() => null);
    sfxBuffers.set(src, promise);
    return promise;
  };

  return {
    playSfx: (assetPath, volume) => {
      const clamped = Math.max(0, Math.min(1, volume));
      if (clamped <= 0) return;
      const src = `./${assetPath.replace(/^\/+/, '')}`;
      const ctx = getAudioContext();
      if (!ctx || typeof fetch === 'undefined') {
        playHtmlFallback(src, clamped);
        return;
      }
      // iOS also reports 'interrupted' after a call or a locked screen.
      if (ctx.state !== 'running' && ctx.state !== 'closed') {
        void ctx.resume().catch(() => {});
      }
      void loadSfxBuffer(ctx, src).then((buffer) => {
        if (!buffer || !audioCtx || audioCtx.state === 'closed') {
          if (!buffer) playHtmlFallback(src, clamped);
          return;
        }
        try {
          const source = audioCtx.createBufferSource();
          const gain = audioCtx.createGain();
          source.buffer = buffer;
          gain.gain.value = clamped;
          source.connect(gain);
          gain.connect(audioCtx.destination);
          source.start(0);
        } catch {
          playHtmlFallback(src, clamped);
        }
      });
    },
    playMusic: (assetPath, volume, loop = true) => {
      if (typeof Audio === 'undefined') return;
      const src = `./${assetPath.replace(/^\/+/, '')}`;
      if (!musicEl || currentMusicSrc !== src) {
        musicEl?.pause();
        musicEl = new Audio(src);
        musicEl.preload = 'metadata';
        currentMusicSrc = src;
      }
      musicEl.loop = loop;
      musicEl.volume = Math.max(0, Math.min(1, volume));
      musicWanted = true;
      startMusic();
    },
    pauseMusic: () => {
      musicWanted = false;
      stopWaitingForTouch();
      musicEl?.pause();
    },
    setMusicVolume: (volume) => {
      if (musicEl) musicEl.volume = Math.max(0, Math.min(1, volume));
    },
    dispose: () => {
      musicWanted = false;
      stopWaitingForTouch();
      musicEl?.pause();
      musicEl = null;
      currentMusicSrc = null;
      sfxBuffers.clear();
      if (audioCtx && audioCtx.state !== 'closed') {
        void audioCtx.close().catch(() => {});
      }
      audioCtx = null;
    },
  };
}

type P2PWireRequest =
  | { type: 'hello'; name: string }
  | { type: 'read'; requestId: string }
  | { type: 'command'; requestId: string; body: JunoCommand };

type P2PWireResponse =
  | { type: 'welcome'; userId: string; roomCode: string }
  | { type: 'response'; requestId: string; ok: true; data: JunoSnapshot }
  | { type: 'response'; requestId: string; ok: false; status: number; code?: string; error: string }
  | { type: 'snapshot'; data: JunoSnapshot }
  | { type: 'invalidated' };

function hydrateNames(snapshot: JunoSnapshot, names: Map<string, string>): JunoSnapshot {
  if (!snapshot.game) return snapshot;
  return {
    ...snapshot,
    game: {
      ...snapshot.game,
      players: snapshot.game.players.map((p) => {
        if (p.computer) return p;
        const name = names.get(p.userId) ?? p.name;
        return {
          ...p,
          name,
          user: { id: p.userId, username: name, displayName: name, avatar: null },
        };
      }),
    },
  };
}

export class StandaloneHostTransport implements JunoTransport {
  readonly mode = 'standalone' as const;
  readonly roomCode: string;
  readonly storage = createLocalStorageBridge();
  readonly audio = createDirectAudioBridge();

  private readonly hostUserId = `host_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  private readonly playerNames = new Map<string, string>();
  private readonly peers = new Map<string, P2PChannel>();
  private readonly welcomedPeers = new Set<string>();
  private readonly invalidationListeners = new Set<() => void>();
  private readonly snapshotListeners = new Set<(snapshot: JunoSnapshot) => void>();
  private readonly contextListeners = new Set<(ctx: JunoHostContextState) => void>();
  private readonly rooms: JunoRooms;
  private roomId = '';
  private activeCommandUserId: string | null = null;
  private context: JunoHostContextState;
  private hostHandle: { close(): void } | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private readonly readyPromise: Promise<JunoHostContextState>;
  private readonly onLeaveCallback?: () => void;
  private disposed = false;

  constructor(options: {
    playerName: string;
    roomCode?: string;
    locale?: string;
    adapter?: P2PNetworkAdapter;
    onLeave?: () => void;
  }) {
    this.roomCode = normalizeRoomCode(options.roomCode || generateRoomCode());
    this.onLeaveCallback = options.onLeave;
    const cleanName = options.playerName.trim().slice(0, 24) || 'Host';
    this.playerNames.set(this.hostUserId, cleanName);

    this.context = {
      mode: 'standalone',
      userId: this.hostUserId,
      username: cleanName,
      displayName: cleanName,
      avatarUrl: null,
      roomId: this.roomCode,
      channelId: this.roomCode,
      spaceId: 'standalone',
      locale: options.locale || navigator.language || 'en',
      reducedMotion: false,
      audio: { deafened: false, sfxVolume: 1 },
      focused: true,
      visible: true,
      immersive: false,
      capabilities: { ranking: false, bots: true },
    };

    this.rooms = new JunoRooms({
      present: (_channelId, userId) => userId === this.hostUserId || this.peers.has(userId),
      changed: () => this.broadcastStateChanged(),
      spaceIdForChannel: () => null,
    });

    const created = this.rooms.createRoom(
      this.roomCode,
      { userId: this.hostUserId, name: cleanName },
      true, true, true, true, true, true, true, true, true, true, true,
    );
    this.roomId = created.roomId;

    this.tickTimer = setInterval(() => this.rooms.tick(), 1_000);

    const adapter = options.adapter ?? defaultPeerJsAdapter;
    this.readyPromise = adapter
      .openHost(`${PEER_PREFIX}${this.roomCode}`, (channel) => this.handlePeerConnected(channel))
      .then((handle) => {
        if (this.disposed) {
          handle.close();
          throw new Error('Disposed');
        }
        this.hostHandle = handle;
        return this.context;
      });
  }

  private handlePeerConnected(channel: P2PChannel): void {
    const peerUserId = `peer_${globalThis.crypto.randomUUID().slice(0, 8)}`;
    this.peers.set(peerUserId, channel);
    this.playerNames.set(peerUserId, 'Player');

    channel.onData((raw) => {
      const msg = raw as P2PWireRequest | null;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello') {
        const clean = String(msg.name || 'Player').trim().slice(0, 24) || 'Player';
        this.playerNames.set(peerUserId, clean);
        this.welcomedPeers.add(peerUserId);
        channel.send({ type: 'welcome', userId: peerUserId, roomCode: this.roomCode } satisfies P2PWireResponse);
        this.broadcastStateChanged();
        return;
      }
      if (msg.type === 'read') {
        try {
          const snap = this.readFor(peerUserId);
          channel.send({ type: 'response', requestId: msg.requestId, ok: true, data: snap } satisfies P2PWireResponse);
        } catch (err) {
          this.sendError(channel, msg.requestId, err);
        }
        return;
      }
      if (msg.type === 'command') {
        try {
          const snap = this.commandFor(peerUserId, msg.body);
          channel.send({ type: 'response', requestId: msg.requestId, ok: true, data: snap } satisfies P2PWireResponse);
        } catch (err) {
          this.sendError(channel, msg.requestId, err);
        }
      }
    });

    channel.onClose(() => {
      this.peers.delete(peerUserId);
      this.welcomedPeers.delete(peerUserId);
      this.rooms.tick();
      this.broadcastStateChanged();
    });
  }

  private sendError(channel: P2PChannel, requestId: string, err: unknown): void {
    const code = err instanceof JunoError ? err.message : undefined;
    const status = code && ['juno_stale', 'juno_exists', 'juno_update_required'].includes(code) ? 409 : 400;
    channel.send({
      type: 'response',
      requestId,
      ok: false,
      status,
      code,
      error: err instanceof Error ? err.message : 'Command failed',
    } satisfies P2PWireResponse);
  }

  private broadcastStateChanged(): void {
    if (this.disposed || !this.roomId) return;
    // Notify host UI unless the host itself is already receiving the snapshot from its own command response.
    if (this.activeCommandUserId !== this.hostUserId) {
      if (this.snapshotListeners.size > 0) {
        try {
          const hostSnap = this.readFor(this.hostUserId);
          for (const listener of this.snapshotListeners) listener(hostSnap);
        } catch {
          for (const listener of this.invalidationListeners) listener();
        }
      } else {
        for (const listener of this.invalidationListeners) listener();
      }
    }

    // Push each peer's own private snapshot directly (0.5 RTT instead of 1.5 RTT) while preserving hidden-hand privacy.
    for (const [peerUserId, channel] of this.peers) {
      if (peerUserId === this.activeCommandUserId) continue;
      if (!this.welcomedPeers.has(peerUserId)) continue;
      try {
        const peerSnap = this.readFor(peerUserId);
        channel.send({ type: 'snapshot', data: peerSnap } satisfies P2PWireResponse);
      } catch {
        channel.send({ type: 'invalidated' } satisfies P2PWireResponse);
      }
    }
  }

  private readFor(userId: string): JunoSnapshot {
    const snap = this.rooms.read(this.roomId, userId, true, true, true, true, true, true, true, true, true, true, true);
    return hydrateNames(snap, this.playerNames);
  }

  private commandFor(userId: string, body: JunoCommand): JunoSnapshot {
    const name = this.playerNames.get(userId) ?? 'Player';
    this.activeCommandUserId = userId;
    try {
      const snap = this.rooms.command(this.roomId, { userId, name }, body, true, true, true, true, true, true, true, true, true, true, true);
      return hydrateNames(snap, this.playerNames);
    } finally {
      this.activeCommandUserId = null;
    }
  }

  ready(): Promise<JunoHostContextState> {
    return this.readyPromise;
  }

  getContext(): JunoHostContextState | null {
    return this.context;
  }

  async readState(): Promise<JunoSnapshot> {
    return this.readFor(this.hostUserId);
  }

  async sendCommand(body: JunoCommand): Promise<JunoSnapshot> {
    try {
      return this.commandFor(this.hostUserId, body);
    } catch (err) {
      const code = err instanceof JunoError ? err.message : undefined;
      throw new TransportError(err instanceof Error ? err.message : 'Command failed', 400, code);
    }
  }

  async readRanking(): Promise<JunoRankingPage> {
    throw new TransportError('Ranking is unavailable in standalone mode', 404);
  }

  onInvalidated(listener: () => void): () => void {
    this.invalidationListeners.add(listener);
    return () => this.invalidationListeners.delete(listener);
  }

  onSnapshot(listener: (snapshot: JunoSnapshot) => void): () => void {
    this.snapshotListeners.add(listener);
    return () => this.snapshotListeners.delete(listener);
  }

  onContextChanged(listener: (ctx: JunoHostContextState) => void): () => void {
    this.contextListeners.add(listener);
    return () => this.contextListeners.delete(listener);
  }

  leaveRoom(): void {
    this.dispose();
    this.onLeaveCallback?.();
  }

  minimize(): void {
    /* Standalone mode is full-screen */
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.audio.dispose();
    for (const ch of this.peers.values()) ch.close();
    this.peers.clear();
    this.welcomedPeers.clear();
    this.hostHandle?.close();
    this.rooms.dispose();
    this.invalidationListeners.clear();
    this.snapshotListeners.clear();
    this.contextListeners.clear();
  }
}

export class StandaloneClientTransport implements JunoTransport {
  readonly mode = 'standalone' as const;
  readonly roomCode: string;
  readonly storage = createLocalStorageBridge();
  readonly audio = createDirectAudioBridge();

  private context: JunoHostContextState | null = null;
  private channel: P2PChannel | null = null;
  private nextReq = 1;
  private readonly pending = new Map<string, { resolve: (d: JunoSnapshot) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private readonly invalidationListeners = new Set<() => void>();
  private readonly snapshotListeners = new Set<(snapshot: JunoSnapshot) => void>();
  private readonly contextListeners = new Set<(ctx: JunoHostContextState) => void>();
  private readonly readyPromise: Promise<JunoHostContextState>;
  private readonly onHostDisconnected?: () => void;
  private readonly onLeaveCallback?: () => void;
  private disposed = false;

  constructor(options: {
    playerName: string;
    roomCode: string;
    locale?: string;
    adapter?: P2PNetworkAdapter;
    onHostDisconnected?: () => void;
    onLeave?: () => void;
  }) {
    this.roomCode = normalizeRoomCode(options.roomCode);
    this.onHostDisconnected = options.onHostDisconnected;
    this.onLeaveCallback = options.onLeave;
    const cleanName = options.playerName.trim().slice(0, 24) || 'Player';
    const adapter = options.adapter ?? defaultPeerJsAdapter;

    this.readyPromise = new Promise<JunoHostContextState>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new TransportError('Connection to host timed out', 504)), 15_000);
      void adapter
        .connectToHost(`${PEER_PREFIX}${this.roomCode}`)
        .then((ch) => {
          if (this.disposed) {
            ch.close();
            clearTimeout(timeout);
            reject(new Error('Disposed'));
            return;
          }
          this.channel = ch;
          ch.onData((raw) => {
            const msg = raw as P2PWireResponse | null;
            if (!msg || typeof msg !== 'object') return;
            if (msg.type === 'welcome') {
              clearTimeout(timeout);
              this.context = {
                mode: 'standalone',
                userId: msg.userId,
                username: cleanName,
                displayName: cleanName,
                avatarUrl: null,
                roomId: this.roomCode,
                channelId: this.roomCode,
                spaceId: 'standalone',
                locale: options.locale || navigator.language || 'en',
                reducedMotion: false,
                audio: { deafened: false, sfxVolume: 1 },
                focused: true,
                visible: true,
                immersive: false,
                capabilities: { ranking: false, bots: true },
              };
              resolve(this.context);
              for (const l of this.contextListeners) l(this.context);
              return;
            }
            if (msg.type === 'snapshot') {
              if (this.snapshotListeners.size > 0) {
                for (const l of this.snapshotListeners) l(msg.data);
              } else {
                for (const l of this.invalidationListeners) l();
              }
              return;
            }
            if (msg.type === 'invalidated') {
              for (const l of this.invalidationListeners) l();
              return;
            }
            if (msg.type === 'response') {
              const p = this.pending.get(msg.requestId);
              if (!p) return;
              this.pending.delete(msg.requestId);
              clearTimeout(p.timer);
              if (msg.ok) p.resolve(msg.data);
              else p.reject(new TransportError(msg.error, msg.status, msg.code));
            }
          });
          ch.onClose(() => {
            if (!this.disposed) {
              this.onHostDisconnected?.();
            }
          });
          ch.send({ type: 'hello', name: cleanName } satisfies P2PWireRequest);
        })
        .catch((err) => {
          clearTimeout(timeout);
          reject(err instanceof Error ? err : new Error('Failed to connect to host'));
        });
    });
  }

  private request(msg: { type: 'read' } | { type: 'command'; body: JunoCommand }): Promise<JunoSnapshot> {
    if (!this.channel || this.disposed) return Promise.reject(new TransportError('Disconnected from host', 0));
    const requestId = `p2p_${this.nextReq++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new TransportError('Host did not respond', 504));
      }, 10_000);
      this.pending.set(requestId, { resolve, reject, timer });
      this.channel!.send({ ...msg, requestId });
    });
  }

  ready(): Promise<JunoHostContextState> {
    return this.readyPromise;
  }

  getContext(): JunoHostContextState | null {
    return this.context;
  }

  readState(): Promise<JunoSnapshot> {
    return this.request({ type: 'read' });
  }

  sendCommand(body: JunoCommand): Promise<JunoSnapshot> {
    return this.request({ type: 'command', body });
  }

  async readRanking(): Promise<JunoRankingPage> {
    throw new TransportError('Ranking is unavailable in standalone mode', 404);
  }

  onInvalidated(listener: () => void): () => void {
    this.invalidationListeners.add(listener);
    return () => this.invalidationListeners.delete(listener);
  }

  onSnapshot(listener: (snapshot: JunoSnapshot) => void): () => void {
    this.snapshotListeners.add(listener);
    return () => this.snapshotListeners.delete(listener);
  }

  onContextChanged(listener: (ctx: JunoHostContextState) => void): () => void {
    this.contextListeners.add(listener);
    return () => this.contextListeners.delete(listener);
  }

  leaveRoom(): void {
    this.dispose();
    this.onLeaveCallback?.();
  }

  minimize(): void {
    /* Standalone mode is full-screen */
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.audio.dispose();
    this.channel?.close();
    this.channel = null;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new TransportError('Disconnected', 0));
    }
    this.pending.clear();
    this.invalidationListeners.clear();
    this.snapshotListeners.clear();
    this.contextListeners.clear();
  }
}
