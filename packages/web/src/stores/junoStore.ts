import { create } from 'zustand';
import type { JunoColor, JunoCommand, JunoMode, JunoRankingPage, JunoSnapshot } from '@juno/engine';
import { TransportError, type JunoHostContextState, type JunoTransport } from '../transport/types';
import type { JunoSoundCue } from '../components/games/junoSoundCues';

export interface JunoTarget {
  userId: string;
  channelId: string;
  spaceId: string;
  origin: string;
}

export interface JunoRankingScope {
  userId: string;
  origin: string;
  spaceId: string;
}

export interface JunoRankingState {
  target: JunoRankingScope | null;
  page: JunoRankingPage | null;
  loading: boolean;
  error: unknown;
  unsupported: boolean;
}

export type JunoCommandInput =
  | JunoCommand
  | { type: 'create' }
  | { type: 'join' | 'leave' | 'start' | 'rematch' | 'draw' | 'pass' | 'announce' | 'addBot' }
  | { type: 'removeBot'; botId: string }
  | { type: 'play'; cardId: string; color?: JunoColor; targetUserId?: string; announce?: boolean }
  | { type: 'report'; targetUserId: string; opportunityId: string }
  | { type: 'options'; specials?: boolean; stacking?: boolean; mode?: JunoMode };

const FULL_CAPABILITY_QUERY: Record<string, string> = {
  memory: '1',
  intoxicated: '1',
  pizza: '1',
  monarch: '1',
  zika: '1',
  galinhauves: '1',
  doidocao: '1',
  tigrinho: '1',
  six: '1',
  stacking: '1',
  duos: '1',
};

interface JunoStoreState {
  transport: JunoTransport | null;
  context: JunoHostContextState | null;
  target: JunoTarget | null;
  connected: boolean;
  open: boolean;
  loading: boolean;
  snapshot: JunoSnapshot | null;
  observedAt: number;
  pending: boolean;
  stale: boolean;
  error: unknown;
  ranking: JunoRankingState;
  playFeedback: ((cue: JunoSoundCue) => void) | null;
  initTransport: (transport: JunoTransport) => Promise<void>;
  setOpen: (open: boolean) => void;
  setPlayFeedback: (fn: ((cue: JunoSoundCue) => void) | null) => void;
  load: () => Promise<void>;
  command: (cmd: JunoCommandInput) => Promise<void>;
  loadRanking: (scope: JunoRankingScope, opts?: { limit?: number; offset?: number }) => Promise<void>;
  reset: () => void;
}

const EMPTY_RANKING: JunoRankingState = {
  target: null,
  page: null,
  loading: false,
  error: null,
  unsupported: false,
};

let inFlightLoad: Promise<void> | null = null;
let queuedRefresh = false;

