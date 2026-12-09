import { useState } from 'react';
import { JUNO_ASSETS } from './games/junoAssets';
import { normalizeRoomCode } from '../transport/standaloneP2P';

interface StandaloneLobbyProps {
  initialRoomCode: string;
  disconnectNotice: string | null;
  connecting: boolean;
  error: string | null;
  onCreateRoom: (playerName: string) => void;
  onJoinRoom: (playerName: string, roomCode: string) => void;
}

export function StandaloneLobby({
  initialRoomCode,
  disconnectNotice,
  connecting,
  error,
  onCreateRoom,
  onJoinRoom,
}: StandaloneLobbyProps) {
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem('juno-standalone:nickname') || '';
    } catch {
      return '';
    }
  });
  const [roomCode, setRoomCode] = useState(initialRoomCode);

  const saveName = (value: string) => {
    setName(value);
    try {
      localStorage.setItem('juno-standalone:nickname', value);
    } catch {
      /* Ignore */
    }
  };

  const normalized = normalizeRoomCode(roomCode);

  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-auto p-6"
      style={{
        backgroundImage: `radial-gradient(circle at 50% 25%, rgba(124,108,246,0.28), rgba(9,8,20,0.92)), url(${JUNO_ASSETS.background})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      <div className="glass w-full max-w-md rounded-3xl p-7 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={JUNO_ASSETS.logo} alt="Juno" className="mb-3 h-14 w-auto drop-shadow-lg" />
          <p className="text-sm text-txt-secondary">
            Jogue direto no navegador via P2P — crie uma sala ou entre com um código.
          </p>
        </div>

        {disconnectNotice && (
          <div className="mb-4 rounded-xl bg-amber-500/15 px-4 py-3 text-sm text-amber-200" role="status">
            {disconnectNotice}
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl bg-rose-500/15 px-4 py-3 text-sm text-rose-200" role="alert">
            {error}
          </div>
        )}

        <div className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-txt-secondary">
              Seu apelido
            </span>
            <input
              type="text"
              maxLength={24}
              value={name}
              onChange={(e) => saveName(e.target.value)}
              placeholder="Ex.: Bernardo"
              className="w-full rounded-xl bg-white/10 px-4 py-2.5 text-sm text-white placeholder-white/40 outline-none focus:ring-2 focus:ring-accent-primary"
            />
          </label>

          <button
            type="button"
            disabled={connecting}
            onClick={() => onCreateRoom(name.trim() || 'Host')}
            className="w-full rounded-xl bg-accent-primary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-accent-primary/25 transition hover:brightness-110 disabled:opacity-50"
          >
            {connecting ? 'Conectando...' : 'Criar nova sala'}
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-white/10" />
            <span className="mx-3 text-xs uppercase tracking-wider text-txt-tertiary">ou entrar</span>
            <div className="flex-grow border-t border-white/10" />
          </div>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (normalized.length >= 4) onJoinRoom(name.trim() || 'Player', normalized);
            }}
          >
            <input
              type="text"
              maxLength={8}
              value={roomCode}
              onChange={(e) => setRoomCode(normalizeRoomCode(e.target.value))}
              placeholder="CÓDIGO (ex.: A7K9P2)"
              className="flex-1 rounded-xl bg-white/10 px-4 py-2.5 text-center font-mono text-sm uppercase tracking-widest text-white placeholder-white/40 outline-none focus:ring-2 focus:ring-accent-primary"
            />
            <button
              type="submit"
              disabled={connecting || normalized.length < 4}
              className="rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/25 disabled:opacity-40"
            >
              Entrar
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-txt-tertiary">
          Modo web casual (sem ranking/XP). Para jogar em canais de voz com ranking do servidor, jogue pelo Veyvox.
        </p>
      </div>
    </div>
  );
}
