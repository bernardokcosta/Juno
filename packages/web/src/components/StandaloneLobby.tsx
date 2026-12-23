import { useState } from 'react';
import { availableLanguages, getLanguageDirection, normalizeLanguage, type SupportedLanguage } from '../i18n/languages';
import { useJunoPreferences } from '../stores/junoPreferences';
import { JUNO_ASSETS } from './games/junoAssets';
import { JunoBackdrop } from './games/JunoBackdrop';
import { normalizeRoomCode } from '../transport/roomCode';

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
      className="standalone-lobby relative flex h-full w-full justify-center overflow-auto bg-[#060a27]"
    >
      <JunoBackdrop variant="lobby" />

      {/* Top-right language selector */}
      <div className="standalone-lobby-language absolute z-20 w-44 sm:w-52">
        <select
          aria-label={copy.languageLabel}
          className="input-standard glass !pl-3 !pr-8 !rounded-xl"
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

      <div className="standalone-lobby-card glass relative z-10 m-auto w-full max-w-md rounded-3xl p-5 sm:p-7 shadow-2xl">
        <div className="standalone-lobby-logo mb-5 sm:mb-6 flex flex-col items-center text-center">
          <img src={JUNO_ASSETS.logo} alt="Juno" className="h-12 sm:h-14 w-auto drop-shadow-lg" />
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
              autoComplete="nickname"
              enterKeyHint="done"
              value={name}
              onChange={(e) => saveName(e.target.value)}
              className="input-standard"
            />
          </label>

          <button
            type="button"
            disabled={connecting}
            onClick={() => onCreateRoom(name.trim() || 'Host')}
            className="w-full min-h-[46px] rounded-xl bg-accent-primary px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-accent-primary/25 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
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
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              aria-label={copy.codePlaceholder}
              value={roomCode}
              onChange={(e) => setRoomCode(normalizeRoomCode(e.target.value))}
              placeholder={copy.codePlaceholder}
              className="input-standard min-h-[46px] min-w-0 flex-1 text-center font-mono uppercase tracking-widest placeholder:text-white/35"
            />
            <button
              type="submit"
              disabled={connecting || normalized.length < 4}
              className="min-h-[46px] shrink-0 rounded-xl bg-white/15 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-white/25 active:scale-[0.98] disabled:opacity-40"
            >
              {copy.join}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