export const useJunoStore = create<JunoStoreState>()((set, get) => ({
  transport: null,
  context: null,
  target: null,
  connected: false,
  open: true,
  loading: false,
  snapshot: null,
  observedAt: 0,
  pending: false,
  stale: false,
  error: null,
  ranking: EMPTY_RANKING,
  playFeedback: null,

  initTransport: async (transport) => {
    set({ transport, connected: false, loading: true, error: null });
    const ctx = await transport.ready();
    const target: JunoTarget = {
      userId: ctx.userId,
      channelId: ctx.channelId,
      spaceId: ctx.spaceId,
      origin: ctx.mode,
    };
    set({ context: ctx, target, connected: true, open: true });
    transport.onContextChanged((nextCtx) => {
      set({ context: nextCtx });
    });
    transport.onInvalidated(() => {
      void get().load();
    });
    transport.onSnapshot?.((next) => {
      const prev = get().snapshot;
      if (!prev || next.revision > prev.revision || next.game?.id !== prev.game?.id) {
        set({ snapshot: next, observedAt: Date.now(), loading: false, stale: false, error: null });
      } else if (next.revision === prev.revision && next.game?.phase === 'playing') {
        set({ snapshot: next, observedAt: Date.now(), loading: false, stale: false, error: null });
      }
      if (next.game === null) {
        transport.leaveRoom();
      }
    });
    await get().load();
  },

  setOpen: (open) => {
    set({ open });
    if (!open) {
      get().transport?.minimize();
    }
  },

  setPlayFeedback: (fn) => set({ playFeedback: fn }),

  load: async () => {
    const { transport } = get();
    if (!transport) return;
    if (inFlightLoad) {
      queuedRefresh = true;
      return inFlightLoad;
    }
    if (!get().snapshot) set({ loading: true });
    inFlightLoad = (async () => {
      try {
        const next = await transport.readState(FULL_CAPABILITY_QUERY);
        const prev = get().snapshot;
        const sameNonPlaying =
          !!prev &&
          next.revision === prev.revision &&
          next.game?.id === prev.game?.id &&
          next.game?.phase !== 'playing';
        if (sameNonPlaying) {
          set({ observedAt: Date.now(), loading: false, stale: false, error: null });
        } else if (!prev || next.revision >= prev.revision || next.game?.id !== prev.game?.id) {
          set({ snapshot: next, observedAt: Date.now(), loading: false, stale: false, error: null });
        } else {
          set({ observedAt: Date.now(), loading: false, stale: false, error: null });
        }
        if (next.game === null) {
          transport.leaveRoom();
        }
      } catch (err) {
        if (
          err instanceof TransportError &&
          (err.code === 'game_room_not_found' || err.status === 404)
        ) {
          transport.leaveRoom();
          return;
        }
        set({ error: err, loading: false, stale: true });
      } finally {
        inFlightLoad = null;
        if (queuedRefresh) {
          queuedRefresh = false;
          void get().load();
        }
      }
    })();
    return inFlightLoad;
  },

  command: async (input) => {
    const { transport, snapshot } = get();
    if (!transport) return;
    let cmd: JunoCommand;
    if (input.type === 'create') {
      cmd = { type: 'create' };
    } else if ('gameId' in input && 'revision' in input) {
      cmd = input as JunoCommand;
    } else {
      if (!snapshot?.game) return;
      cmd = { ...input, gameId: snapshot.game.id, revision: snapshot.revision } as JunoCommand;
    }
    set({ pending: true, error: null });
    try {
      const next = await transport.sendCommand(cmd, FULL_CAPABILITY_QUERY);
      set({ snapshot: next, observedAt: Date.now(), pending: false, stale: false, error: null });
      if (cmd.type === 'leave' || next.game === null) {
        transport.leaveRoom();
      }
    } catch (err) {
      if (
        err instanceof TransportError &&
        (err.code === 'game_room_not_found' || err.status === 404)
      ) {
        set({ pending: false, error: null });
        transport.leaveRoom();
        return;
      }
      set({ pending: false, error: err });
      void get().load();
    }
  },

  loadRanking: async (scope, opts) => {
    const { transport, context } = get();
    if (!transport || !context?.capabilities.ranking) {
      set({ ranking: { target: scope, page: null, loading: false, error: null, unsupported: true } });
      return;
    }
    set(s => ({ ranking: { ...s.ranking, target: scope, loading: true, error: null, unsupported: false } }));
    try {
      const page = await transport.readRanking(opts?.limit ?? 25, opts?.offset ?? 0);
      set({ ranking: { target: scope, page, loading: false, error: null, unsupported: false } });
    } catch (err) {
      set(s => ({ ranking: { ...s.ranking, target: scope, loading: false, error: err, unsupported: false } }));
    }
  },

  reset: () => {
    set({
      transport: null,
      context: null,
      target: null,
      connected: false,
      loading: false,
      snapshot: null,
      observedAt: 0,
      pending: false,
      stale: false,
      error: null,
      ranking: EMPTY_RANKING,
    });
  },
}));
