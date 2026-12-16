import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n';
import { normalizeLanguage } from './i18n/languages';
import { normalizeRoomCode } from './transport/roomCode';
import type { JunoTransport } from './transport/types';
import { useJunoStore } from './stores/junoStore';
import { useJunoPreferences } from './stores/junoPreferences';
import { JunoSounds } from './components/games/JunoSounds';
import { JunoMusic } from './components/games/JunoMusic';

const StandaloneLobby = lazy(() =>
  import('./components/StandaloneLobby').then((m) => ({ default: m.StandaloneLobby })),
);
const JunoTable = lazy(() =>
  import('./components/games/JunoTable').then((m) => ({ default: m.JunoTable })),
);

const EMBEDDED_FALLBACK_POLL_MS = 15_000;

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

const LoadingScreen = (
  <div className="flex h-full w-full items-center justify-center bg-[#090814] text-txt-secondary text-sm">
    Loading Juno...
  </div>
);

export function App() {
  const embedded = isEmbeddedInVeyvox();
  const connected = useJunoStore((s) => s.connected);
  const context = useJunoStore((s) => s.context);

  const [standaloneTransport, setStandaloneTransport] = useState<JunoTransport | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [disconnectNotice, setDisconnectNotice] = useState<string | null>(null);

  // Embedded Veyvox mode
  useEffect(() => {
    if (!embedded) return;
    let cancelled = false;
    let transport: JunoTransport | null = null;

    void (async () => {
      const { VeyvoxBridgeTransport } = await import('./transport/veyvoxBridge');
      if (cancelled) return;
      transport = new VeyvoxBridgeTransport();
      const [ctx] = await Promise.all([
        transport.ready(),
        useJunoPreferences.getState().bindStorage(transport.storage),
      ]);
      if (cancelled) return;
      // Load the host's locale before mounting JunoTable so initial render is already localized.
      await i18n.changeLanguage(normalizeLanguage(ctx.locale));
      if (cancelled) return;
      transport.onContextChanged((next) => {
        void i18n.changeLanguage(normalizeLanguage(next.locale));
      });
      await useJunoStore.getState().initTransport(transport);
    })();

    // Safety-net fallback poll: only hit the network if WS invalidation has been quiet or state is stale.
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const state = useJunoStore.getState();
      if (state.stale || Date.now() - state.observedAt >= EMBEDDED_FALLBACK_POLL_MS) {
        void state.load();
      }
    }, 5_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      transport?.dispose();
      useJunoStore.getState().reset();
    };
  }, [embedded]);

  // Standalone language init + preference sync
  const preferredLang = useJunoPreferences((s) => s.language);
  useEffect(() => {
    if (embedded) return;
    const targetLang = preferredLang === 'auto' ? normalizeLanguage(navigator.language) : preferredLang;
    void i18n.changeLanguage(targetLang);
  }, [embedded, preferredLang]);

  const leaveStandalone = useCallback((notice?: string) => {
    setStandaloneTransport((prev) => {
      prev?.dispose();
      return null;
    });
    useJunoStore.getState().reset();
    if (notice) setDisconnectNotice(notice);
  }, []);

  const connectStandalone = useCallback(async (transport: JunoTransport) => {
    setConnecting(true);
    setLobbyError(null);
    setDisconnectNotice(null);
    try {
      await useJunoPreferences.getState().bindStorage(transport.storage);
      await useJunoStore.getState().initTransport(transport);
      setStandaloneTransport(transport);
    } catch (err) {
      transport.dispose();
      useJunoStore.getState().reset();
      setLobbyError(err instanceof Error ? err.message : 'Não foi possível conectar à sala.');
    } finally {
      setConnecting(false);
    }
  }, []);

  const handleCreateRoom = useCallback(
    (playerName: string) => {
      setConnecting(true);
      setLobbyError(null);
      void import('./transport/standaloneP2P')
        .then(({ StandaloneHostTransport }) => {
          const transport = new StandaloneHostTransport({
            playerName,
            onLeave: () => leaveStandalone(),
          });
          return connectStandalone(transport);
        })
        .catch((err) => {
          setConnecting(false);
          setLobbyError(err instanceof Error ? err.message : 'Não foi possível iniciar a sala.');
        });
    },
    [connectStandalone, leaveStandalone],
  );

  const handleJoinRoom = useCallback(
    (playerName: string, code: string) => {
      setConnecting(true);
      setLobbyError(null);
      void import('./transport/standaloneP2P')
        .then(({ StandaloneClientTransport }) => {
          const transport = new StandaloneClientTransport({
            playerName,
            roomCode: code,
            onHostDisconnected: () => leaveStandalone('O host encerrou a sala.'),
            onLeave: () => leaveStandalone(),
          });
          return connectStandalone(transport);
        })
        .catch((err) => {
          setConnecting(false);
          setLobbyError(err instanceof Error ? err.message : 'Não foi possível conectar à sala.');
        });
    },
    [connectStandalone, leaveStandalone],
  );

  if (!embedded && !standaloneTransport) {
    return (
      <I18nextProvider i18n={i18n}>
        <Suspense fallback={LoadingScreen}>
          <StandaloneLobby
            initialRoomCode={readInitialRoomParam()}
            disconnectNotice={disconnectNotice}
            connecting={connecting}
            error={lobbyError}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
          />
        </Suspense>
      </I18nextProvider>
    );
  }

  return (
    <I18nextProvider i18n={i18n}>
      <div className="h-full w-full">
        <JunoSounds />
        <JunoMusic />
        {connected && context ? (
          <Suspense fallback={LoadingScreen}>
            <JunoTable />
          </Suspense>
        ) : (
          LoadingScreen
        )}
      </div>
    </I18nextProvider>
  );
}
