import type { JunoCommand, JunoRankingPage, JunoSnapshot } from '@juno/engine';

export interface JunoHostContextState {
  mode: 'veyvox' | 'standalone';
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  roomId: string;
  channelId: string;
  spaceId: string;
  locale: string;
  reducedMotion: boolean;
  audio: {
    deafened: boolean;
    sfxVolume: number;
  };
  focused: boolean;
  capabilities: {
    ranking: boolean;
    bots: boolean;
  };
}

export class TransportError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'TransportError';
    this.status = status;
    this.code = code;
  }
}

export interface JunoAudioBridge {
  playSfx(assetPath: string, volume: number): void;
  playMusic(assetPath: string, volume: number, loop?: boolean): void;
  pauseMusic(): void;
  setMusicVolume(volume: number): void;
}

export interface JunoStorageBridge {
  get(key: string): Promise<string | null>;
  set(key: string, value: string | null): Promise<void>;
}

export interface JunoTransport {
  readonly mode: 'veyvox' | 'standalone';
  ready(): Promise<JunoHostContextState>;
  getContext(): JunoHostContextState | null;
  readState(query?: Record<string, string>): Promise<JunoSnapshot>;
  sendCommand(body: JunoCommand, query?: Record<string, string>): Promise<JunoSnapshot>;
  readRanking(limit: number, offset: number): Promise<JunoRankingPage>;
  onInvalidated(listener: () => void): () => void;
  onSnapshot?(listener: (snapshot: JunoSnapshot) => void): () => void;
  onContextChanged(listener: (ctx: JunoHostContextState) => void): () => void;
  readonly storage: JunoStorageBridge;
  readonly audio: JunoAudioBridge;
  leaveRoom(): void;
  minimize(): void;
  dispose(): void;
}
