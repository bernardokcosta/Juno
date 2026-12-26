import type { JunoCommand, JunoRankingPage, JunoSnapshot } from '@juno/engine';
import {
  TransportError,
  type JunoHostContextState,
  type JunoPresentation,
  type JunoTransport,
} from './types';

/** What this Veyvox offers beyond protocol 1. Absent before 1.18.4, so check before use. */
interface HostFeatures {
  visibility?: 1;
  keyEvents?: 1;
  presentation?: 1;
}

interface HostInitMessage {
  type: 'host:init';
  protocolVersion: 1;
  gameId: string;
  version: string;
  roomId: string;
  channelId: string;
  spaceId: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  locale: string;
  reducedMotion: boolean;
  audio: {
    deafened: boolean;
    sfxVolume: number;
  };
  focused: boolean;
  visible?: boolean;
  capabilities: {
    ranking: boolean;
    bots: boolean;
  };
  features?: HostFeatures;
}

type HostMessage =
  | HostInitMessage
  | { type: 'host:ws_invalidated'; channelId: string; gameId: string; roomId?: string }
  | { type: 'host:audio_changed'; deafened: boolean; sfxVolume: number }
  | { type: 'host:focus_changed'; focused: boolean }
  | { type: 'host:visibility_changed'; visible: boolean }
  | { type: 'host:presentation_changed'; immersive: boolean }
  | { type: 'host:locale_changed'; locale: string }
  | { type: 'host:api_response'; requestId: string; ok: boolean; status: number; data?: unknown; error?: string; code?: string }
  | { type: 'host:storage_response'; requestId: string; key: string; value: string | null };

