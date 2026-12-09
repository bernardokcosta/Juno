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

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'veyvox-juno-';

export function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[bytes[i]! % ROOM_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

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
  return {
    playSfx: (assetPath, volume) => {
      if (volume <= 0 || typeof Audio === 'undefined') return;
      try {
        const audio = new Audio(`./${assetPath.replace(/^\/+/, '')}`);
        audio.volume = Math.max(0, Math.min(1, volume));
        void audio.play().catch(() => {});
      } catch {
        /* Ignore autoplay blocks */
      }
    },
    playMusic: (assetPath, volume, loop = true) => {
      if (typeof Audio === 'undefined') return;
      const src = `./${assetPath.replace(/^\/+/, '')}`;
      if (!musicEl || currentMusicSrc !== src) {
        musicEl?.pause();
        musicEl = new Audio(src);
        currentMusicSrc = src;
      }
      musicEl.loop = loop;
      musicEl.volume = Math.max(0, Math.min(1, volume));
      void musicEl.play().catch(() => {});
    },
    pauseMusic: () => {
      musicEl?.pause();
    },
    setMusicVolume: (volume) => {
      if (musicEl) musicEl.volume = Math.max(0, Math.min(1, volume));
    },
    dispose: () => {
      musicEl?.pause();
      musicEl = null;
      currentMusicSrc = null;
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
  private readonly invalidationListeners = new Set<() => void>();
  private readonly contextListeners = new Set<(ctx: JunoHostContextState) => void>();
  private readonly rooms: JunoRooms;
  private roomId = '';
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
      capabilities: { ranking: false, bots: true },
    };

    this.rooms = new JunoRooms({
      present: (_channelId, userId) => userId === this.hostUserId || this.peers.has(userId),
      changed: () => this.broadcastInvalidated(),
      spaceIdForChannel: () => null,
    });

    const created = this.rooms.createRoom(
      this.roomCode,
      { userId: this.hostUserId, name: cleanName },
      true, true, true, true, true, true, true, true, true,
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
        channel.send({ type: 'welcome', userId: peerUserId, roomCode: this.roomCode } satisfies P2PWireResponse);
        this.broadcastInvalidated();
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
      this.rooms.tick();
      this.broadcastInvalidated();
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

  private broadcastInvalidated(): void {
    for (const listener of this.invalidationListeners) listener();
    for (const channel of this.peers.values()) {
      channel.send({ type: 'invalidated' } satisfies P2PWireResponse);
    }
  }

  private readFor(userId: string): JunoSnapshot {
    const snap = this.rooms.read(this.roomId, userId, true, true, true, true, true, true, true, true, true);
    return hydrateNames(snap, this.playerNames);
  }

  private commandFor(userId: string, body: JunoCommand): JunoSnapshot {
    const name = this.playerNames.get(userId) ?? 'Player';
    const snap = this.rooms.command(this.roomId, { userId, name }, body, true, true, true, true, true, true, true, true, true);
    return hydrateNames(snap, this.playerNames);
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
    this.hostHandle?.close();
    this.rooms.dispose();
    this.invalidationListeners.clear();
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
                capabilities: { ranking: false, bots: true },
              };
              resolve(this.context);
              for (const l of this.contextListeners) l(this.context);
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
    this.contextListeners.clear();
  }
}
