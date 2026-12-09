import { useState } from 'react';
import { availableLanguages, getLanguageDirection, normalizeLanguage, type SupportedLanguage } from '../i18n/languages';
import { useJunoPreferences } from '../stores/junoPreferences';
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

const LOBBY_COPY: Record<
  'en' | 'pt' | 'es',
  {
    nickname: string;
    createRoom: string;
    connecting: string;
    orJoin: string;
    codePlaceholder: string;
    join: string;
    languageLabel: string;
    autoBrowser: string;
  }
> = {
  en: {
    nickname: 'Your nickname',
    createRoom: 'Create new room',
    connecting: 'Connecting...',
    orJoin: 'or join',
    codePlaceholder: 'ROOM CODE',
    join: 'Join',
    languageLabel: 'Language',
    autoBrowser: 'Automatic (Browser)',
  },
  pt: {
    nickname: 'Seu apelido',
    createRoom: 'Criar nova sala',
    connecting: 'Conectando...',
    orJoin: 'ou entrar',
    codePlaceholder: 'CÓDIGO DA SALA',
    join: 'Entrar',
    languageLabel: 'Idioma',
    autoBrowser: 'Automático (Navegador)',
  },
  es: {
    nickname: 'Tu apodo',
    createRoom: 'Crear nueva sala',
    connecting: 'Conectando...',
    orJoin: 'o unirse',
    codePlaceholder: 'CÓDIGO DE SALA',
    join: 'Entrar',
    languageLabel: 'Idioma',
    autoBrowser: 'Automático (Navegador)',
  },
};

export function StandaloneLobby({
  initialRoomCode,
  disconnectNotice,
  connecting,
  error,
  onCreateRoom,
  onJoinRoom,
}: StandaloneLobbyProps) {
  const languagePref = useJunoPreferences((s) => s.language);
  const setLanguage = useJunoPreferences((s) => s.setLanguage);
  const effectiveLang = languagePref === 'auto' ? normalizeLanguage(navigator.language) : languagePref;
  const copy = effectiveLang === 'pt' ? LOBBY_COPY.pt : effectiveLang === 'es' ? LOBBY_COPY.es : LOBBY_COPY.en;
  const dir = getLanguageDirection(effectiveLang);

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
      lang={effectiveLang}
      dir={dir}
      className="relative flex h-full w-full items-center justify-center overflow-auto p-6"
      style={{
        backgroundImage: `radial-gradient(circle at 50% 25%, rgba(124,108,246,0.28), rgba(9,8,20,0.92)), url(${JUNO_ASSETS.background})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {/* Top-right language selector */}
      <div className="absolute top-4 right-4 z-10 w-52">
        <select
          aria-label={copy.languageLabel}
          className="input-standard glass !py-2 !text-xs"
          value={languagePref}
          onChange={(e) => setLanguage(e.target.value as 'auto' | SupportedLanguage)}
        >
          <option value="auto">{copy.autoBrowser}</option>
          {availableLanguages.map((lang) => (
            <option key={lang.code} value={lang.code} lang={lang.code}>
              {lang.nativeName}
            </option>
          ))}
        </select>
      </div>

      <div className="glass w-full max-w-md rounded-3xl p-7 shadow-2xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={JUNO_ASSETS.logo} alt="Juno" className="h-14 w-auto drop-shadow-lg" />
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
              {copy.nickname}
            </span>
            <input
              type="text"
              maxLength={24}
              value={name}
              onChange={(e) => saveName(e.target.value)}
              className="input-standard"
            />
          </label>

          <button
            type="button"
            disabled={connecting}
            onClick={() => onCreateRoom(name.trim() || 'Host')}
            className="w-full rounded-xl bg-accent-primary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-accent-primary/25 transition hover:brightness-110 disabled:opacity-50"
          >
            {connecting ? copy.connecting : copy.createRoom}
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-white/10" />
            <span className="mx-3 text-xs uppercase tracking-wider text-txt-tertiary">{copy.orJoin}</span>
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
              placeholder={copy.codePlaceholder}
              className="input-standard flex-1 text-center font-mono uppercase tracking-widest placeholder:text-white/35"
            />
            <button
              type="submit"
              disabled={connecting || normalized.length < 4}
              className="rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/25 disabled:opacity-40"
            >
              {copy.join}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
