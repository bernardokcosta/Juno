import { useCallback, useEffect, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n';
import { normalizeLanguage } from './i18n/languages';
import { VeyvoxBridgeTransport } from './transport/veyvoxBridge';
import {
  StandaloneClientTransport,
  StandaloneHostTransport,
  normalizeRoomCode,
} from './transport/standaloneP2P';
import type { JunoTransport } from './transport/types';
import { useJunoStore } from './stores/junoStore';
import { useJunoPreferences } from './stores/junoPreferences';
import { JunoTable } from './components/games/JunoTable';
import { JunoSounds } from './components/games/JunoSounds';
import { JunoMusic } from './components/games/JunoMusic';
import { StandaloneLobby } from './components/StandaloneLobby';

function isEmbeddedInVeyvox(): boolean {
  try {
    return window.parent !== window;
  } catch {
    return true;
  }
}

function readInitialRoomParam(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return normalizeRoomCode(params.get('room') ?? '');
  } catch {
    return '';
  }
}

export function App() {
  const embedded = isEmbeddedInVeyvox();
  const connected = useJunoStore(s => s.connected);
  const context = useJunoStore(s => s.context);

  const [standaloneTransport, setStandaloneTransport] = useState<JunoTransport | null>(null);
  const [standaloneRoomCode, setStandaloneRoomCode] = useState<string>('');
  const [connecting, setConnecting] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [disconnectNotice, setDisconnectNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Embedded Veyvox mode
  useEffect(() => {
    if (!embedded) return;
    const transport = new VeyvoxBridgeTransport();
    void (async () => {
      await useJunoPreferences.getState().bindStorage(transport.storage);
      await useJunoStore.getState().initTransport(transport);
      const ctx = transport.getContext();
      if (ctx) void i18n.changeLanguage(normalizeLanguage(ctx.locale));
      transport.onContextChanged((next) => {
        void i18n.changeLanguage(normalizeLanguage(next.locale));
      });
    })();

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void useJunoStore.getState().load();
      }
    }, 5_000);

    return () => {
      window.clearInterval(timer);
      transport.dispose();
      useJunoStore.getState().reset();
    };
  }, [embedded]);

  // Standalone language init
  useEffect(() => {
    if (embedded) return;
    void i18n.changeLanguage(normalizeLanguage(navigator.language));
  }, [embedded]);

  const leaveStandalone = useCallback((notice?: string) => {
    setStandaloneTransport((prev) => {
      prev?.dispose();
      return null;
    });
    setStandaloneRoomCode('');
    useJunoStore.getState().reset();
    if (notice) setDisconnectNotice(notice);
  }, []);

  const connectStandalone = useCallback(async (transport: JunoTransport, code: string) => {
    setConnecting(true);
    setLobbyError(null);
    setDisconnectNotice(null);
    try {
      await useJunoPreferences.getState().bindStorage(transport.storage);
      await useJunoStore.getState().initTransport(transport);
      setStandaloneTransport(transport);
      setStandaloneRoomCode(code);
    } catch (err) {
      transport.dispose();
      useJunoStore.getState().reset();
      setLobbyError(err instanceof Error ? err.message : 'Não foi possível conectar à sala.');
    } finally {
      setConnecting(false);
    }
  }, []);

  const handleCreateRoom = useCallback((playerName: string) => {
    const transport = new StandaloneHostTransport({
      playerName,
      onLeave: () => leaveStandalone(),
    });
    void connectStandalone(transport, transport.roomCode);
  }, [connectStandalone, leaveStandalone]);

  const handleJoinRoom = useCallback((playerName: string, code: string) => {
    const transport = new StandaloneClientTransport({
      playerName,
      roomCode: code,
      onHostDisconnected: () => leaveStandalone('O host encerrou a sala.'),
      onLeave: () => leaveStandalone(),
    });
    void connectStandalone(transport, transport.roomCode);
  }, [connectStandalone, leaveStandalone]);

  const copyInviteLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${standaloneRoomCode}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    });
  };

  if (!embedded && !standaloneTransport) {
    return (
      <I18nextProvider i18n={i18n}>
        <StandaloneLobby
          initialRoomCode={readInitialRoomParam()}
          disconnectNotice={disconnectNotice}
          connecting={connecting}
          error={lobbyError}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
        />
      </I18nextProvider>
    );
  }

  return (
    <I18nextProvider i18n={i18n}>
      <div className="flex h-full w-full flex-col">
        {!embedded && standaloneRoomCode && (
          <div className="flex items-center justify-between gap-3 bg-[#110e22] px-4 py-2 text-xs border-b border-white/10 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-txt-secondary">Código da sala:</span>
              <code className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-sm font-bold tracking-widest text-white">
                {standaloneRoomCode}
              </code>
              <button
                type="button"
                onClick={copyInviteLink}
                className="rounded-md bg-accent-primary/25 px-2.5 py-1 text-xs font-medium text-white hover:bg-accent-primary/40"
              >
                {copied ? 'Link copiado!' : 'Copiar link'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => leaveStandalone()}
              className="rounded-md bg-white/10 px-2.5 py-1 text-xs text-txt-secondary hover:bg-white/20 hover:text-white"
            >
              Sair da sala
            </button>
          </div>
        )}
        <div className="relative min-h-0 flex-1">
          <JunoSounds />
          <JunoMusic />
          {connected && context ? (
            <JunoTable />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#090814] text-txt-secondary text-sm">
              Loading Juno...
            </div>
          )}
        </div>
      </div>
    </I18nextProvider>
  );
}