interface PendingApi {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface PendingStorage {
  resolve: (value: string | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

const REQUEST_TIMEOUT_MS = 15_000;

/** The keys that do something in Juno. Veyvox warns a player whose push-to-talk is one of them. */
const GAME_KEYS = ['Tab', 'Enter', 'NumpadEnter', 'Space', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export class VeyvoxBridgeTransport implements JunoTransport {
  readonly mode = 'veyvox' as const;
  private context: JunoHostContextState | null = null;
  private readyPromise: Promise<JunoHostContextState>;
  private resolveReady!: (ctx: JunoHostContextState) => void;
  private rejectReady!: (err: Error) => void;
  private nextRequestId = 1;
  private readonly pendingApi = new Map<string, PendingApi>();
  private readonly pendingStorage = new Map<string, PendingStorage>();
  private readonly invalidationListeners = new Set<() => void>();
  private readonly contextListeners = new Set<(ctx: JunoHostContextState) => void>();
  private readonly targetWindow: Window;
  private readonly hostWindow: Window;
  private features: HostFeatures = {};
  private presentation: JunoPresentation | null = null;
  private disposed = false;

  constructor(hostWindow: Window = window, targetWindow: Window = window.parent) {
    this.hostWindow = hostWindow;
    this.targetWindow = targetWindow;
    this.readyPromise = new Promise<JunoHostContextState>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    this.hostWindow.addEventListener('message', this.handleMessage);
    this.post({ type: 'game:ready', protocolVersion: 1 });
  }

  private post(message: Record<string, unknown>): void {
    if (this.disposed) return;
    this.targetWindow.postMessage(message, '*');
  }

  private readonly handleMessage = (event: MessageEvent): void => {
    if (this.disposed) return;
    if (event.source !== this.targetWindow) return;
    const msg = event.data as HostMessage | null;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'host:init': {
        this.context = {
          mode: 'veyvox',
          userId: msg.user.id,
          username: msg.user.username,
          displayName: msg.user.displayName,
          avatarUrl: msg.user.avatarUrl,
          roomId: msg.roomId,
          channelId: msg.channelId,
          spaceId: msg.spaceId,
          locale: msg.locale,
          reducedMotion: msg.reducedMotion,
          audio: { ...msg.audio },
          focused: msg.focused,
          visible: msg.visible ?? this.hasSize(),
          immersive: false,
          capabilities: { ...msg.capabilities },
        };
        this.features = msg.features ?? {};
        if (this.features.keyEvents) this.relayKeys();
        if (!this.features.visibility) this.hostWindow.addEventListener('resize', this.handleResize);
        this.postPresentation();
        this.resolveReady(this.context);
        this.emitContext();
        break;
      }
      case 'host:ws_invalidated': {
        if (this.context && (!msg.roomId || msg.roomId === this.context.roomId)) {
          for (const listener of this.invalidationListeners) listener();
        }
        break;
      }
      case 'host:audio_changed': {
        if (this.context) {
          this.context = {
            ...this.context,
            audio: { deafened: msg.deafened, sfxVolume: msg.sfxVolume },
          };
          this.emitContext();
        }
        break;
      }
      case 'host:focus_changed': {
        if (this.context) {
          this.context = { ...this.context, focused: msg.focused };
          this.emitContext();
        }
        break;
      }
      case 'host:visibility_changed': {
        if (this.context) {
          this.context = { ...this.context, visible: msg.visible };
          this.emitContext();
        }
        break;
      }
      case 'host:presentation_changed': {
        if (this.context && this.context.immersive !== msg.immersive) {
          this.context = { ...this.context, immersive: msg.immersive };
          this.emitContext();
        }
        break;
      }
      case 'host:locale_changed': {
        if (this.context) {
          this.context = { ...this.context, locale: msg.locale };
          this.emitContext();
        }
        break;
      }
      case 'host:api_response': {
        const pending = this.pendingApi.get(msg.requestId);
        if (!pending) return;
        this.pendingApi.delete(msg.requestId);
        clearTimeout(pending.timer);
        if (msg.ok) {
          pending.resolve(msg.data);
        } else {
          pending.reject(new TransportError(msg.error || 'Request failed', msg.status, msg.code));
        }
        break;
      }
      case 'host:storage_response': {
        const pending = this.pendingStorage.get(msg.requestId);
        if (!pending) return;
        this.pendingStorage.delete(msg.requestId);
        clearTimeout(pending.timer);
        pending.resolve(msg.value);
        break;
      }
    }
  };

  private hasSize(): boolean {
    return this.hostWindow.innerWidth > 0 && this.hostWindow.innerHeight > 0;
  }

  /** Veyvox before 1.18.4 does not say that it hid the game, but it does so by leaving the frame without a size. */
  private readonly handleResize = (): void => {
    const visible = this.hasSize();
    if (!this.context || this.context.visible === visible) return;
    this.context = { ...this.context, visible };
    this.emitContext();
  };

  /** With the keyboard in this frame the browser gives Veyvox no keys, and push-to-talk would go silent. */
  private relayKeys(): void {
    this.hostWindow.addEventListener('keydown', this.handleKey, true);
    this.hostWindow.addEventListener('keyup', this.handleKey, true);
    this.post({ type: 'game:set_keys', codes: GAME_KEYS });
  }

  private readonly handleKey = (event: KeyboardEvent): void => {
    if (event.code) this.post({ type: 'game:key_event', code: event.code, down: event.type === 'keydown' });
  };

  private postPresentation(): void {
    if (!this.features.presentation || !this.presentation) return;
    this.post({ type: 'game:set_presentation', orientation: 'any', ...this.presentation });
  }

  private emitContext(): void {
    if (!this.context) return;
    for (const listener of this.contextListeners) listener(this.context);
  }

  private apiRequest<T>(
    endpoint: 'state' | 'command' | 'ranking',
    method: 'GET' | 'POST',
    query?: Record<string, string>,
    body?: unknown,
  ): Promise<T> {
    if (this.disposed) return Promise.reject(new TransportError('Transport disposed', 0));
    const requestId = `req_${this.nextRequestId++}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingApi.delete(requestId);
        reject(new TransportError('Request timeout', 504));
      }, REQUEST_TIMEOUT_MS);
      this.pendingApi.set(requestId, {
        resolve: data => resolve(data as T),
        reject,
        timer,
      });
      this.post({
        type: 'game:api_request',
        requestId,
        endpoint,
        method,
        ...(query ? { query } : {}),
        ...(body !== undefined ? { body } : {}),
      });
    });
  }

  ready(): Promise<JunoHostContextState> {
    return this.readyPromise;
  }

  getContext(): JunoHostContextState | null {
    return this.context;
  }

  readState(query?: Record<string, string>): Promise<JunoSnapshot> {
    return this.apiRequest<JunoSnapshot>('state', 'GET', query);
  }

  sendCommand(body: JunoCommand, query?: Record<string, string>): Promise<JunoSnapshot> {
    return this.apiRequest<JunoSnapshot>('command', 'POST', query, body);
  }

  readRanking(limit: number, offset: number): Promise<JunoRankingPage> {
    return this.apiRequest<JunoRankingPage>('ranking', 'GET', {
      limit: String(limit),
      offset: String(offset),
    });
  }

  onInvalidated(listener: () => void): () => void {
    this.invalidationListeners.add(listener);
    return () => {
      this.invalidationListeners.delete(listener);
    };
  }

  onContextChanged(listener: (ctx: JunoHostContextState) => void): () => void {
    this.contextListeners.add(listener);
    return () => {
      this.contextListeners.delete(listener);
    };
  }

  readonly storage = {
    get: (key: string): Promise<string | null> => {
      if (this.disposed) return Promise.resolve(null);
      const requestId = `stg_${this.nextRequestId++}`;
      return new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => {
          this.pendingStorage.delete(requestId);
          resolve(null);
        }, 5_000);
        this.pendingStorage.set(requestId, { resolve, timer });
        this.post({ type: 'game:storage_get', requestId, key });
      });
    },
    set: (key: string, value: string | null): Promise<void> => {
      this.post({ type: 'game:storage_set', key, value });
      return Promise.resolve();
    },
  };

  readonly audio = {
    playSfx: (assetPath: string, volume: number): void => {
      this.post({ type: 'game:audio_play_sfx', assetPath, volume });
    },
    playMusic: (assetPath: string, volume: number, loop = true): void => {
      this.post({ type: 'game:audio_music_play', assetPath, volume, loop });
    },
    pauseMusic: (): void => {
      this.post({ type: 'game:audio_music_pause' });
    },
    setMusicVolume: (volume: number): void => {
      this.post({ type: 'game:audio_music_volume', volume });
    },
  };

  setPresentation(presentation: JunoPresentation): void {
    this.presentation = { ...presentation };
    this.postPresentation();
  }

  leaveRoom(): void {
    this.post({ type: 'game:leave_room' });
  }

  minimize(): void {
    this.post({ type: 'game:minimize' });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hostWindow.removeEventListener('message', this.handleMessage);
    this.hostWindow.removeEventListener('resize', this.handleResize);
    this.hostWindow.removeEventListener('keydown', this.handleKey, true);
    this.hostWindow.removeEventListener('keyup', this.handleKey, true);
    for (const [, pending] of this.pendingApi) {
      clearTimeout(pending.timer);
      pending.reject(new TransportError('Transport disposed', 0));
    }
    this.pendingApi.clear();
    for (const [, pending] of this.pendingStorage) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    this.pendingStorage.clear();
    this.invalidationListeners.clear();
    this.contextListeners.clear();
    this.rejectReady(new Error('Transport disposed'));
  }
}
