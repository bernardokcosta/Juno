import { useEffect } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n';
import { normalizeLanguage } from './i18n/languages';
import { VeyvoxBridgeTransport } from './transport/veyvoxBridge';
import { useJunoStore } from './stores/junoStore';
import { useJunoPreferences } from './stores/junoPreferences';
import { JunoTable } from './components/games/JunoTable';
import { JunoSounds } from './components/games/JunoSounds';
import { JunoMusic } from './components/games/JunoMusic';

function isEmbeddedInVeyvox(): boolean {
  try {
    return window.parent !== window;
  } catch {
    return true;
  }
}

export function App() {
  const connected = useJunoStore(s => s.connected);
  const context = useJunoStore(s => s.context);

  useEffect(() => {
    if (!isEmbeddedInVeyvox()) return;
    const transport = new VeyvoxBridgeTransport();
    void (async () => {
      await useJunoPreferences.getState().bindStorage(transport.storage);
      await useJunoStore.getState().initTransport(transport);
      const ctx = transport.getContext();
      if (ctx) {
        void i18n.changeLanguage(normalizeLanguage(ctx.locale));
      }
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
  }, []);

  if (!isEmbeddedInVeyvox()) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#090814] p-6 text-center text-white">
        <div className="glass max-w-md rounded-2xl p-6">
          <h1 className="text-2xl font-bold mb-2">Juno</h1>
          <p className="text-sm text-txt-secondary">
            Standalone P2P lobby loading...
          </p>
        </div>
      </div>
    );
  }

  return (
    <I18nextProvider i18n={i18n}>
      <div className="h-full w-full">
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
    </I18nextProvider>
  );
}
